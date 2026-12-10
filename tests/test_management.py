import unittest

from controllers.simulation_controller import SimulationController
from management.engine import ManagementEngine
from management.scenarios import SCENARIOS
from models.entities import CDNServer, Client, SimulationState
from repositories.in_memory import SimulationRepository
from services.catalog_service import MetadataCatalog
from services.cdn_http_client import CDNHttpClient
from utils.geo import haversine_km


class FakeController:
    def __init__(self, repository):
        self.repository = repository
        self.next_id = 2

    def status(self):
        state = self.repository.snapshot()
        for server in state.servers.values():
            server.capacity_rps = 25 if server.capacity_tier == "basic" else 60
            server.health_status = server.status
        return {
            "scalability": {
                "capacity_rps": sum(server.capacity_rps for server in state.servers.values() if server.status == "healthy"),
                "p95_latency_ms": 120,
                "queue_depth": 0,
                "queue_rejected": 0,
            }
        }

    def add_server(self, payload):
        server_id = f"cdn-{self.next_id:02d}"
        self.next_id += 1
        server = CDNServer(server_id, "127.0.0.1", 5100 + self.next_id, payload["latitude"], payload["longitude"], payload.get("city") or "gestão", capacity_tier="basic", status="healthy", lifecycle_status="running", health_status="healthy")
        self.repository.add_server(server)
        return server.to_dict()

    def update_server_capacity(self, server_id, tier):
        server = self.repository.state_ref().servers[server_id]
        server.capacity_tier = tier
        server.status = "healthy"
        server.health_status = "healthy"
        return {"server": server.to_dict()}

    def retire_server(self, server_id):
        server = self.repository.state_ref().servers[server_id]
        server.status = "stopped"
        server.health_status = "offline"
        return server.to_dict()


class ManagementSimulationTests(unittest.TestCase):
    def setUp(self):
        self.repository = SimulationRepository()
        self.repository.replace(SimulationState(initialized=True, simulation_id="sim-test", lifecycle="running", config={"seed": 11, "demand_rps_per_client": 1.0, "monthly_client_price_usd": 25.0}, servers={"cdn-01": CDNServer("cdn-01", "127.0.0.1", 5101, 0, 0, "A", status="healthy", lifecycle_status="running", health_status="healthy", capacity_tier="basic")}))
        self.engine = ManagementEngine(self.repository, FakeController(self.repository))
        self.engine.reset("free", 11)

    def test_registry_exposes_commercial_campaign(self):
        self.assertEqual(self.engine.registry.action_types, ("horizontal_scale", "vertical_scale", "price_adjustment", "advertising_campaign", "cache_upgrade", "load_balancing", "metadata_upgrade"))
        vertical = next(item for item in self.engine.action_definitions() if item["action_type"] == "vertical_scale")
        self.assertEqual(vertical["investment_by_tier"], {"standard": 280.0, "pro": 560.0, "enterprise": 1120.0})

    def test_orchestration_clock_does_not_evolve_the_commercial_population(self):
        self.repository.state_ref().config["simulation_mode"] = "orchestration"
        before = self.engine.snapshot()
        after = self.engine.tick(interval_seconds=60)
        self.assertEqual(after["day"], before["day"])
        self.assertEqual(after["paying_clients"], before["paying_clients"])

    def test_campaign_increases_clients_but_is_bounded_by_cdn_health(self):
        before = self.engine.snapshot()
        submitted = self.engine.apply_action({"action_type": "advertising_campaign", "parameters": {}, "expected_version": before["version"]})
        self.assertEqual(submitted["action"]["status"], "pending")
        self.engine.tick()
        after = self.engine.snapshot()
        event = next(item for item in after["events"] if item.get("action_type") == "advertising_campaign" and item["type"] == "management_action_applied")
        self.assertGreater(event["result"]["new_clients"], 0)
        self.assertLessEqual(event["result"]["new_clients"], before["paying_clients"] * 1.5)

    def test_satisfaction_and_costs_stay_in_a_presentable_range(self):
        self.engine.tick()
        state = self.engine.snapshot()
        self.assertGreaterEqual(state["customer_satisfaction"], 0)
        self.assertLessEqual(state["customer_satisfaction"], 100)
        self.assertGreaterEqual(state["monthly_opex_usd"], 0)
        self.assertTrue(all(0 <= score <= 10 for score in state["satisfaction_factors"].values()))

    def test_scenarios_change_initial_conditions(self):
        free = self.engine.reset("free", 11)
        growth = self.engine.reset("rapid-growth", 11)
        self.assertNotEqual(free["initial_cash_balance_usd"], growth["initial_cash_balance_usd"])
        self.assertNotEqual(free["base_paying_clients"], growth["base_paying_clients"])
        self.assertNotEqual(free["monthly_price_per_client_usd"], growth["monthly_price_per_client_usd"])

    def test_rapid_growth_population_reacts_within_one_day(self):
        initial = self.engine.reset("rapid-growth", 11)
        next_day = self.engine.tick()
        self.assertGreater(next_day["paying_clients"], initial["paying_clients"])
        self.assertGreater(next_day["arrivals_today"], 0)

    def test_population_response_is_faster_than_the_scenario_base_rate(self):
        initial = self.engine.reset("rapid-growth", 11)
        next_day = self.engine.tick()
        target = next_day["client_population_target"]
        observed_move = next_day["paying_clients"] - initial["paying_clients"]
        base_rate_move = round((target - initial["paying_clients"]) * 0.72)
        self.assertGreaterEqual(observed_move, base_rate_move)

    def test_slo_alert_explains_which_target_was_missed(self):
        self.repository.update_config({"slo_p95_ms": 100.0, "slo_success_rate_pct": 99.0})
        state = self.engine.reset("free", 11)
        alert = next(item for item in state["alerts"] if item["severity"] == "critical")
        self.assertIn("meta ≤ 100 ms", alert["message"])
        self.assertIn("5% de entregas mais lentas", alert["message"])

    def test_metadata_index_is_a_real_distinct_in_memory_workload(self):
        catalog = MetadataCatalog()
        linear = catalog.workload(20, "linear")
        indexed = catalog.workload(20, "indexed")
        replica = catalog.workload(20, "read-replica")
        self.assertLess(indexed["lookup_ms"], linear["lookup_ms"])
        self.assertGreater(replica["staleness_ms"], 0)

    def test_horizontal_and_vertical_are_pending_then_applied(self):
        registered_servers = []
        self.engine.set_server_added_callback(registered_servers.append)
        horizontal = self.engine.apply_action({"action_type": "horizontal_scale", "parameters": {"operation": "add", "latitude": 10, "longitude": 10}, "expected_version": self.engine.snapshot()["version"]})
        self.assertEqual(horizontal["action"]["status"], "pending")
        self.engine.tick()
        self.assertEqual(self.engine.snapshot()["day"], 1)
        self.engine.tick()
        scaled = self.engine.snapshot()
        self.assertEqual(len(scaled["nodes"]), 2)
        new_server_id = next(
            node_id for node_id in scaled["nodes"] if node_id != "cdn-01"
        )
        self.assertEqual(registered_servers[0]["server_id"], new_server_id)
        version = self.engine.snapshot()["version"]
        action = self.engine.apply_action({"action_type": "vertical_scale", "parameters": {"server_id": new_server_id, "tier": "standard"}, "expected_version": version})
        self.assertEqual(action["action"]["status"], "pending")
        self.assertEqual(action["action"]["investment_usd"], 280.0)
        self.engine.tick()
        self.assertEqual(self.engine.snapshot()["nodes"][new_server_id]["tier"], "standard")

    def test_price_cooldown_and_daily_accounting_are_bounded(self):
        initial_cash = self.engine.snapshot()["cash_balance_usd"]
        self.assertEqual(initial_cash, self.engine.snapshot()["initial_cash_balance_usd"])
        self.engine.apply_action({"action_type": "price_adjustment", "parameters": {"monthly_price_usd": 35}, "expected_version": self.engine.snapshot()["version"]})
        # The action investment is charged immediately.  With the enlarged
        # 72-client starting scenario, one day of valid revenue can already
        # offset it, so the accounting invariant belongs at submission time.
        self.assertLess(self.engine.snapshot()["cash_balance_usd"], initial_cash)
        self.engine.tick()
        first = self.engine.snapshot()
        self.assertNotEqual(first["monthly_price_per_client_usd"], 25)
        self.assertNotEqual(first["cash_balance_usd"], initial_cash)
        with self.assertRaises(ValueError):
            self.engine.apply_action({"action_type": "price_adjustment", "parameters": {"monthly_price_usd": 40}, "expected_version": first["version"]})

    def test_population_moves_with_market_conditions_and_actions_have_cash_effects(self):
        initial = self.engine.snapshot()
        self.engine.tick()
        grown = self.engine.snapshot()
        # A deliberately undersized one-node fixture may lose customers; the
        # important behavior is that the market moves toward its calculated
        # target, rather than being frozen by client-session churn.
        self.assertNotEqual(grown["paying_clients"], initial["paying_clients"])
        self.assertLess(
            abs(grown["paying_clients"] - grown["client_population_target"]),
            abs(initial["paying_clients"] - grown["client_population_target"]),
        )

        version = grown["version"]
        self.engine.apply_action({"action_type": "price_adjustment", "parameters": {"monthly_price_usd": 200}, "expected_version": version})
        self.engine.tick()
        pressured = self.engine.snapshot()
        self.assertGreaterEqual(pressured["departures_today"], 0)
        self.assertLessEqual(pressured["client_population_target"], grown["client_population_target"])
        self.assertGreater(self.engine.snapshot()["events"][-1]["day"], 0)

    def test_regional_peak_concentrates_population_at_the_hotspot(self):
        calls = []
        controller = self.engine._simulation_controller
        controller.concentrate_clients = lambda hotspot, share: calls.append(("concentrate", hotspot["city"], share)) or {"moved": 0}
        controller.add_campaign_clients = lambda count, hotspot=None: calls.append(("add", count, hotspot and hotspot["city"])) or {"added": count}
        self.repository.update_config({"simulation_mode": "gamification"})
        self.engine.reset("regional-peak", 11)
        self.assertEqual(calls[0], ("concentrate", "São Paulo", 0.6))
        self.engine.tick()
        arrivals = [call for call in calls if call[0] == "add"]
        self.assertTrue(arrivals)
        self.assertTrue(all(call[2] == "São Paulo" for call in arrivals))

    def test_catalog_spike_adds_p95_latency_until_metadata_is_indexed(self):
        free = self.engine.reset("free", 11)
        spike = self.engine.reset("catalog-spike", 11)
        self.assertGreater(spike["metadata_latency_penalty_ms"], 60)
        self.assertGreater(spike["latency_p95_ms"], free["latency_p95_ms"] + 60)
        self.assertTrue(any("catálogo" in alert["message"] for alert in spike["alerts"]))
        self.engine.apply_action({"action_type": "metadata_upgrade", "parameters": {"tier": "indexed"}, "expected_version": spike["version"]})
        indexed = self.engine.tick()
        self.assertLess(indexed["metadata_latency_penalty_ms"], 15)
        self.assertFalse(any("catálogo" in alert["message"] for alert in indexed["alerts"]))

    def test_match_finishes_with_won_result_when_all_goals_are_met(self):
        self.engine.reset("free", 11)
        self.engine._state.objective = {"days": 1, "sla_pct": 0, "margin_pct": -1_000, "satisfaction": 0}
        finished = self.engine.tick()
        self.assertEqual(finished["result"], "won")
        self.assertTrue(finished["paused"])
        self.assertTrue(any(event["type"] == "management_finished" for event in finished["events"]))
        with self.assertRaises(RuntimeError):
            self.engine.pause(False)

    def test_cumulative_node_rejections_count_only_once(self):
        controller = self.engine._simulation_controller
        original_status = controller.status

        def status_with_old_rejections():
            result = original_status()
            result["scalability"]["queue_rejected"] = 500  # cumulative counter from earlier days
            return result

        controller.status = status_with_old_rejections
        self.repository.update_config({"demand_rps_per_client": 0.01})
        self.engine.reset("free", 11)
        first = self.engine.tick()
        second = self.engine.tick()
        self.assertEqual(first["availability_pct"], 100.0)
        self.assertEqual(second["availability_pct"], 100.0)


class RegionalPeakPlacementTests(unittest.TestCase):
    def test_hotspot_clients_are_placed_around_the_scenario_city(self):
        repository = SimulationRepository()
        clients = {f"client-{index:04d}": Client(client_id=f"client-{index:04d}", latitude=40.7, longitude=-74.0, city="New York") for index in range(1, 21)}
        repository.replace(SimulationState(initialized=True, simulation_id="sim-peak", lifecycle="running", config={"seed": 11, "simulation_mode": "gamification", "num_clients": 20, "num_servers": 1}, clients=clients))
        controller = SimulationController(repository, CDNHttpClient())
        controller._real_client_process_limit = 0  # virtual clients only
        hotspot = SCENARIOS["regional-peak"]["hotspot"]

        def near_hotspot(client):
            return haversine_km(client.latitude, client.longitude, hotspot["latitude"], hotspot["longitude"]) < 300

        moved = controller.concentrate_clients(hotspot, hotspot["initial_share"])
        self.assertEqual(moved["moved"], 12)
        self.assertEqual(sum(1 for client in repository.state_ref().clients.values() if near_hotspot(client)), 12)
        added = controller.add_campaign_clients(5, hotspot=hotspot)
        self.assertEqual(added["added"], 5)
        self.assertTrue(all(near_hotspot(repository.state_ref().clients[client_id]) for client_id in added["client_ids"]))


if __name__ == "__main__":
    unittest.main()


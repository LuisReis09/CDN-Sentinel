"""Power controls must change the real HTTP node used by the CDN router."""

import unittest

from app import create_app


class HttpNodePowerTests(unittest.TestCase):
    def test_offline_fault_blocks_delivery_and_can_be_reversed(self):
        app = create_app()
        controller = app.extensions["cdn_controller"]
        controller.simulation_controller._real_node_process_limit = 1
        controller.simulation_controller._real_client_process_limit = 0
        client = app.test_client()
        try:
            response = client.post("/api/control/simulation/init", json={
                "num_servers": 1, "num_clients": 1, "malicious_probability": 0,
                "base_node_port": 6393, "seed": 311,
            })
            self.assertEqual(response.status_code, 201, response.get_json())
            controller.client_activity_service.stop()
            server_id = response.get_json()["servers"][0]["server_id"]
            client_id = response.get_json()["clients"][0]["client_id"]

            off = client.post(f"/api/control/fault/{server_id}", json={"offline": True})
            self.assertEqual(off.status_code, 200, off.get_json())
            node = controller.repository.state_ref().servers[server_id]
            self.assertEqual(node.process_mode, "http")
            self.assertTrue(controller.simulation_controller._http_client.status(node)["fault"]["offline"])
            self.assertEqual(client.get(f"/api/clients/{client_id}/stream").status_code, 503)

            on = client.post(f"/api/control/fault/{server_id}", json={"offline": False})
            self.assertEqual(on.status_code, 200, on.get_json())
            self.assertFalse(controller.simulation_controller._http_client.status(node)["fault"]["offline"])
        finally:
            controller.end()


if __name__ == "__main__":
    unittest.main()

from __future__ import annotations

import base64
import time
import hashlib
from typing import Any

from models.entities import SimulationState
from repositories.in_memory import SimulationRepository
from services.leak_service import LeakService
from services.monitor_service import MonitorService
from services.stream_service import StreamService
from services.watermark_demo_service import WatermarkDemoService
from services.client_activity_service import ClientActivityService
from controllers.simulation_controller import SimulationController
from management.scenarios import SCENARIOS


class ApiController:
    def __init__(
        self,
        repository: SimulationRepository,
        simulation_controller: SimulationController,
        stream_service: StreamService,
        monitor_service: MonitorService,
        leak_service: LeakService,
        watermark_service,
        watermark_demo_service: WatermarkDemoService,
        client_activity_service: ClientActivityService,
        forensic_investigation_service=None,
        hls_ab_service=None,
        management_engine=None,
    ) -> None:
        self.repository = repository
        self.simulation_controller = simulation_controller
        self.stream_service = stream_service
        self.monitor_service = monitor_service
        self.leak_service = leak_service
        self.watermark_service = watermark_service
        self.watermark_demo_service = watermark_demo_service
        self.client_activity_service = client_activity_service
        self.forensic_investigation_service = forensic_investigation_service
        self.hls_ab_service = hls_ab_service
        self.management_engine = management_engine
        self.leak_service.set_on_leak(self.monitor_service.notify_leak)
        self.leak_service.set_on_quarantine(
            self.monitor_service.quarantine_client,
            self.monitor_service.release_quarantine,
        )
        if self.management_engine:
            self.management_engine.set_server_added_callback(
                self._monitor_management_server,
            )

    def _monitor_management_server(self, server: dict) -> None:
        """Give a horizontally scaled node the same monitor as API-created nodes."""
        interval = self.simulation_controller.status()["configuration"].get(
            "tick_interval_seconds", 1.25,
        )
        self.monitor_service.add_server(
            server,
            tick_interval_seconds=interval,
            start_thread=server.get("status") != "offline",
        )

    def initialize(self, payload: dict) -> dict:
        self.leak_service.stop()
        self.client_activity_service.stop()
        self.monitor_service.stop()
        result = self.simulation_controller.initialize(payload)
        if self.management_engine:
            self.management_engine.reset(seed=result["configuration"].get("seed", 2026))
        self.watermark_service.configure(self.simulation_controller.secret_key)
        tick_interval = result["configuration"].get("tick_interval_seconds", 1.25)
        self.monitor_service.start(result.get("servers", []), tick_interval)
        self.leak_service.start(tick_interval)
        self.client_activity_service.start(tick_interval)
        return result

    def update_simulation(self, payload: dict) -> dict:
        current = self.repository.snapshot_without_clients()
        rebuild_keys = ("base_node_port", "base_client_port", "seed")
        rebuild = any(
            key in payload and payload[key] != current.config.get(key)
            for key in rebuild_keys
        )
        if rebuild:
            self.leak_service.stop()
            self.client_activity_service.stop()
            self.monitor_service.stop()
        try:
            result = self.simulation_controller.update(payload)
        except Exception:
            if rebuild and current.initialized:
                tick_interval = current.config.get("tick_interval_seconds", 1.25)
                self.monitor_service.start([server.to_dict() for server in current.servers.values()], tick_interval)
                self.leak_service.start(tick_interval)
                self.client_activity_service.start(tick_interval)
            raise
        tick_interval = result["configuration"].get("tick_interval_seconds", 1.25)
        if rebuild:
            self.monitor_service.start([server.to_dict() for server in self.repository.snapshot_without_clients().servers.values()], tick_interval)
            self.leak_service.start(tick_interval)
            self.client_activity_service.start(tick_interval)
        else:
            # Configuration edits, including live population resizing, only
            # adjust worker cadence and monitor membership; no worker restarts.
            self.leak_service.configure_tick_interval(tick_interval)
            self.client_activity_service.configure_tick_interval(tick_interval)
            self.monitor_service.configure_tick_interval(tick_interval)
            updated = self.repository.snapshot_without_clients()
            removed_server_ids = set(current.servers) - set(updated.servers)
            for server_id in removed_server_ids:
                self.monitor_service.remove_server(server_id)
            for server in updated.servers.values():
                self.monitor_service.add_server(
                    server.to_dict(),
                    tick_interval_seconds=tick_interval,
                    start_thread=server.status != "offline",
                )
        return result

    def pause(self) -> dict:
        # Stop producers before flipping the shared state so no new virtual
        # request or forensic capture can race the pause boundary.
        self.leak_service.stop()
        self.client_activity_service.stop()
        self.monitor_service.stop()
        result = self.simulation_controller.pause()
        if self.management_engine:
            self.management_engine.pause(True)
        return result

    def resume(self) -> dict:
        if self.management_engine:
            self.management_engine.pause(False)
        result = self.simulation_controller.resume()
        tick_interval = result.get("configuration", {}).get("tick_interval_seconds", 1.25)
        snapshot = self.repository.snapshot_without_clients()
        self.monitor_service.start([server.to_dict() for server in snapshot.servers.values()], tick_interval)
        self.leak_service.start(tick_interval)
        self.client_activity_service.start(tick_interval)
        return result

    def end(self) -> dict:
        self.leak_service.stop()
        self.client_activity_service.stop()
        self.monitor_service.stop()
        if self.management_engine:
            self.repository.state_ref().management = self.management_engine.snapshot()
        result = self.simulation_controller.end()
        if self.management_engine:
            self.management_engine.pause(True)
        return result

    def management_state(self) -> dict:
        if not self.management_engine:
            raise RuntimeError("motor de gestão não configurado")
        return self.management_engine.snapshot()

    def management_actions(self) -> list[dict]:
        return self.management_engine.action_definitions()

    def management_scenarios(self) -> list[dict]:
        return self.management_engine.scenarios()

    def management_apply_action(self, payload: dict) -> dict:
        return self.management_engine.apply_action(payload)

    def management_start_scenario(self, payload: dict) -> dict:
        scenario_id = str(payload.get("scenario_id", "free"))
        if scenario_id not in SCENARIOS:
            raise ValueError("cenário inválido")
        scenario = SCENARIOS[scenario_id]
        initial_clients = int(scenario["initial"]["clients"])
        current = self.repository.snapshot_without_clients()
        if current.initialized and current.lifecycle != "ended":
            self.end()
        self.initialize({
            "num_servers": 3, "num_clients": initial_clients,
            "demand_rps_per_client": 1.0, "simulation_mode": "gamification",
            "seed": int(payload.get("seed", 2026)),
            "tick_interval_seconds": 1.25, "malicious_probability": 0.25,
        })
        return self.management_engine.reset(scenario_id, payload.get("seed"))

    def management_reset(self) -> dict:
        return self.management_engine.reset("free")

    def management_history(self) -> list[dict]:
        return self.management_engine.history()

    def status(self) -> dict:
        self.monitor_service.maintain_quarantines()
        result = self.simulation_controller.status()
        result["storage"] = self.repository.storage_status()
        return result

    def create_client(self, payload: dict) -> dict:
        return self.simulation_controller.add_client(payload)

    def client_feedback(self, client_id: str, payload: dict) -> dict:
        return self.simulation_controller.record_client_feedback(client_id, payload)

    def create_server(self, payload: dict) -> dict:
        result = self.simulation_controller.add_server(payload)
        self.monitor_service.add_server(result, self.simulation_controller.status()["configuration"].get("tick_interval_seconds", 1.25))
        return result

    def servers(self) -> list[dict]:
        self.simulation_controller.refresh_servers()
        self.simulation_controller.status()
        state = self.repository.snapshot_without_clients()
        return [server.to_dict() for server in state.servers.values()]

    def stream(self, client_id: str, chunk_number: int, request_id: str | None = None, viewer_session_id: str | None = None) -> dict:
        # This is a short mutation boundary: stream accounting and failover
        # status must be committed to the repository, unlike public snapshots.
        state = self.repository.state_ref()
        if not state.initialized or state.lifecycle == "ended":
            raise RuntimeError("A simulação ainda não foi inicializada")
        client = self._delivery_client(client_id)
        if client is None:
            raise KeyError(f"Cliente {client_id} não encontrado")
        return self.stream_service.stream(client, state, chunk_number, request_id, viewer_session_id=viewer_session_id).to_dict()

    def _delivery_client(self, client_id: str):
        """Return a client only when it may receive video data."""
        state = self.repository.state_ref()
        client = state.clients.get(client_id)
        if client is None:
            raise KeyError("client not found")
        temporary = state.temporary_blacklist.get(client_id)
        if temporary and float(temporary.get("expires_at", 0)) > time.time():
            raise PermissionError("client temporarily blocked during forensic analysis")
        if client_id in state.forensic_pending_clients:
            raise PermissionError("client temporarily blocked during forensic analysis")
        if not client.active or client_id in state.blacklist:
            raise PermissionError("client unavailable")
        return client

    def stream_media(self, client_id: str, chunk_number: int, request_id: str | None = None, viewer_session_id: str | None = None) -> tuple[bytes, dict]:
        """Return the playable bytes while retaining the JSON route for compatibility."""
        result = self.stream(client_id, chunk_number, request_id, viewer_session_id)
        try:
            media = base64.b64decode(result["payload"], validate=True)
        except (KeyError, ValueError) as exc:
            raise RuntimeError("payload de mídia watermarkado inválido") from exc
        return media, result

    def reset_metrics(self) -> dict:
        return self.simulation_controller.reset_metrics()

    def inject_fault(self, server_id: str, payload: dict) -> dict:
        return self.simulation_controller.inject_fault(server_id, payload)

    def history(self, simulation_id: str | None = None) -> list[dict]:
        return self.repository.history(simulation_id)

    def scan(self, server_id: str | None = None) -> dict:
        return self.monitor_service.scan(server_id=server_id)

    def monitor_status(self) -> dict:
        return self.monitor_service.status()

    def blacklist(self) -> list[dict]:
        self.simulation_controller.refresh_servers()
        return [entry.to_dict() for entry in self.repository.blacklist_values()]

    def clients(self, limit: int = 2_000) -> list[dict]:
        # Keep the control-plane payload bounded; status.clients_total remains
        # the authoritative count for large simulations.
        state = self.repository.snapshot_without_clients()
        now = time.time()
        quarantined = {
            client_id
            for client_id, entry in state.temporary_blacklist.items()
            if float(entry.get("expires_at", 0)) > now
        }
        # A pending forensic capture is also delivery-blocked.  This fallback
        # covers the small interval before the distributed lease is persisted
        # and keeps the UI truthful if a legacy state is restored.
        delivery_blocked = quarantined | set(state.forensic_pending_clients)
        permanent_blacklist = set(state.blacklist)
        return [
            client.to_dict() | {
                "forensic_quarantined": client.client_id in delivery_blocked,
                "blacklist_permanent": client.client_id in permanent_blacklist,
            }
            for client in self.repository.client_sample(
                max(0, min(int(limit), 2_000)),
                priority_ids=delivery_blocked | permanent_blacklist, include_history=False,
            )
        ]

    def leaks(self) -> list[dict]:
        return self.leak_summaries()

    def leak_summaries(self) -> list[dict]:
        fields = ("leak_id", "server_id", "origin_server_id", "platform", "platform_id", "platform_kind", "external_url", "created_at", "capture_started_at", "capture_completed_at", "capture_duration_ms", "processed", "analyzed", "attributed", "needs_reanalysis", "analysis_count", "analysis_max_attempts", "analysis_exhausted", "analysis_last_reason", "analysis_duration_ms", "last_analyzed_at", "next_analysis_at", "review_status", "forensic_state", "detected_at", "detected_by_server_id", "trace_id", "request_id", "error", "forensic_status", "forensic_source", "media_sha256", "investigated_media_sha256")
        summaries = []
        for leak in self.repository.snapshot_without_clients().leaks:
            summary = {key: leak.get(key) for key in fields if key in leak}
            if leak.get("attributed") and leak.get("attributed_client_id"):
                summary["client_id"] = leak["attributed_client_id"]
            summaries.append(summary)
        return summaries

    def events(self) -> list[dict]:
        return list(self.repository.snapshot_without_clients().events)

    def traffic(self) -> list[dict]:
        return list(self.repository.snapshot_without_clients().traffic)

    def overview(self, client_limit: int = 2_000) -> dict:
        # Refresh the process facts first, then calculate service health from
        # the same telemetry snapshot.  Returning the old order made the map
        # and health history disagree by one poll (and often stay green).
        self.simulation_controller.refresh_servers()
        status = self.status()
        state = self.repository.snapshot_without_clients()
        servers = [server.to_dict() for server in state.servers.values()]
        blacklist = [entry.to_dict() for entry in self.repository.blacklist_values()]
        expected_digest = hashlib.sha256("\n".join(sorted(state.blacklist)).encode()).hexdigest()
        for server in servers:
            server["blacklist_synced"] = (
                server.get("blacklist_digest") == expected_digest if server.get("process_mode") == "http"
                else server.get("blacklist_size") == len(blacklist)
            ) if server.get("status") != "offline" else None
        recent_events = state.events[-25:]
        message_events = [event for event in state.events if event.get("type") == "server_message"][-10:]
        seen_events: set[tuple] = set()
        selected_events = []
        for event in [*recent_events, *message_events]:
            key = (event.get("at"), event.get("type"), event.get("message_id"), event.get("client_id"), event.get("tick"))
            if key not in seen_events:
                seen_events.add(key)
                selected_events.append(event)
        return {
            "status": status,
            "servers": servers,
            "clients": self.clients(client_limit),
            "blacklist": blacklist,
            "temporary_blacklist": [
                entry for entry in state.temporary_blacklist.values()
                if float(entry.get("expires_at", 0)) > time.time()
            ],
            "leaks": self.leak_summaries(),
            "recent_events": sorted(selected_events, key=lambda event: event.get("at", 0))[-35:],
            "recent_traffic": [
                item for item in self.traffic()
                if not item.get("forensic_capture")
            ][-25:],
            "metrics_history": list(state.metrics_history),
            "monitor": self.monitor_status(),
            "management": self.management_engine.snapshot() if self.management_engine else None,
        }

    def verify_watermark(self, token: str) -> dict:
        claim = self.monitor_service.verify_token(token)
        self.repository.append_event({
            "type": "watermark_verified",
            "at": time.time(),
            "client_id": claim["client_id"],
            "server_id": claim["server_id"],
            "proof_algorithm": "AES-256-GCM + HMAC-SHA256",
        })
        return claim

    def detect_watermark_image(self, image) -> dict:
        return self.watermark_service.detect_image(image)

    def detect_watermark_video(self, path) -> dict:
        # CDN deliveries use CDNWM4/QIM3. The historical detector only
        # checks the legacy visual format and can consequently miss a clip
        # that this CDN has just issued. The forensic path tries the
        # supported visual algorithms and promotes a result only after an
        # exact marker-to-ledger association.
        return self.watermark_service.detect_forensic_video(
            path,
            algorithm="auto",
            sample_interval_seconds=1.0,
            # Keep the calibrated decoder in the public path. Soft decoding
            # remains an experiment until it has an independently validated
            # false-positive and robustness gain.
            qim3_soft_decode=False,
        )

    def watermark_demo(self, payload: dict) -> dict:
        return self.watermark_demo_service.run(payload)

    def watermark_forensic_demo(self, payload: dict) -> dict:
        return self.watermark_demo_service.run_forensic(payload)

    def investigate_video(self, path, *, source: str = "authorized-upload", algorithm: str = "auto") -> dict:
        if not self.forensic_investigation_service:
            raise RuntimeError("serviço de investigação forense não configurado")
        result = self.forensic_investigation_service.investigate_video(path, source=source, algorithm=algorithm)
        claim = result.get("claim") or {}
        if result.get("decision") == "PENDING_REVIEW" and claim:
            # The forensic algorithm has authenticated the watermark and
            # matched the leaked media to its claimed content. This is the
            # verdict; human review is not a prerequisite for enforcement.
            token = self.watermark_service.registered_token_for_marker(
                (result.get("evidence") or {}).get("marker")
            )
            if token:
                client_id = str(claim.get("client_id") or "")
                self.monitor_service.quarantine_client(client_id)
                entry = self.monitor_service._blacklist_service.report(
                    token,
                    reason="vazamento externo autenticado por watermark e correspondência de conteúdo",
                    detected_by_server_id="external-monitor",
                    trace_id="",
                )
                state = self.repository.state_ref()
                if client_id in state.clients:
                    state.clients[client_id].malicious = True
                self.monitor_service.release_quarantine(client_id, "algorithmic proof installed permanent blacklist")
                result.update({
                    "decision": "CONFIRMED_LEAK",
                    "administrative_action": "AUTOMATIC_BLACKLIST",
                    "blacklist_changed": True,
                    "blacklist": entry.to_dict(),
                })
        return result

    def review_investigation(self, investigation_id: str, payload: dict, reviewer: str) -> dict:
        if not self.forensic_investigation_service:
            raise RuntimeError("serviço de investigação forense não configurado")
        return self.forensic_investigation_service.review(
            investigation_id, str(payload.get("decision", "")), reviewer, str(payload.get("notes", ""))
        )

    def create_hls_session(self, client_id: str, viewer_session_id: str | None = None) -> dict:
        if not self.hls_ab_service:
            raise RuntimeError("HLS A/B não configurado")
        state = self.repository.state_ref()
        if not state.initialized or state.lifecycle == "ended":
            raise RuntimeError("simulação não inicializada")
        self._delivery_client(client_id)
        client = state.clients.get(client_id)
        if client is None:
            raise KeyError("cliente não encontrado")
        if not client.active or client_id in state.blacklist:
            raise PermissionError("cliente indisponível")
        server = next((item for item in state.servers.values() if item.status != "offline"), None)
        if server is None:
            raise RuntimeError("nenhum servidor disponível")
        return self.hls_ab_service.create_session(client_id, server.server_id, str(state.config.get("video_id")), viewer_session_id=viewer_session_id)

    def hls_manifest(self, client_id: str, session_id: str) -> str:
        self._delivery_client(client_id)
        return self.hls_ab_service.manifest(session_id, client_id)

    def hls_segment(self, client_id: str, session_id: str, index: int):
        self._delivery_client(client_id)
        return self.hls_ab_service.segment(session_id, client_id, index)



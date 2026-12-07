from __future__ import annotations

import time
import copy
import uuid
from threading import RLock
from typing import Any, Dict, Iterable, List, Optional

from models.entities import BlacklistEntry, Client, CDNServer, SimulationState


class SimulationRepository:
    """Thread-safe state repository owned by the controller process."""

    def __init__(self, persistence=None) -> None:
        self._state = SimulationState()
        self._history: List[dict] = []
        self._lock = RLock()
        self._persistence = persistence
        self._last_checkpoint_at = 0.0

    def checkpoint(self) -> None:
        """Persist a bounded checkpoint when a durable backend is configured."""
        if not self._persistence or not getattr(self._persistence, "enabled", False):
            return
        with self._lock:
            now = time.monotonic()
            if now - self._last_checkpoint_at < 1.0:
                return
            self._last_checkpoint_at = now
            snapshot = copy.deepcopy(self._state)
        self._persistence.checkpoint(snapshot)

    def storage_status(self) -> dict:
        if not self._persistence:
            return {"backend": "memory", "durable": False, "reason": "no durable backend configured"}
        return {
            "backend": "supabase",
            "durable": bool(getattr(self._persistence, "enabled", False)),
            "reason": getattr(self._persistence, "disabled_reason", None),
        }

    def replace(self, state: SimulationState) -> None:
        with self._lock:
            if not state.simulation_id:
                state.simulation_id = f"sim-{uuid.uuid4().hex[:12]}"
            self._state = state
        self.checkpoint()

    def archive_current(self, ended_at: float | None = None, reason: str = "operator", client_sample_limit: int = 2_000) -> dict | None:
        with self._lock:
            if not self._state.initialized or self._state.lifecycle == "idle":
                return None
            ended_at = ended_at or time.time()
            clients = list(self._state.clients.values())
            payload = {
                "archive_id": str(uuid.uuid4()),
                "simulation_id": self._state.simulation_id,
                "lifecycle": "ended",
                "started_at": self._state.started_at,
                "ended_at": ended_at,
                "end_reason": reason,
                "configuration": copy.deepcopy(self._state.config),
                "management": copy.deepcopy(self._state.management),
                "events_total": self._state.events_total,
                "servers": [server.to_dict() for server in self._state.servers.values()],
                "clients": [client.to_dict() for client in clients[:max(0, client_sample_limit)]],
                "clients_total": len(clients),
                "clients_truncated": len(clients) > max(0, client_sample_limit),
                "blacklist": [entry.to_dict() for entry in self._state.blacklist.values()],
                "leaks": copy.deepcopy(self._state.leaks),
                "events": copy.deepcopy(self._state.events),
                "traffic": copy.deepcopy(self._state.traffic),
                "scan_history": copy.deepcopy(self._state.scan_history),
                "metrics_history": copy.deepcopy(self._state.metrics_history),
            }
            self._history.append(payload)
            self._history = self._history[-20:]
            archived = copy.deepcopy(payload)
        if self._persistence:
            self._persistence.archive(archived)
        return archived

    def history(self, simulation_id: str | None = None) -> list[dict]:
        with self._lock:
            records = self._history if simulation_id is None else [item for item in self._history if item.get("simulation_id") == simulation_id]
            local_records = copy.deepcopy(records)
        durable_history = []
        load_history = getattr(self._persistence, "history", None)
        if callable(load_history):
            durable_history = load_history(simulation_id)
        merged = {str(item.get("archive_id") or f"local-{index}"): item for index, item in enumerate(durable_history)}
        for index, item in enumerate(local_records):
            merged.setdefault(str(item.get("archive_id") or f"local-{index}"), item)
        return sorted(merged.values(), key=lambda item: float(item.get("ended_at") or 0), reverse=True)

    def snapshot(self) -> SimulationState:
        """Return an isolated read snapshot; callers cannot mutate live state."""
        with self._lock:
            return copy.deepcopy(self._state)

    def snapshot_without_clients(self) -> SimulationState:
        """Copy bounded observability state without cloning a large client map."""
        with self._lock:
            snapshot = copy.copy(self._state)
            snapshot.config = copy.deepcopy(self._state.config)
            snapshot.management = copy.deepcopy(self._state.management)
            snapshot.clients = {}
            snapshot.servers = copy.deepcopy(self._state.servers)
            snapshot.blacklist = copy.deepcopy(self._state.blacklist)
            snapshot.forensic_pending_clients = copy.deepcopy(self._state.forensic_pending_clients)
            snapshot.temporary_blacklist = copy.deepcopy(self._state.temporary_blacklist)
            snapshot.forensic_capture_pending_clients = copy.deepcopy(self._state.forensic_capture_pending_clients)
            snapshot.leaks = copy.deepcopy(self._state.leaks)
            snapshot.scan_history = copy.deepcopy(self._state.scan_history)
            snapshot.metrics_history = copy.deepcopy(self._state.metrics_history)
            snapshot.events = copy.deepcopy(self._state.events)
            snapshot.traffic = copy.deepcopy(self._state.traffic)
            return snapshot

    def client_summary(self) -> dict[str, int]:
        """Calculate client counters without creating a 100k-object snapshot."""
        with self._lock:
            clients = self._state.clients.values()
            active = 0
            malicious = 0
            paying = 0
            online = 0
            demand_rps = 0.0
            demand_available_rps = 0.0
            requests_generated = 0
            feedback_count = 0
            feedback_score_sum = 0.0
            feedback_latency_sum = 0.0
            blocked = 0
            for client in clients:
                count = len(client.feedback_history)
                feedback_count += count
                feedback_score_sum += count * client.feedback_score
                feedback_latency_sum += count * client.feedback_latency_avg_ms
                if client.active:
                    active += 1
                    if client.online:
                        online += 1
                    demand_rps += float(getattr(client, "activity_rate_rps", 0.0) or 0.0)
                    if client.client_id not in self._state.forensic_pending_clients and client.client_id not in self._state.temporary_blacklist:
                        demand_available_rps += float(getattr(client, "activity_rate_rps", 0.0) or 0.0)
                    if not client.malicious:
                        paying += 1
                if client.malicious:
                    malicious += 1
                requests_generated += int(getattr(client, "requests_generated", 0) or 0)
                if client.client_id in self._state.forensic_pending_clients or client.client_id in self._state.temporary_blacklist:
                    blocked += 1
            return {
                "total": len(self._state.clients),
                "active": active,
                "online": online,
                "malicious": malicious,
                "paying_active": paying,
                "demand_rps": round(demand_rps, 4),
                "demand_available_rps": round(demand_available_rps, 4),
                "requests_generated": requests_generated,
                "blocked": blocked,
                "feedback_count": feedback_count,
                "feedback_score": feedback_score_sum / max(1, feedback_count),
                "feedback_latency_avg_ms": feedback_latency_sum / max(1, feedback_count),
            }

    def client_sample(self, limit: int = 2_000, priority_ids: Iterable[str] | None = None, *, include_history: bool = True) -> list[Client]:
        """Return a bounded deterministic sample, keeping priority clients visible.

        The API intentionally does not send every client of a large simulation
        to the browser.  A plain dictionary prefix, however, could hide the
        small set of clients currently blocked by a forensic quarantine.  Put
        those operationally relevant clients first without changing the
        regular sample order for the remaining map markers.
        """
        with self._lock:
            maximum = max(0, limit)
            if maximum == 0:
                return []
            priority = {str(client_id) for client_id in (priority_ids or ())}
            selected = [
                client for client_id, client in self._state.clients.items()
                if client_id in priority
            ]
            selected_ids = {client.client_id for client in selected}
            selected.extend(
                client for client_id, client in self._state.clients.items()
                if client_id not in selected_ids
            )
            if include_history:
                return copy.deepcopy(selected[:maximum])
            result = []
            for client in selected[:maximum]:
                summary = copy.copy(client)
                summary.watch_history = []
                summary.feedback_history = []
                result.append(copy.deepcopy(summary))
            return result

    def state_ref(self) -> SimulationState:
        """Return the live state for short, repository-owned mutations only.

        Services use this only while performing an atomic operation. API readers
        must use :meth:`snapshot`.
        """
        with self._lock:
            return self._state

    def get_client(self, client_id: str) -> Optional[Client]:
        with self._lock:
            return copy.deepcopy(self._state.clients.get(client_id))

    def get_server(self, server_id: str) -> Optional[CDNServer]:
        with self._lock:
            return copy.deepcopy(self._state.servers.get(server_id))

    def add_client(self, client: Client) -> None:
        with self._lock:
            if client.client_id in self._state.clients:
                raise ValueError(f"Cliente {client.client_id} já existe")
            self._state.clients[client.client_id] = client
        self.checkpoint()

    def update_client(self, client: Client) -> None:
        with self._lock:
            self._state.clients[client.client_id] = client
        self.checkpoint()

    def add_server(self, server: CDNServer) -> None:
        with self._lock:
            if server.server_id in self._state.servers:
                raise ValueError(f"Servidor {server.server_id} já existe")
            if any(existing.port == server.port for existing in self._state.servers.values()):
                raise ValueError(f"A porta {server.port} já está em uso")
            self._state.servers[server.server_id] = server
        self.checkpoint()

    def add_blacklist(self, entry: BlacklistEntry) -> None:
        with self._lock:
            self._state.blacklist[entry.client_id] = copy.deepcopy(entry)
        self.checkpoint()

    def append_leak(self, leak: dict) -> None:
        with self._lock:
            self._state.leaks.append(copy.deepcopy(leak))
            self._state.leaks = self._state.leaks[-500:]
        self.checkpoint()

    def replace_leaks(self, leaks: List[dict]) -> None:
        with self._lock:
            self._state.leaks = leaks
        self.checkpoint()

    def update_leak(self, leak_id: str, values: Dict[str, Any]) -> bool:
        with self._lock:
            for leak in self._state.leaks:
                if leak.get("leak_id") == leak_id:
                    leak.update(copy.deepcopy(values))
                    updated = True
                    break
            else:
                updated = False
        if updated:
            self.checkpoint()
        return updated

    def blacklist_values(self) -> List[BlacklistEntry]:
        with self._lock:
            return copy.deepcopy(list(self._state.blacklist.values()))

    def update_config(self, values: Dict[str, Any]) -> None:
        with self._lock:
            self._state.config.update(values)
            self._state.updated_at = time.time()
        self.checkpoint()

    def set_paused(self, paused: bool) -> None:
        with self._lock:
            self._state.paused = paused
            self._state.lifecycle = "paused" if paused else "running"
            self._state.updated_at = time.time()
        self.checkpoint()

    def append_event(self, event: Dict[str, Any]) -> None:
        with self._lock:
            enriched = copy.deepcopy(event)
            enriched.setdefault("at", time.time())
            enriched.setdefault("timestamp", enriched["at"])
            enriched.setdefault("simulation_id", self._state.simulation_id)
            enriched.setdefault("trace_id", enriched.get("request_id") or f"trace-{uuid.uuid4().hex[:16]}")
            enriched.setdefault("event_id", f"evt-{uuid.uuid4().hex[:12]}")
            self._state.events.append(enriched)
            self._state.events_total += 1
            self._state.events = self._state.events[-500:]
        self.checkpoint()

    def append_traffic(self, traffic: Dict[str, Any]) -> None:
        with self._lock:
            self._state.traffic.append(copy.deepcopy(traffic))
            self._state.traffic = self._state.traffic[-500:]
        self.checkpoint()

    def append_metric(self, metric: Dict[str, Any]) -> None:
        with self._lock:
            self._state.metrics_history.append(copy.deepcopy(metric))
            self._state.metrics_history = self._state.metrics_history[-500:]
        self.checkpoint()

    def reset_metrics(self) -> None:
        with self._lock:
            self._state.events = [event for event in self._state.events if event.get("type") == "simulation_initialized"][-1:]
            self._state.traffic.clear()
            self._state.scan_history.clear()
            self._state.metrics_history.clear()
        self.checkpoint()


class NodeRepository:
    """Local repository. Each CDN process has its own instance and memory."""

    def __init__(self) -> None:
        self._blacklist: Dict[str, dict] = {}
        self._temporary_blacklist: Dict[str, dict] = {}
        self._load = 0
        self._messages: List[dict] = []
        self._seen_messages: Dict[str, float] = {}
        self._pending_messages: Dict[str, dict] = {}
        self._requests_total = 0
        self._errors_total = 0
        self._consecutive_errors = 0
        self._in_flight = 0
        self._last_request_at: float | None = None
        self._queue_depth = 0
        self._queue_rejected = 0
        self._queue_wait_sum_ms = 0.0
        self._queue_wait_samples = 0
        self._recent_request_times: List[float] = []
        self._lock = RLock()

    def reset_metrics(self) -> None:
        with self._lock:
            self._requests_total = self._errors_total = self._consecutive_errors = 0
            self._queue_rejected = self._queue_wait_samples = 0
            self._queue_wait_sum_ms = 0.0
            self._recent_request_times.clear()
            self._last_request_at = None

    def is_blacklisted(self, client_id: str) -> bool:
        with self._lock:
            return client_id in self._blacklist

    def add_blacklist(self, entry: dict) -> bool:
        with self._lock:
            was_new = entry["client_id"] not in self._blacklist
            self._blacklist[entry["client_id"]] = copy.deepcopy(entry)
            return was_new

    def blacklist(self) -> List[dict]:
        with self._lock:
            return copy.deepcopy(list(self._blacklist.values()))

    def replace_blacklist(self, entries: List[dict]) -> None:
        """Replace the node-local permanent blacklist during reconciliation.

        A scenario reset is a new experiment, not a continuation of the
        previous run.  Keeping entries that only existed in a stopped run
        would make the node reject otherwise valid clients even though the
        controller state had already been cleared.
        """
        with self._lock:
            self._blacklist = {
                str(entry["client_id"]): copy.deepcopy(entry)
                for entry in entries
                if isinstance(entry, dict) and entry.get("client_id")
            }

    def add_temporary_blacklist(self, entry: dict) -> bool:
        with self._lock:
            self._purge_temporary_locked()
            client_id = str(entry["client_id"])
            was_new = client_id not in self._temporary_blacklist
            self._temporary_blacklist[client_id] = copy.deepcopy(entry)
            return was_new

    def remove_temporary_blacklist(self, client_id: str, quarantine_id: str | None = None) -> bool:
        with self._lock:
            entry = self._temporary_blacklist.get(client_id)
            if not entry or (quarantine_id and entry.get("quarantine_id") != quarantine_id):
                return False
            self._temporary_blacklist.pop(client_id, None)
            return True

    def is_temporarily_blacklisted(self, client_id: str) -> bool:
        with self._lock:
            self._purge_temporary_locked()
            return client_id in self._temporary_blacklist

    def temporary_blacklist_size(self) -> int:
        with self._lock:
            self._purge_temporary_locked()
            return len(self._temporary_blacklist)

    def _purge_temporary_locked(self) -> None:
        now = time.time()
        self._temporary_blacklist = {
            client_id: entry
            for client_id, entry in self._temporary_blacklist.items()
            if float(entry.get("expires_at", 0)) > now
        }

    def replace_temporary_blacklist(self, entries: List[dict]) -> None:
        """Authoritatively synchronize leased quarantine state on a node."""
        now = time.time()
        with self._lock:
            self._temporary_blacklist = {
                str(entry["client_id"]): copy.deepcopy(entry)
                for entry in entries
                if isinstance(entry, dict)
                and entry.get("client_id")
                and float(entry.get("expires_at", 0)) > now
            }

    def mark_message_seen(self, message_id: str, ttl_seconds: float = 300.0) -> bool:
        now = time.time()
        with self._lock:
            self._seen_messages = {key: value for key, value in self._seen_messages.items() if value > now}
            if message_id in self._seen_messages:
                return False
            self._seen_messages[message_id] = now + ttl_seconds
            return True

    def queue_message(self, key: str, payload: dict) -> None:
        with self._lock:
            self._pending_messages[key] = copy.deepcopy(payload)

    def pending_messages(self) -> list[dict]:
        with self._lock:
            return copy.deepcopy(list(self._pending_messages.values()))

    def remove_pending(self, key: str) -> None:
        with self._lock:
            self._pending_messages.pop(key, None)

    def begin_request(self, max_concurrent: int = 16, max_queue_depth: int = 32, queue_wait_ms: float = 0.0) -> dict:
        with self._lock:
            self._requests_total += 1
            self._last_request_at = time.time()
            now = self._last_request_at
            self._recent_request_times.append(now)
            self._recent_request_times = [value for value in self._recent_request_times if now - value <= 60]
            if self._in_flight >= max(1, max_concurrent):
                if self._queue_depth >= max(0, max_queue_depth):
                    self._queue_rejected += 1
                    self._errors_total += 1
                    self._consecutive_errors += 1
                    return {"accepted": False, "queue_wait_ms": 0.0, "queued": False}
                self._queue_depth += 1
                self._queue_wait_sum_ms += queue_wait_ms
                self._queue_wait_samples += 1
                queued = True
            else:
                queued = False
            self._in_flight += 1
            return {"accepted": True, "queue_wait_ms": queue_wait_ms, "queued": queued}

    def finish_request(self, failed: bool = False, queued: bool = False) -> None:
        with self._lock:
            self._in_flight = max(0, self._in_flight - 1)
            if queued and self._queue_depth:
                self._queue_depth = max(0, self._queue_depth - 1)
            if failed:
                self._errors_total += 1
                self._consecutive_errors += 1
            else:
                self._consecutive_errors = 0

    def request_metrics(self) -> dict:
        with self._lock:
            now = time.time()
            self._recent_request_times = [value for value in self._recent_request_times if now - value <= 60]
            return {
                "requests_total": self._requests_total,
                "errors_total": self._errors_total,
                "requests_in_flight": self._in_flight,
                "last_request_at": self._last_request_at,
                "consecutive_errors": self._consecutive_errors,
                "queue_depth": self._queue_depth,
                "queue_rejected": self._queue_rejected,
                "queue_wait_ms": round(self._queue_wait_sum_ms / self._queue_wait_samples, 3) if self._queue_wait_samples else 0.0,
                "observed_rps": round(len(self._recent_request_times) / 60.0, 3),
            }

    def clear_consecutive_errors(self) -> None:
        with self._lock:
            self._consecutive_errors = 0

    def increment_load(self) -> None:
        with self._lock:
            self._load += 1

    def decrement_load(self) -> None:
        with self._lock:
            self._load = max(0, self._load - 1)

    def load(self) -> int:
        with self._lock:
            return self._load

    def record_message(self, message: dict) -> None:
        with self._lock:
            self._messages.append(message)
            self._messages = self._messages[-200:]

    def message_count(self) -> int:
        with self._lock:
            return len(self._messages)


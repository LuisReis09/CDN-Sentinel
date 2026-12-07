"""Teste de carga do caminho de entrega (data plane) do CDN-Sentinel.

Sobe o control plane em um processo próprio, com Supabase desativado e ledger,
cache de mídia e registro em um diretório temporário. Inicializa uma simulação
com nós HTTP reais e sem clientes maliciosos, e dispara requisições
concorrentes a ``GET /api/clients/<id>/stream`` em níveis crescentes de
concorrência. Cada requisição percorre o caminho real: roteamento no control
plane, chamada HTTP autenticada ao nó, emissão do claim CDNWM4, marca QIM3 no
MP4 e registro no ledger.

Para cada nível são medidos vazão, latência (p50/p95/p99), códigos de resposta,
distribuição entre nós e quantas entregas precisaram de failover após um nó
recusar por fila cheia (load shedding, HTTP 429 no nó).

Uso:
    python tools/load_test.py
    python tools/load_test.py --servers 4 --levels 1,2,4,8,16,32 --duration 20
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import random
import shutil
import socket
import statistics
import subprocess
import sys
import tempfile
import threading
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def percentile(values: list[float], pct: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, round(pct / 100 * (len(ordered) - 1))))
    return round(ordered[index], 1)


def wait_for(url: str, timeout: float) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            if requests.get(url, timeout=2).ok:
                return
        except requests.RequestException:
            pass
        time.sleep(0.5)
    raise RuntimeError(f"servidor não respondeu em {timeout:.0f} s: {url}")


def run_level(base: str, client_ids: list[str], concurrency: int, duration: float) -> dict:
    samples: list[dict] = []
    lock = threading.Lock()
    stop_at = time.monotonic() + duration

    def worker(seed: int) -> None:
        rng = random.Random(seed)
        session = requests.Session()
        while time.monotonic() < stop_at:
            client_id = rng.choice(client_ids)
            started = time.monotonic()
            record: dict = {}
            try:
                response = session.get(f"{base}/api/clients/{client_id}/stream", params={"chunk": 0}, timeout=120)
                record["status"] = response.status_code
                if response.ok:
                    body = response.json()
                    record["server_id"] = body.get("server_id")
                    record["queue_wait_ms"] = float(body.get("queue_wait_ms") or 0.0)
                    record["failover"] = "failover" in str(body.get("routing_reason", ""))
                    record["shed_by"] = sum(
                        1 for c in body.get("routing_candidates") or []
                        if "fila cheia" in str(c.get("reason", ""))
                    )
            except requests.RequestException as exc:
                record["status"] = exc.__class__.__name__
            record["latency_ms"] = (time.monotonic() - started) * 1000
            with lock:
                samples.append(record)

    wall_started = time.monotonic()
    threads = [threading.Thread(target=worker, args=(concurrency * 1000 + i,), daemon=True) for i in range(concurrency)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    wall = time.monotonic() - wall_started

    ok = [s for s in samples if s.get("status") == 200]
    latencies = [s["latency_ms"] for s in ok]
    statuses = Counter(str(s["status"]) for s in samples)
    return {
        "concurrency": concurrency,
        "duration_s": round(wall, 2),
        "requests": len(samples),
        "successes": len(ok),
        "success_rate_pct": round(100 * len(ok) / len(samples), 2) if samples else None,
        "throughput_rps": round(len(ok) / wall, 2) if wall else None,
        "latency_ms": {
            "min": round(min(latencies), 1) if latencies else None,
            "p50": percentile(latencies, 50),
            "p95": percentile(latencies, 95),
            "p99": percentile(latencies, 99),
            "max": round(max(latencies), 1) if latencies else None,
            "mean": round(statistics.fmean(latencies), 1) if latencies else None,
        },
        "status_codes": dict(sorted(statuses.items())),
        "deliveries_per_node": dict(sorted(Counter(s.get("server_id") for s in ok).items())),
        "deliveries_after_failover": sum(1 for s in ok if s.get("failover")),
        "node_rejections_429_absorbed": sum(s.get("shed_by", 0) for s in ok),
        "mean_node_queue_wait_ms": round(statistics.fmean([s["queue_wait_ms"] for s in ok]), 1) if ok else None,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--servers", type=int, default=4)
    parser.add_argument("--clients", type=int, default=40)
    parser.add_argument("--tier", default="basic", choices=["basic", "standard", "pro", "enterprise"])
    parser.add_argument("--levels", default="1,2,4,8,16,32")
    parser.add_argument("--duration", type=float, default=20.0, help="segundos por nível")
    parser.add_argument("--warmup", type=int, default=4, help="requisições sequenciais antes da medição")
    parser.add_argument("--seed", type=int, default=2026)
    parser.add_argument("--output", type=Path, help="arquivo JSON de saída")
    args = parser.parse_args()
    levels = [int(value) for value in args.levels.split(",") if value.strip()]

    workdir = Path(tempfile.mkdtemp(prefix="cdn-load-"))
    api_port = free_port()
    node_port = 5701
    env = dict(os.environ)
    env.update({
        # Chave presente e vazia: load_project_env() não a substitui pelo .env,
        # então o teste nunca grava no Supabase real.
        "SUPABASE_URL": "",
        "SUPABASE_SECRET_KEY": "",
        "CDN_AUTH_MODE": "local",
        "PORT": str(api_port),
        "CDN_WATERMARK_REGISTRY_PATH": str(workdir / "registry.sqlite3"),
        "CDN_WATERMARK_CACHE_ROOT": str(workdir / "watermarked"),
        "PYTHONUNBUFFERED": "1",
    })
    base = f"http://127.0.0.1:{api_port}"
    log_path = workdir / "server.log"
    log = log_path.open("w", encoding="utf-8")
    server = subprocess.Popen([sys.executable, "app.py"], cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT)
    results: dict = {}
    try:
        wait_for(f"{base}/api/control/simulation/status", 60)
        init = requests.post(f"{base}/api/control/simulation/init", json={
            "num_servers": args.servers,
            "num_clients": args.clients,
            "malicious_probability": 0.0,
            "demand_rps_per_client": 0.0,
            "tick_interval_seconds": 4,
            "node_tier": args.tier,
            "base_node_port": node_port,
            "seed": args.seed,
        }, timeout=300)
        init.raise_for_status()
        status = requests.get(f"{base}/api/control/simulation/status", timeout=10).json()
        servers = requests.get(f"{base}/api/topology/servers", timeout=10).json().get("servers", [])
        clients = requests.get(f"{base}/api/clients", timeout=10).json().get("clients", [])
        client_ids = [c["client_id"] for c in clients if not c.get("malicious")]
        http_nodes = [s for s in servers if s.get("process_mode") != "virtual"]
        print(f"simulação: {len(http_nodes)} nós HTTP, {len(client_ids)} clientes honestos, "
              f"storage durável={status.get('storage', {}).get('durable')}")
        if status.get("storage", {}).get("durable"):
            raise RuntimeError("storage durável ativo; o teste não deve gravar no Supabase")

        for _ in range(args.warmup):
            requests.get(f"{base}/api/clients/{client_ids[0]}/stream", params={"chunk": 0}, timeout=120)

        measured = []
        for level in levels:
            result = run_level(base, client_ids, level, args.duration)
            measured.append(result)
            lat = result["latency_ms"]
            print(f"c={level:>3}  req={result['requests']:>5}  ok={result['success_rate_pct']}%  "
                  f"vazão={result['throughput_rps']} req/s  p50={lat['p50']}  p95={lat['p95']}  p99={lat['p99']} ms  "
                  f"códigos={result['status_codes']}  failover={result['deliveries_after_failover']}")

        results = {
            "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "endpoint": "GET /api/clients/<id>/stream?chunk=0",
            "parameters": {
                "servers": args.servers, "http_nodes": len(http_nodes), "clients": args.clients,
                "honest_clients": len(client_ids), "node_tier": args.tier, "levels": levels,
                "duration_per_level_s": args.duration, "warmup_requests": args.warmup, "seed": args.seed,
            },
            "environment": {
                "os": platform.platform(), "python": platform.python_version(),
                "cpu_count": os.cpu_count(), "same_host": True,
                "storage": status.get("storage"),
            },
            "levels": measured,
        }
        output = args.output or ROOT / "docs" / "benchmarks" / f"load_test_{datetime.now().strftime('%Y%m%d')}.json"
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(results, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"resultado: {output}")
    finally:
        try:
            requests.post(f"{base}/api/control/simulation/end", timeout=60)
        except requests.RequestException:
            pass
        server.terminate()
        try:
            server.wait(timeout=20)
        except subprocess.TimeoutExpired:
            server.kill()
        log.close()
        shutil.rmtree(workdir, ignore_errors=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

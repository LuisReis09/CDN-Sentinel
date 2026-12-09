import { Activity, Ban, Globe2, HeartPulse, Network, Power, Server, Users } from "lucide-react";
import { useState } from "react";
import { useClientDetail } from "../hooks/useClientDetail";
import { api } from "../api";
import { ActivityFeed } from "../components/ActivityFeed";
import { ControlPanel } from "../components/ControlPanel";
import {
  MapBrushToolbar,
  type MapEditMode,
} from "../components/MapBrushToolbar";
import { MapPlacementDialog } from "../components/MapPlacementDialog";
import { MapView } from "../components/MapView";
import { MetricCard } from "../components/MetricCard";
import { ScalabilityPanel } from "../components/ScalabilityPanel";
import type { Overview, ServerNode } from "../types";

interface DashboardPageProps {
  overview: Overview;
  connected: boolean;
  onRefresh: () => Promise<void>;
  onAction: () => Promise<void>;
  onError: (message: string) => void;
}

export function DashboardPage({
  overview,
  connected,
  onRefresh,
  onAction,
  onError,
}: DashboardPageProps) {
  const { status } = overview;
  const [activeNode, setActiveNode] = useState<string | null>(null);
  const [activeClient, setActiveClient] = useState<string | null>(null);
  const [editMode, setEditMode] = useState<MapEditMode>(null);
  const [placement, setPlacement] = useState<{
    mode: Exclude<MapEditMode, null>;
    latitude: number;
    longitude: number;
  } | null>(null);
  const [placementBusy, setPlacementBusy] = useState(false);
  const [powerBusy, setPowerBusy] = useState<string | null>(null);
  const observedLatencies = overview.recent_traffic
    .map((item) => item.end_to_end_ms)
    .filter((value): value is number => typeof value === "number");
  const avgLatency = observedLatencies.length ? status.scalability.average_latency_ms : null;
  const latencyTone =
    avgLatency === null
      ? "warning"
      : status.scalability.slo_compliant
        ? "green"
        : "red";
  const temporarilyBlocked = new Set(
    (overview.temporary_blacklist ?? []).map((entry) => entry.client_id),
  );
  const clients = overview.clients.map((client) =>
    client.blacklist_permanent ||
    overview.blacklist.some((entry) => entry.client_id === client.client_id)
      ? { ...client, active: false, blacklist_permanent: true, forensic_quarantined: false }
      : {
          ...client,
          forensic_quarantined:
            Boolean(client.forensic_quarantined) || temporarilyBlocked.has(client.client_id),
        },
  );
  const visibleServers = activeNode
    ? overview.servers.filter((server) => server.server_id === activeNode)
    : overview.servers;
  const clientDetail = useClientDetail(activeClient, overview.status.updated_at);
  const selectedClient = activeClient
    ? (() => { const client = clients.find(item => item.client_id === activeClient); return client && { ...client, watch_history: clientDetail?.watch_history ?? [], feedback_history: clientDetail?.feedback_history ?? [] }; })()
    : undefined;
  const selectedClientHistory = selectedClient?.watch_history ?? [];
  const selectedClientWatch = selectedClientHistory[selectedClientHistory.length - 1];
  const selectedClientTraffic = selectedClient
    ? [...overview.recent_traffic].reverse().find((entry) => entry.client_id === selectedClient.client_id)
    : undefined;
  const selectedClientServerId = selectedClientWatch?.server_id ?? selectedClientTraffic?.server_id ?? null;
  const selectedClientServer = selectedClientServerId
    ? overview.servers.find((server) => server.server_id === selectedClientServerId)
    : undefined;
  const healthOf = (server: ServerNode) => server.health_status ?? server.status;
  const available = overview.servers.filter(
    (server) => ["healthy", "degraded", "overloaded"].includes(healthOf(server)),
  ).length;
  const healthy = overview.servers.filter(
    (server) => healthOf(server) === "healthy",
  ).length;
  const degraded = overview.servers.filter(
    (server) => healthOf(server) === "degraded",
  ).length;
  const overloaded = overview.servers.filter(
    (server) => healthOf(server) === "overloaded",
  ).length;
  const healthScore = status.scalability.health_score_pct ?? 0;
  const healthTone = healthScore >= 85 ? "green" : healthScore >= 60 ? "warning" : "red";

  async function createPlacement(payload: Record<string, unknown>) {
    if (!placement) return;
    setPlacementBusy(true);
    try {
      if (placement.mode === "client") await api.createClient(payload);
      else await api.createServer(payload);
      await onRefresh();
      setPlacement(null);
      setEditMode(null);
    } catch (cause) {
      onError(
        cause instanceof Error
          ? cause.message
          : "Falha ao criar elemento no mapa",
      );
    } finally {
      setPlacementBusy(false);
    }
  }

  return (
    <main className="page-content">
      <header className="page-header">
        <div>
          <p className="eyebrow">GLOBAL DELIVERY FABRIC / LIVE TELEMETRY</p>
          <h1>Central de operações</h1>
          <p className="page-lead">
            Observe o cliente, a CDN, o watermark, o monitor e a governança com
            processos e mensagens visíveis.
          </p>
        </div>
        <div className="header-signal">
          <span
            className={`status-dot ${connected ? "status-live" : "status-offline"}`}
          />
          {connected
            ? status.lifecycle === "ended"
              ? "simulação encerrada"
              : "control plane online"
            : "backend desconectado"}
        </div>
      </header>
      <section className="metric-grid">
        <MetricCard
          label="NÓS CDN"
          value={status.servers_total}
          caption={`${healthy} saudáveis · ${degraded} degradados · ${overloaded} sobrecarregados · ${available} disponíveis`}
          icon={Server}
          tone="green"
        />
        <MetricCard
          label="CLIENTES"
          value={status.clients_total}
          caption={`${status.malicious_clients} em risco · ${status.configuration.simulation_mode === "gamification" ? "população dinâmica" : "população fixa"}`}
          icon={Users}
          tone="cyan"
        />
        <MetricCard
          label="LATÊNCIA MÉDIA"
          value={avgLatency === null ? "—" : `${avgLatency} ms`}
          caption={
            avgLatency === null
              ? "sem amostras na janela"
              : `p95 ${status.scalability.p95_latency_ms} ms · limiar ${status.scalability.slo_p95_ms ?? 250} ms`
          }
          icon={Activity}
          tone={latencyTone}
        />
        <MetricCard
          label="SAÚDE DA CDN"
          value={`${healthScore.toFixed(0)}%`}
          caption={status.scalability.message}
          icon={HeartPulse}
          tone={healthTone}
        />
        <MetricCard
          label="BLACKLIST"
          value={status.blacklisted_total}
          caption={
            status.forensic_pending_total
              ? `${status.forensic_pending_total} em análise forense`
              : "registro de bloqueios, incluindo clientes removidos"
          }
          icon={Ban}
          tone="red"
        />
      </section>
      <section className="topology-layout">
        <div className="panel map-panel">
          <div className="panel-heading panel-heading-map">
            <div>
              <p className="eyebrow">LIVE TOPOLOGY</p>
              <h2>Mapa da rede mundial</h2>
            </div>
            <div className="map-heading-actions">
              <div className="panel-stat">
                <Globe2 size={15} /> {overview.recent_traffic.length} rotas
                recentes
              </div>
              <div className="panel-stat">
                {overview.clients.length < status.clients_total
                  ? `amostra ${overview.clients.length}/${status.clients_total} clientes`
                  : `${overview.clients.length} clientes visíveis`}
              </div>
              {status.initialized && status.lifecycle !== "ended" && <MapBrushToolbar mode={editMode} onChange={setEditMode} />}
            </div>
          </div>
          <MapView
            clients={clients}
            servers={overview.servers}
            traffic={overview.recent_traffic}
            events={overview.recent_events}
            editMode={editMode}
            tickIntervalSeconds={status.tick_interval_seconds}
            onMapPick={(latitude, longitude) =>
              editMode && setPlacement({ mode: editMode, latitude, longitude })
            }
            onNodeSelect={(kind, id) => {
              if (kind === "server") {
                setActiveNode(id);
                setActiveClient(null);
              } else {
                setActiveClient(id);
                setActiveNode(null);
              }
            }}
          />
          {selectedClient && (
            <div className="selected-client-route">
              <div>
                <small>CLIENTE SELECIONADO</small>
                <strong>{selectedClient.client_id} · {selectedClient.city}</strong>
              </div>
              <span>servido por</span>
              <b>{selectedClientServerId ?? "sem entrega recente"}</b>
              {selectedClientServer && <small>{selectedClientServer.city} · destino da entrega mais recente</small>}
            </div>
          )}
          <p className="map-performance-note">
            <Network size={13} /> Visualização otimizada: o backbone usa uma árvore geradora mínima; linhas de failover e comunicações ativas aparecem por cima. O protocolo real continua enviando HTTP diretamente ao servidor de destino.
          </p>
        </div>
        <ControlPanel
          status={status}
          monitor={overview.monitor}
          onRefresh={onRefresh}
          onAction={onAction}
          onError={onError}
        />
      </section>
      <NodeHealthPanel
        servers={visibleServers}
        selected={activeNode}
        onSelect={setActiveNode}
        disabled={!status.initialized || status.lifecycle === "ended"}
        powerBusy={powerBusy}
        onTogglePower={async (server) => {
          setPowerBusy(server.server_id);
          try {
            await api.injectFault(server.server_id, { offline: !Boolean(server.fault?.offline) });
            await onRefresh();
          } catch (cause) {
            onError(cause instanceof Error ? cause.message : "Falha ao alterar o nó CDN.");
          } finally {
            setPowerBusy(null);
          }
        }}
      />
      <p className="panel">Tráfego virtual é simulado em lotes; as entregas HTTP e capturas forenses são contabilizadas separadamente. O controlador central coordena decisões e métricas: sua indisponibilidade interrompe o painel. Neste simulador, o rótulo origin descreve a topologia e usa o mesmo mecanismo de entrega dos nós edge.</p>
      <ScalabilityPanel status={status} />
      {placement && (
        <MapPlacementDialog
          mode={placement.mode}
          latitude={placement.latitude}
          longitude={placement.longitude}
          busy={placementBusy}
          onClose={() => setPlacement(null)}
          onSubmit={createPlacement}
        />
      )}
      <section className="panel"><h2>Eventos de segurança e operação</h2><ActivityFeed events={overview.recent_events.filter(event => !["simulation_tick", "client_request_batch"].includes(event.type))} /></section>
    </main>
  );
}


function EmptyState({ text }: { text: string }) {
  return (
    <div className="empty-state">
      <Network size={24} />
      <span>{text}</span>
    </div>
  );
}

function NodeHealthPanel({
  servers,
  selected,
  onSelect,
  disabled,
  powerBusy,
  onTogglePower,
}: {
  servers: ServerNode[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  disabled: boolean;
  powerBusy: string | null;
  onTogglePower: (server: ServerNode) => void;
}) {
  return (
    <section className="panel node-health-panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">NODE HEALTH / PROCESSES</p>
          <h2>Processos observados</h2>
        </div>
        <Network size={18} className="accent" />
      </div>
      <div className="node-health-list">
        {servers.map((server) => (
          <div
            className={`node-health-row ${selected === server.server_id ? "node-health-row-active" : ""}`}
            key={server.server_id}
          >
            <span className={`status-dot ${serverTone(server)}`} />
            <span className="node-health-main">
              <strong><button type="button" className="node-health-select" onClick={() => onSelect(selected === server.server_id ? null : server.server_id)}>{server.server_id} · {server.city}</button></strong>
              <small>
                {server.role ?? "edge"} · {server.process_mode ?? "http"} · PID {server.process_id ?? "—"} · porta {server.port} · uptime{" "}
                {Math.round(server.uptime_seconds ?? 0)}s · {server.health_status ?? server.status} · {server.peer_ids?.length ?? 0} peers · cache {Math.round((server.cache_hit_rate ?? 0) * 100)}%
              </small>
            </span>
            <span className="node-health-stat">
              <b>{server.requests_total ?? 0}</b>
              <small>requests total</small>
              <small>sim. {server.simulated_requests_total ?? 0} · HTTP {server.http_requests_total ?? 0}</small><small>Falha ativa: {server.fault?.offline ? "nó desligado" : server.fault?.extra_latency_ms || server.fault?.drop_rate ? `${server.fault.extra_latency_ms ?? 0} ms adicionais · ${Math.round((server.fault.drop_rate ?? 0) * 100)}% de perda` : "nenhuma"}</small>
            </span>
            <span className="node-health-stat">
              <b>{server.errors_total ?? 0}</b>
              <small>erros</small>
            </span>
            <span className="node-health-stat">
              <b>{Math.round((server.utilization ?? 0) * 100)}%</b>
              <small>pressão</small>
            </span>
            <span className="node-health-stat">
              <b>{Math.round(server.latency_p95_ms ?? 0)} ms</b>
              <small>P95</small>
            </span>
            <span className="node-health-stat">
              <b>{server.blacklist_size} · {server.blacklist_synced == null ? "sem confirmação" : server.blacklist_synced ? "sincronizado" : "divergente"}</b>
              <small>blacklist local</small>
              {/* <small>{server.cache_hits ?? 0} hits · {server.cache_misses ?? 0} misses</small> */}
            </span>
            <button type="button" className={`node-power-button ${server.fault?.offline ? "is-off" : ""}`} title={JSON.stringify(server.fault ?? {}) + " · " + (server.fault?.offline ? "Reativar nó CDN" : "Desativar nó CDN")} aria-label={server.fault?.offline ? `Reativar ${server.server_id}` : `Desativar ${server.server_id}`} disabled={disabled || powerBusy === server.server_id} onClick={() => onTogglePower(server)}><Power size={15} /><span>{server.fault?.offline ? "Ligar" : "Desligar"}</span></button>
          </div>
        ))}
        {servers.length === 0 && (
          <EmptyState text="Inicialize uma topologia para observar os processos." />
        )}
      </div>
    </section>
  );
}

function serverTone(server: ServerNode) {
  const health = server.health_status ?? server.status;
  if (health === "healthy") return "status-live";
  if (health === "degraded") return "status-degraded";
  if (health === "overloaded") return "status-offline";
  if (health === "starting") return "status-starting";
  if (health === "stopped") return "status-stopped";
  return "status-offline";
}

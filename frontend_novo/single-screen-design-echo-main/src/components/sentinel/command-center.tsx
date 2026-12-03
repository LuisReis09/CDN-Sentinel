import { useState } from "react";
import {
  Activity,
  ArrowRight,
  BarChart3,
  CheckCheck,
  Clock3,
  Database,
  Fingerprint,
  Globe2,
  HardDrive,
  Layers3,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Search,
  Server,
  Settings2,
  ShieldCheck,
  Square,
  Users,
  Workflow,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { mutate } from "@/lib/sentinel/api";
import { useResource } from "@/lib/sentinel/hooks";
import { blacklistConfirmed, format, list, obj, text, time, type Data } from "@/lib/sentinel/data";
import { ControlForm } from "./controls";
import { Details, Drawer, Empty, ErrorNotice, Fields, Footer, Panel, Pill } from "./shared";
import { MetricChart } from "./charts";
import { Topology } from "./topology";
import { Management } from "./management";
import { OperationsControl } from "./operations-control";
export function EventTimeline({ events }: { events: Data[] }) {
  return events.length ? (
    <div className="py-2">
      {events.map((event, i) => (
        <div className="timeline-row" key={i}>
          <span className="text-muted-foreground font-mono text-[10px]">
            {time(event["at"] ?? event["timestamp"])}
          </span>
          <div className="timeline-marker" />
          <div>
            <div className="flex flex-wrap justify-between gap-2">
              <span>{text(event["type"] ?? event["event"], "Evento sem tipo informado")}</span>
              <Pill tone={event["type"] === "blacklist_propagated" ? "danger" : "primary"}>
                {text(event["status"], "Registrado")}
              </Pill>
            </div>
            <p className="text-muted-foreground mt-1 text-[10px]">
              {text(event["message"] ?? event["description"], "")}
            </p>
            {event["propagated_to"] !== undefined && (
              <p className="text-signal mt-2 text-[10px]">
                Propagado para:{" "}
                {Array.isArray(event["propagated_to"])
                  ? event["propagated_to"].map((v) => text(v)).join(" → ")
                  : text(event["propagated_to"])}
              </p>
            )}
            {Boolean(event["from_server"] || event["to_server"]) && (
              <p className="text-[10px] text-signal mt-2">
                {text(event["from_server"])} → {text(event["to_server"])}
              </p>
            )}
            <Details data={event} />
          </div>
        </div>
      ))}
    </div>
  ) : (
    <Empty
      title="Nenhum evento forense"
      message="Capturas, análises, retries e propagação aparecerão com seus timestamps reais."
      icon={<ShieldCheck size={25} />}
    />
  );
}
const stages = [
  { name: "Cliente", icon: Users, events: ["client_request"] },
  { name: "CDN", icon: Server, events: ["routing", "failover"] },
  { name: "Entrega", icon: Play, events: ["delivery", "request_success"] },
  { name: "Watermark", icon: Fingerprint, events: ["watermark_issued"] },
  { name: "Monitor", icon: Radio, events: ["piracy_attempt"] },
  { name: "Investigação", icon: Search, events: ["forensic_capture", "forensic_analysis"] },
  { name: "Blacklist gossip", icon: ShieldCheck, events: ["blacklist_propagated"] },
];
export function CommandCenter() {
  // The backend returns this deterministic, real client sample with priority
  // forensic cases included. The total population stays in status.clients_total.
  const overview = useResource("/observability/overview?client_limit=600", true);
  const statusRequest = useResource("/control/simulation/status");
  const status = { ...statusRequest.data, ...obj(overview.data["status"]) };
  const servers = list(overview.data["servers"]);
  const clients = list(overview.data["clients"]);
  const traffic = list(overview.data["recent_traffic"]);
  const events = list(overview.data["recent_events"]);
  const metrics = list(overview.data["metrics_history"]);
  const scalability = obj(status["scalability"]);
  const latest = metrics.at(-1) ?? {};
  const storage = obj(status["storage"]);
  const lifecycle = text(status["lifecycle"], "unavailable");
  const [mode, setMode] = useState<"operations" | "management">("operations");
  const [drawer, setDrawer] = useState<"init" | "config" | "create" | "node" | null>(null);
  const [create, setCreate] = useState<"client" | "server">("server");
  const [node, setNode] = useState<Data>({});
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const refresh = () => {
    void overview.reload();
    void statusRequest.reload();
  };
  const action = async (path: string) => {
    setBusy(true);
    setError(null);
    try {
      await mutate(path);
      setConfirm(null);
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e : new Error("A operação falhou."));
    } finally {
      setBusy(false);
    }
  };
  const labels: Record<string, string> = {
    idle: "Não iniciada",
    starting: "Iniciando",
    running: "Em execução",
    paused: "Pausada",
    ended: "Simulação encerrada",
    unavailable: "Sem conexão",
  };
  const canInit = lifecycle === "idle" || lifecycle === "ended" || lifecycle === "unavailable";
  const provenance = obj(scalability["metrics_provenance"]);
  return (
    <div className="page">
      <div className="flex flex-wrap justify-between gap-5 items-start">
        <div>
          <div className="eyebrow mb-3 flex gap-2 items-center">
            <span className="text-primary">●</span> DISTRIBUTED FORENSIC DELIVERY
          </div>
          <h1 className="page-title">
            Command Center<span className="text-primary">.</span>
          </h1>
          <p className="subtitle">
            Visibilidade da rede. Integridade da entrega. Evidência rastreável.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <Pill
            tone={
              lifecycle === "running" ? "success" : lifecycle === "ended" ? "warning" : "neutral"
            }
          >
            {labels[lifecycle] ?? lifecycle}
          </Pill>
          <Button
            variant="outline"
            size="icon"
            title="Configurar simulação"
            onClick={() => setDrawer("config")}
          >
            <Settings2 />
          </Button>
          {canInit ? (
            <Button onClick={() => setDrawer("init")}>
              <Play />
              Nova simulação
            </Button>
          ) : (
            <>
              <Button
                variant="outline"
                disabled={busy || lifecycle === "starting"}
                onClick={() =>
                  action(`/control/simulation/${lifecycle === "paused" ? "resume" : "pause"}`)
                }
              >
                {lifecycle === "paused" ? <Play /> : <Pause />}
                {lifecycle === "paused" ? "Retomar" : "Pausar"}
              </Button>
              <Button
                variant="outline"
                size="icon"
                title="Encerrar simulação"
                onClick={() => setConfirm("end")}
              >
                <Square />
              </Button>
            </>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 mt-6">
        <div className="segmented">
          <Button
            variant="ghost"
            size="sm"
            className={mode === "operations" ? "selected" : ""}
            onClick={() => setMode("operations")}
          >
            <Activity />
            Operações
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className={mode === "management" ? "selected" : ""}
            onClick={() => setMode("management")}
          >
            <BarChart3 />
            Gestão
          </Button>
        </div>
        <div className="flex flex-wrap gap-3 items-center text-[10px] text-muted-foreground">
          <span
            className="flex gap-1.5 items-center"
            title={text(storage["reason"], "Nenhuma informação de armazenamento recebida")}
          >
            <Database size={12} />
            {storage["durable"] === true
              ? "Persistência durável"
              : storage["durable"] === false
                ? "Armazenamento local / fallback"
                : "Persistência não informada"}
          </span>
          <span className="flex gap-1.5 items-center">
            <Radio size={12} className={overview.live ? "text-success" : ""} />
            {overview.live ? "SSE conectado" : "SSE offline · fallback 15 s"}
          </span>
        </div>
      </div>
      <div className="mt-5">
        <ErrorNotice error={error ?? overview.error} retry={refresh} />
      </div>
      {mode === "management" ? (
        <Management />
      ) : (
        <>
          <div className="metrics-strip">
            {[
              {
                name: "NÓS DA REDE",
                value: format(status["servers_total"]),
                foot: "Processos independentes",
                icon: Server,
              },
              {
                name: "CLIENTES CONECTADOS",
                value: format(status["clients_total"]),
                foot: "Amostra real de clientes",
                icon: Users,
              },
              {
                name: "LATÊNCIA P95",
                value: format(latest["p95_ms"] ?? scalability["p95_ms"], " ms"),
                foot: text(scalability["latency_semantics"], "Origem ainda não informada"),
                icon: Zap,
              },
              {
                name: "SAÚDE DA CDN",
                value: format(scalability["health_score_pct"], "%"),
                foot: text(scalability["message"], "Saúde calculada pelo backend"),
                icon: Globe2,
              },
              {
                name: "BLACKLIST CONFIRMADA",
                value: format(status["blacklisted_total"]),
                foot: "Somente após validação forense",
                icon: ShieldCheck,
              },
            ].map((item) => (
              <div className="metric" key={item.name}>
                <div className="flex items-center justify-between gap-2">
                  <span className="eyebrow">{item.name}</span>
                  <item.icon size={15} className="text-muted-foreground" />
                </div>
                <div className="metric-value">{item.value}</div>
                <div className="metric-foot">{item.foot}</div>
              </div>
            ))}
          </div>
          <Panel
            title="O que está acontecendo agora"
            icon={<Workflow size={16} className="text-primary" />}
            aside={
              <Pill tone={overview.live ? "success" : "neutral"}>
                {overview.live ? "Ao vivo" : "Aguardando eventos"}
              </Pill>
            }
          >
            <div className="pipeline">
              {stages.map((stage, i) => {
                const lit =
                  i === 6
                    ? blacklistConfirmed(status, events)
                    : events.some((e) => stage.events.includes(text(e["type"] ?? e["event"], "")));
                return (
                  <div className="contents" key={stage.name}>
                    <div className={`pipeline-step ${lit ? "lit" : ""}`}>
                      <div className="pipeline-icon">
                        <stage.icon size={16} />
                      </div>
                      <span>{stage.name}</span>
                    </div>
                    {i < 6 && (
                      <ArrowRight size={14} className="shrink-0 text-muted-foreground opacity-40" />
                    )}
                  </div>
                );
              })}
            </div>
          </Panel>
          <div className="grid xl:grid-cols-[minmax(0,1fr)_340px] gap-5 mt-5">
            <Topology
              servers={servers}
              clients={clients}
              traffic={traffic}
              onSelect={(value) => {
                setNode(value);
                setDrawer("node");
              }}
              onCreate={() => setDrawer("create")}
            />
            <div className="space-y-5">
              <OperationsControl status={status} onChanged={refresh} />
              <Panel
                title="Estado dos nós"
                icon={<Server size={15} />}
                aside={
                  <span className="text-[10px] text-muted-foreground">
                    {servers.length} recebidos
                  </span>
                }
              >
                {servers.length ? (
                  servers.map((s, i) => (
                    <Button
                      variant="ghost"
                      key={i}
                      className="node-button h-auto rounded-none"
                      onClick={() => {
                        setNode(s);
                        setDrawer("node");
                      }}
                    >
                      <div className="flex justify-between gap-2">
                        <span className="font-mono text-xs">{text(s["server_id"])}</span>
                        <Pill
                          tone={
                            s["status"] === "healthy" || s["status"] === "online"
                              ? "success"
                              : "neutral"
                          }
                        >
                          {text(s["status"])}
                        </Pill>
                      </div>
                      <div className="flex justify-between text-[10px] text-muted-foreground mt-2">
                        <span>{text(s["city"])}</span>
                        <span>
                          {s["pid"]
                            ? "HTTP · PID " + text(s["pid"])
                            : text(s["process_type"], "Tipo não informado")}
                        </span>
                      </div>
                    </Button>
                  ))
                ) : (
                  <Empty
                    loading={overview.loading}
                    title="Rede ainda não inicializada"
                    message="Os processos, portas e estados dos nós aparecerão aqui."
                    icon={<Layers3 size={26} />}
                  />
                )}
                <div className="border-t border-border px-5 py-4 text-[10px] text-muted-foreground flex gap-2">
                  <HardDrive size={13} /> Capacidade e cache por nó
                </div>
              </Panel>
            </div>
          </div>
          <div className="grid lg:grid-cols-2 gap-5 mt-5">
            <Panel
              title="Latência de entrega"
              icon={<Activity size={15} />}
              aside={<Pill>ms</Pill>}
            >
              <MetricChart
                rows={metrics}
                series={[
                  { key: "p50_ms", name: "p50", color: "primary" },
                  { key: "p95_ms", name: "p95", color: "signal" },
                  { key: "p99_ms", name: "p99", color: "success" },
                ]}
                unit="ms"
                provenance={provenance["latency"] ?? scalability["latency_semantics"]}
              />
            </Panel>
            <Panel
              title="Demanda & capacidade"
              icon={<BarChart3 size={15} />}
              aside={<Pill>req/s</Pill>}
            >
              <MetricChart
                rows={metrics}
                series={[
                  { key: "demand_rps", name: "Demanda · modelo virtual", color: "primary" },
                  { key: "capacity_rps", name: "Capacidade · modelo virtual", color: "success" },
                  { key: "observed_rps", name: "Observado via HTTP", color: "signal" },
                ]}
                unit="req/s"
                provenance={provenance["rps"]}
              />
            </Panel>
          </div>
          <div className="grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-5 mt-5">
            <Panel
              title="Timeline forense"
              icon={<Clock3 size={15} />}
              aside={<Pill tone="primary">Evidências reais</Pill>}
            >
              <EventTimeline events={events} />
            </Panel>
            <Panel
              title="Funil de investigação"
              icon={<Fingerprint size={15} />}
              aside={<Search size={14} className="text-muted-foreground" />}
            >
              <div className="p-5 space-y-4">
                {[
                  "captured",
                  "awaiting_capture",
                  "awaiting_analysis",
                  "retry_pending",
                  "confirmed",
                  "inconclusive",
                ].map((key, i) => (
                  <div className="flex items-center justify-between gap-3" key={key}>
                    <span className="text-xs text-muted-foreground flex items-center gap-3">
                      <span className="font-mono text-[9px] text-primary">0{i + 1}</span>
                      {key}
                    </span>
                    <span className="font-mono text-xs">
                      {format(
                        obj(obj(overview.data["monitor"])["forensic_funnel"])[key] ??
                          obj(overview.data["monitor"])[key],
                      )}
                    </span>
                  </div>
                ))}
                <div className="safe-note">
                  Punição exige captura, extração, associação exata no ledger e validação
                  criptográfica.
                </div>
              </div>
            </Panel>
          </div>
          <details className="mt-5">
            <summary className="text-xs text-muted-foreground cursor-pointer">
              Saúde, perdas, custo e dados da execução
            </summary>
            <div className="grid lg:grid-cols-2 gap-5 mt-4">
              <Panel title="Saúde e utilização">
                <MetricChart
                  rows={metrics}
                  series={[
                    { key: "success_rate_pct", name: "Sucesso", color: "success" },
                    { key: "utilization_pct", name: "Utilização", color: "signal" },
                  ]}
                  unit="%"
                  provenance={provenance["success_rate"]}
                />
              </Panel>
              <Panel title="Custo mensal">
                <MetricChart
                  rows={metrics}
                  series={[{ key: "monthly_cost_usd", name: "Custo", color: "primary" }]}
                  unit="USD/mês"
                  provenance={provenance["cost"]}
                />
              </Panel>
            </div>
            <Fields
              data={{ ...scalability, ...latest }}
              keys={[
                "queue",
                "drop_rate",
                "success_rate_pct",
                "monthly_cost_usd",
                "monthly_margin_usd",
              ]}
            />
            <Details data={overview.data} label="Snapshot completo da observabilidade" />
            <Button variant="outline" className="mt-4" onClick={() => setConfirm("reset")}>
              <RotateCcw />
              Resetar telemetria
            </Button>
          </details>
        </>
      )}
      <Footer />
      <Drawer
        open={drawer !== null}
        close={() => setDrawer(null)}
        title={
          drawer === "init"
            ? "Nova simulação"
            : drawer === "config"
              ? "Configuração da simulação"
              : drawer === "create"
                ? "Expandir topologia"
                : text(node["server_id"] ?? node["client_id"], "Detalhes da rede")
        }
      >
        {(drawer === "init" || drawer === "config") && (
          <ControlForm
            mode={drawer}
            data={obj(status["configuration"] ?? status["config"])}
            onDone={() => {
              setDrawer(null);
              refresh();
            }}
          />
        )}
        {drawer === "create" && (
          <>
            <div className="segmented mb-6">
              <Button
                variant="ghost"
                className={create === "server" ? "selected" : ""}
                onClick={() => setCreate("server")}
              >
                <Server />
                Nó CDN
              </Button>
              <Button
                variant="ghost"
                className={create === "client" ? "selected" : ""}
                onClick={() => setCreate("client")}
              >
                <Users />
                Cliente
              </Button>
            </div>
            <ControlForm
              key={create}
              mode={create}
              onDone={() => {
                setDrawer(null);
                refresh();
              }}
            />
          </>
        )}
        {drawer === "node" && (
          <>
            <Fields
              data={node}
              keys={[
                "server_id",
                "client_id",
                "city",
                "status",
                "process_type",
                "pid",
                "port",
                "capacity",
                "utilization",
                "cache_hit_rate",
                "queue",
                "local_blacklist",
              ]}
            />
            <Details data={node} />
            {Boolean(node["server_id"]) && (
              <div className="mt-8">
                <h3 className="text-base mb-4">Injetar falha</h3>
                <ControlForm
                  mode="fault"
                  data={node}
                  onDone={() => {
                    setDrawer(null);
                    refresh();
                  }}
                />
              </div>
            )}
          </>
        )}
      </Drawer>
      <Drawer
        open={confirm !== null}
        close={() => setConfirm(null)}
        title={confirm === "end" ? "Encerrar simulação?" : "Resetar telemetria?"}
      >
        <p className="text-muted-foreground text-sm mb-6">
          {confirm === "end"
            ? "A execução será encerrada e seu histórico poderá ser consultado. Esta ação não pausa a simulação."
            : "As métricas atuais serão resetadas. Confirme antes de continuar."}
        </p>
        <ErrorNotice error={error} />
        <Button
          variant="destructive"
          disabled={busy}
          onClick={() =>
            action(confirm === "end" ? "/control/simulation/end" : "/control/metrics/reset")
          }
        >
          {busy ? "Enviando…" : "Confirmar"}
        </Button>
      </Drawer>
    </div>
  );
}

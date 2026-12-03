import { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  Clock3,
  History,
  Pause,
  Play,
  Server,
  SkipBack,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useResource } from "@/lib/sentinel/hooks";
import { format, list, obj, text, time, type Data } from "@/lib/sentinel/data";
import { Details, Empty, ErrorNotice, Fields, Footer, Panel, Pill } from "./shared";
import { MetricChart } from "./charts";
function stamp(row: Data) {
  const value = row["at"] ?? row["timestamp"];
  if (typeof value === "number" && Number.isFinite(value)) return value * 1000;
  return typeof value === "string" ? Date.parse(value) : NaN;
}
export function HistoryPage() {
  const resource = useResource("/observability/history");
  const histories = useMemo(() => list(resource.data["histories"]), [resource.data]);
  const [id, setId] = useState("");
  const [cursor, setCursor] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const current = histories.find((h) => h["simulation_id"] === id) ?? histories[0];
  const metrics = useMemo(() => list(current?.["metrics_history"]), [current]);
  const events = useMemo(() => list(current?.["events"]), [current]);
  const times = useMemo(
    () =>
      [...metrics, ...events]
        .map(stamp)
        .filter(Number.isFinite)
        .sort((a, b) => a - b),
    [metrics, events],
  );
  const start = times[0];
  const end = times.at(-1);
  const point = cursor ?? end;
  useEffect(() => {
    if (!playing || start === undefined || end === undefined) return;
    const interval = window.setInterval(
      () =>
        setCursor((previous) => {
          const now = previous ?? start;
          const next = times.find((t) => t > now);
          if (next === undefined) {
            setPlaying(false);
            return end;
          }
          return next;
        }),
      1000,
    );
    return () => window.clearInterval(interval);
  }, [playing, start, end, times]);
  const visibleMetrics =
    point === undefined ? metrics : metrics.filter((row) => stamp(row) <= point);
  const visibleEvents = point === undefined ? events : events.filter((row) => stamp(row) <= point);
  return (
    <div className="page">
      <div className="eyebrow mb-3 text-primary">EXECUTION ARCHIVE</div>
      <div className="flex justify-between flex-wrap gap-4 items-start">
        <div>
          <h1 className="page-title">
            Histórico de execuções<span className="text-primary">.</span>
          </h1>
          <p className="subtitle">
            Da primeira entrega à última evidência. Revisitando a execução real.
          </p>
        </div>
        <Pill>{histories.length} simulações encerradas</Pill>
      </div>
      <div className="mt-7">
        <ErrorNotice error={resource.error} retry={() => void resource.reload()} />
      </div>
      <Panel
        title="Replay da execução"
        icon={<History size={16} className="text-primary" />}
        aside={current ? <Pill tone="warning">Encerrada</Pill> : <Pill>Sem execução</Pill>}
      >
        <div className="p-5">
          <label className="max-w-md">
            Selecionar execução
            <select
              value={text(current?.["simulation_id"], "")}
              onChange={(e) => {
                setId(e.target.value);
                setCursor(null);
                setPlaying(false);
              }}
            >
              <option value="" disabled>
                Nenhuma execução selecionada
              </option>
              {histories.map((h, i) => (
                <option key={i} value={text(h["simulation_id"])}>
                  {text(h["simulation_id"])} · {text(h["ended_at"])}
                </option>
              ))}
            </select>
          </label>
          {current ? (
            <>
              <div className="flex flex-wrap gap-4 mt-5 text-xs text-muted-foreground">
                <span>Início: {text(current["started_at"])}</span>
                <span>Fim: {text(current["ended_at"])}</span>
                <span>Motivo: {text(current["end_reason"])}</span>
              </div>
              <div className="flex items-center gap-4 mt-6">
                <Button
                  variant="outline"
                  size="icon"
                  title="Voltar ao início"
                  disabled={start === undefined}
                  onClick={() => {
                    setCursor(start ?? null);
                    setPlaying(false);
                  }}
                >
                  <SkipBack />
                </Button>
                <Button
                  size="icon"
                  title={playing ? "Pausar replay" : "Reproduzir timestamps reais"}
                  disabled={start === undefined || end === undefined}
                  onClick={() => {
                    if (point === end) setCursor(start ?? null);
                    setPlaying(!playing);
                  }}
                >
                  {playing ? <Pause /> : <Play />}
                </Button>
                <label className="flex-1">
                  <span className="sr-only">Instante da execução</span>
                  <input
                    type="range"
                    min={start ?? 0}
                    max={end ?? 0}
                    value={point ?? 0}
                    disabled={start === undefined}
                    onChange={(e) => {
                      setCursor(Number(e.target.value));
                      setPlaying(false);
                    }}
                  />
                </label>
                <span className="text-xs font-mono">
                  {point === undefined ? "—" : new Date(point).toLocaleTimeString("pt-BR")}
                </span>
              </div>
              <div className="flex justify-between mt-3 text-[10px] text-muted-foreground">
                <span>
                  {start === undefined
                    ? "Sem timestamps"
                    : new Date(start).toLocaleTimeString("pt-BR")}
                </span>
                <span>{end === undefined ? "—" : new Date(end).toLocaleTimeString("pt-BR")}</span>
              </div>
            </>
          ) : (
            <Empty
              loading={resource.loading}
              title="Nenhuma simulação encerrada"
              message="Quando uma execução for encerrada, seu histórico e seus timestamps aparecerão aqui."
              icon={<CalendarDays size={28} />}
            />
          )}
        </div>
      </Panel>
      {current && (
        <>
          <div className="metrics-strip">
            {[
              { label: "CLIENTES", value: format(current["clients_total"]) },
              { label: "NÓS FINAIS", value: String(list(current["servers"]).length) },
              {
                label: "BLACKLIST FINAL",
                value: Array.isArray(current["blacklist"])
                  ? String(current["blacklist"].length)
                  : "—",
              },
              { label: "EVENTOS REGISTRADOS", value: String(events.length) },
            ].map((m) => (
              <div className="metric" key={m.label}>
                <div className="eyebrow">{m.label}</div>
                <div className="metric-value">{m.value}</div>
              </div>
            ))}
          </div>
          {current["clients_truncated"] === true && (
            <div className="safe-note mb-5">
              A amostra de clientes foi truncada pelo backend; o total é exibido separadamente.
            </div>
          )}
          <div className="grid lg:grid-cols-2 gap-5 mt-5">
            <Panel title="Latência no tempo">
              <MetricChart
                rows={visibleMetrics}
                series={[
                  { key: "p50_ms", name: "p50", color: "primary" },
                  { key: "p95_ms", name: "p95", color: "signal" },
                  { key: "p99_ms", name: "p99", color: "success" },
                ]}
                unit="ms"
                provenance={obj(obj(current["configuration"])["metrics_provenance"])["latency"]}
              />
            </Panel>
            <Panel title="Timeline de evidências" icon={<ShieldCheck size={15} />}>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="text-[9px] uppercase text-muted-foreground border-b border-border">
                    <tr>
                      <th className="p-3 font-medium">Horário</th>
                      <th className="p-3 font-medium">Evento</th>
                      <th className="p-3 font-medium">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleEvents
                      .slice(-8)
                      .reverse()
                      .map((event, index) => (
                        <tr key={index} className="border-b border-border/60">
                          <td className="p-3 font-mono text-muted-foreground">
                            {time(event["at"] ?? event["timestamp"])}
                          </td>
                          <td className="p-3">{text(event["type"] ?? event["event"])}</td>
                          <td className="p-3">
                            <Pill>{text(event["status"], "registrado")}</Pill>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                {!visibleEvents.length && <Empty title="Sem eventos no instante selecionado" />}
              </div>
            </Panel>
            <Panel title="Comparação início / fim">
              <div className="p-5">
                <div className="data-grid">
                  <div>
                    <h3>Início</h3>
                    <Fields
                      data={metrics[0] ?? {}}
                      keys={["at", "p95_ms", "success_rate_pct", "observed_rps"]}
                    />
                  </div>
                  <div>
                    <h3>Fim</h3>
                    <Fields
                      data={metrics.at(-1) ?? {}}
                      keys={["at", "p95_ms", "success_rate_pct", "observed_rps"]}
                    />
                  </div>
                </div>
              </div>
            </Panel>
            <Panel title="Estado final dos nós" icon={<Server size={15} />}>
              <div className="p-5">
                {list(current["servers"]).map((s, i) => (
                  <div key={i} className="py-3 border-b border-border">
                    <div className="flex justify-between">
                      <strong className="font-mono text-xs">{text(s["server_id"])}</strong>
                      <Pill>{text(s["status"])}</Pill>
                    </div>
                    <Details data={s} />
                  </div>
                ))}
              </div>
            </Panel>
          </div>
          <div className="grid lg:grid-cols-2 gap-5 mt-5">
            <Panel title="Demanda, capacidade e tráfego observado">
              <MetricChart
                rows={visibleMetrics}
                series={[
                  { key: "demand_rps", name: "Demanda", color: "primary" },
                  { key: "capacity_rps", name: "Capacidade", color: "success" },
                  { key: "observed_rps", name: "HTTP observado", color: "signal" },
                ]}
                unit="req/s"
                provenance={obj(obj(current["configuration"])["metrics_provenance"])["rps"]}
              />
            </Panel>
            <Panel title="Confiabilidade e utilização">
              <MetricChart
                rows={visibleMetrics}
                series={[
                  { key: "success_rate_pct", name: "Sucesso", color: "success" },
                  { key: "utilization_pct", name: "Utilização", color: "signal" },
                ]}
                unit="%"
                provenance={
                  obj(obj(current["configuration"])["metrics_provenance"])["success_rate"]
                }
              />
            </Panel>
          </div>
          <Details data={current} label="Configuração, tráfego e dados completos da execução" />
        </>
      )}
      <Footer />
    </div>
  );
}

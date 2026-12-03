import { useState } from "react";
import {
  ArrowRight,
  BarChart3,
  BriefcaseBusiness,
  DollarSign,
  Layers3,
  Play,
  RotateCcw,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { mutate } from "@/lib/sentinel/api";
import { useResource } from "@/lib/sentinel/hooks";
import { format, list, obj, text, type Data } from "@/lib/sentinel/data";
import { Details, Drawer, Empty, ErrorNotice, Fields, Panel, Pill } from "./shared";
export function Management() {
  const state = useResource("/management/state");
  const actions = useResource("/management/actions");
  const scenarios = useResource("/management/scenarios");
  const [selected, setSelected] = useState<Data | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const [reset, setReset] = useState(false);
  const send = async (path: string, body?: unknown) => {
    setBusy(true);
    try {
      await mutate(path, body);
      setSelected(null);
      setReset(false);
      setError(null);
      void state.reload();
      void actions.reload();
    } catch (e) {
      setError(e instanceof Error ? e : new Error("A ação falhou."));
    } finally {
      setBusy(false);
    }
  };
  const actionRows = Array.isArray(actions.data)
    ? list(actions.data)
    : list(actions.data["actions"]);
  const scenarioRows = Array.isArray(scenarios.data)
    ? list(scenarios.data)
    : list(scenarios.data["scenarios"]);
  const parameters = selected ? selected["parameters"] : null;
  const parameterRows: Data[] = Array.isArray(parameters)
    ? list(parameters)
    : Object.entries(obj(parameters)).map(([name, value]) => ({ ...obj(value), name }));
  return (
    <>
      <ErrorNotice
        error={error ?? state.error ?? actions.error ?? scenarios.error}
        retry={() => {
          void state.reload();
          void actions.reload();
          void scenarios.reload();
        }}
      />
      <div className="metrics-strip">
        {[
          { key: "cash", label: "CAIXA", unit: " USD" },
          { key: "daily_profit", label: "LUCRO DIÁRIO", unit: " USD/dia" },
          { key: "monthly_margin", label: "MARGEM MENSAL", unit: "%" },
          { key: "satisfaction", label: "SATISFAÇÃO", unit: "%" },
        ].map((m) => (
          <div className="metric" key={m.key}>
            <div className="eyebrow">{m.label}</div>
            <div className="metric-value">{format(state.data[m.key], m.unit)}</div>
            <div className="metric-foot">Valor informado pela gestão</div>
          </div>
        ))}
      </div>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,.8fr)] gap-5">
        <Panel
          title="Decisões operacionais"
          icon={<BriefcaseBusiness size={16} className="text-primary" />}
          aside={<Pill>{actionRows.length} ações disponíveis</Pill>}
        >
          {actionRows.length ? (
            <div className="divide-y divide-border">
              {actionRows.map((a, i) => (
                <div className="p-5 flex justify-between items-center gap-4" key={i}>
                  <div>
                    <h3 className="text-sm">{text(a["label"] ?? a["name"] ?? a["id"])}</h3>
                    <p className="text-xs text-muted-foreground mt-2">
                      {text(a["description"], "")}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="icon"
                    title="Configurar ação"
                    onClick={() => setSelected(a)}
                  >
                    <ArrowRight />
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <Empty
              loading={actions.loading}
              title="Nenhuma ação disponível"
              message="As opções de decisão são definidas pela API de gestão."
            />
          )}
          <div className="p-5 border-t border-border">
            <Fields
              data={state.data}
              keys={["sla", "demand_rps", "capacity_rps", "backlog", "pending_actions"]}
            />
            <Details data={state.data} />
          </div>
        </Panel>
        <Panel title="Cenários de gestão" icon={<Layers3 size={16} />}>
          {scenarioRows.length ? (
            <div className="p-5 space-y-4">
              {scenarioRows.map((s, i) => (
                <div key={i} className="border-b border-border pb-4">
                  <h3 className="text-sm">{text(s["name"] ?? s["scenario_id"] ?? s["id"])}</h3>
                  <p className="text-xs text-muted-foreground mt-2 mb-3">
                    {text(s["description"], "")}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      send("/management/scenarios/start", {
                        scenario_id: s["scenario_id"] ?? s["id"],
                        seed: 2026,
                      })
                    }
                  >
                    <Play />
                    Iniciar cenário
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <Empty
              loading={scenarios.loading}
              title="Nenhum cenário recebido"
              message="Cenários disponíveis aparecerão quando a API responder."
            />
          )}
          <div className="p-5 border-t border-border">
            <Button variant="ghost" size="sm" onClick={() => setReset(true)}>
              <RotateCcw />
              Resetar gestão
            </Button>
          </div>
        </Panel>
      </div>
      <Drawer
        open={selected !== null}
        close={() => setSelected(null)}
        title={text(selected?.["label"] ?? selected?.["name"], "Configurar ação")}
      >
        <ErrorNotice error={error} />
        {selected && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              const payload = { ...obj(selected["payload_template"] ?? selected["payload"]) };
              for (const p of parameterRows) {
                const key = text(p["name"] ?? p["key"], "");
                if (!key) continue;
                const value = form.get(key);
                if (value === null || value === "") continue;
                payload[key] =
                  p["type"] === "number" || p["type"] === "integer"
                    ? Number(value)
                    : p["type"] === "boolean"
                      ? value === "on"
                      : String(value);
              }
              void send("/management/actions", payload);
            }}
          >
            <div className="space-y-4">
              {parameterRows.map((p, i) => {
                const key = text(p["name"] ?? p["key"], "");
                const choices = Array.isArray(p["enum"])
                  ? p["enum"]
                  : Array.isArray(p["options"])
                    ? p["options"]
                    : null;
                return (
                  <label key={i}>
                    {text(p["label"], key)}
                    {choices ? (
                      <select name={key} defaultValue={text(p["default"], "")}>
                        {choices.map((v, j) => (
                          <option key={j} value={text(v)}>
                            {text(v)}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        name={key}
                        type={
                          p["type"] === "boolean"
                            ? "checkbox"
                            : p["type"] === "number" || p["type"] === "integer"
                              ? "number"
                              : "text"
                        }
                        required={p["required"] === true}
                        defaultValue={text(p["default"], "")}
                      />
                    )}
                  </label>
                );
              })}
            </div>
            <Details data={selected} label="Contrato da ação recebido da API" />
            {!selected["payload"] && !selected["payload_template"] && (
              <div className="safe-note mt-5">
                A API não informou o envelope de envio desta ação. O envio fica bloqueado para não
                inventar campos.
              </div>
            )}
            <Button
              className="mt-6"
              disabled={busy || (!selected["payload"] && !selected["payload_template"])}
              type="submit"
            >
              Aplicar decisão
            </Button>
          </form>
        )}
      </Drawer>
      <Drawer open={reset} close={() => setReset(false)} title="Resetar gestão?">
        <p className="text-muted-foreground mb-5">Esta ação altera o estado de gestão atual.</p>
        <Button variant="destructive" disabled={busy} onClick={() => send("/management/reset")}>
          Confirmar reset
        </Button>
      </Drawer>
    </>
  );
}

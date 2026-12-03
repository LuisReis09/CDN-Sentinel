import { useEffect, useState } from "react";
import { Pause, Play, Power, Save, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mutate } from "@/lib/sentinel/api";
import { num, obj, type Data } from "@/lib/sentinel/data";
import { ErrorNotice, Panel, Pill } from "./shared";

type Props = { status: Data; onChanged: () => void };

function value(source: Data, key: string, fallback: number) {
  return num(source[key]) ?? fallback;
}

export function OperationsControl({ status, onChanged }: Props) {
  const config = obj(status["configuration"] ?? status["config"]);
  const simulationId = status["simulation_id"];
  const lifecycle = String(status["lifecycle"] ?? "idle");
  const active = ["running", "paused", "starting"].includes(lifecycle);
  const defaultServers = value(config, "num_servers", 3);
  const defaultClients = value(config, "num_clients", 10);
  const defaultMaliciousProbability = value(config, "malicious_probability", 0.25);
  const defaultTickInterval = value(config, "tick_interval_seconds", 1.25);
  const [form, setForm] = useState({
    num_servers: defaultServers,
    num_clients: defaultClients,
    malicious_probability: defaultMaliciousProbability,
    tick_interval_seconds: defaultTickInterval,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    setForm({
      num_servers: defaultServers,
      num_clients: defaultClients,
      malicious_probability: defaultMaliciousProbability,
      tick_interval_seconds: defaultTickInterval,
    });
  }, [
    simulationId,
    defaultServers,
    defaultClients,
    defaultMaliciousProbability,
    defaultTickInterval,
  ]);

  const update = (key: keyof typeof form, raw: string) =>
    setForm((current) => ({ ...current, [key]: Number(raw) }));
  const send = async (path: string, body?: Data, method = "POST") => {
    setBusy(true);
    setError(null);
    try {
      await mutate(path, body, method);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause : new Error("A operação falhou."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      title="Orquestração"
      icon={<SlidersHorizontal size={16} className="text-primary" />}
      aside={<Pill tone={active ? "success" : "neutral"}>{active ? lifecycle : "aguardando"}</Pill>}
    >
      <div className="p-5">
        <ErrorNotice error={error} />
        <div className="grid grid-cols-2 gap-3">
          {[
            ["num_servers", "Nós CDN", 1, 500, 1],
            ["num_clients", "Clientes", 1, 100000, 1],
            ["malicious_probability", "Prob. malícia", 0, 1, 0.01],
            ["tick_interval_seconds", "Tick (s)", 0.5, 5, 0.05],
          ].map(([key, label, min, max, step]) => (
            <label key={String(key)}>
              {label}
              <input
                type="number"
                min={min}
                max={max}
                step={step}
                value={form[key as keyof typeof form]}
                onChange={(event) => update(key as keyof typeof form, event.target.value)}
              />
            </label>
          ))}
        </div>
        <p className="text-[10px] text-muted-foreground mt-4 leading-relaxed">
          A simulação cria processos CDN independentes dentro dos limites configurados pelo backend.
        </p>
        <div className="grid gap-2 mt-5">
          <Button
            disabled={busy}
            onClick={() =>
              void send(
                active ? "/control/simulation/config" : "/control/simulation/init",
                form,
                active ? "PATCH" : "POST",
              )
            }
          >
            {active ? <Save /> : <Play />}
            {active ? "Aplicar alterações" : "Inicializar simulação"}
          </Button>
          {active && (
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                disabled={busy || lifecycle === "starting"}
                onClick={() =>
                  void send(`/control/simulation/${lifecycle === "paused" ? "resume" : "pause"}`)
                }
              >
                {lifecycle === "paused" ? <Play /> : <Pause />}
                {lifecycle === "paused" ? "Retomar" : "Pausar"}
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void send("/control/simulation/end")}
              >
                <Power />
                Encerrar
              </Button>
            </div>
          )}
        </div>
      </div>
    </Panel>
  );
}

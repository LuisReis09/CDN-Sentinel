import { useState } from "react";
import { Loader2, Save, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mutate } from "@/lib/sentinel/api";
import { obj, text, type Data } from "@/lib/sentinel/data";
import { Details, ErrorNotice } from "./shared";
export const configuration: {
  key: string;
  label: string;
  value: string | number;
  choices?: string[];
  min?: number;
  max?: number;
  step?: number;
}[] = [
  { key: "num_servers", label: "Nós CDN", value: 3, min: 1, step: 1 },
  { key: "num_clients", label: "Clientes", value: 10, min: 0, step: 1 },
  {
    key: "malicious_probability",
    label: "Probabilidade maliciosa",
    value: 0.25,
    min: 0,
    max: 1,
    step: 0.01,
  },
  { key: "latency_factor", label: "Fator de latência", value: 1, min: 0, step: 0.1 },
  {
    key: "base_node_port",
    label: "Porta inicial dos nós",
    value: 5101,
    min: 1,
    max: 65535,
    step: 1,
  },
  {
    key: "base_client_port",
    label: "Porta inicial dos clientes",
    value: 6101,
    min: 1,
    max: 65535,
    step: 1,
  },
  { key: "video_id", label: "Identificador do vídeo", value: "cdn_sentinel_demo" },
  {
    key: "tick_interval_seconds",
    label: "Intervalo de tick (s)",
    value: 1.25,
    min: 0.5,
    max: 5,
    step: 0.05,
  },
  {
    key: "monthly_client_price_usd",
    label: "Preço por cliente (USD/mês)",
    value: 25,
    min: 0,
    step: 0.01,
  },
  {
    key: "monthly_server_cost_usd",
    label: "Custo por nó (USD/mês)",
    value: 100,
    min: 0,
    step: 0.01,
  },
  { key: "monthly_fixed_cost_usd", label: "Custo fixo (USD/mês)", value: 150, min: 0, step: 0.01 },
  {
    key: "node_tier",
    label: "Classe do nó",
    value: "basic",
    choices: ["basic", "standard", "pro", "enterprise"],
  },
  {
    key: "demand_rps_per_client",
    label: "Demanda (req/s por cliente)",
    value: 0.25,
    min: 0,
    step: 0.01,
  },
  { key: "slo_p95_ms", label: "SLO p95 (ms)", value: 250, min: 0, step: 1 },
  {
    key: "slo_success_rate_pct",
    label: "SLO de sucesso (%)",
    value: 99,
    min: 0,
    max: 100,
    step: 0.1,
  },
  {
    key: "simulation_profile",
    label: "Perfil",
    value: "realistic",
    choices: ["realistic", "fast"],
  },
  { key: "forensic_capture_workers", label: "Workers de captura", value: 2, min: 1, step: 1 },
  { key: "forensic_max_attempts", label: "Máximo de tentativas", value: 4, min: 1, step: 1 },
  { key: "forensic_retry_base_seconds", label: "Base de retry (s)", value: 1.5, min: 0, step: 0.1 },
  { key: "seed", label: "Seed", value: 2026, step: 1 },
  {
    key: "load_balancing_policy",
    label: "Política de balanceamento",
    value: "hybrid-latency-capacity",
    choices: ["nearest-healthy", "least-utilized", "hybrid-latency-capacity"],
  },
];
export function ControlForm({
  mode,
  data = {},
  onDone,
}: {
  mode: "init" | "config" | "client" | "server" | "fault";
  data?: Data;
  onDone: () => void;
}) {
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const fields =
    mode === "init" || mode === "config"
      ? configuration
      : mode === "fault"
        ? [
            {
              key: "extra_latency_ms",
              label: "Latência adicional (ms)",
              value: 0,
              min: 0,
              step: 1,
            },
            {
              key: "drop_rate",
              label: "Taxa de perda (0–1)",
              value: 0,
              min: 0,
              max: 1,
              step: 0.01,
            },
          ]
        : [
            {
              key: mode === "client" ? "client_id" : "server_id",
              label: "Identificador (opcional)",
              value: "",
            },
            { key: "latitude", label: "Latitude", value: -23.55, min: -90, max: 90, step: 0.0001 },
            {
              key: "longitude",
              label: "Longitude",
              value: -46.63,
              min: -180,
              max: 180,
              step: 0.0001,
            },
            { key: "city", label: "Cidade", value: "São Paulo" },
            ...(mode === "server"
              ? [{ key: "port", label: "Porta HTTP", value: 5105, min: 1, max: 65535, step: 1 }]
              : []),
          ];
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const payload: Data = {};
        for (const field of fields) {
          const raw = form.get(field.key);
          if (raw === null || raw === "") continue;
          const value = typeof field.value === "number" ? Number(raw) : String(raw);
          if (mode !== "config" || value !== (data[field.key] ?? field.value))
            payload[field.key] = value;
        }
        if (mode === "client") payload["malicious"] = form.get("malicious") === "on";
        if (mode === "fault") payload["offline"] = form.get("offline") === "on";
        if (mode === "config" && !Object.keys(payload).length) {
          setError(new Error("Nenhum campo foi alterado."));
          return;
        }
        const path =
          mode === "init"
            ? "/control/simulation/init"
            : mode === "config"
              ? "/control/simulation/config"
              : mode === "client"
                ? "/clients"
                : mode === "server"
                  ? "/topology/servers"
                  : `/control/fault/${encodeURIComponent(text(data["server_id"], ""))}`;
        setBusy(true);
        setError(null);
        try {
          await mutate(path, payload, mode === "config" ? "PATCH" : "POST");
          onDone();
        } catch (e) {
          setError(e instanceof Error ? e : new Error("A operação falhou."));
        } finally {
          setBusy(false);
        }
      }}
    >
      <ErrorNotice error={error} />
      {mode === "fault" && (
        <div className="safe-note mb-5 flex gap-2">
          <ShieldAlert size={16} />A falha será aplicada ao processo do nó selecionado.
        </div>
      )}
      <div className="data-grid">
        {fields.map((field) => (
          <label key={field.key}>
            {field.label}
            {"choices" in field && field.choices ? (
              <select name={field.key} defaultValue={text(data[field.key], String(field.value))}>
                {field.choices.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            ) : (
              <input
                name={field.key}
                type={typeof field.value === "number" ? "number" : "text"}
                defaultValue={text(data[field.key], String(field.value))}
                min={"min" in field ? field.min : undefined}
                max={"max" in field ? field.max : undefined}
                step={"step" in field ? field.step : undefined}
                required={field.key !== "client_id" && field.key !== "server_id"}
              />
            )}
          </label>
        ))}
      </div>
      {(mode === "client" || mode === "fault") && (
        <label className="flex items-center gap-2 mt-5">
          <input
            type="checkbox"
            name={mode === "client" ? "malicious" : "offline"}
            className="w-4 h-4"
          />
          {mode === "client" ? "Cliente malicioso" : "Colocar nó offline"}
        </label>
      )}
      <Button className="mt-6 w-full" type="submit" disabled={busy}>
        {busy ? <Loader2 className="loading-icon" /> : <Save />}
        {mode === "init"
          ? "Inicializar simulação"
          : mode === "config"
            ? "Salvar alterações"
            : mode === "fault"
              ? "Aplicar falha"
              : "Adicionar à rede"}
      </Button>
    </form>
  );
}

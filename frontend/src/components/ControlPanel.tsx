import {
  Pause,
  Play,
  Power,
  RefreshCw,
  SlidersHorizontal,
  Telescope,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { MonitorStatus, SimulationStatus } from "../types";

interface ControlPanelProps {
  status: SimulationStatus;
  monitor: MonitorStatus;
  onRefresh: () => Promise<void>;
  onAction: () => Promise<void>;
  onError: (message: string) => void;
  onEnded?: (simulationId?: string) => void;
}

export function ControlPanel({
  status,
  monitor,
  onRefresh,
  onAction,
  onError,
  onEnded,
}: ControlPanelProps) {
  const config = status.configuration;
  const [form, setForm] = useState({
    num_servers: config.num_servers > 0 ? config.num_servers : 4,
    num_clients: config.num_clients > 0 ? config.num_clients : 32,
    malicious_probability: config.malicious_probability ?? 0.25,
    tick_interval_seconds: config.tick_interval_seconds ?? 0.25,
    monthly_client_price_usd: config.monthly_client_price_usd ?? 25,
    monthly_server_cost_usd: config.monthly_server_cost_usd ?? 100,
    monthly_fixed_cost_usd: config.monthly_fixed_cost_usd ?? 150,
  });
  const previousConfig = useRef(config);
  const [formSimulationId, setFormSimulationId] = useState(status.simulation_id);
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [initProgress, setInitProgress] = useState({
    in_progress: false,
    progress_pct: 0,
    phase: "idle",
    detail: "",
  });
  const hasDraftChanges = status.initialized && (
    form.num_servers !== config.num_servers ||
    form.num_clients !== config.num_clients ||
    form.malicious_probability !== config.malicious_probability ||
    form.tick_interval_seconds !== config.tick_interval_seconds ||
    form.monthly_client_price_usd !== config.monthly_client_price_usd ||
    form.monthly_server_cost_usd !== config.monthly_server_cost_usd ||
    form.monthly_fixed_cost_usd !== config.monthly_fixed_cost_usd
  );

  useEffect(() => {
    // The first realtime snapshot arrives after the component mounted with
    // its demo defaults.  Synchronize exactly when a new simulation starts,
    // but never overwrite edits the operator is making to the current run.
    if (!status.initialized || !status.simulation_id) return;
    if (status.simulation_id === formSimulationId) {
      const previous = previousConfig.current;
      setForm(current => {
        const next = { ...current };
        for (const key of Object.keys(next) as Array<keyof typeof next>) {
          if (current[key] === previous[key]) next[key] = Number(config[key] ?? current[key]);
        }
        return next;
      });
      previousConfig.current = config;
      return;
    }
    previousConfig.current = config;
    setForm((current) => ({
      ...current,
      num_servers: config.num_servers > 0 ? config.num_servers : 4,
      num_clients: config.num_clients > 0 ? config.num_clients : 32,
      malicious_probability: config.malicious_probability ?? 0.25,
      tick_interval_seconds: config.tick_interval_seconds ?? 0.25,
      monthly_client_price_usd: config.monthly_client_price_usd ?? 25,
      monthly_server_cost_usd: config.monthly_server_cost_usd ?? 100,
      monthly_fixed_cost_usd: config.monthly_fixed_cost_usd ?? 150,
    }));
    setFormSimulationId(status.simulation_id);
  }, [
    status.simulation_id,
    config.num_servers,
    config.num_clients,
    config.malicious_probability,
    config.tick_interval_seconds,
    config.monthly_client_price_usd,
    config.monthly_server_cost_usd,
    config.monthly_fixed_cost_usd,
    status.initialized,
    formSimulationId,
  ]);

  useEffect(() => {
    if (status.initialization) setInitProgress(status.initialization);
  }, [
    status.initialization?.in_progress,
    status.initialization?.progress_pct,
    status.initialization?.phase,
    status.initialization?.detail,
  ]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
      await onRefresh();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : "Falha no controle");
    } finally {
      setBusy(false);
    }
  }

  async function initializeSimulation() {
    const errors = validateForm(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) { onError(Object.values(errors).join(" ")); return; }
    setBusy(true);
    setInitProgress({
      in_progress: true,
      progress_pct: 1,
      phase: "starting",
      detail: "Enviando configuração ao backend",
    });
    try {
      await api.initialize({
        ...form,
        tick_interval_seconds: tickInterval,
        base_node_port: status.configuration.base_node_port || 5101,
        base_client_port: status.configuration.base_client_port || 6101,
      });
      setInitProgress({
        in_progress: false,
        progress_pct: 100,
        phase: "ready",
        detail: "Simulação pronta",
      });
      await onRefresh();
    } catch (cause) {
      setInitProgress((current) => ({ ...current, in_progress: false }));
      onError(
        cause instanceof Error
          ? cause.message
          : "Não foi possível iniciar. Revise os parâmetros e tente novamente.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function endSimulation() {
    if (!window.confirm("Encerrar e arquivar esta execução?")) return;
    setBusy(true);
    try {
      const result = await api.end();
      // Do not persist the complete archive in browser storage: a large
      // client sample can exceed the sessionStorage quota. The backend
      // archives the run and the dashboard reads that authoritative snapshot.
      try {
        window.sessionStorage.removeItem("cdn-sentinel:last-ended-simulation");
      } catch {
        // Storage can be disabled by the browser; the redirect still works.
      }
      await onRefresh();
      if (onEnded) onEnded(result.simulation_id);
      else
        window.location.assign(
          `/dashboard?simulation_id=${encodeURIComponent(result.simulation_id)}`,
        );
    } catch (cause) {
      onError(
        cause instanceof Error
          ? cause.message
          : "Falha ao encerrar a simulação",
      );
    } finally {
      setBusy(false);
    }
  }

  async function applyChanges() {
    const errors = validateForm(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) { onError(Object.values(errors).join(" ")); return; }
    setBusy(true);
    try {
      await api.updateConfig({
        ...form,
        tick_interval_seconds: tickInterval,
      });
      await onAction();
    } catch (cause) {
      onError(
        cause instanceof Error
          ? cause.message
          : "Não foi possível aplicar as alterações",
      );
    } finally {
      setBusy(false);
    }
  }

  function update(name: keyof typeof form, value: number) {
    setForm((current) => ({ ...current, [name]: value }));
    setFieldErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
  }

  const monitorCount = Object.values(monitor.per_server ?? {}).filter(
    (item) => item.automatic,
  ).length;
  const tickInterval = Math.max(
    0.25,
    Math.min(4, form.tick_interval_seconds || 0.25),
  );
  const activeSimulation =
    status.initialized &&
    !["idle", "ended", "error"].includes(status.lifecycle);
  const controlState = status.paused
    ? "Pausada"
    : status.lifecycle === "ended"
      ? "Encerrada"
      : status.initialized
        ? "Em execução"
        : "Aguardando";

  return (
    <aside className="control-panel panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">CONTROL PLANE</p>
          <h2>Orquestração</h2>
        </div>
        <span className={`control-heading-status ${activeSimulation ? "is-active" : ""}`}>
          <span className={`status-dot ${status.paused ? "status-paused" : status.lifecycle === "ended" ? "status-stopped" : activeSimulation ? "status-live" : "status-offline"}`} />
          {controlState}
        </span>
      </div>
      <div className="control-status">
        <span
          className={`status-dot ${status.paused ? "status-paused" : status.lifecycle === "ended" ? "status-stopped" : status.lifecycle === "error" ? "status-offline" : "status-live"}`}
        />{" "}
        {status.paused
          ? "Simulação pausada"
          : status.lifecycle === "ended"
            ? "Simulação encerrada"
            : status.initialized
              ? `Simulação ${({ running: "em execução", stopping: "encerrando", idle: "ociosa", error: "com erro" } as Record<string, string>)[status.lifecycle] ?? status.lifecycle}`
              : "Aguardando inicialização"}
      </div>
      <div className="monitor-status">
        <Telescope size={14} />
        <span>
          <strong>{monitorCount} monitores de servidor ativos</strong>
          <small>
            varredura a cada {(monitor.interval_seconds ?? 2.5).toFixed(1)}s ·{" "}
            {monitor.pending_leaks ?? 0} pendência(s)
          </small>
        </span>
      </div>
      <div className="form-grid">
        <NumericField
          label="Servidores"
          value={form.num_servers}
          integer
          min={1}
          max={500}
          error={fieldErrors.num_servers}
          onValueChange={(value) => update("num_servers", value)}
        />
        <NumericField
          label="Clientes"
          value={form.num_clients}
          integer
          min={1}
          max={5000}
          error={fieldErrors.num_clients}
          onValueChange={(value) => update("num_clients", value)}
        />
        <NumericField
          label="Prob. malícia"
          min={0}
          max={1}
          error={fieldErrors.malicious_probability}
          value={form.malicious_probability}
          onValueChange={(value) => update("malicious_probability", value)}
        />
        <label className={fieldErrors.tick_interval_seconds ? "field-error" : undefined}>
          Intervalo do tick (s)
          <select value={form.tick_interval_seconds} onChange={(event) => update("tick_interval_seconds", Number(event.target.value))}>
            {![0.25, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4].includes(form.tick_interval_seconds) && (
              <option value={form.tick_interval_seconds}>{form.tick_interval_seconds.toLocaleString("pt-BR")} s</option>
            )}
            {[0.25, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4].map((seconds) => (
              <option key={seconds} value={seconds}>{seconds.toLocaleString("pt-BR")} s</option>
            ))}
          </select>
          {fieldErrors.tick_interval_seconds && <small className="field-error-message">{fieldErrors.tick_interval_seconds}</small>}
        </label>
        <small className="tick-hint">
          Cada tick avança atividade simulada e telemetria dos clientes elegíveis. Bloqueios, quarentenas e cancelamentos interrompem a atividade. A reprodução de mídia usa uma requisição HTTP independente.
        </small>
      </div>
      {initProgress.in_progress && (
        <div className="initialization-progress" role="status" aria-live="polite">
          <div className="initialization-progress__heading">
            <span>{initProgress.detail || "Preparando simulação"}</span>
            <b>{Math.round(initProgress.progress_pct)}%</b>
          </div>
          <div className="initialization-progress__track">
            <i style={{ width: `${Math.min(100, Math.max(2, initProgress.progress_pct))}%` }} />
          </div>
          <small>O dashboard será atualizado quando a malha estiver pronta.</small>
        </div>
      )}
      <details className="advanced-economics">
        <summary>Custos e precificação da infraestrutura (USD)</summary>
        <div className="form-grid">
          <NumericField
            label="Preço cliente/mês"
            value={form.monthly_client_price_usd}
            onValueChange={(value) => update("monthly_client_price_usd", value)}
          />
          <NumericField
            label="Custo por servidor/mês"
            value={form.monthly_server_cost_usd}
            onValueChange={(value) => update("monthly_server_cost_usd", value)}
          />
          <NumericField
            label="Custo fixo/mês"
            value={form.monthly_fixed_cost_usd}
            onValueChange={(value) => update("monthly_fixed_cost_usd", value)}
          />
        </div>
      </details>
      <div className="control-actions">
        {activeSimulation && (
          <button
            className="button button-primary control-apply-button"
            disabled={busy || !hasDraftChanges}
            onClick={() => void applyChanges()}
          >
            <SlidersHorizontal size={15} /> Aplicar alterações
          </button>
        )}
        {activeSimulation ? (
          <button
            className="button button-danger"
            disabled={busy}
            onClick={() => void endSimulation()}
          >
            <Power size={15} /> Encerrar
          </button>
        ) : (
          <button
            className="button button-primary"
            disabled={busy}
            onClick={() => void initializeSimulation()}
          >
            <RefreshCw size={15} /> Inicializar
          </button>
        )}
        {status.paused ? (
          <button
            className="button button-secondary"
            disabled={busy}
            onClick={() => void run(api.resume)}
          >
            <Play size={15} /> Retomar
          </button>
        ) : (
          <button
            className="button button-secondary"
            disabled={busy || !activeSimulation}
            onClick={() => void run(api.pause)}
          >
            <Pause size={15} /> Pausar
          </button>
        )}
      </div>
    </aside>
  );
}

function NumericField({
  label,
  value,
  integer = false,
  min,
  max,
  error,
  onValueChange,
}: {
  label: string;
  value: number;
  integer?: boolean;
  min?: number;
  max?: number;
  error?: string;
  onValueChange: (value: number) => void;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);

  function handleChange(next: string) {
    const sanitized = sanitizeNumericText(next, integer);
    setText(sanitized);
    if (sanitized !== "" && sanitized !== ".") onValueChange(Number(sanitized));
  }

  return (
    <label className={error ? "field-error" : undefined}>
      {label}
      <input
        type="text"
        inputMode={integer ? "numeric" : "decimal"}
        value={text}
        min={min}
        max={max}
        aria-invalid={Boolean(error)}
        onChange={(event) => handleChange(event.target.value)}
        onKeyDown={(event) => {
          if (["e", "E", "+", "-"].includes(event.key)) event.preventDefault();
        }}
      />
      {error && <small className="field-error-message">{error}</small>}
    </label>
  );
}

function validateForm(form: {
  num_servers: number;
  num_clients: number;
  malicious_probability: number;
  tick_interval_seconds: number;
  monthly_client_price_usd: number;
  monthly_server_cost_usd: number;
  monthly_fixed_cost_usd: number;
}) {
  const errors: Record<string, string> = {};
  if (!Number.isInteger(form.num_servers) || form.num_servers < 1 || form.num_servers > 500) {
    errors.num_servers = "Use de 1 a 500 servidores.";
  }
  if (!Number.isInteger(form.num_clients) || form.num_clients < 1 || form.num_clients > 5000) {
    errors.num_clients = "Use de 1 a 5.000 clientes.";
  }
  if (!Number.isFinite(form.malicious_probability) || form.malicious_probability < 0 || form.malicious_probability > 1) {
    errors.malicious_probability = "Use um valor entre 0 e 1.";
  }
  if (!Number.isFinite(form.tick_interval_seconds) || form.tick_interval_seconds < 0.25 || form.tick_interval_seconds > 4) {
    errors.tick_interval_seconds = "Use um intervalo entre 0,25 e 4 segundos.";
  }
  return errors;
}

function sanitizeNumericText(value: string, integer: boolean) {
  const normalized = value.replace(",", ".").replace(/[^0-9.]/g, "");
  if (integer) return normalized.replace(/[.]/g, "");
  const [whole, ...fraction] = normalized.split(".");
  return fraction.length ? `${whole}.${fraction.join("")}` : whole;
}

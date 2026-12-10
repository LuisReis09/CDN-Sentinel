import { EconomyCharts } from "../components/EconomyCharts";
import {
  Activity,
  Banknote,
  Gauge,
  GitBranch,
  Power,
  Sparkles,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useClientDetail } from "../hooks/useClientDetail";
import { api } from "../api";
import { MapView } from "../components/MapView";
import type {
  ManagementActionDefinition,
  ManagementState,
  Overview,
} from "../types";

interface ManagementPageProps {
  overview: Overview;
  connected: boolean;
  onRefresh: () => Promise<void>;
  onError: (message: string) => void;
}

export function ManagementPage({
  overview,
  connected,
  onRefresh,
  onError,
}: ManagementPageProps) {
  const [management, setManagement] = useState<ManagementState | null>(overview.management ?? null);
  const [actions, setActions] = useState<ManagementActionDefinition[]>([]);
  const [scenarios, setScenarios] = useState<Array<Record<string, unknown>>>(
    [],
  );
  const [scenarioId, setScenarioId] = useState("free");
  const [selectedAction, setSelectedAction] =
    useState<ManagementActionDefinition | null>(null);
  const [parameters, setParameters] = useState<Record<string, unknown>>({
    operation: "add",
    latitude: -23.55,
    longitude: -46.63,
    level: 1,
    tier: "standard",
    policy: "least-utilized",
    monthly_price_usd: 25,
  });
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [powerBusy, setPowerBusy] = useState(false);
  const [actionPickingLocation, setActionPickingLocation] = useState(false);
  const [selectedEntity, setSelectedEntity] = useState<{ kind: "server" | "client"; id: string } | null>(null);
  const [victory, setVictory] = useState<{ simulationId: string; archived: boolean } | null>(null);
  const navigate = useNavigate();

  async function loadManagement() {
    try {
      const [actionResponse, scenarioResponse] = await Promise.all([
        api.managementActions(),
        api.managementScenarios(),
      ]);
      setManagement(overview.management ?? null);
      setActions(actionResponse.actions);
      setScenarios(scenarioResponse.scenarios);
    } catch (cause) {
      onError(
        cause instanceof Error ? cause.message : "Falha ao carregar a gestão",
      );
    }
  }

  useEffect(() => {
    void loadManagement();
  }, []);

  useEffect(() => {
    if (overview.management) setManagement(overview.management);
  }, [overview.management]);

  const selectedNodeData = selectedEntity?.kind === "server"
    ? overview.servers.find((server) => server.server_id === selectedEntity.id)
    : selectedEntity === null
      ? overview.servers[0]
      : undefined;
  const clientDetail = useClientDetail(selectedEntity?.kind === "client" ? selectedEntity.id : null, overview.status.updated_at);
  const selectedClientData = selectedEntity?.kind === "client"
    ? (() => { const client = overview.clients.find(item => item.client_id === selectedEntity.id); return client && { ...client, watch_history: clientDetail?.watch_history ?? [], feedback_history: clientDetail?.feedback_history ?? [] }; })()
    : undefined;
  const selectedClientHistory = selectedClientData?.watch_history ?? [];
  const latestClientWatch = selectedClientHistory[selectedClientHistory.length - 1];
  const selectedClientTraffic = selectedClientData
    ? [...overview.recent_traffic].reverse().find((entry) => entry.client_id === selectedClientData.client_id)
    : undefined;
  const selectedClientServerId = latestClientWatch?.server_id ?? selectedClientTraffic?.server_id ?? null;
  const selectedClientServer = selectedClientServerId
    ? overview.servers.find((server) => server.server_id === selectedClientServerId)
    : undefined;
  const nodeLogs = selectedNodeData
    ? [
        ...overview.recent_traffic
          .filter((entry) => entry.server_id === selectedNodeData.server_id)
          .map((entry) => ({
            at: entry.at,
            label: "entrega",
            detail: `${entry.client_id} · ${Math.round(entry.end_to_end_ms ?? entry.latency_ms)} ms`,
          })),
        ...overview.recent_events
          .filter((event) =>
            event.server_id === selectedNodeData.server_id ||
            event.from_server === selectedNodeData.server_id ||
            event.to_server === selectedNodeData.server_id,
          )
          .map((event) => ({
            at: event.at,
            label: event.type,
            detail: event.message_type ?? event.routing_reason ?? event.status ?? "telemetria",
          })),
      ].sort((a, b) => b.at - a.at).slice(0, 8)
    : [];
  const groupedActions = useMemo(
    () =>
      ["Infraestrutura", "Otimização", "Comercial"].map((group) => ({
        group,
        items: actions.filter((action) => action.group === group),
      })),
    [actions],
  );

  async function startScenario() {
    if (overview.status.initialized && overview.status.lifecycle !== "ended" && !window.confirm("Arquivar a execução atual e iniciar um novo cenário?")) return;
    setBusy(true);
    try {
      setManagement(await api.startManagementScenario(scenarioId));
      await onRefresh();
    } catch (cause) {
      onError(
        cause instanceof Error ? cause.message : "Falha ao iniciar cenário",
      );
    } finally {
      setBusy(false);
    }
  }

  async function endSimulation() {
    if (!overview.status.initialized || overview.status.lifecycle === "ended") return;
    if (!window.confirm("Encerrar a simulação e arquivar este ciclo de gamificação?")) return;
    setBusy(true);
    try {
      const result = await api.end();
      await onRefresh();
      navigate(`/dashboard?simulation_id=${encodeURIComponent(result.simulation_id)}`);
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : "Falha ao encerrar a simulação");
    } finally {
      setBusy(false);
    }
  }

  // Victory: tell the player, archive the run and open its history entry.
  useEffect(() => {
    const simulationId = management?.simulation_id;
    if (management?.result !== "won" || !simulationId || victory?.simulationId === simulationId) return;
    if (overview.status.lifecycle === "ended") return;
    setVictory({ simulationId, archived: false });
    api.end()
      .then(async () => {
        setVictory({ simulationId, archived: true });
        await onRefresh();
      })
      .catch((cause) => onError(cause instanceof Error ? cause.message : "Falha ao arquivar a partida"));
  }, [management?.result, management?.simulation_id, overview.status.lifecycle]);

  useEffect(() => {
    if (!victory?.archived) return;
    const timer = window.setTimeout(() => goToVictoryHistory(), 6000);
    return () => window.clearTimeout(timer);
  }, [victory?.archived]);

  function goToVictoryHistory() {
    if (!victory) return;
    navigate(`/dashboard?simulation_id=${encodeURIComponent(victory.simulationId)}`);
  }

  async function confirmAction() {
    if (!selectedAction || !management) return;
    if (
      (selectedAction.action_type === "vertical_scale" ||
        selectedAction.action_type === "cache_upgrade") &&
      !Object.prototype.hasOwnProperty.call(
        management.nodes,
        String(parameters.server_id ?? ""),
      )
    ) {
      setActionError("Selecione um nó CDN existente antes de confirmar a ação.");
      return;
    }
    setActionError(null);
    setBusy(true);
    try {
      const result = await api.applyManagementAction({
        action_type: selectedAction.action_type,
        parameters: normalizeActionParameters(parameters),
        expected_version: management.version,
      });
      setManagement(result.state);
      setSelectedAction(null);
      await onRefresh();
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : "Ação rejeitada pelo backend",
      );
    } finally {
      setBusy(false);
    }
  }

  const state = management;
  const pressure = Math.min(150, Math.round((state?.utilization ?? 0) * 100));
  const selectedScenario = scenarios.find(
    (scenario) => String(scenario.scenario_id) === scenarioId,
  );
  const scenarioInitial = (selectedScenario?.initial ?? {}) as Record<string, unknown>;
  const showInitialConditions = !overview.status.initialized || overview.status.lifecycle === "ended" || overview.status.configuration.simulation_mode !== "gamification";
  const scenarioPreviewActive = Boolean(
    showInitialConditions && selectedScenario,
  );
  const initialCash = scenarioPreviewActive
    ? Number(scenarioInitial.cash_usd ?? state?.initial_cash_balance_usd ?? 0)
    : state?.initial_cash_balance_usd ?? 0;
  const initialClients = scenarioPreviewActive
    ? Number(scenarioInitial.clients ?? state?.base_paying_clients ?? 0)
    : state?.base_paying_clients ?? 0;
  const initialPrice = scenarioPreviewActive
    ? Number(scenarioInitial.monthly_price_usd ?? state?.monthly_price_per_client_usd ?? 0)
    : state?.monthly_price_per_client_usd ?? 0;
  const safeScore = (value: unknown, maximum: number) => {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? Math.max(0, Math.min(maximum, numeric)) : 0;
  };
  const satisfaction = safeScore(state?.customer_satisfaction, 100);
  // Snapshots created before the satisfaction breakdown was added can carry
  // an empty or partial object. Normalize every factor before formatting it.
  const satisfactionFactors = {
    latency: safeScore(state?.satisfaction_factors?.latency, 10),
    reliability: safeScore(state?.satisfaction_factors?.reliability, 10),
    price: safeScore(state?.satisfaction_factors?.price, 10),
    capacity: safeScore(state?.satisfaction_factors?.capacity, 10),
    feedback: safeScore(state?.satisfaction_factors?.feedback, 10),
  };
  const satisfactionTips = [
    ...(state && state.latency_p95_ms > 180
      ? ["Reduza o P95: adicione capacidade, aumente o tier ou use balanceamento híbrido antes de subir o preço."]
      : []),
    ...(state && state.error_rate_pct > 0.5
      ? ["Ataque rejeições e fila: escala horizontal ou vertical diminui erros que derrubam satisfação."]
      : []),
    ...(state && state.monthly_price_per_client_usd > (state.reference_price_usd ?? 25)
      ? ["O preço acima da referência reduz satisfação e aumenta churn; compense-o com SLA melhor ou revise o preço."]
      : []),
    ...(state && state.utilization >= 0.75
      ? ["A pressão está alta: cache e capacidade reduzem tempo de espera antes que clientes saiam."]
      : []),
  ];
  if (!satisfactionTips.length) satisfactionTips.push("A satisfação está estável. Preserve o SLA e evite elevar preço ou carga sem capacidade correspondente.");

  return (
    <main className="page-content management-page">
      <header className="management-header">
        <div>
          <p className="eyebrow">CDN MANAGEMENT CENTER / DIDACTIC SIMULATOR</p>
          <h1>Centro de Gestão da CDN</h1>
          <p className="page-lead">
            Decida sobre capacidade, preço e otimização. O backend calcula
            custos, efeitos e consequências; a telemetria local mostra o que
            realmente respondeu.
          </p>
        </div>
        {showInitialConditions ? <div className="management-toolbar">
          <label>
            <span>Cenário</span>
            <select
              value={scenarioId}
              onChange={(event) => setScenarioId(event.target.value)}
            >
              {scenarios.map((scenario) => (
                <option
                  key={String(scenario.scenario_id)}
                  value={String(scenario.scenario_id)}
                >
                  {String(scenario.label)}
                </option>
              ))}
            </select>
          </label>
          <button
            className="button button-primary"
            disabled={busy}
            onClick={() => void startScenario()}
          >
            <Sparkles size={14} /> Iniciar cenário
          </button>
          <span
            className={`connection-chip ${connected ? "connected" : "disconnected"}`}
          >
            {connected ? "BACKEND ONLINE" : "BACKEND OFFLINE"}
          </span>
        </div> : <button className="button button-danger" disabled={busy} onClick={() => void endSimulation()}><Power size={14} /> Encerrar simulação</button>}
      </header>

      {!showInitialConditions && <>
      {state?.alerts.map((alert, index) => <p className="panel" role="alert" key={index}>{alert.message}</p>)}
      <section className="management-status-strip">
        <span>
          <strong>Dia simulado {state?.day ?? 0}</strong>
          <small>1 dia = {overview.status.configuration.economic_day_seconds ?? 2.5} s simulados · seed {state?.seed ?? "—"}</small>
        </span>
        <span>
          <strong>{String(scenarios.find(item => item.scenario_id === state?.scenario_id)?.label ?? "Modo livre")}</strong>
          <small>{String(state?.objective?.days ?? 30)} dias de objetivo</small>
        </span>
        <span>
          <strong>{state?.pending_actions.filter(action => action.status === "pending").length ?? 0} pendentes</strong>
          <small>efeitos aplicados pelo backend</small>
        </span>
        <span>
          <strong>{state?.load_balancing_policy ?? "nearest-healthy"}</strong>
          <small>política operacional atual</small>
        </span>
      </section>
      </>}

      {showInitialConditions && <section className="panel management-initial-state">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">INITIAL CONDITIONS / DIDACTIC WORLD</p>
            <h2>Como o modo começa</h2>
          </div>
          <span className="observed-badge">
            {scenarioPreviewActive ? "prévia do cenário selecionado" : "parâmetros fixados no reset"}
          </span>
        </div>
        <div className="management-scenario-spotlight">
          <div>
            <span>SEU CENÁRIO</span>
            <h3>{String(selectedScenario?.label ?? "Modo livre")}</h3>
            <p>{String(selectedScenario?.description ?? "Escolha um cenário para conhecer suas regras.")}</p>
          </div>
          <div className="management-scenario-goals">
            <strong>Objetivo da partida</strong>
            <span>{String((selectedScenario?.objective as Record<string, unknown> | undefined)?.days ?? 30)} dias</span>
            <span>SLA ≥ {String((selectedScenario?.objective as Record<string, unknown> | undefined)?.sla_pct ?? 99)}%</span>
            <span>Satisfação ≥ {String((selectedScenario?.objective as Record<string, unknown> | undefined)?.satisfaction ?? 75)}%</span>
          </div>
        </div>
        <div className="management-initial-grid">
          <InitialValue label="Caixa inicial" value={formatUsd(initialCash)} />
          <InitialValue label="Clientes pagantes" value={String(initialClients)} />
          <InitialValue label="Preço mensal" value={formatUsd(initialPrice)} />
          <InitialValue label="Custo fixo mensal" value={formatUsd(state?.fixed_monthly_cost_usd ?? 0)} />
          <InitialValue label="Nós iniciais" value={String(scenarioPreviewActive ? 3 : Object.keys(state?.nodes ?? {}).length)} />
          <InitialValue label="Moeda" value="USD" />
        </div>
        <p className="management-inline-note">
          A população do jogo é a mesma população de clientes da orquestração; satisfação, reputação, preço, capacidade e cenário alteram demanda, receita e tráfego observável.
        </p>
      </section>}

      {!showInitialConditions && <>
      <section className="management-kpis">
        <Kpi
          icon={<Banknote size={16} />}
          label="Saldo acumulado"
          value={formatUsd(state?.cash_balance_usd ?? 0)}
          detail={`lucro/dia ${formatUsd(state?.daily_profit_usd ?? 0)}`}
          tone="green"
        />
        <Kpi
          icon={<Users size={16} />}
          label="Pagantes / churn"
          value={`${state?.paying_clients ?? 0}`}
          detail={`${state?.arrivals_today ?? 0} chegaram · ${state?.departures_today ?? 0} saíram`}
          tone="cyan"
        />
        <Kpi
          icon={<Banknote size={16} />}
          label="Custo operacional"
          value={formatUsd(state?.monthly_opex_usd ?? 0)}
          detail={`${formatUsd(state?.daily_opex_usd ?? 0)}/dia`}
          tone="orange"
        />
        <Kpi
          icon={<Activity size={16} />}
          label="P95 / erros"
          value={`${state?.latency_p95_ms ?? 0} ms`}
          detail={`${state?.error_rate_pct ?? 0}% rejeição/erro`}
          tone={state && state.latency_p95_ms > 250 ? "red" : "orange"}
        />
        <Kpi
          icon={<Gauge size={16} />}
          label="Demanda / capacidade"
          value={`${(state?.demand_rps ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} / ${(state?.capacity_rps ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} req/s`}
          detail={`${pressure}% pressão · alvo ${state?.client_population_target ?? 0} clientes`}
          tone={pressure >= 95 ? "red" : pressure >= 75 ? "orange" : "cyan"}
        />
      </section>

      <section className={`management-satisfaction management-satisfaction--${satisfaction >= 75 ? "good" : satisfaction >= 55 ? "watch" : "risk"}`} aria-label="Satisfação dos clientes">
        <div>
          <p className="eyebrow">PRIMARY PLAYER METRIC</p>
          <h2>Satisfação do cliente: {satisfaction.toFixed(0)}%</h2>
          <p>Ela determina reputação, chegada de pagantes e churn. É calculada por latência P95, erros, preço e feedback real das entregas.</p>
        </div>
        <div className="management-satisfaction__signals">
          <span><small>latência</small><b>{satisfactionFactors.latency.toFixed(1)}/10</b></span>
          <span><small>confiabilidade</small><b>{satisfactionFactors.reliability.toFixed(1)}/10</b></span>
          <span><small>preço</small><b>{satisfactionFactors.price.toFixed(1)}/10</b></span>
          <span><small>capacidade</small><b>{satisfactionFactors.capacity.toFixed(1)}/10</b></span>
          <span><small>feedback</small><b>{satisfactionFactors.feedback.toFixed(1)}/10</b></span>
        </div>
        <ul>{satisfactionTips.map((tip) => <li key={tip}>{tip}</li>)}</ul>
      </section>

      <section className="management-main-grid">
        <div className="panel management-map-card">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">OPERATING FABRIC / OBSERVED NODES</p>
              <h2>Mapa e pressão da rede</h2>
            </div>
            <span className="observed-badge">OBSERVADO + SIMULADO</span>
          </div>
          <MapView
            clients={overview.clients.map((client) => ({
              ...client,
              active: client.blacklist_permanent || overview.blacklist.some(
                (entry) => entry.client_id === client.client_id,
              ) ? false : client.active,
              blacklist_permanent: client.blacklist_permanent || overview.blacklist.some(
                (entry) => entry.client_id === client.client_id,
              ),
              forensic_quarantined:
                !(client.blacklist_permanent || overview.blacklist.some(
                  (entry) => entry.client_id === client.client_id,
                )) && (Boolean(client.forensic_quarantined) ||
                (overview.temporary_blacklist ?? []).some(
                  (entry) => entry.client_id === client.client_id,
                )),
            }))}
            servers={overview.servers}
            traffic={overview.recent_traffic}
            events={overview.recent_events}
            editMode={
              selectedAction?.action_type === "horizontal_scale" &&
              parameters.operation === "add"
                ? "server"
                : null
            }
            tickIntervalSeconds={overview.status.tick_interval_seconds}
            onMapPick={(latitude, longitude) => {
              if (selectedAction?.action_type === "horizontal_scale") {
                setParameters((current) => ({
                  ...current,
                  latitude: Number(latitude.toFixed(4)),
                  longitude: Number(longitude.toFixed(4)),
                }));
                if (actionPickingLocation) setActionPickingLocation(false);
              }
            }}
            onNodeSelect={(kind, id) => {
              setSelectedEntity({ kind, id });
            }}
          />
          {selectedNodeData && (
            <div className="node-inspector node-inspector--expanded">
              <div>
                <p className="eyebrow">NODE INSPECTOR</p>
                <strong>
                  {selectedNodeData.server_id} · {selectedNodeData.city}
                </strong>
                <button type="button" className={`node-power-button ${selectedNodeData.fault?.offline ? "is-off" : ""}`} disabled={powerBusy} title={selectedNodeData.fault?.offline ? "Reativar nó" : "Desativar nó"} onClick={async () => {
                  setPowerBusy(true);
                  try {
                    await api.injectFault(selectedNodeData.server_id, { offline: !Boolean(selectedNodeData.fault?.offline) });
                    await onRefresh();
                  } catch (cause) {
                    onError(cause instanceof Error ? cause.message : "Falha ao alterar nó.");
                  } finally {
                    setPowerBusy(false);
                  }
                }}><Power size={15} /><span>{selectedNodeData.fault?.offline ? "Ligar" : "Desligar"}</span></button>
              </div>
              <span>
                <small>tier</small>
                <b>
                  {state?.nodes[selectedNodeData.server_id]?.tier ??
                    selectedNodeData.capacity_tier ??
                    "basic"}
                </b>
              </span>
              <span>
                <small>capacidade</small>
                <b>{selectedNodeData.capacity_rps ?? 0} req/s</b>
              </span>
              <span>
                <small>fila</small>
                <b>{selectedNodeData.queue_depth ?? 0}</b>
              </span>
              <span>
                <small>saúde</small>
                <b>
                  {selectedNodeData.health_status ?? selectedNodeData.status}
                </b>
              </span>
              <div className="node-inspector__logs">
                <div className="node-inspector__logs-heading">
                  <small>últimos logs do node</small>
                  <span>{selectedNodeData.requests_total ?? 0} req · {selectedNodeData.errors_total ?? 0} erros</span>
                </div>
                {nodeLogs.length ? nodeLogs.map((log, index) => (
                  <div className="node-inspector__log" key={`${log.at}-${index}`}>
                    <time>{formatTime(log.at)}</time>
                    <b>{log.label}</b>
                    <span>{log.detail}</span>
                  </div>
                )) : <small className="node-inspector__empty">sem eventos recentes para este node</small>}
              </div>
            </div>
          )}
          {selectedClientData && (
            <ClientInspector
              client={selectedClientData}
              servingServerId={selectedClientServerId}
              servingServerCity={selectedClientServer?.city}
            />
          )}
        </div>
        <div className="panel management-decisions">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">DECISION CONSOLE / ACTION TYPES</p>
              <h2>Decisões econômicas</h2>
            </div>
            <GitBranch size={18} className="accent" />
          </div>
          {groupedActions.map(({ group, items }) => (
            <div className="action-group" key={group}>
              <span className="action-group__label">{group}</span>
              {items.map((action) => (
                <button
                  className={`action-card ${selectedAction?.action_type === action.action_type ? "action-card-active" : ""}`}
                  disabled={Boolean(state?.paused || state?.result)}
                  key={action.action_type}
                  onClick={() => {
                    setSelectedAction(action);
                    setActionError(null);
                    setParameters((current) => ({
                      ...current,
                      tier: action.action_type === "metadata_upgrade" ? "indexed" : "standard",
                      server_id: Object.keys(management?.nodes ?? {})[0] ?? "",
                      ...(action.action_type === "horizontal_scale"
                        ? { operation: "add" }
                        : action.action_type === "vertical_scale" ||
                            action.action_type === "cache_upgrade"
                          ? {
                              server_id:
                                selectedEntity?.kind === "server" &&
                                Object.prototype.hasOwnProperty.call(
                                  management?.nodes ?? {},
                                  selectedEntity.id,
                                )
                                  ? selectedEntity.id
                                  : Object.prototype.hasOwnProperty.call(
                                        management?.nodes ?? {},
                                        String(current.server_id ?? ""),
                                      )
                                    ? current.server_id
                                    : Object.keys(management?.nodes ?? {})[0] ?? "",
                            }
                        : {}),
                    }));
                  }}
                >
                  <span>
                    <strong>{action.label}</strong>
                    <small>{action.description}</small>
                  </span>
                  <b>
                    {action.investment_usd
                      ? formatUsd(action.investment_usd)
                      : "sem investimento"}
                  </b>
                </button>
              ))}
            </div>
          ))}
        </div>
      </section>
      {actionPickingLocation && <div className="management-map-pick-banner" role="status">Clique no mapa para posicionar o novo nó. <button type="button" onClick={() => setActionPickingLocation(false)}>Cancelar seleção</button></div>}
      {selectedAction && !actionPickingLocation && <div className="management-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedAction(null); }}>
        <section className="management-dialog" role="dialog" aria-modal="true" aria-label={selectedAction.label}>
          {actionError && <p role="alert" className="form-error">{actionError}</p>}
          <ActionForm
            action={selectedAction}
            parameters={parameters}
            setParameters={setParameters}
            onCancel={() => setSelectedAction(null)}
            onPickLocation={() => setActionPickingLocation(true)}
            onConfirm={() => void confirmAction()}
            busy={busy}
            state={state}
          />
        </section>
      </div>}
      </>}

      {victory && <div className="dialog-backdrop" role="presentation">
        <section className="placement-dialog" role="alertdialog" aria-modal="true" aria-labelledby="victory-title">
          <header>
            <div className="placement-icon placement-icon-server"><Trophy size={18} /></div>
            <div>
              <p className="eyebrow">CENÁRIO CONCLUÍDO</p>
              <h2 id="victory-title">Objetivo alcançado!</h2>
            </div>
          </header>
          <div className="dialog-body">
          <p>
            Você manteve a CDN dentro das metas por {state?.day ?? 0} dias: SLA {state?.sla_compliance_pct ?? 0}%,
            margem {state?.monthly_margin_pct ?? 0}%, satisfação {satisfaction.toFixed(1)}% e caixa de {formatUsd(state?.cash_balance_usd ?? 0)}.
          </p>
          <p className="management-inline-note">
            {victory.archived ? "A partida foi encerrada e arquivada. Abrindo o histórico de simulações…" : "Encerrando e arquivando a partida…"}
          </p>
          <div className="dialog-actions">
            <button type="button" className="button button-primary" disabled={!victory.archived} onClick={goToVictoryHistory}>
              Ver no histórico
            </button>
          </div>
          </div>
        </section>
      </div>}
    </main>
  );
}

function ActionForm({
  action,
  parameters,
  setParameters,
  onCancel,
  onPickLocation,
  onConfirm,
  busy,
  state,
}: {
  action: ManagementActionDefinition;
  parameters: Record<string, unknown>;
  setParameters: (value: Record<string, unknown>) => void;
  onCancel: () => void;
  onPickLocation: () => void;
  onConfirm: () => void;
  busy: boolean;
  state: ManagementState | null;
}) {
  const set = (name: string, value: unknown) =>
    setParameters({ ...parameters, [name]: value });
  const [preview, setPreview] = useState<{ investment_usd: number; recurring_delta_usd: number } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    const timer = window.setTimeout(() => {
      api.previewManagementAction({ action_type: action.action_type, parameters: normalizeActionParameters(parameters) })
        .then(value => { if (!cancelled) { setPreview(value); setPreviewError(null); } })
        .catch(error => { if (!cancelled) setPreviewError(error.message); });
    }, 150);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [action.action_type, parameters]);
  const previewInvestment = preview?.investment_usd;
  const previewRecurring = preview?.recurring_delta_usd;
  return (
    <div className="action-form">
      {previewError && <p role="alert">{previewError}</p>}
      <div className="action-form__heading">
        <div>
          <p className="eyebrow">DECISÃO OPERACIONAL / {action.group}</p>
          <h2>{action.label}</h2>
          <p>{action.description}</p>
        </div>
        <button type="button" onClick={onCancel} aria-label="Fechar prévia"><X size={18} /></button>
      </div>
      <div className="action-form__timing"><span>Efeito após <b>{action.lead_days} dia(s)</b></span><span>Intervalo de repetição <b>{action.cooldown_days} dia(s)</b></span></div>
      <h3 className="action-form__section-title">Configure a decisão</h3>
      <div className="action-form__fields">
        {action.action_type === "horizontal_scale" && (
          <>
            <label>
              Operação
              <select
                value={String(parameters.operation)}
                onChange={(event) => set("operation", event.target.value)}
              >
                <option value="add">Adicionar nó</option>
                <option value="remove">Retirar nó</option>
              </select>
            </label>
            {parameters.operation === "remove" ? (
              <label>
                Nó
                <select
                  value={String(parameters.server_id ?? "")}
                  onChange={(event) => set("server_id", event.target.value)}
                >
                  {Object.keys(state?.nodes ?? {}).map((id) => (
                    <option key={id}>{id}</option>
                  ))}
                </select>
              </label>
            ) : (
              <>
                <label>
                  Latitude
                  <input
                    type="text"
                    inputMode="decimal"
                    value={String(parameters.latitude ?? "")}
                    onChange={(event) =>
                      set("latitude", event.target.value)
                    }
                  />
                </label>
                <label>
                  Longitude
                  <input
                    type="text"
                    inputMode="decimal"
                    value={String(parameters.longitude ?? "")}
                    onChange={(event) =>
                      set("longitude", event.target.value)
                    }
                  />
                </label>
                <button type="button" className="button button-secondary management-pick-button" onClick={onPickLocation}>Selecionar posição no mapa</button>
              </>
            )}
          </>
        )}
        {action.action_type === "vertical_scale" && (
          <>
            <label>
              Nó
              <select
                value={String(
                  parameters.server_id ??
                    Object.keys(state?.nodes ?? {})[0] ??
                    "",
                )}
                onChange={(event) => set("server_id", event.target.value)}
              >
                {Object.keys(state?.nodes ?? {}).map((id) => (
                  <option key={id}>{id}</option>
                ))}
              </select>
            </label>
            <label>
              Novo tier
              <select
                value={String(parameters.tier)}
                onChange={(event) => set("tier", event.target.value)}
              >
                {["standard", "pro", "enterprise"].map((tier) => (
                  <option key={tier}>{tier}</option>
                ))}
              </select>
            </label>
          </>
        )}
        {action.action_type === "price_adjustment" && (
          <label>
            Preço mensal (USD)
            <input
              type="text"
              inputMode="decimal"
              value={String(parameters.monthly_price_usd ?? "")}
              onChange={(event) =>
                set("monthly_price_usd", event.target.value)
              }
            />
          </label>
        )}
        {action.action_type === "cache_upgrade" && (
          <>
            <label>
              Nó
              <select
                value={String(
                  parameters.server_id ??
                    Object.keys(state?.nodes ?? {})[0] ??
                    "",
                )}
                onChange={(event) => set("server_id", event.target.value)}
              >
                {Object.keys(state?.nodes ?? {}).map((id) => (
                  <option key={id}>{id}</option>
                ))}
              </select>
            </label>
            <label>
              Nível
              <select
                value={String(parameters.level)}
                onChange={(event) => set("level", Number(event.target.value))}
              >
                {[1, 2, 3].map((level) => (
                  <option key={level}>{level}</option>
                ))}
              </select>
            </label>
          </>
        )}
        {action.action_type === "load_balancing" && (
          <label>
            Política
            <select
              value={String(parameters.policy)}
              onChange={(event) => set("policy", event.target.value)}
            >
              <option value="nearest-healthy">nearest-healthy</option>
              <option value="least-utilized">least-utilized</option>
              <option value="hybrid-latency-capacity">
                hybrid-latency-capacity
              </option>
            </select>
          </label>
        )}
        {action.action_type === "metadata_upgrade" && (
          <label>
            Tier de metadados
            <select
              value={String(parameters.tier)}
              onChange={(event) => set("tier", event.target.value)}
            >
              <option value="linear">linear</option>
              <option value="indexed">indexed</option>
              <option value="read-replica">read-replica simulado</option>
            </select>
          </label>
        )}
      </div>
      <h3 className="action-form__section-title">Impacto previsto</h3>
      <div className="action-form__impact">
        <span>
          Investimento inicial <b>{previewInvestment === undefined ? "Calculando…" : formatUsd(previewInvestment)}</b>
        </span>
        <span>
          Impacto recorrente <b>{previewRecurring === undefined ? "Calculando…" : formatUsd(previewRecurring)}/mês</b>
        </span>
        <div className="action-form__outcomes">
          <div><strong>Efeitos</strong><ul>{action.effects.map((effect) => <li key={effect}>{effect}</li>)}</ul></div>
          <div><strong>Compromissos</strong><ul>{action.tradeoffs.map((tradeoff) => <li key={tradeoff}>{tradeoff}</li>)}</ul></div>
        </div>
      </div>
      <div className="action-form__footer">
        <button className="button button-secondary" type="button" onClick={onCancel}>Cancelar</button>
        <button className="button button-primary" type="button" disabled={busy || !preview || Boolean(previewError)} onClick={onConfirm}>{busy ? "Aplicando…" : "Confirmar decisão"}</button>
      </div>
    </div>
  );
}

function Kpi({
  icon,
  label,
  value,
  detail,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  detail: string;
  tone: "cyan" | "orange" | "green" | "red";
}) {
  return (
    <article className={`management-kpi management-kpi--${tone}`}>
      <span>{icon}</span>
      <div>
        <small>{label}</small>
        <strong>{value}</strong>
        <em>{detail}</em>
      </div>
    </article>
  );
}

function InitialValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="management-initial-value">
      <small>{label}</small>
      <strong>{value}</strong>
    </div>
  );
}


function normalizeActionParameters(parameters: Record<string, unknown>) {
  const numericFields = new Set(["latitude", "longitude", "monthly_price_usd", "level"]);
  return Object.fromEntries(Object.entries(parameters).map(([key, value]) => {
    if (!numericFields.has(key) || typeof value !== "string") return [key, value];
    const normalized = value.trim().replace(",", ".");
    const numeric = Number(normalized);
    return [key, normalized && Number.isFinite(numeric) ? numeric : value];
  }));
}

function formatUsd(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(value);
}

function formatTime(value: number) {
  return new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(value * 1000);
}

function ClientInspector({
  client,
  servingServerId,
  servingServerCity,
}: {
  client: Overview["clients"][number];
  servingServerId: string | null;
  servingServerCity?: string;
}) {
  const history = Array.from(new Map((client.watch_history ?? []).map(item => [JSON.stringify(item), item])).values()).reverse().slice(0, 6);
  const latest = history[0];
  return (
    <div className="node-inspector node-inspector--client">
      <div>
        <p className="eyebrow">CLIENT INSPECTOR</p>
        <strong>{client.client_id} · {client.city}</strong>
        <small>
          {client.blacklist_permanent ? "cliente bloqueado" : client.active ? "participante ativo" : "cliente saiu"} · {client.likes ?? 0} likes · {client.dislikes ?? 0} dislikes
        </small>
      </div>
      <span>
        <small>ultima entrega</small>
        <b>{latest ? `${Math.round(latest.latency_ms)} ms` : "—"}</b>
      </span>
      <span>
        <small>videos assistidos</small>
        <b>{client.videos_consumed}</b>
      </span>
      <span>
        <small>feedback medio</small>
        <b>{client.feedback_score ? `${client.feedback_score}/100` : "sem nota"}</b>
      </span>
      <span>
        <small>latência média do feedback</small>
        <b>{client.feedback_latency_avg_ms ? `${Math.round(client.feedback_latency_avg_ms)} ms` : "sem dados"}</b>
      </span>
      <span>
        <small>servidor atual</small>
        <b>{servingServerId ? `${servingServerId}${servingServerCity ? ` · ${servingServerCity}` : ""}` : "sem entrega"}</b>
      </span>
      <div className="client-inspector__feedback">
        <small>
          Feedback gerado automaticamente pelo processo cliente a partir da latência observada.
        </small>
      </div>
      <div className="client-inspector__history">
        <small>historico recente de videos</small>
        {history.length ? history.map((item, index) => (
          <div key={`${item.chunk_id}-${item.at}-${index}`}>
            <span>{item.video_id} · chunk {item.chunk_number} · {item.liked === true ? "like" : item.liked === false ? "feedback" : "sem avaliação"}</span>
            <b>{Math.round(item.latency_ms)} ms · {formatTime(item.at)}</b>
          </div>
        )) : <em>nenhum video assistido nesta sessao</em>}
      </div>
    </div>
  );
}


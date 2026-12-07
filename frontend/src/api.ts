import type {
  Overview,
  ManagementActionDefinition,
  ManagementState,
  SimulationHistory,
  SimulationStatus,
  VideoChunk,
  WatermarkDemo,
  WatermarkDetection,
  ForensicInvestigation,
  ForensicStudio,
} from "./types";

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "/api").replace(
  /\/$/,
  "",
);
let csrfToken = "";

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      credentials: "same-origin",
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(csrfToken && options?.method && options.method !== "GET" ? { "X-CDN-CSRF": csrfToken } : {}),
        ...(options?.headers ?? {}),
      },
    });
  } catch {
    throw new Error(
      "Não foi possível conectar ao backend. Inicie o Flask com `python app.py` na porta 5000.",
    );
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && path !== "/auth/login") window.dispatchEvent(new Event("cdn-session-expired"));
    const detail = body.error ?? body.message ?? body.detail;
    const fieldDetails = body.errors && typeof body.errors === "object"
      ? ` ${Object.entries(body.errors as Record<string, unknown>).map(([field, value]) => `${field}: ${String(value)}`).join("; ")}`
      : "";
    const hint = body.hint ? ` ${body.hint}` : "";
    const prefix = response.status === 400 ? "Parâmetros inválidos." : `HTTP ${response.status}.`;
    throw new Error(`${prefix} ${detail ?? "A operação não foi aceita."}${fieldDetails}${hint}`.trim());
  }
  return body as T;
}

export const api = {
  authSession: async (): Promise<{ username: string; role: string } | null> => {
    const response = await fetch(`${API_BASE}/auth/session`, { credentials: "same-origin" });
    if (!response.ok) throw new Error("Sessão de operador necessária.");
    const session = await response.json() as {
      mode?: string;
      username?: string;
      role?: string;
      csrf?: string;
    };
    if (session.mode === "local") return null;
    if (!session.username || !session.role || !session.csrf) {
      throw new Error("Resposta de sessão inválida.");
    }
    csrfToken = session.csrf;
    return { username: session.username, role: session.role };
  },
  login: async (username: string, password: string) => {
    const session = await request<{ username: string; role: string; csrf: string }>("/auth/login", {
      method: "POST", body: JSON.stringify({ username, password }),
    });
    csrfToken = session.csrf;
    return session;
  },
  logout: async () => {
    await request("/auth/logout", { method: "POST" });
    csrfToken = "";
  },
  previewManagementAction: (payload: Record<string, unknown>) => request<{ investment_usd: number; recurring_delta_usd: number; rationale: string }>("/management/actions/preview", { method: "POST", body: JSON.stringify(payload) }),
  client: (id: string) => request<import("./types").Client>(`/clients/${encodeURIComponent(id)}`),
  overview: () => request<Overview>("/observability/overview"),
  realtimeUrl: () => `${API_BASE}/observability/realtime/stream`,
  status: () => request<SimulationStatus>("/control/simulation/status"),
  initialize: (payload: Record<string, unknown>) =>
    request<Record<string, unknown>>("/control/simulation/init", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateConfig: (payload: Record<string, unknown>) =>
    request<SimulationStatus>("/control/simulation/config", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  pause: () =>
    request<SimulationStatus>("/control/simulation/pause", { method: "POST" }),
  resume: () =>
    request<SimulationStatus>("/control/simulation/resume", { method: "POST" }),
  end: () =>
    request<{
      simulation_id: string;
      lifecycle: string;
      ended_at?: number;
      history: SimulationHistory;
    }>("/control/simulation/end", { method: "POST" }),
  history: (simulationId?: string) =>
    request<{ histories: SimulationHistory[] }>(
      `/observability/history${simulationId ? `?simulation_id=${encodeURIComponent(simulationId)}` : ""}`,
    ),
  scan: () =>
    request<{
      detected: unknown[];
      rejected: unknown[];
      blacklisted_total: number;
    }>("/monitor/scan", { method: "POST" }),
  stream: (clientId: string, chunk = 0) =>
    request<VideoChunk>(`/clients/${clientId}/stream?chunk=${chunk}`),
  createClient: (payload: Record<string, unknown>) =>
    request<Record<string, unknown>>("/clients", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  createServer: (payload: Record<string, unknown>) =>
    request<Record<string, unknown>>("/topology/servers", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  injectFault: (serverId: string, fault: Record<string, unknown>) =>
    request<Record<string, unknown>>(
      `/control/fault/${encodeURIComponent(serverId)}`,
      { method: "POST", body: JSON.stringify(fault) },
    ),
  resetMetrics: () =>
    request<Record<string, unknown>>("/control/metrics/reset", {
      method: "POST",
    }),
  verifyWatermark: (token: string) =>
    request<{
      valid: boolean;
      claim?: Record<string, unknown>;
      error?: string;
    }>("/security/watermark/verify", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
  detectWatermark: async (file: File): Promise<WatermarkDetection> => {
    const form = new FormData();
    form.append("file", file);
    const response = await fetch(`${API_BASE}/security/watermark/detect`, {
      method: "POST",
      credentials: "same-origin",
      headers: csrfToken ? { "X-CDN-CSRF": csrfToken } : undefined,
      body: form,
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok && !body.status) {
      throw new Error(body.error ?? `HTTP ${response.status}.`);
    }
    return body as WatermarkDetection;
  },
  investigateVideo: async (file: File): Promise<ForensicInvestigation> => {
    const form = new FormData();
    form.append("file", file);
    const response = await fetch(`${API_BASE}/monitor/investigations`, {
      method: "POST",
      credentials: "same-origin",
      headers: csrfToken ? { "X-CDN-CSRF": csrfToken } : undefined,
      body: form,
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}.`);
    return body as ForensicInvestigation;
  },
  reviewInvestigation: (id: string, decision: "ACCEPT" | "REJECT" | "INCONCLUSIVE") =>
    request<Record<string, unknown>>(`/monitor/investigations/${encodeURIComponent(id)}/review`, {
      method: "POST",
      body: JSON.stringify({ decision }),
    }),
  watermarkDemo: (payload: Record<string, unknown> = {}) =>
    request<WatermarkDemo>("/security/watermark/demo", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  forensicStudio: (payload: { algorithm: "qim3"; video_id?: string }) =>
    request<ForensicStudio>("/security/watermark/demo/forensic", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  forensicStudioStream: async (
    payload: { algorithm: "qim3"; video_id?: string },
    onStage: (stage: string, data: Record<string, unknown>) => void,
  ): Promise<ForensicStudio> => {
    const response = await fetch(`${API_BASE}/security/watermark/demo/forensic/stream`, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        ...(csrfToken ? { "X-CDN-CSRF": csrfToken } : {}),
      },
      body: JSON.stringify(payload),
    });
    if (response.status === 404) {
      throw new Error("A rota do Studio não existe no backend em execução. Reinicie o Flask na porta 5000 para carregar a versão atual.");
    }
    if (!response.ok || !response.body) throw new Error(`Falha ao iniciar o ensaio (HTTP ${response.status}).`);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let result: ForensicStudio | null = null;
    const receive = (line: string) => {
      if (!line.trim()) return;
      const event = JSON.parse(line) as { type: string; stage?: string; data?: Record<string, unknown>; message?: string };
      if (event.type === "error") throw new Error(event.message ?? "O ensaio falhou.");
      if (event.type === "stage" && event.stage) onStage(event.stage, event.data ?? {});
      if (event.type === "result") result = event.data as unknown as ForensicStudio;
    };
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        lines.forEach(receive);
      }
      receive(buffer + decoder.decode());
    } finally {
      reader.releaseLock();
    }
    if (!result) throw new Error("O backend encerrou o ensaio sem resultado.");
    return result;
  },
  watermarkCatalog: (query = "", limit = 20) =>
    request<{
      videos: Array<{ video_id: string; label: string }>;
      total: number;
      truncated: boolean;
    }>(`/security/watermark/catalog?query=${encodeURIComponent(query)}&limit=${limit}`),
  watermarkVideoUrl: (
    videoId = "cdn_sentinel_demo",
    variant: "original" | "watermarked" | "difference" = "original",
  ) =>
    `${API_BASE}/security/watermark/demo/video?video_id=${encodeURIComponent(videoId)}&variant=${variant}`,
  managementState: () => request<ManagementState>("/management/state"),
  managementActions: () =>
    request<{ actions: ManagementActionDefinition[] }>("/management/actions"),
  managementScenarios: () =>
    request<{ scenarios: Array<Record<string, unknown>> }>(
      "/management/scenarios",
    ),
  startManagementScenario: (scenarioId: string, seed?: number) =>
    request<ManagementState>("/management/scenarios/start", {
      method: "POST",
      body: JSON.stringify({ scenario_id: scenarioId, seed }),
    }),
  applyManagementAction: (payload: Record<string, unknown>) =>
    request<{ action: Record<string, unknown>; state: ManagementState }>(
      "/management/actions",
      { method: "POST", body: JSON.stringify(payload) },
    ),
  resetManagement: () =>
    request<ManagementState>("/management/reset", { method: "POST" }),
};


import { obj, type Data } from "./data";
const configuredApiBase = import.meta.env["VITE_API_BASE_URL"] ?? "/api";
export const API_BASE = configuredApiBase.replace(/\/+$/, "");
let csrf: string | undefined;
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public detail: Data = {},
  ) {
    super(message);
  }
}
export async function request<T = Data>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData))
    headers.set("Content-Type", "application/json");
  if (csrf && ["POST", "PUT", "PATCH", "DELETE"].includes(options.method ?? "GET"))
    headers.set("X-CDN-CSRF", csrf);
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError("Não foi possível conectar ao backend.", 0);
  }
  const contentType = response.headers.get("content-type") ?? "";
  const payload: unknown = contentType.includes("application/json") ? await response.json() : {};
  const data = obj(payload);
  if (!response.ok)
    throw new ApiError(
      typeof data["error"] === "string"
        ? data["error"]
        : `A API respondeu com erro ${response.status}.`,
      response.status,
      data,
    );
  if (!contentType.includes("application/json"))
    throw new ApiError(
      "O backend não retornou uma resposta JSON. Verifique a base da API.",
      response.status,
    );
  return payload as T;
}
export const mutate = (path: string, body?: unknown, method = "POST") =>
  request(path, {
    method,
    ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }),
  });
export async function session() {
  try {
    const data = await request("/auth/session");
    csrf = typeof data["csrf"] === "string" ? data["csrf"] : undefined;
    return data;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return { local: true };
    throw error;
  }
}
export async function login(username: string, password: string) {
  const data = await mutate("/auth/login", { username, password });
  csrf = typeof data["csrf"] === "string" ? data["csrf"] : undefined;
  return data;
}
export async function logout() {
  await mutate("/auth/logout");
  csrf = undefined;
}
export const streamUrl = `${API_BASE}/observability/realtime/stream`;
// Existing endpoints remain accessible through this central client without rewriting their payloads.
export const api = { request, mutate, session, login, logout };

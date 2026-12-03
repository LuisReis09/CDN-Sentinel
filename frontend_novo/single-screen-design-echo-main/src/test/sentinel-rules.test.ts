import { describe, expect, it, vi, afterEach } from "vitest";
import {
  blacklistConfirmed,
  MAX_UPLOAD_BYTES,
  mediaUrl,
  robustnessState,
  time,
  timeLabel,
  validateUpload,
} from "@/lib/sentinel/data";
import { configuration } from "@/components/sentinel/controls";
import { request, session, mutate, login, logout } from "@/lib/sentinel/api";
afterEach(() => vi.restoreAllMocks());
describe("Integridade forense", () => {
  it("não declara resistência quando survives é false", () => {
    expect(robustnessState(false)).toBe("danger");
    expect(robustnessState(true)).toBe("success");
    expect(robustnessState(undefined)).toBe("neutral");
  });
  it("não conclui blacklist durante captura ou revisão pendente", () => {
    expect(
      blacklistConfirmed({ blacklisted_total: 0 }, [
        { type: "forensic_capture", decision: "PENDING_REVIEW" },
      ]),
    ).toBe(false);
  });
  it("conclui a etapa de blacklist apenas com total real ou propagação registrada", () => {
    expect(blacklistConfirmed({ blacklisted_total: 1 }, [])).toBe(true);
    expect(blacklistConfirmed({}, [{ type: "blacklist_propagated" }])).toBe(true);
  });
  it("impõe o limite de 64 MiB para upload", () => {
    expect(MAX_UPLOAD_BYTES).toBe(67108864);
    expect(() => validateUpload({ size: 67108864 })).not.toThrow();
    expect(() => validateUpload({ size: 67108865 })).toThrow("64 MiB");
  });
  it("não constrói URLs alternativas para mídias ausentes", () => {
    expect(mediaUrl(undefined)).toBeUndefined();
    expect(mediaUrl({ url: "/api/media/official.mp4" })).toBe("/api/media/official.mp4");
  });
  it("formata elapsed_seconds em mm:ss", () => {
    expect(timeLabel({ elapsed_seconds: 125 })).toBe("02:05");
  });
  it("exibe timestamps Unix do backend", () => {
    expect(time(1_700_000_000)).not.toBe("—");
  });
  it("mantém intervalo de tick entre 0.5 e 5 segundos", () => {
    const field = configuration.find((f) => f.key === "tick_interval_seconds");
    expect(field?.min).toBe(0.5);
    expect(field?.max).toBe(5);
  });
});
describe("Cliente central de API", () => {
  it("envia credentials same-origin em todas as chamadas", async () => {
    const fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { headers: { "Content-Type": "application/json" } }));
    await request("/monitor/status");
    expect(fetcher).toHaveBeenCalledWith(
      "/api/monitor/status",
      expect.objectContaining({ credentials: "same-origin" }),
    );
  });
  it("trata sessão 404 como modo acadêmico local", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("{}", { status: 404, headers: { "Content-Type": "application/json" } }),
    );
    expect(await session()).toEqual({ local: true });
  });
  it("preserva CSRF da sessão e remove após logout", async () => {
    const fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(
        async () =>
          new Response('{"csrf":"test-csrf"}', { headers: { "Content-Type": "application/json" } }),
      );
    await session();
    await mutate("/control/simulation/pause");
    const headers = fetcher.mock.calls.at(-1)?.[1]?.headers;
    expect(headers instanceof Headers && headers.get("X-CDN-CSRF")).toBe("test-csrf");
    await logout();
    await mutate("/control/simulation/resume");
    const after = fetcher.mock.calls.at(-1)?.[1]?.headers;
    expect(after instanceof Headers && after.has("X-CDN-CSRF")).toBe(false);
  });
  it("não define Content-Type manual em upload multipart", async () => {
    const fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { headers: { "Content-Type": "application/json" } }));
    const data = new FormData();
    data.append("file", new Blob(["video"]), "capture.mp4");
    await mutate("/security/watermark/detect", data);
    const headers = fetcher.mock.calls[0]?.[1]?.headers;
    expect(headers instanceof Headers && headers.has("Content-Type")).toBe(false);
  });
});

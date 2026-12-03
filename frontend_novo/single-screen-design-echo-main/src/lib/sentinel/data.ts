export type Data = Record<string, unknown>;
export const obj = (value: unknown): Data =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Data) : {};
export const list = (value: unknown): Data[] => (Array.isArray(value) ? value.map(obj) : []);
export const text = (value: unknown, fallback = "—"): string =>
  typeof value === "string" || typeof value === "number" ? String(value) : fallback;
export const num = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;
export const format = (value: unknown, unit = "") =>
  num(value) === undefined
    ? "—"
    : `${Number(value).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}${unit}`;
export const time = (value: unknown) => {
  // Operational telemetry uses Unix seconds, while a few imported records use
  // ISO timestamps.  Normalize both at this boundary so charts, timelines and
  // the replay all display the timestamp that the backend actually recorded.
  const date =
    typeof value === "number" && Number.isFinite(value)
      ? new Date(value * 1000)
      : typeof value === "string" && !Number.isNaN(Date.parse(value))
        ? new Date(value)
        : undefined;
  return date ? date.toLocaleTimeString("pt-BR") : "—";
};
export function timeLabel(row: Data) {
  const elapsed = num(row["elapsed_seconds"]);
  if (elapsed !== undefined)
    return `${Math.floor(elapsed / 60)
      .toString()
      .padStart(2, "0")}:${Math.floor(elapsed % 60)
      .toString()
      .padStart(2, "0")}`;
  return time(row["at"]);
}
export function robustnessState(value: unknown) {
  return value === true ? "success" : value === false ? "danger" : "neutral";
}
export function blacklistConfirmed(status: Data, events: Data[]) {
  return (
    (num(status["blacklisted_total"]) ?? 0) > 0 ||
    events.some(
      (e) => e["type"] === "blacklist_propagated" || e["event"] === "blacklist_propagated",
    )
  );
}
export const MAX_UPLOAD_BYTES = 64 * 1024 * 1024;
export function validateUpload(file: { size: number }) {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error("O vídeo excede o limite de 64 MiB.");
}
export function mediaUrl(variant: unknown): string | undefined {
  if (typeof variant === "string") return variant;
  const value = obj(variant)["url"];
  return typeof value === "string" ? value : undefined;
}

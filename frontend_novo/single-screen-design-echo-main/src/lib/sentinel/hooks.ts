import { useCallback, useEffect, useState } from "react";
import { request, streamUrl } from "./api";
import { obj, type Data } from "./data";
export function useResource(path: string, realtime = false) {
  const [data, setData] = useState<Data>({});
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const [live, setLive] = useState(false);
  const reload = useCallback(async () => {
    try {
      const value = await request(path);
      setData(value);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e : new Error("Falha ao carregar dados."));
    } finally {
      setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    let active = true;
    let source: EventSource | undefined;
    let connected = false;
    setLoading(true);
    setData({});
    setError(null);
    const load = async () => {
      try {
        const value = await request(path);
        if (active) {
          setData(value);
          setError(null);
        }
      } catch (e) {
        if (active) setError(e instanceof Error ? e : new Error("Falha ao carregar."));
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    if (realtime) {
      source = new EventSource(streamUrl);
      source.addEventListener("overview", (event: MessageEvent<string>) => {
        try {
          const next = obj(JSON.parse(event.data));
          if (active) {
            setData((previous) => ({ ...previous, ...next }));
            setError(null);
            setLoading(false);
            connected = true;
            setLive(true);
          }
        } catch {
          connected = false;
          setLive(false);
        }
      });
      source.onerror = () => {
        connected = false;
        setLive(false);
      };
    }
    const timer = realtime
      ? window.setInterval(() => {
          if (!connected) void load();
        }, 15000)
      : undefined;
    return () => {
      active = false;
      source?.close();
      if (timer) window.clearInterval(timer);
    };
  }, [path, realtime]);
  return { data, error, loading, live, reload };
}

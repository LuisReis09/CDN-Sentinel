import { useEffect, useState } from "react";
import { api } from "../api";
import type { Client } from "../types";

export function useClientDetail(id: string | null, updatedAt: number | null) {
  const [detail, setDetail] = useState<Client | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!id) { setDetail(null); return; }
    api.client(id).then(client => { if (!cancelled) setDetail(client); }).catch(() => { if (!cancelled) setDetail(null); });
    return () => { cancelled = true; };
  }, [id, updatedAt]);
  return detail?.client_id === id ? detail : null;
}

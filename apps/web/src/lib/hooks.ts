import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";

/** Busca dados e, opcionalmente, atualiza em intervalo ("tempo real" sem custo de infraestrutura). */
export function useApi<T>(path: string | null, opts: { refreshMs?: number } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const alive = useRef(true);
  const load = useCallback(async (silent = false) => {
    if (!path) return;
    if (!silent) setLoading(true);
    try { const d = await api<T>(path); if (alive.current) { setData(d); setError(null); } }
    catch (e) { if (alive.current) setError((e as Error).message); }
    finally { if (alive.current) setLoading(false); }
  }, [path]);
  useEffect(() => {
    alive.current = true;
    load();
    if (!opts.refreshMs) return () => { alive.current = false; };
    const t = setInterval(() => { if (document.visibilityState === "visible") load(true); }, opts.refreshMs);
    return () => { alive.current = false; clearInterval(t); };
  }, [load, opts.refreshMs]);
  return { data, error, loading, reload: load, setData };
}

export const brl = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const fmtDate = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";
export const timeAgo = (d: string | Date | null | undefined) => {
  if (!d) return "nunca";
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return "agora";
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  return `há ${Math.round(s / 86400)} d`;
};

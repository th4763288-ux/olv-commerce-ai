import { NavLink, Outlet, useNavigate } from "react-router";
import { useEffect, useState } from "react";
import {
  Activity, Bot, CheckSquare, Cog, DollarSign, FileUp, LayoutDashboard, LogOut, Menu, Package, Plug, Power, X,
} from "lucide-react";
import { api } from "../lib/api";
import { useApi } from "../lib/hooks";
import { Logo } from "../store/StoreLayout";

const NAV = [
  { to: "/admin", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/admin/aprovacoes", label: "Aprovações", icon: CheckSquare },
  { to: "/admin/produtos", label: "Produtos", icon: Package },
  { to: "/admin/importar", label: "Importar CSV", icon: FileUp },
  { to: "/admin/agentes", label: "Agentes", icon: Bot },
  { to: "/admin/fontes", label: "Fontes e links", icon: Plug },
  { to: "/admin/custos", label: "Custos", icon: DollarSign },
  { to: "/admin/atividades", label: "Atividades", icon: Activity },
  { to: "/admin/configuracoes", label: "Configurações", icon: Cog },
];

export function AdminLayout() {
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const { data: me, error } = useApi<{ role: string }>("/api/admin/me");
  const { data: settings, reload } = useApi<{ kill_switch: boolean }>(me ? "/api/admin/settings" : null, { refreshMs: 30_000 });
  useEffect(() => { document.title = "Painel · OLV Commerce AI"; }, []);
  if (error) return null;
  if (!me) return <div className="flex min-h-screen items-center justify-center text-silver-500">Carregando painel…</div>;

  const toggleKill = async () => {
    const next = !settings?.kill_switch;
    if (next && !confirm("Pausar TODOS os agentes agora?")) return;
    await api("/api/admin/settings", { method: "PUT", json: { kill_switch: next } });
    reload();
  };

  return (
    <div className="min-h-screen bg-ink-950">
      <aside className={`fixed inset-y-0 left-0 z-40 w-64 border-r border-white/[0.06] bg-ink-900 transition-transform lg:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="flex h-16 items-center justify-between px-5">
          <Logo size="sm" />
          <button className="lg:hidden" onClick={() => setOpen(false)} aria-label="Fechar menu"><X className="h-5 w-5" /></button>
        </div>
        <p className="px-5 pb-3 text-[10px] font-semibold uppercase tracking-[0.3em] text-gold-500">AI · Painel</p>
        <nav className="space-y-0.5 px-3">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} onClick={() => setOpen(false)} className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition ${isActive ? "bg-gradient-to-r from-gold-400/15 to-transparent text-gold-200" : "text-silver-400 hover:bg-white/[0.03] hover:text-silver-100"}`}>
              <Icon className="h-4 w-4" />{label}
            </NavLink>
          ))}
        </nav>
        <div className="absolute inset-x-0 bottom-0 space-y-2 p-3">
          <button onClick={toggleKill} className={`w-full ${settings?.kill_switch ? "btn-gold" : "btn-danger"}`}>
            <Power className="h-4 w-4" />{settings?.kill_switch ? "Retomar agentes" : "Pausar tudo"}
          </button>
          <div className="flex gap-2">
            <a href="/" target="_blank" className="btn-ghost flex-1 text-xs">Ver loja</a>
            <button className="btn-ghost text-xs" onClick={async () => { await api("/api/admin/logout", { method: "POST" }); nav("/admin/login"); }} aria-label="Sair"><LogOut className="h-4 w-4" /></button>
          </div>
        </div>
      </aside>
      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-white/[0.06] bg-ink-950/80 px-4 backdrop-blur lg:hidden">
          <button onClick={() => setOpen(true)} aria-label="Abrir menu"><Menu className="h-5 w-5" /></button>
          <Logo size="sm" />
        </header>
        {settings?.kill_switch && (
          <div className="border-b border-red-500/30 bg-red-500/10 px-6 py-2.5 text-sm text-red-200">Kill switch ativado: todos os agentes estão pausados.</div>
        )}
        <main className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8"><Outlet /></main>
      </div>
    </div>
  );
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-2xl font-semibold text-silver-100">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-silver-400">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

const STATUS: Record<string, [string, string]> = {
  pending: ["Aguardando", "bg-amber-400/10 text-amber-300 ring-amber-400/30"],
  approved: ["Aprovado", "bg-emerald-400/10 text-emerald-300 ring-emerald-400/30"],
  rejected: ["Rejeitado", "bg-red-400/10 text-red-300 ring-red-400/30"],
  archived: ["Arquivado", "bg-white/5 text-silver-400 ring-white/10"],
  valid: ["Link válido", "bg-emerald-400/10 text-emerald-300 ring-emerald-400/30"],
  invalid: ["Link inválido", "bg-red-400/10 text-red-300 ring-red-400/30"],
  unchecked: ["Não verificado", "bg-amber-400/10 text-amber-300 ring-amber-400/30"],
  ok: ["OK", "bg-emerald-400/10 text-emerald-300 ring-emerald-400/30"],
  error: ["Erro", "bg-red-400/10 text-red-300 ring-red-400/30"],
  running: ["Rodando", "bg-sky-400/10 text-sky-300 ring-sky-400/30"],
  queued: ["Na fila", "bg-white/5 text-silver-300 ring-white/10"],
  done: ["Concluído", "bg-emerald-400/10 text-emerald-300 ring-emerald-400/30"],
  dead: ["Falhou", "bg-red-400/10 text-red-300 ring-red-400/30"],
  info: ["Info", "bg-white/5 text-silver-300 ring-white/10"],
  warn: ["Aviso", "bg-amber-400/10 text-amber-300 ring-amber-400/30"],
};
export function StatusBadge({ s }: { s: string | null | undefined }) {
  const [label, cls] = STATUS[s ?? ""] ?? [s ?? "—", "bg-white/5 text-silver-400 ring-white/10"];
  return <span className={`badge ring-1 ${cls}`}>{label}</span>;
}

export function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-40 ${checked ? "bg-gradient-to-r from-gold-300 to-gold-500" : "bg-ink-600"}`}>
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`} />
    </button>
  );
}

export function Notice({ kind = "info", children }: { kind?: "info" | "error" | "ok"; children: React.ReactNode }) {
  const cls = { info: "border-gold-400/25 bg-gold-400/[0.06] text-gold-100", error: "border-red-500/30 bg-red-500/10 text-red-200", ok: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" }[kind];
  return <div className={`rounded-xl border px-4 py-3 text-sm ${cls}`}>{children}</div>;
}

export function Kpi({ label, value, hint, accent }: { label: string; value: React.ReactNode; hint?: string; accent?: boolean }) {
  return (
    <div className={`${accent ? "card-gold" : "card"} p-4`}>
      <p className="text-[11px] font-medium uppercase tracking-wider text-silver-500">{label}</p>
      <p className={`font-display mt-2 text-2xl font-semibold tabular-nums ${accent ? "text-gold" : "text-silver-100"}`}>{value}</p>
      {hint && <p className="mt-1 text-[11px] text-silver-500">{hint}</p>}
    </div>
  );
}

import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Download, Lock, Play } from "lucide-react";
import { api } from "../lib/api";
import { fmtDate, timeAgo, useApi } from "../lib/hooks";
import { Logo } from "../store/StoreLayout";
import { Kpi, Notice, PageHeader, StatusBadge, Toggle } from "./ui";

/* ───────── Login ───────── */
export function LoginPage() {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const nav = useNavigate();
  return (
    <div className="bg-grid relative flex min-h-screen items-center justify-center bg-ink-950 p-4">
      <div className="absolute top-1/4 h-72 w-72 rounded-full bg-gold-400/10 blur-3xl" />
      <form className="card-gold relative w-full max-w-sm space-y-5 p-8" onSubmit={async (e) => {
        e.preventDefault(); setErr(null);
        try { await api("/api/admin/login", { method: "POST", json: { password: pw } }); nav("/admin"); }
        catch (x) { setErr((x as Error).message); }
      }}>
        <Logo />
        <div>
          <h1 className="font-display text-xl font-semibold text-silver-100">Painel administrativo</h1>
          <p className="text-sm text-silver-400">OLV Commerce AI</p>
        </div>
        <div><label className="label" htmlFor="pw">Senha</label><input id="pw" type="password" autoFocus className="input" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
        {err && <Notice kind="error">{err}</Notice>}
        <button className="btn-gold w-full"><Lock className="h-4 w-4" /> Entrar</button>
      </form>
    </div>
  );
}

/* ───────── Importar CSV ───────── */
export function ImportPage() {
  const [csv, setCsv] = useState("");
  const [preview, setPreview] = useState<{ total: number; errors: { line: number; error: string }[]; preview: { title: string; sourceId: string; price: number | null }[] } | null>(null);
  const [result, setResult] = useState<{ created: number; updated: number; rejected: number; errors: { line: number; error: string }[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (dryRun: boolean) => {
    setBusy(true); setErr(null);
    try {
      const r = await api<never>("/api/admin/import/csv", { method: "POST", json: { csv, dryRun } });
      if (dryRun) { setPreview(r); setResult(null); } else { setResult(r); setPreview(null); }
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <>
      <PageHeader title="Importar CSV" subtitle="Cadastre vários produtos de uma vez — de planilhas, feeds de redes de afiliados ou listas próprias.">
        <a className="btn-ghost" href="/api/admin/import/template.csv"><Download className="h-4 w-4" /> Baixar modelo</a>
      </PageHeader>
      <div className="mb-4"><Notice>Colunas: titulo, marca, categoria, descricao, imagens (separadas por |), fonte (shopee, mercadolivre, amazon, olv-infra…), id_externo, url_produto, link_afiliado, preco, preco_original, comissao_pct, avaliacao, num_avaliacoes, vendas, gtin, disponivel, coletado_em, tipo, loja. Separador “;” ou “,”. Use apenas dados copiados das fontes oficiais.</Notice></div>
      <div className="card space-y-4 p-5">
        <input type="file" accept=".csv,text/csv" className="text-sm text-silver-400 file:mr-3 file:rounded-lg file:border-0 file:bg-gold-400/15 file:px-3 file:py-2 file:text-gold-200"
          onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); }} />
        <textarea className="input min-h-48 font-mono text-xs" placeholder="…ou cole o conteúdo do CSV aqui" value={csv} onChange={(e) => setCsv(e.target.value)} />
        <div className="flex gap-2">
          <button className="btn-ghost" disabled={busy || csv.length < 10} onClick={() => run(true)}>Pré-visualizar</button>
          <button className="btn-gold" disabled={busy || csv.length < 10} onClick={() => run(false)}>Importar</button>
        </div>
        {err && <Notice kind="error">{err}</Notice>}
        {preview && (
          <div className="space-y-2 text-sm">
            <p className="text-silver-300">{preview.total} produto(s) válidos · {preview.errors.length} linha(s) com erro</p>
            <ul className="space-y-1 text-xs text-silver-400">{preview.preview.map((p, i) => <li key={i}>• {p.title} — {p.sourceId} — {p.price ?? "sem preço"}</li>)}</ul>
            {preview.errors.map((e) => <p key={e.line} className="text-xs text-red-300">Linha {e.line}: {e.error}</p>)}
          </div>
        )}
        {result && (
          <div className="space-y-2">
            <Notice kind="ok">{result.created} novos (em Aprovações) · {result.updated} atualizados · {result.rejected} rejeitados automaticamente (concorrentes)</Notice>
            {result.errors.map((e) => <p key={e.line} className="text-xs text-red-300">Linha {e.line}: {e.error}</p>)}
          </div>
        )}
      </div>
    </>
  );
}

/* ───────── Agentes ───────── */
interface AgentRow { id: string; name: string; description: string; stage: number; implemented: boolean; enabled: boolean; intervalMinutes: number; lastRunAt: string | null; lastStatus: string | null; lastMessage: string | null }
interface Run { id: number; agentId: string; status: string; startedAt: string; finishedAt: string | null; error: string | null; summary: Record<string, unknown> | null }
interface Job { id: number; type: string; status: string; attempts: number; maxAttempts: number; lastError: string | null; createdAt: string; runAt: string }

export function AgentsPage() {
  const { data, reload } = useApi<{ agents: AgentRow[]; runs: Run[]; jobs: Job[] }>("/api/admin/agents", { refreshMs: 10_000 });
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const patch = async (id: string, body: object) => { setErr(null); try { await api(`/api/admin/agents/${id}`, { method: "PATCH", json: body }); reload(); } catch (e) { setErr((e as Error).message); } };
  const runNow = async (id: string) => { setBusy(id); setErr(null); try { await api(`/api/admin/agents/${id}/run`, { method: "POST" }); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); reload(); } };
  if (!data) return <p className="text-silver-500">Carregando…</p>;
  return (
    <>
      <PageHeader title="Agentes" subtitle="Cada agente roda sozinho no intervalo definido, na nuvem — sem depender do seu computador ou do Claude." />
      {err && <div className="mb-4"><Notice kind="error">{err}</Notice></div>}
      <div className="grid gap-3 md:grid-cols-2">
        {data.agents.map((a) => (
          <div key={a.id} className={`card p-5 ${!a.implemented ? "opacity-60" : ""}`}>
            <div className="flex items-start gap-3">
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <h3 className="font-display font-semibold text-silver-100">{a.name}</h3>
                  {!a.implemented && <span className="badge bg-white/5 text-silver-400 ring-1 ring-white/10">Etapa {a.stage}</span>}
                  {a.lastStatus && <StatusBadge s={a.lastStatus} />}
                </div>
                <p className="mt-1 text-sm text-silver-400">{a.description}</p>
              </div>
              <Toggle label={`Ativar ${a.name}`} checked={a.enabled} disabled={!a.implemented} onChange={(v) => patch(a.id, { enabled: v })} />
            </div>
            {a.implemented && (
              <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-silver-400">
                <label className="flex items-center gap-2">A cada
                  <select className="input w-auto py-1 text-xs" value={a.intervalMinutes} onChange={(e) => patch(a.id, { intervalMinutes: Number(e.target.value) })}>
                    {[30, 60, 120, 240, 360, 720, 1440].map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} h`}</option>)}
                  </select>
                </label>
                <span>Última execução: {timeAgo(a.lastRunAt)}</span>
                <button className="btn-ghost ml-auto py-1.5 text-xs" disabled={busy === a.id} onClick={() => runNow(a.id)}><Play className="h-3.5 w-3.5" />{busy === a.id ? "Executando…" : "Executar agora"}</button>
              </div>
            )}
            {a.lastMessage && a.implemented && <p className="mt-3 truncate rounded-lg bg-ink-950/60 px-3 py-2 font-mono text-[11px] text-silver-500" title={a.lastMessage}>{a.lastMessage}</p>}
          </div>
        ))}
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <div className="card p-5">
          <h2 className="font-display mb-3 text-sm font-semibold text-silver-200">Execuções recentes</h2>
          <ul className="space-y-2 text-sm">
            {data.runs.map((r) => (
              <li key={r.id} className="flex items-center gap-3">
                <StatusBadge s={r.status} /><span className="flex-1 text-silver-300">{r.agentId}</span>
                <span className="text-xs text-silver-500" title={r.error ?? JSON.stringify(r.summary)}>{fmtDate(r.startedAt)}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="card p-5">
          <h2 className="font-display mb-3 text-sm font-semibold text-silver-200">Fila de tarefas</h2>
          <ul className="space-y-2 text-sm">
            {data.jobs.map((j) => (
              <li key={j.id} className="flex items-center gap-3">
                <StatusBadge s={j.status} /><span className="flex-1 text-silver-300">{j.type}</span>
                <span className="text-xs text-silver-500">{j.attempts}/{j.maxAttempts}</span>
                {j.status === "dead" && <button className="text-xs text-gold-300" onClick={async () => { await api(`/api/admin/jobs/${j.id}/retry`, { method: "POST" }); reload(); }}>Tentar de novo</button>}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}

/* ───────── Fontes ───────── */
interface SourceRow { id: string; name: string; kind: string; enabled: boolean; allowedHosts: string[]; affiliatePattern: string | null; priceMaxAgeHours: number; showPrice: boolean; adapter: string | null; notes: string | null }

function SourceCard({ s, onSaved }: { s: SourceRow; onSaved: () => void }) {
  const [f, setF] = useState({ hosts: s.allowedHosts.join(", "), pattern: s.affiliatePattern ?? "", age: s.priceMaxAgeHours, show: s.showPrice, enabled: s.enabled });
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const save = async () => {
    try {
      await api(`/api/admin/sources/${s.id}`, { method: "PATCH", json: {
        enabled: f.enabled, allowedHosts: f.hosts.split(",").map((h) => h.trim()).filter(Boolean),
        affiliatePattern: f.pattern || null, priceMaxAgeHours: Number(f.age), showPrice: f.show,
      } });
      setMsg({ kind: "ok", text: "Salvo. Os links desta fonte serão revalidados." }); onSaved();
    } catch (e) { setMsg({ kind: "error", text: (e as Error).message }); }
  };
  return (
    <div className="card space-y-3 p-5">
      <div className="flex items-center gap-2">
        <h3 className="font-display flex-1 font-semibold text-silver-100">{s.name}</h3>
        <span className="text-xs text-silver-500">{s.kind}</span>
        <Toggle label={`Ativar ${s.name}`} checked={f.enabled} onChange={(v) => setF({ ...f, enabled: v })} />
      </div>
      {s.notes && <p className="text-xs text-silver-400">{s.notes}</p>}
      <div><label className="label">Hosts permitidos (separados por vírgula)</label><input className="input" value={f.hosts} onChange={(e) => setF({ ...f, hosts: e.target.value })} /></div>
      <div><label className="label">Padrão obrigatório no link (regex)</label><input className="input font-mono text-xs" value={f.pattern} onChange={(e) => setF({ ...f, pattern: e.target.value })} /></div>
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm text-silver-300"><Toggle label="Exibir preço" checked={f.show} onChange={(v) => setF({ ...f, show: v })} /> Exibir preço</label>
        <label className="flex items-center gap-2 text-sm text-silver-300">Preço vale por <input type="number" min={1} max={720} className="input w-20 py-1" value={f.age} onChange={(e) => setF({ ...f, age: Number(e.target.value) })} /> h</label>
        <button className="btn-gold ml-auto py-1.5" onClick={save}>Salvar</button>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
    </div>
  );
}

export function SourcesPage() {
  const { data, reload } = useApi<SourceRow[]>("/api/admin/sources");
  return (
    <>
      <PageHeader title="Fontes e links" subtitle="Regras que todo link de afiliado precisa cumprir para aparecer na loja." />
      <div className="mb-4"><Notice>Dica: depois que você entrar em cada programa, cole aqui um link de afiliado real seu e ajuste o padrão para exigir sua identificação (ex.: na Amazon, <code>tag=seutag-20</code>).</Notice></div>
      <div className="grid gap-3 lg:grid-cols-2">{data?.map((s) => <SourceCard key={s.id} s={s} onSaved={reload} />)}</div>
    </>
  );
}

/* ───────── Custos ───────── */
export function CostsPage() {
  const { data } = useApi<{ budget: { today: number; month: number; dailyLimit: number; monthlyLimit: number; pausedServices: string[] }; byService: { service: string; total: number; calls: number }[]; recent: { id: number; at: string; service: string; operation: string; costUsd: number }[] }>("/api/admin/costs", { refreshMs: 30_000 });
  if (!data) return <p className="text-silver-500">Carregando…</p>;
  const b = data.budget;
  const pct = b.monthlyLimit > 0 ? Math.min(100, (b.month / b.monthlyLimit) * 100) : 0;
  return (
    <>
      <PageHeader title="Custos" subtitle="Toda chamada a serviço pago passa pelo Guardião de Orçamento e é registrada aqui." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi accent label="Gasto hoje" value={`US$ ${b.today.toFixed(2)}`} hint={`Limite US$ ${b.dailyLimit.toFixed(2)}`} />
        <Kpi label="Gasto no mês" value={`US$ ${b.month.toFixed(2)}`} hint={`Limite US$ ${b.monthlyLimit.toFixed(2)}`} />
        <Kpi label="Uso do orçamento" value={`${pct.toFixed(0)}%`} />
        <Kpi label="Serviços pausados" value={b.pausedServices.length} hint={b.pausedServices.join(", ") || "nenhum"} />
      </div>
      {b.monthlyLimit === 0 && <div className="mt-4"><Notice>Modo custo zero: o orçamento está em US$ 0, então nenhum serviço pago pode ser chamado. Para liberar, aprove o custo e ajuste os limites em Configurações.</Notice></div>}
      <div className="card mt-4 p-5">
        <h2 className="font-display mb-3 text-sm font-semibold text-silver-200">Por serviço (mês)</h2>
        {data.byService.length === 0 ? <p className="text-sm text-silver-500">Nenhum gasto registrado. 👌</p> : (
          <ul className="space-y-2 text-sm">{data.byService.map((s) => <li key={s.service} className="flex justify-between"><span>{s.service} · {s.calls} chamadas</span><span className="tabular-nums">US$ {s.total.toFixed(4)}</span></li>)}</ul>
        )}
      </div>
    </>
  );
}

/* ───────── Atividades ───────── */
export function ActivityPage() {
  const [level, setLevel] = useState("");
  const { data } = useApi<{ id: number; at: string; actor: string; action: string; level: string; message: string }[]>(`/api/admin/activity${level ? `?level=${level}` : ""}`, { refreshMs: 15_000 });
  return (
    <>
      <PageHeader title="Atividades" subtitle="Registro de tudo que os agentes e você fizeram.">
        {[["", "Tudo"], ["warn", "Avisos"], ["error", "Erros"]].map(([v, l]) => <button key={v} onClick={() => setLevel(v!)} className={level === v ? "btn-gold py-1.5" : "btn-ghost py-1.5"}>{l}</button>)}
      </PageHeader>
      <div className="card divide-y divide-white/[0.05]">
        {data?.map((a) => (
          <div key={a.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
            <span className="w-24 shrink-0 text-xs text-silver-500">{fmtDate(a.at)}</span>
            <StatusBadge s={a.level} />
            <span className="w-36 shrink-0 truncate text-xs text-silver-500">{a.actor}</span>
            <span className="flex-1 text-silver-300">{a.message}</span>
          </div>
        ))}
        {data?.length === 0 && <p className="p-5 text-sm text-silver-500">Sem registros.</p>}
      </div>
    </>
  );
}

/* ───────── Configurações ───────── */
interface SettingsT {
  kill_switch: boolean; require_product_approval: boolean; require_video_approval: boolean; max_products_per_day: number; max_videos_per_day: number;
  budget_daily_usd: number; budget_monthly_usd: number; link_recheck_hours: number; store_name: string; store_tagline: string; store_whatsapp: string;
  competitor_blocklist: string[]; research_feeds: { sourceId: string; url: string }[]; research_keywords: string[]; paused_services: string[];
}

export function SettingsPage() {
  const { data, setData } = useApi<SettingsT>("/api/admin/settings");
  const [s, setS] = useState<SettingsT | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  useEffect(() => { if (data) setS(data); }, [data]);
  if (!s) return <p className="text-silver-500">Carregando…</p>;
  const set = <K extends keyof SettingsT>(k: K, v: SettingsT[K]) => setS({ ...s, [k]: v });
  const list = (v: string) => v.split("\n").map((x) => x.trim()).filter(Boolean);
  const save = async () => {
    setMsg(null);
    try { const r = await api<SettingsT>("/api/admin/settings", { method: "PUT", json: s }); setData(r); setMsg({ kind: "ok", text: "Configurações salvas." }); }
    catch (e) { setMsg({ kind: "error", text: (e as Error).message }); }
  };
  const numInput = (k: keyof SettingsT, step = 1) => (
    <input type="number" min={0} step={step} className="input" value={s[k] as number} onChange={(e) => set(k, Number(e.target.value) as never)} />
  );
  return (
    <>
      <PageHeader title="Configurações" subtitle="Limites, orçamento, aprovações e dados da loja."><button className="btn-gold" onClick={save}>Salvar</button></PageHeader>
      {msg && <div className="mb-4"><Notice kind={msg.kind}>{msg.text}</Notice></div>}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card space-y-4 p-5">
          <h2 className="font-display text-sm font-semibold text-gold-200">Controle e aprovação</h2>
          <label className="flex items-center justify-between text-sm">Pausar todos os agentes (kill switch)<Toggle label="kill switch" checked={s.kill_switch} onChange={(v) => set("kill_switch", v)} /></label>
          <label className="flex items-center justify-between text-sm">Aprovar produtos manualmente<Toggle label="aprovar produtos" checked={s.require_product_approval} onChange={(v) => set("require_product_approval", v)} /></label>
          <label className="flex items-center justify-between text-sm">Aprovar vídeos manualmente<Toggle label="aprovar vídeos" checked={s.require_video_approval} onChange={(v) => set("require_video_approval", v)} /></label>
          <p className="text-xs text-silver-500">Produtos encontrados por agentes sempre passam por aprovação nesta fase.</p>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Produtos novos/dia</label>{numInput("max_products_per_day")}</div>
            <div><label className="label">Vídeos/dia</label>{numInput("max_videos_per_day")}</div>
            <div><label className="label">Revalidar links (h)</label>{numInput("link_recheck_hours")}</div>
          </div>
        </div>
        <div className="card space-y-4 p-5">
          <h2 className="font-display text-sm font-semibold text-gold-200">Orçamento de APIs pagas</h2>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Limite diário (US$)</label>{numInput("budget_daily_usd", 0.5)}</div>
            <div><label className="label">Limite mensal (US$)</label>{numInput("budget_monthly_usd", 1)}</div>
          </div>
          <Notice>Com limite 0, nenhum serviço pago é chamado. Nenhum serviço pago será integrado sem sua aprovação prévia do custo.</Notice>
          {s.paused_services.length > 0 && (
            <div className="flex items-center gap-3 text-sm"><span className="flex-1">Pausados por limite: {s.paused_services.join(", ")}</span>
              <button className="btn-ghost py-1.5 text-xs" onClick={() => set("paused_services", [])}>Liberar</button></div>
          )}
        </div>
        <div className="card space-y-4 p-5">
          <h2 className="font-display text-sm font-semibold text-gold-200">Loja</h2>
          <div><label className="label">Nome da loja</label><input className="input" value={s.store_name} onChange={(e) => set("store_name", e.target.value)} /></div>
          <div><label className="label">Frase de apresentação</label><input className="input" value={s.store_tagline} onChange={(e) => set("store_tagline", e.target.value)} /></div>
          <div><label className="label">WhatsApp (DDI + DDD + número, só dígitos)</label><input className="input" placeholder="5511999999999" value={s.store_whatsapp} onChange={(e) => set("store_whatsapp", e.target.value.replace(/\D/g, ""))} /></div>
        </div>
        <div className="card space-y-4 p-5">
          <h2 className="font-display text-sm font-semibold text-gold-200">Pesquisa</h2>
          <div><label className="label">Concorrentes da OLV Infra (um por linha) — rejeitados automaticamente</label>
            <textarea className="input min-h-20" defaultValue={s.competitor_blocklist.join("\n")} onBlur={(e) => set("competitor_blocklist", list(e.target.value))} /></div>
          <div><label className="label">Palavras-chave (usadas quando as APIs forem liberadas)</label>
            <textarea className="input min-h-20" defaultValue={s.research_keywords.join("\n")} onBlur={(e) => set("research_keywords", list(e.target.value))} /></div>
          <div><label className="label">Feeds CSV (um por linha: fonte;url)</label>
            <textarea className="input min-h-16 font-mono text-xs" placeholder="lomadee;https://…/feed.csv" defaultValue={s.research_feeds.map((f) => `${f.sourceId};${f.url}`).join("\n")}
              onBlur={(e) => set("research_feeds", list(e.target.value).map((l) => { const [sourceId, ...u] = l.split(";"); return { sourceId: sourceId!.trim(), url: u.join(";").trim() }; }))} /></div>
        </div>
      </div>
    </>
  );
}

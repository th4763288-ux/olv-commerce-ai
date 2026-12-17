import { useState } from "react";
import { Check, ExternalLink, Plus, RefreshCw, X } from "lucide-react";
import { api } from "../lib/api";
import { brl, fmtDate, useApi } from "../lib/hooks";
import { Notice, PageHeader, StatusBadge } from "./ui";

interface Offer {
  id: number; sourceId: string; externalId: string; productUrl: string | null; affiliateUrl: string | null; price: number | null;
  commissionRate: number | null; linkStatus: string; linkError: string | null; linkCheckedAt: string | null; priceUpdatedAt: string | null;
}
interface Breakdown { score: number; missing: string[]; components: Record<string, { points: number; max: number; note: string }> }
interface Product {
  id: number; slug: string; title: string; brand: string | null; status: string; rejectReason: string | null; type: string;
  score: number | null; scoreBreakdown: Breakdown | null; images: string[]; category: string | null; origin: string;
  createdAt: string; offers: Offer[]; description: string | null;
}
interface List { items: Product[]; total: number; page: number; pageSize: number }
interface Source { id: string; name: string; kind: string }

const LABEL: Record<string, string> = { discount: "Desconto real", rating: "Avaliação", demand: "Procura", commission: "Comissão" };

function ScoreBars({ b }: { b: Breakdown | null }) {
  if (!b) return null;
  return (
    <div className="space-y-1.5">
      {Object.entries(b.components).map(([k, c]) => (
        <div key={k} className="grid grid-cols-[90px_1fr] items-center gap-2 text-xs" title={c.note}>
          <span className="text-silver-500">{LABEL[k] ?? k}</span>
          <div className="flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink-600">
              <div className="h-full rounded-full bg-gradient-to-r from-gold-500 to-gold-300" style={{ width: `${(c.points / c.max) * 100}%` }} />
            </div>
            <span className="w-28 truncate text-silver-400">{c.note}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function OfferRow({ o, onChange }: { o: Offer; onChange: () => void }) {
  const [url, setUrl] = useState(o.affiliateUrl ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(null); try { await fn(); onChange(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  return (
    <div className="rounded-xl border border-white/[0.06] bg-ink-950/50 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-silver-200">{o.sourceId}</span>
        <span className="text-xs text-silver-500">#{o.externalId}</span>
        <StatusBadge s={o.linkStatus} />
        <span className="ml-auto tabular-nums text-silver-200">{brl(o.price)}</span>
        {o.commissionRate != null && <span className="text-xs text-silver-500">{o.commissionRate}% comissão</span>}
      </div>
      {o.linkError && <p className="mt-1.5 text-xs text-red-300">{o.linkError}</p>}
      <div className="mt-2 flex gap-2">
        <input className="input py-1.5 text-xs" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Cole aqui seu link de afiliado" />
        {url !== (o.affiliateUrl ?? "") && <button className="btn-gold py-1.5 text-xs" disabled={busy} onClick={() => run(() => api(`/api/admin/offers/${o.id}`, { method: "PATCH", json: { affiliateUrl: url || null } }))}>Salvar</button>}
        <button className="btn-ghost py-1.5 text-xs" disabled={busy || !o.affiliateUrl} onClick={() => run(() => api(`/api/admin/offers/${o.id}/validate`, { method: "POST" }))}>
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} /> Validar
        </button>
        {o.productUrl && <a className="btn-ghost py-1.5 text-xs" href={o.productUrl} target="_blank" rel="noopener" aria-label="Abrir anúncio"><ExternalLink className="h-3.5 w-3.5" /></a>}
      </div>
      {err && <p className="mt-1.5 text-xs text-red-300">{err}</p>}
      <p className="mt-1.5 text-[11px] text-silver-500">Link verificado: {fmtDate(o.linkCheckedAt)} · Preço coletado: {fmtDate(o.priceUpdatedAt)}</p>
    </div>
  );
}

function ProductItem({ p, onChange, selectable, selected, onSelect }: { p: Product; onChange: () => void; selectable?: boolean; selected?: boolean; onSelect?: (v: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const setStatus = async (status: string) => {
    const reason = status === "rejected" ? prompt("Motivo da rejeição (opcional):") ?? undefined : undefined;
    await api(`/api/admin/products/${p.id}/status`, { method: "POST", json: { status, reason } });
    onChange();
  };
  const validLinks = p.offers.filter((o) => o.linkStatus === "valid").length;
  return (
    <div className="card p-4">
      <div className="flex gap-4">
        {selectable && <input type="checkbox" className="mt-1 accent-[#d4af37]" checked={selected} onChange={(e) => onSelect?.(e.target.checked)} aria-label="Selecionar" />}
        <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-white/95">{p.images[0] && <img src={p.images[0]} alt="" className="h-full w-full object-contain" referrerPolicy="no-referrer" />}</div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge s={p.status} />
            {p.type === "own" && <span className="badge bg-gold-400/10 text-gold-300 ring-1 ring-gold-400/30">Próprio</span>}
            <span className="text-xs text-silver-500">{p.category ?? "sem categoria"} · origem: {p.origin} · {fmtDate(p.createdAt)}</span>
          </div>
          <button onClick={() => setOpen(!open)} className="mt-1 text-left font-medium text-silver-100 hover:text-gold-200">{p.title}</button>
          {p.rejectReason && <p className="text-xs text-red-300">{p.rejectReason}</p>}
          <p className="mt-0.5 text-xs text-silver-500">{p.offers.length} oferta(s) · {validLinks} com link válido{p.status === "approved" && validLinks === 0 ? " — não aparece na loja até ter link válido" : ""}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <span className="font-display text-2xl font-semibold text-gold" title="Pontuação de oportunidade (0–100)">{p.score?.toFixed(0) ?? "—"}</span>
          <div className="flex gap-1.5">
            {p.status !== "approved" && <button className="btn-gold px-3 py-1.5 text-xs" onClick={() => setStatus("approved")}><Check className="h-3.5 w-3.5" /> Aprovar</button>}
            {p.status !== "rejected" && <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => setStatus("rejected")}><X className="h-3.5 w-3.5" /> Rejeitar</button>}
          </div>
        </div>
      </div>
      {open && (
        <div className="mt-4 grid gap-4 border-t border-white/[0.06] pt-4 lg:grid-cols-2">
          <div className="space-y-2">
            <p className="label">Pontuação</p>
            <ScoreBars b={p.scoreBreakdown} />
            {p.scoreBreakdown?.missing.length ? <p className="text-[11px] text-silver-500">Dados ausentes na fonte (não estimados): {p.scoreBreakdown.missing.join(", ")}</p> : null}
            {p.description && <p className="line-clamp-4 pt-2 text-xs text-silver-400">{p.description}</p>}
            {p.status === "approved" && <a href={`/p/${p.slug}`} target="_blank" className="inline-block pt-1 text-xs text-gold-300">Ver na loja →</a>}
          </div>
          <div className="space-y-2">
            <p className="label">Ofertas e links de afiliado</p>
            {p.offers.map((o) => <OfferRow key={o.id} o={o} onChange={onChange} />)}
          </div>
        </div>
      )}
    </div>
  );
}

export function ApprovalsPage() {
  const { data, reload } = useApi<List>("/api/admin/products?status=pending", { refreshMs: 30_000 });
  const [sel, setSel] = useState<Set<number>>(new Set());
  const bulk = async (status: "approved" | "rejected") => {
    await api("/api/admin/products/bulk-status", { method: "POST", json: { ids: [...sel], status } });
    setSel(new Set()); reload();
  };
  return (
    <>
      <PageHeader title="Aprovações" subtitle="Modo de aprovação manual: nada entra na loja sem o seu OK. Ordenado pela pontuação.">
        {sel.size > 0 && <>
          <button className="btn-gold" onClick={() => bulk("approved")}>Aprovar {sel.size}</button>
          <button className="btn-ghost" onClick={() => bulk("rejected")}>Rejeitar {sel.size}</button>
        </>}
      </PageHeader>
      <div className="mb-4"><Notice>Depois de aprovar, o produto só aparece na loja quando o link de afiliado for validado (automático a cada hora, ou clique em “Validar”).</Notice></div>
      {!data ? <p className="text-silver-500">Carregando…</p> : data.items.length === 0 ? <div className="card p-10 text-center text-silver-400">Nada aguardando aprovação. 🎉</div> : (
        <div className="space-y-3">
          {data.items.map((p) => (
            <ProductItem key={p.id} p={p} onChange={reload} selectable selected={sel.has(p.id)}
              onSelect={(v) => { const s = new Set(sel); if (v) s.add(p.id); else s.delete(p.id); setSel(s); }} />
          ))}
        </div>
      )}
    </>
  );
}

function NewProductForm({ onDone }: { onDone: () => void }) {
  const { data: sources } = useApi<Source[]>("/api/admin/sources");
  const { data: settings } = useApi<{ store_whatsapp: string }>("/api/admin/settings");
  const [f, setF] = useState({ title: "", brand: "", category: "Ferramentas", description: "", images: "", sourceId: "shopee", externalId: "", productUrl: "", affiliateUrl: "", price: "", commissionRate: "" });
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const own = f.sourceId === "olv-infra";
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg(null);
    const n = (v: string) => (v.trim() ? Number(v.replace(/\./g, "").replace(",", ".")) : null);
    const wa = settings?.store_whatsapp;
    if (own && !wa) { setMsg({ kind: "error", text: "Configure o WhatsApp da loja em Configurações antes de cadastrar produtos próprios." }); return; }
    try {
      await api("/api/admin/products", { method: "POST", json: {
        title: f.title, brand: f.brand || null, category: f.category || null, description: f.description || null,
        images: f.images.split(/\s+|\|/).map((s) => s.trim()).filter(Boolean), sourceId: f.sourceId,
        externalId: f.externalId || `manual-${Date.now()}`, productUrl: f.productUrl || null,
        affiliateUrl: own ? `https://wa.me/${wa}?text=${encodeURIComponent(`Olá! Quero um orçamento de: ${f.title}`)}` : f.affiliateUrl || null,
        price: own ? null : n(f.price), commissionRate: own ? null : n(f.commissionRate), type: own ? "own" : "affiliate",
        storeSlug: own ? "olv-infra" : "olv",
      } });
      setMsg({ kind: "ok", text: "Produto cadastrado. Ele está em Aprovações." });
      setF({ ...f, title: "", brand: "", description: "", images: "", externalId: "", productUrl: "", affiliateUrl: "", price: "", commissionRate: "" });
      onDone();
    } catch (err) { setMsg({ kind: "error", text: (err as Error).message }); }
  };
  return (
    <form onSubmit={submit} className="card-gold mb-6 grid gap-4 p-5 md:grid-cols-2">
      <div className="md:col-span-2"><label className="label">Título *</label><input required minLength={3} className="input" value={f.title} onChange={set("title")} /></div>
      <div><label className="label">Fonte *</label>
        <select className="input" value={f.sourceId} onChange={set("sourceId")}>{sources?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
      <div><label className="label">Categoria</label><input className="input" value={f.category} onChange={set("category")} /></div>
      <div><label className="label">Marca</label><input className="input" value={f.brand} onChange={set("brand")} /></div>
      {!own && <div><label className="label">ID do produto na loja</label><input className="input" value={f.externalId} onChange={set("externalId")} placeholder="ex.: MLB123, ASIN ou ID Shopee" /></div>}
      {!own && <div className="md:col-span-2"><label className="label">Link de afiliado (gerado no painel do programa)</label><input className="input" type="url" value={f.affiliateUrl} onChange={set("affiliateUrl")} placeholder="https://…" /></div>}
      {!own && <div><label className="label">Preço atual (R$) — copie da loja agora</label><input className="input" value={f.price} onChange={set("price")} inputMode="decimal" /></div>}
      {!own && <div><label className="label">Comissão (%) — do painel de afiliados</label><input className="input" value={f.commissionRate} onChange={set("commissionRate")} inputMode="decimal" /></div>}
      <div className="md:col-span-2"><label className="label">URLs das imagens (uma por linha)</label><textarea className="input min-h-16" value={f.images} onChange={set("images")} /></div>
      <div className="md:col-span-2"><label className="label">Descrição (só fatos da ficha oficial)</label><textarea className="input min-h-24" value={f.description} onChange={set("description")} /></div>
      {own && <div className="md:col-span-2"><Notice>Produto próprio da OLV Infra: o botão da loja vira “Pedir orçamento” e abre o WhatsApp configurado.</Notice></div>}
      {msg && <div className="md:col-span-2"><Notice kind={msg.kind}>{msg.text}</Notice></div>}
      <div className="md:col-span-2"><button className="btn-gold">Cadastrar produto</button></div>
    </form>
  );
}

export function ProductsPage() {
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [showNew, setShowNew] = useState(false);
  const { data, reload } = useApi<List>(`/api/admin/products?${new URLSearchParams({ ...(status ? { status } : {}), ...(q ? { q } : {}) })}`);
  return (
    <>
      <PageHeader title="Produtos" subtitle={data ? `${data.total} produto(s)` : undefined}>
        <button className="btn-gold" onClick={() => setShowNew(!showNew)}><Plus className="h-4 w-4" /> Novo produto</button>
      </PageHeader>
      {showNew && <NewProductForm onDone={reload} />}
      <div className="mb-4 flex flex-wrap gap-2">
        {[["", "Todos"], ["approved", "Aprovados"], ["pending", "Aguardando"], ["rejected", "Rejeitados"], ["archived", "Arquivados"]].map(([v, l]) => (
          <button key={v} onClick={() => setStatus(v!)} className={status === v ? "btn-gold py-1.5" : "btn-ghost py-1.5"}>{l}</button>
        ))}
        <input className="input ml-auto max-w-xs py-1.5" placeholder="Buscar por título" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {!data ? <p className="text-silver-500">Carregando…</p> : data.items.length === 0 ? <div className="card p-10 text-center text-silver-400">Nenhum produto. Cadastre manualmente ou importe um CSV.</div> : (
        <div className="space-y-3">{data.items.map((p) => <ProductItem key={p.id} p={p} onChange={reload} />)}</div>
      )}
    </>
  );
}

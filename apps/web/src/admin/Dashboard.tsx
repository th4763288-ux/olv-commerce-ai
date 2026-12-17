import { Link } from "react-router";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useApi, timeAgo } from "../lib/hooks";
import { Kpi, PageHeader, StatusBadge } from "./ui";

interface Dash {
  kpis: Record<string, number | null>;
  clicksByDay: { day: string; clicks: number }[];
  topProducts: { id: number; title: string; slug: string; clicks: number }[];
  agents: { id: string; name: string; enabled: boolean; implemented: boolean; stage: number; lastRunAt: string | null; lastStatus: string | null; intervalMinutes: number }[];
  activity: { id: number; at: string; actor: string; message: string; level: string }[];
  budget: { today: number; month: number; dailyLimit: number; monthlyLimit: number };
  queue: { queued: number; running: number; dead: number };
}

const usd = (n: number) => `US$ ${n.toFixed(2)}`;

export function DashboardPage() {
  const { data: d } = useApi<Dash>("/api/admin/dashboard", { refreshMs: 15_000 });
  if (!d) return <p className="text-silver-500">Carregando…</p>;
  const k = d.kpis;
  return (
    <>
      <PageHeader title="Dashboard" subtitle="Visão geral da operação. Atualiza sozinho a cada 15 segundos.">
        {(k.productsPending ?? 0) > 0 && <Link to="/admin/aprovacoes" className="btn-gold">{k.productsPending} aguardando aprovação</Link>}
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi accent label="Produtos na loja" value={k.productsApproved} hint={`${k.productsTotal} cadastrados no total`} />
        <Kpi label="Novos hoje" value={k.productsCreatedToday} hint={`${k.offersResearchedToday} ofertas com preço coletado hoje`} />
        <Kpi label="Cliques hoje" value={k.clicksToday} hint={`${k.uniqueVisitorsToday} visitantes únicos · ${k.clicksTotal} no total`} />
        <Kpi label="Links de afiliado" value={`${k.linksValid} ✓`} hint={`${k.linksInvalid} inválidos · ${k.linksUnchecked} aguardando verificação`} />
        <Kpi label="Comissões confirmadas" value="—" hint="Sem relatórios de conversão conectados ainda" />
        <Kpi label="Vídeos produzidos" value="—" hint="Estúdio de vídeo: Etapa 2" />
        <Kpi label="Vídeos publicados / views" value="—" hint="Redes sociais: Etapa 3" />
        <Kpi label="Gasto com APIs (mês)" value={usd(d.budget.month)} hint={`Limite: ${usd(d.budget.monthlyLimit)}/mês · ${usd(d.budget.dailyLimit)}/dia`} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <h2 className="font-display mb-4 text-sm font-semibold text-silver-200">Cliques nos links de afiliado · 14 dias</h2>
          <div className="h-56">
            <ResponsiveContainer>
              <AreaChart data={d.clicksByDay} margin={{ left: -20, right: 8, top: 4 }}>
                <defs>
                  <linearGradient id="gold" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#d4af37" stopOpacity={0.45} /><stop offset="100%" stopColor="#d4af37" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="day" tickFormatter={(v: string) => v.slice(8) + "/" + v.slice(5, 7)} tick={{ fill: "#6f7681", fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: "#6f7681", fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ background: "#141417", border: "1px solid rgba(212,175,55,0.3)", borderRadius: 12, fontSize: 12 }} labelStyle={{ color: "#c3c8d0" }} />
                <Area type="monotone" dataKey="clicks" name="Cliques" stroke="#e5c766" strokeWidth={2} fill="url(#gold)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card p-5">
          <h2 className="font-display mb-4 text-sm font-semibold text-silver-200">Mais clicados · 30 dias</h2>
          {d.topProducts.length === 0 ? <p className="text-sm text-silver-500">Ainda sem cliques.</p> : (
            <ol className="space-y-3">
              {d.topProducts.map((p, i) => (
                <li key={p.id} className="flex items-center gap-3 text-sm">
                  <span className="font-display w-5 text-gold-400">{i + 1}</span>
                  <a href={`/p/${p.slug}`} target="_blank" className="line-clamp-1 flex-1 text-silver-200 hover:text-gold-200">{p.title}</a>
                  <span className="tabular-nums text-silver-400">{p.clicks}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-silver-200">Agentes</h2>
            <span className="text-xs text-silver-500">Fila: {d.queue.queued} · rodando {d.queue.running} · falhas {d.queue.dead}</span>
          </div>
          <ul className="space-y-2.5">
            {d.agents.map((a) => (
              <li key={a.id} className="flex items-center gap-3 text-sm">
                <span className={`h-2 w-2 rounded-full ${!a.implemented ? "bg-silver-500/40" : a.enabled ? (a.lastStatus === "error" ? "bg-red-400" : "animate-pulse-dot bg-emerald-400") : "bg-silver-500"}`} />
                <span className="flex-1 text-silver-200">{a.name}</span>
                {a.implemented ? <span className="text-xs text-silver-500">{timeAgo(a.lastRunAt)}</span> : <span className="text-xs text-silver-500">Etapa {a.stage}</span>}
                {a.lastStatus && <StatusBadge s={a.lastStatus} />}
              </li>
            ))}
          </ul>
        </div>
        <div className="card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-silver-200">Atividade recente</h2>
            <Link to="/admin/atividades" className="text-xs text-gold-300">Ver tudo</Link>
          </div>
          <ul className="space-y-2.5">
            {d.activity.map((a) => (
              <li key={a.id} className="flex gap-3 text-sm">
                <span className="w-14 shrink-0 text-xs text-silver-500">{timeAgo(a.at)}</span>
                <span className={`flex-1 ${a.level === "error" ? "text-red-300" : a.level === "warn" ? "text-amber-200" : "text-silver-300"}`}>
                  <span className="text-silver-500">{a.actor}</span> · {a.message}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}

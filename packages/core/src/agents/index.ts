import { and, desc, eq, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { DB } from "../db/client.js";
import { agentRuns, agents, clicks, offers, products, sources } from "../db/schema.js";
import { countProductsCreatedToday, rescoreProduct, upsertItem } from "../catalog.js";
import { parseProductsCsv } from "../importers/csv.js";
import { checkLinkNetwork, checkLinkStatic } from "../links.js";
import { getSettings } from "../lib/settings.js";
import { logActivity } from "../lib/log.js";
import { notify } from "../lib/notify.js";
import { pruneJobs } from "../queue.js";

export interface AgentContext { db: DB; fetch: typeof fetch; agentId: string }
export type AgentHandler = (ctx: AgentContext) => Promise<Record<string, unknown>>;

export interface AgentDef {
  id: string; name: string; description: string; stage: number; implemented: boolean;
  defaultEnabled: boolean; defaultIntervalMinutes: number; handler?: AgentHandler;
}

/* ───────────── Agente de Pesquisa ───────────── */
const research: AgentHandler = async ({ db, fetch: f, agentId }) => {
  const s = await getSettings(db);
  const summary: Record<string, unknown> = { feeds: 0, items: 0, created: 0, updated: 0, rejected: 0, errors: [] as string[] };
  const errors = summary.errors as string[];
  let budget = Math.max(0, s.max_products_per_day - (await countProductsCreatedToday(db, "agent")));

  // 1) Feeds CSV de redes de afiliados (Lomadee, Awin etc.) configurados no painel.
  for (const feed of s.research_feeds) {
    summary.feeds = (summary.feeds as number) + 1;
    try {
      const res = await f(feed.url, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { items, errors: rowErrors } = parseProductsCsv(await res.text());
      rowErrors.slice(0, 5).forEach((e) => errors.push(`${feed.url} linha ${e.line}: ${e.error}`));
      for (const it of items) {
        it.sourceId = feed.sourceId;
        const [exists] = await db.select({ id: offers.id }).from(offers)
          .where(and(eq(offers.sourceId, feed.sourceId), eq(offers.externalId, it.externalId)));
        if (!exists && budget <= 0) continue; // limite diário de novos produtos
        try {
          const r = await upsertItem(db, it, `agente:${agentId}`, "agent");
          summary.items = (summary.items as number) + 1;
          if (r.created) { budget--; summary[r.status === "rejected" ? "rejected" : "created"] = (summary[r.status === "rejected" ? "rejected" : "created"] as number) + 1; }
          else summary.updated = (summary.updated as number) + 1;
        } catch (e) { errors.push(`${it.externalId}: ${(e as Error).message}`); }
      }
    } catch (e) { errors.push(`feed ${feed.url}: ${(e as Error).message}`); }
  }

  // 2) APIs oficiais de marketplaces: só rodam quando as credenciais existirem.
  const apiSources = await db.select().from(sources).where(and(eq(sources.enabled, true), sql`${sources.adapter} is not null`));
  const waiting: string[] = [];
  for (const src of apiSources) {
    // Nenhum adaptador de API está ativo nesta versão: aguardam aprovação das plataformas.
    waiting.push(src.name);
  }
  if (waiting.length) summary.aguardandoCredenciais = waiting;
  if ((summary.feeds as number) === 0) summary.note = "Nenhum feed configurado. Cadastre feeds em Configurações ou importe CSV.";
  return summary;
};

/* ───────────── Validador de Links ───────────── */
const linkValidator: AgentHandler = async ({ db, fetch: f, agentId }) => {
  const s = await getSettings(db);
  const cutoff = new Date(Date.now() - s.link_recheck_hours * 3_600_000);
  const due = await db.select().from(offers)
    .where(or(eq(offers.linkStatus, "unchecked"), isNull(offers.linkCheckedAt), lt(offers.linkCheckedAt, cutoff)))
    .limit(100);
  const srcRows = await db.select().from(sources);
  const srcMap = new Map(srcRows.map((x) => [x.id, x]));
  let valid = 0, invalid = 0;
  const broken: string[] = [];
  for (const o of due) {
    const src = srcMap.get(o.sourceId)!;
    const rules = { id: src.id, allowedHosts: src.allowedHosts, affiliatePattern: src.affiliatePattern };
    let r = checkLinkStatic(o.affiliateUrl, rules);
    if (r.ok && src.kind !== "own") r = await checkLinkNetwork(o.affiliateUrl!, rules, f);
    await db.update(offers).set({
      linkStatus: r.ok ? "valid" : "invalid", linkCheckedAt: new Date(), linkError: r.ok ? null : r.error,
    }).where(eq(offers.id, o.id));
    if (r.ok) valid++;
    else {
      invalid++;
      if (o.linkStatus === "valid") broken.push(`oferta #${o.id}: ${r.error}`);
      await logActivity(db, { actor: `agente:${agentId}`, action: "link.invalid", level: "warn", entity: "offer", entityId: o.id, message: r.error });
    }
  }
  if (broken.length) await notify(db, "Links de afiliado quebrados", `${broken.length} oferta(s) saíram da loja:\n${broken.slice(0, 10).join("\n")}`);
  return { checked: due.length, valid, invalid };
};

/* ───────────── Manutenção do catálogo ───────────── */
const maintenance: AgentHandler = async ({ db }) => {
  const recent = await db.select({ id: products.id }).from(products)
    .where(and(inArray(products.status, ["pending", "approved"]), gte(products.updatedAt, new Date(Date.now() - 2 * 86_400_000))));
  for (const p of recent) await rescoreProduct(db, p.id);
  const pruned = await pruneJobs(db);
  return { rescored: recent.length, prunedJobs: pruned };
};

/* ───────────── Relatório diário ───────────── */
const dailyReport: AgentHandler = async ({ db }) => {
  const since = new Date(Date.now() - 86_400_000);
  const [pending] = await db.select({ n: sql<string>`count(*)` }).from(products).where(eq(products.status, "pending"));
  const [approved] = await db.select({ n: sql<string>`count(*)` }).from(products).where(eq(products.status, "approved"));
  const [clk] = await db.select({ n: sql<string>`count(*)` }).from(clicks).where(gte(clicks.createdAt, since));
  const [inv] = await db.select({ n: sql<string>`count(*)` }).from(offers).where(eq(offers.linkStatus, "invalid"));
  const fails = await db.select().from(agentRuns).where(and(eq(agentRuns.status, "error"), gte(agentRuns.startedAt, since))).orderBy(desc(agentRuns.startedAt));
  const body = [
    `Produtos na loja: ${approved?.n}`, `Aguardando sua aprovação: ${pending?.n}`,
    `Cliques nas últimas 24 h: ${clk?.n}`, `Links inválidos: ${inv?.n}`, `Falhas de agentes nas últimas 24 h: ${fails.length}`,
  ].join("\n");
  await notify(db, "Relatório diário OLV", body);
  return { sent: true };
};

export const AGENTS: AgentDef[] = [
  { id: "pesquisa", name: "Agente de Pesquisa", description: "Busca ofertas em feeds e APIs oficiais autorizadas, cadastra para aprovação e calcula o ranking.", stage: 1, implemented: true, defaultEnabled: true, defaultIntervalMinutes: 240, handler: research },
  { id: "validador-links", name: "Validador de Links", description: "Confere se cada link de afiliado é válido e contém sua identificação. Link inválido sai da loja.", stage: 1, implemented: true, defaultEnabled: true, defaultIntervalMinutes: 60, handler: linkValidator },
  { id: "manutencao", name: "Manutenção do Catálogo", description: "Recalcula pontuações e limpa a fila de tarefas antigas.", stage: 1, implemented: true, defaultEnabled: true, defaultIntervalMinutes: 360, handler: maintenance },
  { id: "relatorio", name: "Relatório Diário", description: "Envia um resumo diário (Telegram ou painel).", stage: 1, implemented: true, defaultEnabled: true, defaultIntervalMinutes: 1440, handler: dailyReport },
  { id: "estudio-video", name: "Estúdio de Vídeo", description: "Roteiro, narração, cenas e legendas para TikTok, Reels e Shorts.", stage: 2, implemented: false, defaultEnabled: false, defaultIntervalMinutes: 1440 },
  { id: "redes-sociais", name: "Agente de Redes Sociais", description: "Prepara e publica posts nas contas autorizadas.", stage: 3, implemented: false, defaultEnabled: false, defaultIntervalMinutes: 180 },
  { id: "metricas", name: "Agente de Métricas", description: "Coleta visualizações, curtidas, comentários e conversões.", stage: 3, implemented: false, defaultEnabled: false, defaultIntervalMinutes: 360 },
  { id: "otimizacao", name: "Agente de Otimização", description: "Analisa resultados e recomenda onde investir divulgação.", stage: 3, implemented: false, defaultEnabled: false, defaultIntervalMinutes: 1440 },
];

export const agentById = (id: string) => AGENTS.find((a) => a.id === id);

/** Executa um agente registrando início, fim, resultado e erro. */
export async function runAgent(db: DB, agentId: string, jobId?: number, fetchImpl: typeof fetch = fetch) {
  const def = agentById(agentId);
  if (!def?.handler) throw new Error(`Agente ${agentId} ainda não implementado`);
  const [run] = await db.insert(agentRuns).values({ agentId, jobId, status: "running" }).returning();
  try {
    const summary = await def.handler({ db, fetch: fetchImpl, agentId });
    await db.update(agentRuns).set({ status: "ok", summary, finishedAt: new Date() }).where(eq(agentRuns.id, run!.id));
    await db.update(agents).set({ lastRunAt: new Date(), lastStatus: "ok", lastMessage: JSON.stringify(summary).slice(0, 500) }).where(eq(agents.id, agentId));
    await logActivity(db, { actor: `agente:${agentId}`, action: "agent.run", message: `${def.name} concluído`, data: summary });
    return summary;
  } catch (e) {
    const msg = (e as Error).message;
    await db.update(agentRuns).set({ status: "error", error: msg, finishedAt: new Date() }).where(eq(agentRuns.id, run!.id));
    await db.update(agents).set({ lastRunAt: new Date(), lastStatus: "error", lastMessage: msg.slice(0, 500) }).where(eq(agents.id, agentId));
    await logActivity(db, { actor: `agente:${agentId}`, action: "agent.error", level: "error", message: msg });
    throw e;
  }
}

import type { FastifyInstance } from "fastify";
import { and, asc, desc, eq, gte, ilike, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  activityLog, agentRuns, agents, agentById, apiCosts, budgetStatus, categories, checkLinkNetwork, checkLinkStatic, clicks,
  CSV_TEMPLATE, DEFAULT_SETTINGS, enqueue, getSettings, incomingItemSchema, jobs, logActivity, notifications, offers,
  parseProductsCsv, priceHistory, products, runOnce, setProductStatus, setSettings, sources, upsertItem,
} from "@olv/core";

const ACTOR = "admin";
const startOfToday = () => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); return d; };
const num = (v: unknown) => Number(v ?? 0);

export async function adminRoutes(app: FastifyInstance) {
  app.addHook("onRequest", app.requireAdmin);

  app.get("/me", async () => ({ role: "admin" }));

  /* ───────── Dashboard ───────── */
  app.get("/dashboard", async () => {
    const db = app.db;
    const today = startOfToday();
    const d14 = new Date(Date.now() - 13 * 86_400_000); d14.setUTCHours(0, 0, 0, 0);
    const d30 = new Date(Date.now() - 30 * 86_400_000);

    const byStatus = await db.select({ status: products.status, n: sql<number>`count(*)::int` }).from(products).groupBy(products.status);
    const st = Object.fromEntries(byStatus.map((r) => [r.status, r.n])) as Record<string, number>;
    const [createdToday] = await db.select({ n: sql<number>`count(*)::int` }).from(products).where(gte(products.createdAt, today));
    const [researchedToday] = await db.select({ n: sql<number>`count(distinct ${offers.id})::int` }).from(priceHistory)
      .innerJoin(offers, eq(offers.id, priceHistory.offerId)).where(gte(priceHistory.observedAt, today));
    const [clkToday] = await db.select({ n: sql<number>`count(*)::int`, u: sql<number>`count(distinct ${clicks.visitorHash})::int` }).from(clicks).where(gte(clicks.createdAt, today));
    const [clkTotal] = await db.select({ n: sql<number>`count(*)::int` }).from(clicks);
    const links = await db.select({ s: offers.linkStatus, n: sql<number>`count(*)::int` }).from(offers).groupBy(offers.linkStatus);

    const series = await db.select({ day: sql<string>`to_char(date_trunc('day', ${clicks.createdAt}), 'YYYY-MM-DD')`, n: sql<number>`count(*)::int` })
      .from(clicks).where(gte(clicks.createdAt, d14)).groupBy(sql`1`).orderBy(sql`1`);
    const seriesMap = new Map(series.map((r) => [r.day, r.n]));
    const clicksByDay = Array.from({ length: 14 }, (_, i) => {
      const day = new Date(d14.getTime() + i * 86_400_000).toISOString().slice(0, 10);
      return { day, clicks: seriesMap.get(day) ?? 0 };
    });

    const top = await db.select({ id: products.id, title: products.title, slug: products.slug, clicks: sql<number>`count(${clicks.id})::int` })
      .from(clicks).innerJoin(products, eq(products.id, clicks.productId)).where(gte(clicks.createdAt, d30))
      .groupBy(products.id).orderBy(desc(sql`count(${clicks.id})`)).limit(5);

    const agentList = await db.select().from(agents).orderBy(asc(agents.stage), asc(agents.id));
    const activity = await db.select().from(activityLog).orderBy(desc(activityLog.at)).limit(12);
    const budget = await budgetStatus(db);
    const [queue] = await db.select({
      queued: sql<number>`count(*) filter (where ${jobs.status} = 'queued')::int`,
      running: sql<number>`count(*) filter (where ${jobs.status} = 'running')::int`,
      dead: sql<number>`count(*) filter (where ${jobs.status} = 'dead')::int`,
    }).from(jobs);

    return {
      kpis: {
        productsApproved: st.approved ?? 0, productsPending: st.pending ?? 0, productsRejected: st.rejected ?? 0,
        productsTotal: Object.values(st).reduce((a, b) => a + b, 0),
        productsCreatedToday: createdToday?.n ?? 0, offersResearchedToday: researchedToday?.n ?? 0,
        clicksToday: clkToday?.n ?? 0, uniqueVisitorsToday: clkToday?.u ?? 0, clicksTotal: clkTotal?.n ?? 0,
        linksValid: links.find((l) => l.s === "valid")?.n ?? 0, linksInvalid: links.find((l) => l.s === "invalid")?.n ?? 0,
        linksUnchecked: links.find((l) => l.s === "unchecked")?.n ?? 0,
        videosProduced: null, videosPublished: null, views: null,
        commissionsEstimated: null, commissionsConfirmed: null,
      },
      clicksByDay, topProducts: top, agents: agentList, activity, budget, queue,
    };
  });

  /* ───────── Produtos ───────── */
  app.get("/products", async (req) => {
    const q = z.object({
      status: z.enum(["pending", "approved", "rejected", "archived"]).optional(), q: z.string().max(100).optional(),
      page: z.coerce.number().int().min(1).default(1),
    }).parse(req.query);
    const conds = [];
    if (q.status) conds.push(eq(products.status, q.status));
    if (q.q) conds.push(ilike(products.title, `%${q.q.replace(/[%_]/g, "")}%`));
    const where = conds.length ? and(...conds) : undefined;
    const [{ n }] = (await app.db.select({ n: sql<number>`count(*)::int` }).from(products).where(where)) as [{ n: number }];
    const rows = await app.db.select().from(products).where(where)
      .orderBy(q.status === "pending" ? desc(products.score) : desc(products.updatedAt)).limit(50).offset((q.page - 1) * 50);
    const offs = rows.length ? await app.db.select().from(offers).where(inArray(offers.productId, rows.map((r) => r.id))) : [];
    const cats = await app.db.select().from(categories);
    return {
      total: n, page: q.page, pageSize: 50,
      items: rows.map((p) => ({ ...p, category: cats.find((c) => c.id === p.categoryId)?.name ?? null, offers: offs.filter((o) => o.productId === p.id) })),
    };
  });

  app.get("/products/:id", async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const [p] = await app.db.select().from(products).where(eq(products.id, id));
    if (!p) return reply.code(404).send({ error: "Produto não encontrado" });
    const offs = await app.db.select().from(offers).where(eq(offers.productId, id));
    const hist = offs.length ? await app.db.select().from(priceHistory).where(inArray(priceHistory.offerId, offs.map((o) => o.id))).orderBy(asc(priceHistory.observedAt)) : [];
    return { ...p, offers: offs, priceHistory: hist };
  });

  app.post("/products", async (req) => {
    const item = incomingItemSchema.parse(req.body);
    const r = await upsertItem(app.db, item, ACTOR, "manual");
    return r;
  });

  app.patch("/products/:id", async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const body = z.object({
      title: z.string().min(3).max(300).optional(), brand: z.string().max(120).nullable().optional(),
      description: z.string().max(10_000).nullable().optional(), images: z.array(z.string().url()).max(12).optional(),
      categoryId: z.number().int().nullable().optional(),
    }).parse(req.body);
    const [p] = await app.db.update(products).set({ ...body, updatedAt: new Date() }).where(eq(products.id, id)).returning();
    if (!p) return reply.code(404).send({ error: "Produto não encontrado" });
    await logActivity(app.db, { actor: ACTOR, action: "product.updated", entity: "product", entityId: id, message: `"${p.title}" editado` });
    return p;
  });

  app.post("/products/:id/status", async (req) => {
    const id = Number((req.params as { id: string }).id);
    const b = z.object({ status: z.enum(["approved", "rejected", "archived", "pending"]), reason: z.string().max(300).optional() }).parse(req.body);
    return setProductStatus(app.db, id, b.status, ACTOR, b.reason);
  });

  app.post("/products/bulk-status", async (req) => {
    const b = z.object({ ids: z.array(z.number().int()).min(1).max(200), status: z.enum(["approved", "rejected", "archived"]) }).parse(req.body);
    for (const id of b.ids) await setProductStatus(app.db, id, b.status, ACTOR);
    return { updated: b.ids.length };
  });

  /* ───────── Ofertas / links ───────── */
  app.patch("/offers/:id", async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const b = z.object({
      affiliateUrl: z.string().url().nullable().optional(), price: z.number().positive().nullable().optional(),
      commissionRate: z.number().min(0).max(100).nullable().optional(), available: z.boolean().optional(),
    }).parse(req.body);
    const [cur] = await app.db.select().from(offers).where(eq(offers.id, id));
    if (!cur) return reply.code(404).send({ error: "Oferta não encontrada" });
    const patch: Partial<typeof offers.$inferInsert> = { ...b };
    if (b.affiliateUrl !== undefined && b.affiliateUrl !== cur.affiliateUrl) Object.assign(patch, { linkStatus: "unchecked", linkCheckedAt: null, linkError: null });
    if (b.price != null && b.price !== cur.price) {
      patch.priceUpdatedAt = new Date();
      await app.db.insert(priceHistory).values({ offerId: id, price: b.price });
    }
    const [o] = await app.db.update(offers).set(patch).where(eq(offers.id, id)).returning();
    await logActivity(app.db, { actor: ACTOR, action: "offer.updated", entity: "offer", entityId: id, message: "Oferta editada" });
    return o;
  });

  app.post("/offers/:id/validate", async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const [row] = await app.db.select({ o: offers, s: sources }).from(offers).innerJoin(sources, eq(sources.id, offers.sourceId)).where(eq(offers.id, id));
    if (!row) return reply.code(404).send({ error: "Oferta não encontrada" });
    const rules = { id: row.s.id, allowedHosts: row.s.allowedHosts, affiliatePattern: row.s.affiliatePattern };
    let r = checkLinkStatic(row.o.affiliateUrl, rules);
    if (r.ok && row.s.kind !== "own") r = await checkLinkNetwork(row.o.affiliateUrl!, rules);
    const [o] = await app.db.update(offers).set({ linkStatus: r.ok ? "valid" : "invalid", linkCheckedAt: new Date(), linkError: r.ok ? null : r.error })
      .where(eq(offers.id, id)).returning();
    await logActivity(app.db, { actor: ACTOR, action: r.ok ? "link.valid" : "link.invalid", level: r.ok ? "info" : "warn", entity: "offer", entityId: id, message: r.ok ? "Link validado" : r.error });
    return o;
  });

  /* ───────── Importação CSV ───────── */
  app.get("/import/template.csv", async (_req, reply) => {
    reply.header("content-disposition", 'attachment; filename="modelo-produtos-olv.csv"').type("text/csv; charset=utf-8");
    return "\uFEFF" + CSV_TEMPLATE;
  });

  app.post("/import/csv", async (req) => {
    const b = z.object({ csv: z.string().min(10).max(4_000_000), dryRun: z.boolean().default(false) }).parse(req.body);
    const { items, errors } = parseProductsCsv(b.csv);
    if (b.dryRun) return { preview: items.slice(0, 20), total: items.length, errors };
    const results = { created: 0, updated: 0, rejected: 0, errors: [...errors] as { line: number; error: string }[] };
    let line = 1;
    for (const it of items) {
      line++;
      try {
        const r = await upsertItem(app.db, it, ACTOR, "csv");
        if (r.status === "rejected" && r.created) results.rejected++; else if (r.created) results.created++; else results.updated++;
      } catch (e) {
        const msg = e instanceof z.ZodError ? e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") : (e as Error).message;
        results.errors.push({ line, error: msg });
      }
    }
    await logActivity(app.db, { actor: ACTOR, action: "import.csv", message: `Importação CSV: ${results.created} novos, ${results.updated} atualizados, ${results.rejected} rejeitados, ${results.errors.length} erros` });
    return results;
  });

  /* ───────── Agentes e fila ───────── */
  app.get("/agents", async () => {
    const list = await app.db.select().from(agents).orderBy(asc(agents.stage), asc(agents.id));
    const runs = await app.db.select().from(agentRuns).orderBy(desc(agentRuns.startedAt)).limit(40);
    const recentJobs = await app.db.select().from(jobs).orderBy(desc(jobs.createdAt)).limit(30);
    return { agents: list, runs, jobs: recentJobs };
  });

  app.patch("/agents/:id", async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const b = z.object({ enabled: z.boolean().optional(), intervalMinutes: z.number().int().min(15).max(10_080).optional() }).parse(req.body);
    const def = agentById(id);
    if (!def) return reply.code(404).send({ error: "Agente não encontrado" });
    if (b.enabled && !def.implemented) return reply.code(400).send({ error: `Este agente faz parte da Etapa ${def.stage} e ainda não foi implementado.` });
    const [a] = await app.db.update(agents).set(b).where(eq(agents.id, id)).returning();
    await logActivity(app.db, { actor: ACTOR, action: "agent.updated", entity: "agent", entityId: id, message: `${def.name}: ${b.enabled === undefined ? "" : b.enabled ? "ativado" : "desativado"}${b.intervalMinutes ? ` a cada ${b.intervalMinutes} min` : ""}` });
    return a;
  });

  /** "Executar agora": coloca na fila e já processa (limite de tempo curto, compatível com funções serverless). */
  app.post("/agents/:id/run", async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const def = agentById(id);
    if (!def?.implemented) return reply.code(400).send({ error: "Agente não implementado" });
    await enqueue(app.db, `agent:${id}`, { manual: true });
    await logActivity(app.db, { actor: ACTOR, action: "agent.manual_run", entity: "agent", entityId: id, message: `${def.name} executado manualmente` });
    return runOnce(app.db, { maxMs: 20_000 });
  });

  app.post("/jobs/:id/retry", async (req) => {
    const id = Number((req.params as { id: string }).id);
    await app.db.update(jobs).set({ status: "queued", runAt: new Date(), attempts: 0, lastError: null }).where(eq(jobs.id, id));
    return { ok: true };
  });

  /* ───────── Fontes ───────── */
  app.get("/sources", async () => app.db.select().from(sources).orderBy(asc(sources.name)));
  app.patch("/sources/:id", async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const b = z.object({
      enabled: z.boolean().optional(), allowedHosts: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+$/)).max(20).optional(),
      affiliatePattern: z.string().max(300).nullable().optional(), priceMaxAgeHours: z.number().int().min(1).max(720).optional(),
      showPrice: z.boolean().optional(),
    }).parse(req.body);
    if (b.affiliatePattern) { try { new RegExp(b.affiliatePattern); } catch { return reply.code(400).send({ error: "Padrão (regex) inválido" }); } }
    const [s] = await app.db.update(sources).set(b).where(eq(sources.id, id)).returning();
    if (!s) return reply.code(404).send({ error: "Fonte não encontrada" });
    // Regras mudaram: revalidar todos os links desta fonte.
    await app.db.update(offers).set({ linkStatus: "unchecked" }).where(eq(offers.sourceId, id));
    await logActivity(app.db, { actor: ACTOR, action: "source.updated", entity: "source", entityId: id, message: `Fonte ${s.name} atualizada; links serão revalidados` });
    return s;
  });

  /* ───────── Categorias ───────── */
  app.get("/categories", async () => app.db.select().from(categories).orderBy(asc(categories.sort)));

  /* ───────── Configurações ───────── */
  app.get("/settings", async () => getSettings(app.db));
  app.put("/settings", async (req) => {
    const shape = z.object({
      kill_switch: z.boolean(), require_product_approval: z.boolean(), require_video_approval: z.boolean(),
      max_products_per_day: z.number().int().min(0).max(10_000), max_videos_per_day: z.number().int().min(0).max(100),
      budget_daily_usd: z.number().min(0).max(1000), budget_monthly_usd: z.number().min(0).max(10_000),
      link_recheck_hours: z.number().int().min(1).max(168), store_name: z.string().min(2).max(60), store_tagline: z.string().max(160),
      store_whatsapp: z.string().regex(/^\d{0,15}$/, "Use só números, com DDI e DDD (ex.: 5511999999999)"),
      competitor_blocklist: z.array(z.string().trim().min(2).max(60)).max(200),
      research_feeds: z.array(z.object({ sourceId: z.string(), url: z.string().url() })).max(50),
      research_keywords: z.array(z.string().trim().min(2).max(60)).max(100),
      paused_services: z.array(z.string()).max(50),
    }).partial();
    const patch = shape.parse(req.body);
    await setSettings(app.db, patch);
    await logActivity(app.db, { actor: ACTOR, action: "settings.updated", message: `Configurações alteradas: ${Object.keys(patch).join(", ")}`, data: patch });
    return getSettings(app.db);
  });
  app.get("/settings/defaults", async () => DEFAULT_SETTINGS);

  /* ───────── Atividades, custos, notificações ───────── */
  app.get("/activity", async (req) => {
    const q = z.object({ level: z.enum(["info", "warn", "error"]).optional(), page: z.coerce.number().int().min(1).default(1) }).parse(req.query);
    return app.db.select().from(activityLog).where(q.level ? eq(activityLog.level, q.level) : undefined)
      .orderBy(desc(activityLog.at)).limit(100).offset((q.page - 1) * 100);
  });

  app.get("/costs", async () => {
    const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
    const byService = await app.db.select({ service: apiCosts.service, total: sql<string>`sum(${apiCosts.costUsd})`, calls: sql<number>`count(*)::int` })
      .from(apiCosts).where(gte(apiCosts.at, monthStart)).groupBy(apiCosts.service);
    const recent = await app.db.select().from(apiCosts).orderBy(desc(apiCosts.at)).limit(50);
    return { budget: await budgetStatus(app.db), byService: byService.map((r) => ({ ...r, total: num(r.total) })), recent };
  });

  app.get("/notifications", async () => app.db.select().from(notifications).orderBy(desc(notifications.at)).limit(50));
}

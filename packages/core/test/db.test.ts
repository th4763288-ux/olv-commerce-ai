import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { DB } from "../src/db/client.js";
import { agents, apiCosts, jobs, offers, priceHistory, products } from "../src/db/schema.js";
import { upsertItem, setProductStatus, priceVisible } from "../src/catalog.js";
import { claimNext, enqueue, failJob, recoverStale } from "../src/queue.js";
import { BudgetExceededError, KillSwitchError, guardedCall } from "../src/budget.js";
import { getSettings, setSettings } from "../src/lib/settings.js";
import { runOnce } from "../src/runner.js";
import { testDb } from "./helpers.js";

let db: DB;
beforeEach(async () => { db = await testDb(); });

const item = (o: Record<string, unknown> = {}) => ({
  title: "Furadeira de Impacto 650W", brand: "MarcaX", category: "Ferramentas", sourceId: "amazon", externalId: "B0TEST",
  affiliateUrl: "https://www.amazon.com.br/dp/B0TEST?tag=olv-20", price: 250, commissionRate: 5, ...o,
});

describe("catálogo", () => {
  it("produto novo entra aguardando aprovação, com oferta e histórico", async () => {
    const r = await upsertItem(db, item(), "teste", "csv");
    expect(r).toMatchObject({ created: true, status: "pending" });
    const [o] = await db.select().from(offers).where(eq(offers.id, r.offerId));
    expect(o).toMatchObject({ linkStatus: "unchecked", price: 250 });
    expect(await db.select().from(priceHistory)).toHaveLength(1);
  });
  it("rejeita concorrente da OLV Infra automaticamente", async () => {
    await setSettings(db, { competitor_blocklist: ["Concorrente Tintas"] });
    const r = await upsertItem(db, item({ title: "Tinta acrílica Concorrente Tintas 18L", externalId: "X1" }), "teste", "csv");
    expect(r.status).toBe("rejected");
    expect(r.reason).toContain("Concorrente Tintas");
  });
  it("reimportar atualiza a mesma oferta e revalida link alterado", async () => {
    const a = await upsertItem(db, item(), "teste", "csv");
    await db.update(offers).set({ linkStatus: "valid" }).where(eq(offers.id, a.offerId));
    const b = await upsertItem(db, item({ price: 200, affiliateUrl: "https://www.amazon.com.br/dp/B0TEST?tag=outra-20" }), "teste", "csv");
    expect(b).toMatchObject({ created: false, offerId: a.offerId });
    const [o] = await db.select().from(offers).where(eq(offers.id, a.offerId));
    expect(o).toMatchObject({ price: 200, linkStatus: "unchecked" });
  });
  it("aprovar registra data", async () => {
    const r = await upsertItem(db, item(), "teste", "csv");
    const p = await setProductStatus(db, r.productId, "approved", "admin");
    expect(p.approvedAt).toBeInstanceOf(Date);
  });
  it("preço vencido ou de fonte sem permissão não é exibido", () => {
    const fresh = { price: 10, priceUpdatedAt: new Date() };
    expect(priceVisible(fresh, { showPrice: true, priceMaxAgeHours: 24 })).toBe(true);
    expect(priceVisible(fresh, { showPrice: false, priceMaxAgeHours: 24 })).toBe(false);
    expect(priceVisible({ price: 10, priceUpdatedAt: new Date(Date.now() - 25 * 3_600_000) }, { showPrice: true, priceMaxAgeHours: 24 })).toBe(false);
  });
});

describe("fila", () => {
  it("dedupe impede tarefa duplicada", async () => {
    expect(await enqueue(db, "x", {}, { dedupeKey: "k" })).not.toBeNull();
    expect(await enqueue(db, "x", {}, { dedupeKey: "k" })).toBeNull();
  });
  it("falha faz retry com backoff e depois vai para dead", async () => {
    await enqueue(db, "x", {}, { maxAttempts: 2 });
    const j1 = (await claimNext(db))!;
    expect(await failJob(db, j1, "erro 1")).toBe("retry");
    expect(await claimNext(db)).toBeNull(); // backoff: ainda não está pronta
    await db.update(jobs).set({ runAt: new Date(0) }).where(eq(jobs.id, j1.id));
    const j2 = (await claimNext(db))!;
    expect(j2.attempts).toBe(2);
    expect(await failJob(db, j2, "erro 2")).toBe("dead");
  });
  it("recupera tarefa travada", async () => {
    await enqueue(db, "x");
    const j = (await claimNext(db))!;
    await db.update(jobs).set({ lockedAt: new Date(Date.now() - 3_600_000) }).where(eq(jobs.id, j.id));
    expect(await recoverStale(db)).toBe(1);
  });
});

describe("Guardião de Orçamento", () => {
  it("modo custo zero bloqueia qualquer chamada paga e pausa o serviço", async () => {
    let called = false;
    await expect(guardedCall(db, { service: "veo", operation: "video", estimatedUsd: 0.5 }, async () => { called = true; return { result: 1 }; }))
      .rejects.toBeInstanceOf(BudgetExceededError);
    expect(called).toBe(false);
    expect((await getSettings(db)).paused_services).toContain("veo");
  });
  it("dentro do limite executa e registra o custo", async () => {
    await setSettings(db, { budget_daily_usd: 1, budget_monthly_usd: 10 });
    const r = await guardedCall(db, { service: "llm", operation: "roteiro", estimatedUsd: 0.01 }, async () => ({ result: "ok", actualUsd: 0.008 }));
    expect(r).toBe("ok");
    const [c] = await db.select().from(apiCosts);
    expect(c!.costUsd).toBe(0.008);
  });
  it("kill switch bloqueia tudo", async () => {
    await setSettings(db, { kill_switch: true, budget_daily_usd: 5, budget_monthly_usd: 5 });
    await expect(guardedCall(db, { service: "llm", operation: "x", estimatedUsd: 0 }, async () => ({ result: 1 }))).rejects.toBeInstanceOf(KillSwitchError);
  });
});

describe("runner", () => {
  const okFetch = (async (u: string) => ({ status: 200, ok: true, url: String(u), text: async () => "" })) as unknown as typeof fetch;

  it("executa agentes vencidos uma vez e não repete antes do intervalo", async () => {
    const r1 = await runOnce(db, { fetchImpl: okFetch });
    expect(r1.enqueued.sort()).toEqual(["manutencao", "pesquisa", "relatorio", "validador-links"]);
    expect(r1.processed).toBe(4);
    const r2 = await runOnce(db, { fetchImpl: okFetch });
    expect(r2.enqueued).toEqual([]);
  });
  it("kill switch impede o ciclo", async () => {
    await setSettings(db, { kill_switch: true });
    expect((await runOnce(db)).killSwitch).toBe(true);
  });
  it("validador aprova link correto e reprova link sem tag", async () => {
    await db.update(agents).set({ enabled: false });
    await db.update(agents).set({ enabled: true }).where(eq(agents.id, "validador-links"));
    const good = await upsertItem(db, item(), "t", "csv");
    const bad = await upsertItem(db, item({ externalId: "B0BAD", affiliateUrl: "https://www.amazon.com.br/dp/B0BAD" }), "t", "csv");
    await runOnce(db, { fetchImpl: okFetch });
    const [g] = await db.select().from(offers).where(eq(offers.id, good.offerId));
    const [b] = await db.select().from(offers).where(eq(offers.id, bad.offerId));
    expect(g!.linkStatus).toBe("valid");
    expect(b).toMatchObject({ linkStatus: "invalid", linkError: "o link não contém sua identificação de afiliado" });
  });
  it("pesquisa importa feed CSV e respeita limite diário", async () => {
    await db.update(agents).set({ enabled: false });
    await db.update(agents).set({ enabled: true }).where(eq(agents.id, "pesquisa"));
    await setSettings(db, { max_products_per_day: 1, research_feeds: [{ sourceId: "shopee", url: "https://feed.test/x.csv" }] });
    const csv = "titulo;id_externo;fonte;preco\nProduto A;1;x;10\nProduto B;2;x;20\n";
    const feedFetch = (async () => ({ ok: true, status: 200, text: async () => csv })) as unknown as typeof fetch;
    await runOnce(db, { fetchImpl: feedFetch });
    const all = await db.select().from(products);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ origin: "agent", status: "pending" });
  });
});

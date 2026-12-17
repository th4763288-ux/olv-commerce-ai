import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { clicks, createDb, offers, runMigrations, seed, type DB } from "@olv/core";
import { buildApp } from "../src/app.js";

let db: DB;
let app: FastifyInstance;
let cookie = "";

beforeAll(async () => {
  db = createDb(process.env.TEST_DATABASE_URL);
  await runMigrations(db);
  app = await buildApp({ db });
  const r = await app.inject({ method: "POST", url: "/api/admin/login", payload: { password: "senha-de-teste" } });
  cookie = String(r.headers["set-cookie"]).split(";")[0]!;
});
afterAll(async () => { await app.close(); await db.$sql.end(); });
beforeEach(async () => {
  await db.execute(sql`TRUNCATE clicks, price_history, offers, products, categories, sources, stores, jobs, agent_runs, agents, activity_log, settings, api_costs, notifications RESTART IDENTITY CASCADE`);
  await seed(db);
});

const admin = (method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: unknown) =>
  app.inject({ method, url, payload: payload as never, headers: { cookie } });

const shopeeItem = {
  title: "Parafusadeira 12V Bivolt", category: "Ferramentas", sourceId: "shopee", externalId: "999",
  affiliateUrl: "https://s.shopee.com.br/ABC123", price: 189.9, commissionRate: 7,
};

async function approveAndValidate(productId: number) {
  await admin("POST", `/api/admin/products/${productId}/status`, { status: "approved" });
  await db.update(offers).set({ linkStatus: "valid", linkCheckedAt: new Date() }).where(eq(offers.productId, productId));
}

describe("autenticação", () => {
  it("bloqueia o painel sem login", async () => {
    expect((await app.inject({ method: "GET", url: "/api/admin/dashboard" })).statusCode).toBe(401);
  });
  it("recusa senha errada", async () => {
    expect((await app.inject({ method: "POST", url: "/api/admin/login", payload: { password: "errada" } })).statusCode).toBe(401);
  });
  it("limita tentativas de login (anti força bruta)", async () => {
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await app.inject({ method: "POST", url: "/api/admin/login", payload: { password: "x" }, remoteAddress: "10.9.9.9" })).statusCode;
    expect(last).toBe(429);
  });
  it("aceita com login", async () => {
    expect((await admin("GET", "/api/admin/dashboard")).statusCode).toBe(200);
  });
});

describe("loja", () => {
  it("produto pendente não aparece; aprovado com link válido aparece", async () => {
    const created = (await admin("POST", "/api/admin/products", shopeeItem)).json();
    expect(created.status).toBe("pending");
    expect((await app.inject({ url: "/api/store/products" })).json().total).toBe(0);
    await approveAndValidate(created.productId);
    const list = (await app.inject({ url: "/api/store/products" })).json();
    expect(list.total).toBe(1);
    expect(list.items[0].offers[0]).toMatchObject({ price: 189.9, goUrl: `/go/${created.offerId}` });
  });
  it("aprovado mas com link inválido NÃO aparece", async () => {
    const c = (await admin("POST", "/api/admin/products", shopeeItem)).json();
    await admin("POST", `/api/admin/products/${c.productId}/status`, { status: "approved" });
    await db.update(offers).set({ linkStatus: "invalid" });
    expect((await app.inject({ url: "/api/store/products" })).json().total).toBe(0);
  });
  it("Amazon: preço nunca é exibido sem a API oficial", async () => {
    const c = (await admin("POST", "/api/admin/products", { ...shopeeItem, sourceId: "amazon", externalId: "B0X", affiliateUrl: "https://www.amazon.com.br/dp/B0X?tag=olv-20" })).json();
    await approveAndValidate(c.productId);
    const p = (await app.inject({ url: "/api/store/products" })).json().items[0];
    expect(p.offers[0]).toMatchObject({ price: null, priceNote: "Ver preço na Amazon" });
  });
  it("/go conta o clique e redireciona ao link de afiliado", async () => {
    const c = (await admin("POST", "/api/admin/products", shopeeItem)).json();
    await approveAndValidate(c.productId);
    const r = await app.inject({ url: `/go/${c.offerId}?utm_source=instagram` });
    expect(r.statusCode).toBe(302);
    expect(r.headers.location).toBe("https://s.shopee.com.br/ABC123");
    const [click] = await db.select().from(clicks);
    expect(click).toMatchObject({ productId: c.productId, utmSource: "instagram" });
    expect(click!.visitorHash).toHaveLength(32);
  });
  it("/go de oferta não aprovada volta para a loja", async () => {
    const c = (await admin("POST", "/api/admin/products", shopeeItem)).json();
    const r = await app.inject({ url: `/go/${c.offerId}` });
    expect(r.headers.location).toBe("/?indisponivel=1");
    expect(await db.select().from(clicks)).toHaveLength(0);
  });
  it("categorias contam só produtos visíveis da própria categoria", async () => {
    const c = (await admin("POST", "/api/admin/products", shopeeItem)).json();
    await approveAndValidate(c.productId);
    const cats = (await app.inject({ url: "/api/store/categories" })).json() as { slug: string; count: number }[];
    expect(cats.find((x) => x.slug === "ferramentas")!.count).toBe(1);
    expect(cats.filter((x) => x.slug !== "ferramentas").every((x) => x.count === 0)).toBe(true);
  });
  it("busca por texto e página do produto", async () => {
    const c = (await admin("POST", "/api/admin/products", shopeeItem)).json();
    await approveAndValidate(c.productId);
    expect((await app.inject({ url: "/api/store/products?q=parafus" })).json().total).toBe(1);
    expect((await app.inject({ url: "/api/store/products?q=geladeira" })).json().total).toBe(0);
    expect((await app.inject({ url: "/api/store/products/parafusadeira-12v-bivolt" })).json().title).toBe("Parafusadeira 12V Bivolt");
  });
});

describe("painel", () => {
  it("importa CSV com prévia e importação real", async () => {
    const csv = "titulo;fonte;id_externo;link_afiliado;preco\nNível a laser;shopee;1;https://s.shopee.com.br/x;99,90\nSem id;shopee;;;\n";
    const prev = (await admin("POST", "/api/admin/import/csv", { csv, dryRun: true })).json();
    expect(prev.total).toBe(1);
    const r = (await admin("POST", "/api/admin/import/csv", { csv })).json();
    expect(r).toMatchObject({ created: 1, updated: 0 });
    expect(r.errors).toHaveLength(1);
  });
  it("valida configurações", async () => {
    expect((await admin("PUT", "/api/admin/settings", { store_whatsapp: "(11) 9999" })).statusCode).toBe(400);
    const ok = (await admin("PUT", "/api/admin/settings", { max_products_per_day: 50, store_whatsapp: "5511999999999" })).json();
    expect(ok.max_products_per_day).toBe(50);
  });
  it("não permite ativar agente da Etapa 2", async () => {
    expect((await admin("PATCH", "/api/admin/agents/estudio-video", { enabled: true })).statusCode).toBe(400);
  });
  it("dashboard traz KPIs reais e série de 14 dias", async () => {
    const d = (await admin("GET", "/api/admin/dashboard")).json();
    expect(d.clicksByDay).toHaveLength(14);
    expect(d.kpis.commissionsConfirmed).toBeNull();
  });
});

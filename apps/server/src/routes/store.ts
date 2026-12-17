import type { FastifyInstance } from "fastify";
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  categories, clicks, getSettings, offers, priceVisible, products, publicOfferWhere, sources, stores,
} from "@olv/core";

type ProductRow = typeof products.$inferSelect;

/** Monta o produto para a loja: só ofertas com link validado; preço só quando permitido e atualizado. */
async function toPublic(app: FastifyInstance, rows: ProductRow[]) {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const offs = await app.db.select({ o: offers, s: sources }).from(offers)
    .innerJoin(sources, eq(sources.id, offers.sourceId))
    .where(and(inArray(offers.productId, ids), publicOfferWhere, eq(sources.enabled, true)))
    .orderBy(asc(offers.price));
  const cats = await app.db.select().from(categories);
  const catMap = new Map(cats.map((c) => [c.id, c]));
  const now = Date.now();
  return rows.map((p) => {
    const list = offs.filter((x) => x.o.productId === p.id).map(({ o, s }) => {
      const visible = priceVisible(o, s, now);
      return {
        id: o.id, source: s.name, sourceId: s.id, kind: s.kind, goUrl: `/go/${o.id}`,
        price: visible ? o.price : null,
        priceUpdatedAt: visible ? o.priceUpdatedAt : null,
        priceNote: visible ? null : s.kind === "own" ? "Sob orçamento" : `Ver preço na ${s.name}`,
      };
    });
    const priced = list.filter((x) => x.price != null);
    return {
      id: p.id, slug: p.slug, title: p.title, brand: p.brand, description: p.description, images: p.images,
      type: p.type, rating: p.rating, reviewsCount: p.reviewsCount,
      category: p.categoryId ? { slug: catMap.get(p.categoryId)?.slug, name: catMap.get(p.categoryId)?.name } : null,
      bestPrice: priced.length ? Math.min(...priced.map((x) => x.price!)) : null,
      offers: list,
    };
  }).filter((p) => p.offers.length > 0);
}

/** Produtos aprovados com ao menos uma oferta pública (link validado). */
const visibleProduct = and(
  eq(products.status, "approved"),
  sql`exists (select 1 from ${offers} o join ${sources} s on s.id = o.source_id
    where o.product_id = ${products.id} and o.link_status = 'valid' and o.available and s.enabled)`,
);

export async function storeRoutes(app: FastifyInstance) {
  app.get("/api/store/config", async () => {
    const s = await getSettings(app.db);
    const st = await app.db.select().from(stores).where(eq(stores.active, true));
    return { name: s.store_name, tagline: s.store_tagline, whatsapp: s.store_whatsapp || null, stores: st.map((x) => ({ slug: x.slug, name: x.name, kind: x.kind })) };
  });

  app.get("/api/store/categories", async () => {
    // Contagem por consulta agrupada (subconsulta em campo de select perde o nome da tabela no Drizzle).
    const counts = await app.db.select({ id: products.categoryId, n: sql<number>`count(*)::int` })
      .from(products).where(visibleProduct).groupBy(products.categoryId);
    const byId = new Map(counts.map((c) => [c.id, c.n]));
    const rows = await app.db.select().from(categories).orderBy(asc(categories.sort), asc(categories.name));
    return rows.map((c) => ({ slug: c.slug, name: c.name, icon: c.icon, count: byId.get(c.id) ?? 0 }));
  });

  app.get("/api/store/home", async () => {
    const featured = await app.db.select().from(products).where(and(visibleProduct, eq(products.type, "affiliate")))
      .orderBy(desc(products.score), desc(products.approvedAt)).limit(8);
    const latest = await app.db.select().from(products).where(visibleProduct).orderBy(desc(products.approvedAt)).limit(8);
    const own = await app.db.select().from(products).where(and(visibleProduct, eq(products.type, "own"))).orderBy(desc(products.approvedAt)).limit(4);
    return { featured: await toPublic(app, featured), latest: await toPublic(app, latest), own: await toPublic(app, own) };
  });

  app.get("/api/store/products", async (req) => {
    const q = z.object({
      q: z.string().trim().max(100).optional(), categoria: z.string().max(60).optional(),
      tipo: z.enum(["affiliate", "own"]).optional(), page: z.coerce.number().int().min(1).max(500).default(1),
    }).parse(req.query);
    const conds = [visibleProduct];
    if (q.q) {
      const like = `%${q.q.replace(/[%_]/g, "")}%`;
      conds.push(or(ilike(products.title, like), ilike(products.brand, like), ilike(products.description, like))!);
    }
    if (q.categoria) {
      const [c] = await app.db.select().from(categories).where(eq(categories.slug, q.categoria));
      if (!c) return { items: [], total: 0, page: q.page, pageSize: 24 };
      conds.push(eq(products.categoryId, c.id));
    }
    if (q.tipo) conds.push(eq(products.type, q.tipo));
    const where = and(...conds);
    const [{ n }] = (await app.db.select({ n: sql<number>`count(*)::int` }).from(products).where(where)) as [{ n: number }];
    const rows = await app.db.select().from(products).where(where)
      .orderBy(desc(products.score), desc(products.approvedAt)).limit(24).offset((q.page - 1) * 24);
    return { items: await toPublic(app, rows), total: n, page: q.page, pageSize: 24 };
  });

  app.get("/api/store/products/:slug", async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const [p] = await app.db.select().from(products).where(and(eq(products.slug, slug), visibleProduct));
    if (!p) return reply.code(404).send({ error: "Produto não encontrado ou indisponível." });
    const [pub] = await toPublic(app, [p]);
    return pub;
  });

  /** Redirecionamento rastreado: conta o clique e envia ao link de afiliado validado. */
  app.get("/go/:offerId", async (req, reply) => {
    const id = Number((req.params as { offerId: string }).offerId);
    if (!Number.isInteger(id)) return reply.redirect("/?indisponivel=1");
    const [row] = await app.db.select({ o: offers, p: products, s: sources }).from(offers)
      .innerJoin(products, eq(products.id, offers.productId)).innerJoin(sources, eq(sources.id, offers.sourceId))
      .where(and(eq(offers.id, id), publicOfferWhere, eq(products.status, "approved"), eq(sources.enabled, true)));
    if (!row?.o.affiliateUrl) return reply.redirect("/?indisponivel=1");
    const day = new Date().toISOString().slice(0, 10);
    const visitorHash = createHash("sha256").update(`${req.ip}|${req.headers["user-agent"] ?? ""}|${day}|${process.env.SESSION_SECRET}`).digest("hex").slice(0, 32);
    const utm = (req.query as Record<string, string>).utm_source;
    await app.db.insert(clicks).values({
      offerId: row.o.id, productId: row.p.id, visitorHash,
      referrer: (req.headers.referer ?? "").slice(0, 300) || null, utmSource: utm?.slice(0, 60) || null,
    });
    reply.header("cache-control", "no-store");
    reply.header("x-robots-tag", "noindex, nofollow");
    return reply.redirect(row.o.affiliateUrl, 302);
  });

  app.get("/sitemap.xml", async (_req, reply) => {
    const base = (process.env.PUBLIC_URL ?? "").replace(/\/$/, "");
    const rows = await app.db.select({ slug: products.slug, at: products.updatedAt }).from(products).where(visibleProduct).limit(5000);
    const cats = await app.db.select({ slug: categories.slug }).from(categories);
    const urls = [
      `<url><loc>${base}/</loc></url>`,
      ...cats.map((c) => `<url><loc>${base}/c/${c.slug}</loc></url>`),
      ...rows.map((r) => `<url><loc>${base}/p/${r.slug}</loc><lastmod>${r.at.toISOString()}</lastmod></url>`),
    ];
    reply.type("application/xml");
    return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join("")}</urlset>`;
  });
}

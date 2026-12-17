import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { DB } from "./db/client.js";
import { categories, offers, priceHistory, products, sources, stores } from "./db/schema.js";
import { slugify } from "./lib/slug.js";
import { getSettings } from "./lib/settings.js";
import { logActivity } from "./lib/log.js";
import { scoreProduct } from "./scoring.js";

/** Um item vindo de qualquer fonte (CSV, feed, API, cadastro manual), já normalizado. */
export const incomingItemSchema = z.object({
  title: z.string().trim().min(3).max(300),
  brand: z.string().trim().max(120).optional().nullable(),
  description: z.string().max(10_000).optional().nullable(),
  category: z.string().trim().max(80).optional().nullable(),
  images: z.array(z.string().url()).max(12).default([]),
  gtin: z.string().trim().max(20).optional().nullable(),
  sourceId: z.string().min(1),
  externalId: z.string().trim().min(1).max(200),
  productUrl: z.string().url().optional().nullable(),
  affiliateUrl: z.string().url().optional().nullable(),
  price: z.number().positive().optional().nullable(),
  listedOriginalPrice: z.number().positive().optional().nullable(),
  commissionRate: z.number().min(0).max(100).optional().nullable(),
  rating: z.number().min(0).max(5).optional().nullable(),
  reviewsCount: z.number().int().min(0).optional().nullable(),
  salesCount: z.number().int().min(0).optional().nullable(),
  available: z.boolean().default(true),
  /** Quando o preço foi coletado na fonte. Padrão: agora. */
  observedAt: z.coerce.date().optional(),
  type: z.enum(["affiliate", "own"]).default("affiliate"),
  storeSlug: z.string().default("olv"),
});
export type IncomingItem = z.input<typeof incomingItemSchema>;

export function blockedTerm(text: string, blocklist: string[]): string | null {
  const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const t = norm(text);
  return blocklist.find((b) => b.trim() && new RegExp(`\\b${norm(b).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(t)) ?? null;
}

async function ensureCategory(db: DB, name: string | null | undefined) {
  if (!name) return null;
  const slug = slugify(name, 40);
  const [existing] = await db.select().from(categories).where(eq(categories.slug, slug));
  if (existing) return existing.id;
  const [c] = await db.insert(categories).values({ slug, name: name.trim() }).onConflictDoNothing().returning();
  if (c) return c.id;
  const [again] = await db.select().from(categories).where(eq(categories.slug, slug));
  return again?.id ?? null;
}

async function uniqueSlug(db: DB, title: string) {
  const base = slugify(title, 70);
  for (let i = 0; i < 50; i++) {
    const slug = i === 0 ? base : `${base}-${i + 1}`;
    const [hit] = await db.select({ id: products.id }).from(products).where(eq(products.slug, slug));
    if (!hit) return slug;
  }
  return `${base}-${Date.now()}`;
}

export interface UpsertResult { productId: number; offerId: number; created: boolean; status: string; reason?: string }

/**
 * Cria ou atualiza produto + oferta e registra o preço no histórico.
 * Produto novo entra como "pending" (aprovação manual) — ou "rejected" se bater na lista de concorrentes.
 */
export async function upsertItem(db: DB, raw: IncomingItem, actor: string, origin: "manual" | "csv" | "agent"): Promise<UpsertResult> {
  const item = incomingItemSchema.parse(raw);
  const [source] = await db.select().from(sources).where(eq(sources.id, item.sourceId));
  if (!source) throw new Error(`Fonte desconhecida: ${item.sourceId}`);
  const [store] = await db.select().from(stores).where(eq(stores.slug, item.storeSlug));
  if (!store) throw new Error(`Loja desconhecida: ${item.storeSlug}`);
  const settingsNow = await getSettings(db);
  const observedAt = item.observedAt ?? new Date();

  const [existingOffer] = await db.select().from(offers)
    .where(and(eq(offers.sourceId, item.sourceId), eq(offers.externalId, item.externalId)));

  let productId: number;
  let created = false;
  let status: string;
  let reason: string | undefined;

  if (existingOffer) {
    productId = existingOffer.productId;
    await db.update(products).set({
      rating: item.rating ?? undefined, reviewsCount: item.reviewsCount ?? undefined,
      salesCount: item.salesCount ?? undefined, updatedAt: new Date(),
    }).where(eq(products.id, productId));
    const [p] = await db.select({ status: products.status }).from(products).where(eq(products.id, productId));
    status = p!.status;
  } else {
    const hit = item.type === "affiliate"
      ? blockedTerm(`${item.title} ${item.brand ?? ""}`, settingsNow.competitor_blocklist) : null;
    status = hit ? "rejected" : settingsNow.require_product_approval || origin === "agent" ? "pending" : "approved";
    if (hit) reason = `Termo bloqueado (concorrente da OLV Infra): "${hit}"`;
    const [p] = await db.insert(products).values({
      storeId: store.id, categoryId: await ensureCategory(db, item.category), slug: await uniqueSlug(db, item.title),
      title: item.title, brand: item.brand, description: item.description, images: item.images, gtin: item.gtin,
      type: item.type, status: status as "pending", rejectReason: reason, rating: item.rating, reviewsCount: item.reviewsCount,
      salesCount: item.salesCount, origin, approvedAt: status === "approved" ? new Date() : null,
    }).returning();
    productId = p!.id;
    created = true;
  }

  const linkChanged = !existingOffer || existingOffer.affiliateUrl !== (item.affiliateUrl ?? null);
  const offerValues = {
    productUrl: item.productUrl, affiliateUrl: item.affiliateUrl, price: item.price, listedOriginalPrice: item.listedOriginalPrice,
    commissionRate: item.commissionRate, available: item.available,
    priceUpdatedAt: item.price != null ? observedAt : existingOffer?.priceUpdatedAt ?? null,
    ...(linkChanged ? { linkStatus: "unchecked" as const, linkCheckedAt: null, linkError: null } : {}),
  };
  let offerId: number;
  if (existingOffer) {
    await db.update(offers).set(offerValues).where(eq(offers.id, existingOffer.id));
    offerId = existingOffer.id;
  } else {
    const [o] = await db.insert(offers).values({ productId, sourceId: item.sourceId, externalId: item.externalId, ...offerValues }).returning();
    offerId = o!.id;
  }
  if (item.price != null && (!existingOffer || existingOffer.price !== item.price || !existingOffer.priceUpdatedAt ||
      observedAt.getTime() - existingOffer.priceUpdatedAt.getTime() > 3_600_000)) {
    await db.insert(priceHistory).values({ offerId, price: item.price, observedAt });
  }
  await rescoreProduct(db, productId);

  if (created) {
    await logActivity(db, {
      actor, action: status === "rejected" ? "product.auto_rejected" : "product.created", entity: "product", entityId: productId,
      level: status === "rejected" ? "warn" : "info",
      message: status === "rejected" ? `"${item.title}" rejeitado: ${reason}` : `"${item.title}" cadastrado (${status === "pending" ? "aguardando aprovação" : "aprovado"})`,
    });
  }
  return { productId, offerId, created, status, reason };
}

export async function rescoreProduct(db: DB, productId: number) {
  const [p] = await db.select().from(products).where(eq(products.id, productId));
  if (!p) return null;
  const offs = await db.select().from(offers).where(eq(offers.productId, productId)).orderBy(asc(offers.price));
  const best = offs.find((o) => o.price != null) ?? offs[0];
  const hist = best
    ? (await db.select({ price: priceHistory.price }).from(priceHistory)
        .where(and(eq(priceHistory.offerId, best.id), gte(priceHistory.observedAt, new Date(Date.now() - 90 * 86_400_000))))
        .orderBy(asc(priceHistory.observedAt))).map((r) => r.price)
    : [];
  const r = scoreProduct({
    price: best?.price ?? null, priceHistory: hist, rating: p.rating, reviewsCount: p.reviewsCount,
    salesCount: p.salesCount, commissionRate: best?.commissionRate ?? null,
  });
  await db.update(products).set({ score: r.score, scoreBreakdown: r as unknown as Record<string, unknown> }).where(eq(products.id, productId));
  return r;
}

export async function setProductStatus(db: DB, id: number, status: "approved" | "rejected" | "archived" | "pending", actor: string, reason?: string) {
  const [p] = await db.update(products).set({
    status, rejectReason: status === "rejected" ? reason ?? null : null,
    approvedAt: status === "approved" ? new Date() : undefined, updatedAt: new Date(),
  }).where(eq(products.id, id)).returning();
  if (!p) throw new Error("Produto não encontrado");
  const verb = { approved: "aprovado", rejected: "rejeitado", archived: "arquivado", pending: "voltou para aprovação" }[status];
  await logActivity(db, { actor, action: `product.${status}`, entity: "product", entityId: id, message: `"${p.title}" ${verb}${reason ? `: ${reason}` : ""}` });
  return p;
}

/** Oferta pode ir para a loja? Produto aprovado + link validado + disponível. */
export const publicOfferWhere = and(eq(offers.linkStatus, "valid"), eq(offers.available, true));

/** O preço só é exibido se a fonte permite e se foi atualizado dentro do prazo da fonte. */
export function priceVisible(o: { price: number | null; priceUpdatedAt: Date | null }, s: { showPrice: boolean; priceMaxAgeHours: number }, now = Date.now()) {
  if (!s.showPrice || o.price == null || !o.priceUpdatedAt) return false;
  return now - o.priceUpdatedAt.getTime() <= s.priceMaxAgeHours * 3_600_000;
}

export async function productIdsWithPublicOffer(db: DB, productIds: number[]) {
  if (productIds.length === 0) return new Set<number>();
  const rows = await db.selectDistinct({ id: offers.productId }).from(offers)
    .where(and(inArray(offers.productId, productIds), publicOfferWhere));
  return new Set(rows.map((r) => r.id));
}

export async function countProductsCreatedToday(db: DB, origin?: "agent" | "csv" | "manual") {
  const start = new Date(); start.setUTCHours(0, 0, 0, 0);
  const [r] = await db.select({ n: sql<string>`count(*)` }).from(products)
    .where(origin ? and(gte(products.createdAt, start), eq(products.origin, origin)) : gte(products.createdAt, start));
  return Number(r?.n ?? 0);
}


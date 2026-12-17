import {
  pgTable, serial, text, integer, boolean, timestamp, jsonb, numeric, bigserial, uniqueIndex, index,
} from "drizzle-orm/pg-core";

/** Lojas/marcas: permite operar vários nichos e a OLV Infra (produtos próprios) no mesmo sistema. */
export const stores = pgTable("stores", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  kind: text("kind").$type<"affiliate" | "brand">().notNull().default("affiliate"),
  whatsapp: text("whatsapp"),
  instagram: text("instagram"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const categories = pgTable("categories", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  icon: text("icon"),
  sort: integer("sort").notNull().default(0),
});

/** Fontes de dados/afiliação: marketplaces, redes de afiliados, cadastro manual e produtos próprios. */
export const sources = pgTable("sources", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind").$type<"marketplace" | "network" | "own" | "manual">().notNull(),
  enabled: boolean("enabled").notNull().default(true),
  /** Hosts aceitos para o link final de afiliado (ex.: s.shopee.com.br). */
  allowedHosts: jsonb("allowed_hosts").$type<string[]>().notNull().default([]),
  /** Regex que o link de afiliado precisa satisfazer (ex.: contém a tag de associado). */
  affiliatePattern: text("affiliate_pattern"),
  /** Depois desse prazo o preço deixa de ser exibido (Amazon exige ≤ 24 h). */
  priceMaxAgeHours: integer("price_max_age_hours").notNull().default(24),
  showPrice: boolean("show_price").notNull().default(true),
  /** Nome do adaptador de pesquisa automática (null = só cadastro manual/CSV). */
  adapter: text("adapter"),
  notes: text("notes"),
});

export type ProductStatus = "pending" | "approved" | "rejected" | "archived";

export const products = pgTable("products", {
  id: serial("id").primaryKey(),
  storeId: integer("store_id").notNull().references(() => stores.id),
  categoryId: integer("category_id").references(() => categories.id),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  brand: text("brand"),
  description: text("description"),
  images: jsonb("images").$type<string[]>().notNull().default([]),
  gtin: text("gtin"),
  type: text("type").$type<"affiliate" | "own">().notNull().default("affiliate"),
  status: text("status").$type<ProductStatus>().notNull().default("pending"),
  rejectReason: text("reject_reason"),
  rating: numeric("rating", { precision: 3, scale: 2, mode: "number" }),
  reviewsCount: integer("reviews_count"),
  salesCount: integer("sales_count"),
  score: numeric("score", { precision: 5, scale: 1, mode: "number" }),
  scoreBreakdown: jsonb("score_breakdown").$type<Record<string, unknown>>(),
  origin: text("origin").$type<"manual" | "csv" | "agent">().notNull().default("manual"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
}, (t) => [index("products_status_idx").on(t.status), index("products_category_idx").on(t.categoryId)]);

export type LinkStatus = "unchecked" | "valid" | "invalid";

export const offers = pgTable("offers", {
  id: serial("id").primaryKey(),
  productId: integer("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  sourceId: text("source_id").notNull().references(() => sources.id),
  externalId: text("external_id").notNull(),
  productUrl: text("product_url"),
  /** Link de afiliado (ou de orçamento/WhatsApp para produtos próprios). */
  affiliateUrl: text("affiliate_url"),
  price: numeric("price", { precision: 12, scale: 2, mode: "number" }),
  /** "Preço de" informado pelo vendedor — apenas informativo, NÃO usado para calcular desconto real. */
  listedOriginalPrice: numeric("listed_original_price", { precision: 12, scale: 2, mode: "number" }),
  currency: text("currency").notNull().default("BRL"),
  commissionRate: numeric("commission_rate", { precision: 5, scale: 2, mode: "number" }),
  available: boolean("available").notNull().default(true),
  priceUpdatedAt: timestamp("price_updated_at", { withTimezone: true }),
  linkStatus: text("link_status").$type<LinkStatus>().notNull().default("unchecked"),
  linkCheckedAt: timestamp("link_checked_at", { withTimezone: true }),
  linkError: text("link_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("offers_source_external_uq").on(t.sourceId, t.externalId), index("offers_product_idx").on(t.productId)]);

export const priceHistory = pgTable("price_history", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  offerId: integer("offer_id").notNull().references(() => offers.id, { onDelete: "cascade" }),
  price: numeric("price", { precision: 12, scale: 2, mode: "number" }).notNull(),
  observedAt: timestamp("observed_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("price_history_offer_idx").on(t.offerId, t.observedAt)]);

export const clicks = pgTable("clicks", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  offerId: integer("offer_id").notNull().references(() => offers.id, { onDelete: "cascade" }),
  productId: integer("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  /** Hash do IP com sal diário (LGPD): permite contar únicos sem guardar o IP. */
  visitorHash: text("visitor_hash"),
  referrer: text("referrer"),
  utmSource: text("utm_source"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("clicks_created_idx").on(t.createdAt), index("clicks_product_idx").on(t.productId)]);

export type JobStatus = "queued" | "running" | "done" | "failed" | "dead";

export const jobs = pgTable("jobs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  type: text("type").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
  status: text("status").$type<JobStatus>().notNull().default("queued"),
  attempts: integer("attempts").notNull().default(0),
  maxAttempts: integer("max_attempts").notNull().default(3),
  runAt: timestamp("run_at", { withTimezone: true }).notNull().defaultNow(),
  lockedAt: timestamp("locked_at", { withTimezone: true }),
  lastError: text("last_error"),
  result: jsonb("result").$type<Record<string, unknown>>(),
  dedupeKey: text("dedupe_key").unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
}, (t) => [index("jobs_claim_idx").on(t.status, t.runAt)]);

export const agents = pgTable("agents", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  stage: integer("stage").notNull().default(1),
  implemented: boolean("implemented").notNull().default(true),
  enabled: boolean("enabled").notNull().default(false),
  intervalMinutes: integer("interval_minutes").notNull().default(240),
  lastEnqueuedAt: timestamp("last_enqueued_at", { withTimezone: true }),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  lastStatus: text("last_status"),
  lastMessage: text("last_message"),
});

export const agentRuns = pgTable("agent_runs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  agentId: text("agent_id").notNull().references(() => agents.id),
  jobId: integer("job_id"),
  status: text("status").$type<"running" | "ok" | "error" | "skipped">().notNull(),
  summary: jsonb("summary").$type<Record<string, unknown>>(),
  error: text("error"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
}, (t) => [index("agent_runs_agent_idx").on(t.agentId, t.startedAt)]);

export const activityLog = pgTable("activity_log", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  level: text("level").$type<"info" | "warn" | "error">().notNull().default("info"),
  entity: text("entity"),
  entityId: text("entity_id"),
  message: text("message").notNull(),
  data: jsonb("data").$type<Record<string, unknown>>(),
}, (t) => [index("activity_at_idx").on(t.at)]);

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Toda chamada a serviço pago é registrada aqui (Guardião de Orçamento). */
export const apiCosts = pgTable("api_costs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  service: text("service").notNull(),
  operation: text("operation").notNull(),
  units: numeric("units", { precision: 14, scale: 4, mode: "number" }),
  costUsd: numeric("cost_usd", { precision: 10, scale: 4, mode: "number" }).notNull(),
  agentId: text("agent_id"),
}, (t) => [index("api_costs_at_idx").on(t.at)]);

export const notifications = pgTable("notifications", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  channel: text("channel").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  sent: boolean("sent").notNull().default(false),
  error: text("error"),
});

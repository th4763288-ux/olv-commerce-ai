import { eq } from "drizzle-orm";
import type { DB } from "../db/client.js";
import { settings } from "../db/schema.js";

/** Valores padrão: modo custo zero e aprovação manual ligada. */
export const DEFAULT_SETTINGS = {
  kill_switch: false,
  require_product_approval: true,
  require_video_approval: true,
  max_products_per_day: 300,
  max_videos_per_day: 0,
  budget_daily_usd: 0,
  budget_monthly_usd: 0,
  link_recheck_hours: 24,
  store_name: "OLV Commerce",
  store_tagline: "Ferramentas, obra, reforma e casa — as melhores ofertas, verificadas.",
  store_whatsapp: "",
  /** Marcas/termos concorrentes da OLV Infra: produtos com esses termos são rejeitados automaticamente. */
  competitor_blocklist: [] as string[],
  /** Feeds CSV de redes de afiliados: [{ sourceId, url }]. */
  research_feeds: [] as { sourceId: string; url: string }[],
  research_keywords: ["furadeira", "parafusadeira", "nível a laser", "organizador", "kit ferramentas"],
  paused_services: [] as string[],
};

export type Settings = typeof DEFAULT_SETTINGS;
export type SettingKey = keyof Settings;

export async function getSettings(db: DB): Promise<Settings> {
  const rows = await db.select().from(settings);
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (r.key in DEFAULT_SETTINGS) out[r.key] = r.value;
  return out as Settings;
}

export async function getSetting<K extends SettingKey>(db: DB, key: K): Promise<Settings[K]> {
  const [row] = await db.select().from(settings).where(eq(settings.key, key));
  return (row ? row.value : DEFAULT_SETTINGS[key]) as Settings[K];
}

export async function setSettings(db: DB, patch: Partial<Settings>) {
  for (const [key, value] of Object.entries(patch)) {
    if (!(key in DEFAULT_SETTINGS)) throw new Error(`Configuração desconhecida: ${key}`);
    await db.insert(settings).values({ key, value }).onConflictDoUpdate({
      target: settings.key, set: { value, updatedAt: new Date() },
    });
  }
}

import { sql } from "drizzle-orm";
import type { DB } from "./db/client.js";
import { agents, categories, sources, stores } from "./db/schema.js";
import { AGENTS } from "./agents/index.js";

/** Dados iniciais. Idempotente: pode rodar várias vezes sem duplicar nem sobrescrever o que você editou. */
export async function seed(db: DB) {
  await db.insert(stores).values([
    { slug: "olv", name: "OLV Commerce", kind: "affiliate" },
    { slug: "olv-infra", name: "OLV Infra", kind: "brand" },
  ]).onConflictDoNothing();

  const cats = ["Ferramentas", "Obra e Reforma", "Elétrica", "Hidráulica", "Casa e Limpeza", "Organização", "Jardim"];
  await db.insert(categories).values(cats.map((name, i) => ({
    name, sort: i, slug: name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-"),
  }))).onConflictDoNothing();

  const confirm = "Padrão inicial: confirme com um link real seu antes de aprovar produtos desta fonte.";
  await db.insert(sources).values([
    { id: "shopee", name: "Shopee", kind: "marketplace", allowedHosts: ["s.shopee.com.br", "shopee.com.br"], affiliatePattern: "^https://s\\.shopee\\.com\\.br/", priceMaxAgeHours: 24, adapter: "shopee-affiliate-api", notes: `${confirm} Pesquisa automática ativa quando a Affiliate Open API for liberada.` },
    { id: "mercadolivre", name: "Mercado Livre", kind: "marketplace", allowedHosts: ["mercadolivre.com", "mercadolivre.com.br"], affiliatePattern: "mercadolivre\\.com/sec/", priceMaxAgeHours: 24, notes: `${confirm} Links gerados no painel Afiliados e Criadores.` },
    { id: "amazon", name: "Amazon", kind: "marketplace", allowedHosts: ["amazon.com.br", "amzn.to"], affiliatePattern: "[?&]tag=[A-Za-z0-9_-]+-20|amzn\\.to/", priceMaxAgeHours: 24, showPrice: false, notes: "Preço oculto: a Amazon só permite exibir preço obtido pela API oficial (Creators API), atualizado em até 24 h." },
    { id: "lomadee", name: "Lomadee", kind: "network", allowedHosts: [], notes: "Configure os hosts dos links quando o cadastro for aprovado." },
    { id: "awin", name: "Awin", kind: "network", allowedHosts: [], notes: "Configure os hosts dos links quando o cadastro for aprovado." },
    { id: "olv-infra", name: "OLV Infra (produtos próprios)", kind: "own", allowedHosts: ["wa.me", "api.whatsapp.com"], showPrice: false, notes: "Botão de orçamento pelo WhatsApp." },
    { id: "manual", name: "Outra loja (manual)", kind: "manual", allowedHosts: [], notes: "Defina os hosts permitidos para usar." },
  ]).onConflictDoNothing();

  await db.insert(agents).values(AGENTS.map((a) => ({
    id: a.id, name: a.name, description: a.description, stage: a.stage, implemented: a.implemented,
    enabled: a.defaultEnabled, intervalMinutes: a.defaultIntervalMinutes,
  }))).onConflictDoUpdate({
    target: agents.id,
    set: { name: sql`excluded.name`, description: sql`excluded.description`, stage: sql`excluded.stage`, implemented: sql`excluded.implemented` },
  });
}

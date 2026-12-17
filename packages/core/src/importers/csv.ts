import { parse } from "csv-parse/sync";
import type { IncomingItem } from "../catalog.js";

/** Colunas aceitas (cabeçalho em português). Só titulo, fonte e id_externo são obrigatórios. */
export const CSV_COLUMNS = [
  "titulo", "marca", "categoria", "descricao", "imagens", "fonte", "id_externo", "url_produto", "link_afiliado",
  "preco", "preco_original", "comissao_pct", "avaliacao", "num_avaliacoes", "vendas", "gtin", "disponivel", "coletado_em", "tipo", "loja",
] as const;

export const CSV_TEMPLATE =
  CSV_COLUMNS.join(";") + "\n" +
  "Parafusadeira 12V com 2 baterias;MarcaX;Ferramentas;Parafusadeira compacta com maleta.;https://exemplo.com/foto1.jpg|https://exemplo.com/foto2.jpg;" +
  "shopee;123456789;https://shopee.com.br/produto-i.1.123456789;https://s.shopee.com.br/SEULINK;199,90;299,90;8;4,8;1520;3000;;sim;;afiliado;olv\n";

/** Converte "1.299,90", "1299.90" ou "R$ 1.299,90" em número. */
export function parseBrNumber(v: string | undefined): number | null {
  if (v == null) return null;
  let s = v.replace(/[R$\s%]/g, "").trim();
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export interface CsvRowError { line: number; error: string }

export function parseProductsCsv(text: string): { items: IncomingItem[]; errors: CsvRowError[] } {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows = parse(text, {
    columns: (h: string[]) => h.map((c) => c.trim().toLowerCase()),
    delimiter, skip_empty_lines: true, trim: true, bom: true, relax_column_count: true,
  }) as Record<string, string>[];
  const items: IncomingItem[] = [];
  const errors: CsvRowError[] = [];
  rows.forEach((r, idx) => {
    const line = idx + 2;
    if (!r.titulo || !r.fonte || !r.id_externo) {
      errors.push({ line, error: "titulo, fonte e id_externo são obrigatórios" });
      return;
    }
    const int = (v?: string) => { const n = parseBrNumber(v); return n == null ? null : Math.round(n); };
    items.push({
      title: r.titulo, brand: r.marca || null, category: r.categoria || null, description: r.descricao || null,
      images: (r.imagens ?? "").split("|").map((s) => s.trim()).filter(Boolean),
      sourceId: r.fonte.toLowerCase(), externalId: r.id_externo,
      productUrl: r.url_produto || null, affiliateUrl: r.link_afiliado || null,
      price: parseBrNumber(r.preco), listedOriginalPrice: parseBrNumber(r.preco_original),
      commissionRate: parseBrNumber(r.comissao_pct), rating: parseBrNumber(r.avaliacao),
      reviewsCount: int(r.num_avaliacoes), salesCount: int(r.vendas), gtin: r.gtin || null,
      available: !/^(nao|não|false|0|indisponivel|indisponível)$/i.test(r.disponivel ?? ""),
      observedAt: r.coletado_em ? new Date(r.coletado_em) : undefined,
      type: /^(proprio|próprio|own)$/i.test(r.tipo ?? "") ? "own" : "affiliate",
      storeSlug: r.loja || "olv",
    });
  });
  return { items, errors };
}

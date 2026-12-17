/**
 * Pontuação de oportunidade (0–100). Função pura e determinística: usa apenas dados
 * vindos das fontes. Dado ausente vale 0 naquele componente e fica sinalizado — nunca é estimado.
 */
export interface ScoreInput {
  price: number | null;
  /** Preços observados por NÓS (histórico próprio), mais antigos primeiro. */
  priceHistory: number[];
  rating: number | null;
  reviewsCount: number | null;
  salesCount: number | null;
  commissionRate: number | null; // percentual, ex.: 8 = 8%
}

export interface ScoreResult {
  score: number;
  components: {
    discount: { points: number; max: number; realDiscountPct: number | null; note: string };
    rating: { points: number; max: number; note: string };
    demand: { points: number; max: number; note: string };
    commission: { points: number; max: number; estimatedCommissionBrl: number | null; note: string };
  };
  missing: string[];
}

export const MIN_HISTORY_POINTS = 3;
const W = { discount: 30, rating: 20, demand: 25, commission: 25 };
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const round1 = (n: number) => Math.round(n * 10) / 10;

export function scoreProduct(i: ScoreInput): ScoreResult {
  const missing: string[] = [];

  // Desconto real: preço atual vs. média do NOSSO histórico (ignora o "preço de" do vendedor).
  let realDiscountPct: number | null = null;
  let discountNote: string;
  if (i.price != null && i.priceHistory.length >= MIN_HISTORY_POINTS) {
    const prev = i.priceHistory.slice(0, -1);
    const avg = prev.reduce((a, b) => a + b, 0) / prev.length;
    realDiscountPct = avg > 0 ? round1(((avg - i.price) / avg) * 100) : 0;
    discountNote = realDiscountPct > 0 ? `${realDiscountPct}% abaixo da média observada` : "sem queda de preço real";
  } else {
    missing.push("historico_preco");
    discountNote = `histórico insuficiente (${i.priceHistory.length}/${MIN_HISTORY_POINTS} coletas)`;
  }
  // 30% de desconto real ou mais = pontuação máxima.
  const discountPts = realDiscountPct != null ? W.discount * clamp01(realDiscountPct / 30) : 0;

  // Avaliação bayesiana: poucas avaliações puxam a nota para 4,0.
  let ratingPts = 0;
  let ratingNote = "sem avaliações na fonte";
  if (i.rating != null && i.reviewsCount != null && i.reviewsCount > 0) {
    const m = 20, prior = 4.0;
    const adjusted = (i.rating * i.reviewsCount + prior * m) / (i.reviewsCount + m);
    ratingPts = W.rating * clamp01((adjusted - 3.5) / 1.5);
    ratingNote = `${i.rating.toFixed(1)}★ (${i.reviewsCount} avaliações) → ajustada ${adjusted.toFixed(2)}`;
  } else missing.push("avaliacoes");

  // Procura: escala logarítmica, 10.000 vendas = máximo.
  let demandPts = 0;
  let demandNote = "quantidade de vendas não informada";
  if (i.salesCount != null) {
    demandPts = W.demand * clamp01(Math.log10(i.salesCount + 1) / 4);
    demandNote = `${i.salesCount} vendas informadas pela fonte`;
  } else missing.push("vendas");

  // Comissão estimada por venda (R$): R$ 30 ou mais = máximo.
  let est: number | null = null;
  let commissionPts = 0;
  let commissionNote = "comissão não informada";
  if (i.price != null && i.commissionRate != null) {
    est = Math.round(i.price * i.commissionRate) / 100;
    commissionPts = W.commission * clamp01(Math.log10(est + 1) / Math.log10(31));
    commissionNote = `${i.commissionRate}% de R$ ${i.price.toFixed(2)} ≈ R$ ${est.toFixed(2)} por venda`;
  } else missing.push("comissao");

  return {
    score: round1(discountPts + ratingPts + demandPts + commissionPts),
    components: {
      discount: { points: round1(discountPts), max: W.discount, realDiscountPct, note: discountNote },
      rating: { points: round1(ratingPts), max: W.rating, note: ratingNote },
      demand: { points: round1(demandPts), max: W.demand, note: demandNote },
      commission: { points: round1(commissionPts), max: W.commission, estimatedCommissionBrl: est, note: commissionNote },
    },
    missing,
  };
}

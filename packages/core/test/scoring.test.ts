import { describe, expect, it } from "vitest";
import { scoreProduct } from "../src/scoring.js";

const base = { price: 100, priceHistory: [] as number[], rating: null, reviewsCount: null, salesCount: null, commissionRate: null };

describe("scoreProduct", () => {
  it("sem dados não inventa pontos e lista o que falta", () => {
    const r = scoreProduct(base);
    expect(r.score).toBe(0);
    expect(r.missing).toEqual(["historico_preco", "avaliacoes", "vendas", "comissao"]);
    expect(r.components.discount.realDiscountPct).toBeNull();
  });
  it("desconto real usa só o histórico próprio", () => {
    const r = scoreProduct({ ...base, price: 70, priceHistory: [100, 100, 100, 70] });
    expect(r.components.discount.realDiscountPct).toBe(30);
    expect(r.components.discount.points).toBe(30);
  });
  it("preço que subiu não gera desconto", () => {
    const r = scoreProduct({ ...base, price: 120, priceHistory: [100, 100, 120] });
    expect(r.components.discount.points).toBe(0);
  });
  it("poucas avaliações 5★ valem menos que muitas", () => {
    const few = scoreProduct({ ...base, rating: 5, reviewsCount: 2 });
    const many = scoreProduct({ ...base, rating: 5, reviewsCount: 2000 });
    expect(many.components.rating.points).toBeGreaterThan(few.components.rating.points);
  });
  it("calcula comissão estimada em reais", () => {
    const r = scoreProduct({ ...base, price: 200, commissionRate: 8 });
    expect(r.components.commission.estimatedCommissionBrl).toBe(16);
  });
  it("pontuação fica entre 0 e 100", () => {
    const r = scoreProduct({ price: 50, priceHistory: [200, 200, 200, 50], rating: 5, reviewsCount: 1e6, salesCount: 1e7, commissionRate: 100 });
    expect(r.score).toBeLessThanOrEqual(100);
  });
});

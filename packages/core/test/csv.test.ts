import { describe, expect, it } from "vitest";
import { CSV_TEMPLATE, parseBrNumber, parseProductsCsv } from "../src/importers/csv.js";

describe("CSV", () => {
  it("converte números no formato brasileiro", () => {
    expect(parseBrNumber("1.299,90")).toBe(1299.9);
    expect(parseBrNumber("R$ 49,90")).toBe(49.9);
    expect(parseBrNumber("1299.90")).toBe(1299.9);
    expect(parseBrNumber("")).toBeNull();
    expect(parseBrNumber("abc")).toBeNull();
  });
  it("lê o modelo oficial", () => {
    const { items, errors } = parseProductsCsv(CSV_TEMPLATE);
    expect(errors).toEqual([]);
    expect(items[0]).toMatchObject({ title: "Parafusadeira 12V com 2 baterias", sourceId: "shopee", price: 199.9, commissionRate: 8, rating: 4.8, reviewsCount: 1520, salesCount: 3000, type: "affiliate" });
    expect(items[0]!.images).toHaveLength(2);
  });
  it("aponta linhas sem campos obrigatórios", () => {
    const { items, errors } = parseProductsCsv("titulo,fonte,id_externo\nSem fonte,,1\nOk,shopee,2\n");
    expect(items).toHaveLength(1);
    expect(errors).toEqual([{ line: 2, error: "titulo, fonte e id_externo são obrigatórios" }]);
  });
});

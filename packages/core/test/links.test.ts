import { describe, expect, it } from "vitest";
import { checkLinkNetwork, checkLinkStatic, hostMatches } from "../src/links.js";

const amazon = { id: "amazon", allowedHosts: ["amazon.com.br", "amzn.to"], affiliatePattern: "[?&]tag=[A-Za-z0-9_-]+-20|amzn\\.to/" };
const fakeFetch = (status: number, url: string) => (async () => ({ status, url, ok: status < 400 })) as unknown as typeof fetch;

describe("checkLinkStatic", () => {
  it("aceita link com tag de associado", () => {
    expect(checkLinkStatic("https://www.amazon.com.br/dp/B0TEST?tag=olv-20", amazon).ok).toBe(true);
  });
  it("rejeita link sem tag", () => {
    const r = checkLinkStatic("https://www.amazon.com.br/dp/B0TEST", amazon);
    expect(r).toEqual({ ok: false, error: "o link não contém sua identificação de afiliado" });
  });
  it("rejeita host de outra loja e http", () => {
    expect(checkLinkStatic("https://amazon.com.br.golpe.com/x?tag=a-20", amazon).ok).toBe(false);
    expect(checkLinkStatic("http://www.amazon.com.br/dp/X?tag=olv-20", amazon).ok).toBe(false);
  });
  it("rejeita link vazio e fonte sem hosts", () => {
    expect(checkLinkStatic(null, amazon).ok).toBe(false);
    expect(checkLinkStatic("https://x.com", { id: "awin", allowedHosts: [], affiliatePattern: null }).ok).toBe(false);
  });
  it("hostMatches considera subdomínios mas não sufixos falsos", () => {
    expect(hostMatches("www.amazon.com.br", ["amazon.com.br"])).toBe(true);
    expect(hostMatches("fakeamazon.com.br", ["amazon.com.br"])).toBe(false);
  });
});

describe("checkLinkNetwork", () => {
  it("válido quando redireciona para o host da loja", async () => {
    const r = await checkLinkNetwork("https://amzn.to/abc", amazon, fakeFetch(200, "https://www.amazon.com.br/dp/X"));
    expect(r.ok).toBe(true);
  });
  it("inválido em 404 e em redirecionamento estranho", async () => {
    expect((await checkLinkNetwork("https://amzn.to/abc", amazon, fakeFetch(404, "https://www.amazon.com.br/x"))).ok).toBe(false);
    expect((await checkLinkNetwork("https://amzn.to/abc", amazon, fakeFetch(200, "https://golpe.com/"))).ok).toBe(false);
  });
  it("trata erro de conexão", async () => {
    const r = await checkLinkNetwork("https://amzn.to/abc", amazon, (async () => { throw new Error("timeout"); }) as unknown as typeof fetch);
    expect(r).toEqual({ ok: false, error: "falha de conexão: timeout" });
  });
});

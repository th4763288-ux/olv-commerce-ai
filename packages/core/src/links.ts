/**
 * Validação de links de afiliado. Regra do projeto: nenhum link aparece na loja ou em post
 * sem passar por aqui. Duas camadas:
 *  1) estática: URL https, host permitido para a fonte e padrão de afiliado (ex.: tag) presente;
 *  2) rede: o link responde (segue redirecionamentos) e termina em um host esperado.
 */
export interface SourceRules {
  id: string;
  allowedHosts: string[];
  affiliatePattern: string | null;
}

export type LinkCheck = { ok: true; finalUrl?: string } | { ok: false; error: string };

export function hostMatches(host: string, allowed: string[]): boolean {
  const h = host.toLowerCase();
  return allowed.some((a) => { const x = a.toLowerCase(); return h === x || h.endsWith(`.${x}`); });
}

export function checkLinkStatic(url: string | null | undefined, src: SourceRules): LinkCheck {
  if (!url) return { ok: false, error: "link de afiliado ausente" };
  let u: URL;
  try { u = new URL(url); } catch { return { ok: false, error: "URL inválida" }; }
  if (u.protocol !== "https:") return { ok: false, error: "o link precisa usar https" };
  if (src.allowedHosts.length === 0) return { ok: false, error: `fonte ${src.id} sem hosts permitidos configurados` };
  if (!hostMatches(u.hostname, src.allowedHosts)) {
    return { ok: false, error: `host ${u.hostname} não é permitido para ${src.id}` };
  }
  if (src.affiliatePattern) {
    let re: RegExp;
    try { re = new RegExp(src.affiliatePattern, "i"); } catch { return { ok: false, error: "padrão de afiliado mal configurado" }; }
    if (!re.test(url)) return { ok: false, error: "o link não contém sua identificação de afiliado" };
  }
  return { ok: true };
}

/** Hosts aceitos como destino final de um redirecionamento (a página do produto). */
export function finalHostsFor(src: SourceRules): string[] {
  const extra: Record<string, string[]> = {
    shopee: ["shopee.com.br"],
    mercadolivre: ["mercadolivre.com.br", "mercadolivre.com", "mercadolibre.com"],
    amazon: ["amazon.com.br"],
  };
  return [...src.allowedHosts, ...(extra[src.id] ?? [])];
}

export async function checkLinkNetwork(url: string, src: SourceRules, fetchImpl: typeof fetch = fetch): Promise<LinkCheck> {
  const attempt = async (method: "HEAD" | "GET") => fetchImpl(url, {
    method, redirect: "follow", signal: AbortSignal.timeout(15_000),
    headers: { "user-agent": "OLVCommerceLinkChecker/1.0", accept: "text/html" },
  });
  try {
    let res = await attempt("HEAD");
    // Muitos sites não aceitam HEAD; tenta GET.
    if (res.status === 405 || res.status === 403 || res.status === 400) res = await attempt("GET");
    if (res.status === 404 || res.status === 410) return { ok: false, error: `página não encontrada (HTTP ${res.status})` };
    if (res.status >= 500) return { ok: false, error: `servidor da loja com erro (HTTP ${res.status})` };
    const finalUrl = res.url || url;
    const host = new URL(finalUrl).hostname;
    if (!hostMatches(host, finalHostsFor(src))) return { ok: false, error: `redireciona para host inesperado: ${host}` };
    // 403/429 em marketplaces costumam ser bloqueio anti-robô: o redirecionamento para o host
    // correto já confirma o link, mesmo sem conseguir ler a página.
    return { ok: true, finalUrl };
  } catch (e) {
    return { ok: false, error: `falha de conexão: ${(e as Error).message}` };
  }
}

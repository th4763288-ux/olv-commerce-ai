// Teste ponta a ponta no navegador (Playwright). Uso local:
//   BASE=http://localhost:5173 ADMIN_PASSWORD=... DATABASE_URL=... node scripts/e2e.mjs
// Cria produtos de EXEMPLO (marcados "(exemplo)") — use só no banco de desenvolvimento.
import { createRequire } from "node:module";
import { execSync } from "node:child_process";

// Usa o Playwright do projeto ou um instalado globalmente (PLAYWRIGHT_DIR=$(npm root -g)).
const req = createRequire(process.env.PLAYWRIGHT_DIR ? `${process.env.PLAYWRIGHT_DIR}/` : import.meta.url);
const { chromium } = req("playwright");

const BASE = process.env.BASE ?? "http://localhost:5173";
const PW = process.env.ADMIN_PASSWORD;
const DB = process.env.DATABASE_URL ?? "postgres://olv:olv@localhost:5432/olv";
const SHOTS = process.env.SHOTS ?? "docs/screenshots";
const psql = (q) => execSync(`psql "${DB}" -tAc "${q}"`).toString().trim();
const ok = (cond, msg) => { if (!cond) throw new Error("FALHOU: " + msg); console.log("✔", msg); };

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

// Login
await page.goto(`${BASE}/admin`);
await page.waitForURL("**/admin/login");
await page.fill("#pw", "senha-errada");
await page.click("button:has-text('Entrar')");
await page.waitForSelector("text=Senha incorreta");
ok(true, "senha errada é recusada");
await page.fill("#pw", PW);
await page.click("button:has-text('Entrar')");
await page.waitForSelector("h1:has-text('Dashboard')");
ok(true, "login no painel");

// Configura WhatsApp e concorrente
await page.goto(`${BASE}/admin/configuracoes`);
await page.fill("input[placeholder='5511999999999']", "5511900000000");
const block = page.locator("textarea").first();
await block.fill("TintasRival"); await block.blur();
await page.click("button:has-text('Salvar')");
await page.waitForSelector("text=Configurações salvas");
ok(true, "configurações salvas");

// Importa CSV de exemplo
const csv = [
  "titulo;marca;categoria;descricao;fonte;id_externo;link_afiliado;preco;comissao_pct;avaliacao;num_avaliacoes;vendas",
  "Parafusadeira 12V com 2 baterias (exemplo);Exemplo;Ferramentas;Produto de demonstração para testar a loja.;shopee;demo-1;https://s.shopee.com.br/DEMO1;189,90;7;4,7;830;2400",
  "Nível a laser 2 linhas (exemplo);Exemplo;Ferramentas;Produto de demonstração.;shopee;demo-2;https://s.shopee.com.br/DEMO2;149,00;6;4,5;310;900",
  "Kit organizador de gaveta 10 peças (exemplo);Exemplo;Organização;Produto de demonstração.;mercadolivre;demo-3;https://mercadolivre.com/sec/DEMO3;59,90;9;4,8;1200;5000",
  "Furadeira de impacto 650W (exemplo);Exemplo;Ferramentas;Produto de demonstração.;amazon;demo-4;https://www.amazon.com.br/dp/DEMO4?tag=olv-20;239,90;;4,6;2100;",
  "Tinta acrílica TintasRival 18L (exemplo);TintasRival;Obra e Reforma;Concorrente.;shopee;demo-5;https://s.shopee.com.br/DEMO5;399,00;5;;;",
].join("\n");
await page.goto(`${BASE}/admin/importar`);
await page.fill("textarea", csv);
await page.click("button:has-text('Importar')");
await page.waitForSelector("text=4 novos");
ok(true, "CSV importado: 4 novos e 1 rejeitado (concorrente)");

// Cadastra produto próprio da OLV Infra
await page.goto(`${BASE}/admin/produtos`);
await page.click("button:has-text('Novo produto')");
await page.fill("form input[required]", "Argamassa AC-III 20kg OLV Infra (exemplo)");
await page.selectOption("form select", "olv-infra");
await page.click("button:has-text('Cadastrar produto')");
await page.waitForSelector("text=Produto cadastrado");
ok(true, "produto próprio cadastrado");

// Aprovações
await page.goto(`${BASE}/admin/aprovacoes`);
await page.waitForSelector("text=Parafusadeira 12V");
await page.screenshot({ path: `${SHOTS}/painel-aprovacoes.png`, fullPage: false });
const pending = Number(psql("select count(*) from products where status='pending'"));
ok(pending === 5, `5 produtos aguardando aprovação (${pending})`);
await page.locator("input[type=checkbox]").first().check();
for (const cb of await page.locator("input[type=checkbox]").all()) await cb.check();
await page.click("button:has-text('Aprovar 5')");
await page.waitForSelector("text=Nada aguardando aprovação");
ok(true, "aprovação em lote");

// Loja ainda vazia: links não validados
const before = await (await page.request.get(`${BASE}/api/store/products`)).json();
ok(before.total === 0, "produto aprovado sem link validado NÃO aparece na loja");

// Simula validação de link (a rede desta máquina bloqueia os marketplaces; em produção o agente faz isso)
psql("update offers set link_status='valid', link_checked_at=now()");
const after = await (await page.request.get(`${BASE}/api/store/products`)).json();
ok(after.total === 5, `com links válidos, 5 produtos na loja (${after.total})`);
const amz = after.items.find((p) => p.title.startsWith("Furadeira"));
ok(amz.offers[0].price === null, "Amazon sem preço exibido");

// Loja
await page.goto(`${BASE}/`);
await page.waitForSelector("text=Destaques");
await page.waitForSelector("text=Parafusadeira");
await page.screenshot({ path: `${SHOTS}/loja-home.png`, fullPage: true });
await page.click("text=Parafusadeira 12V com 2 baterias (exemplo)");
await page.waitForSelector("text=Comprar na Shopee");
await page.screenshot({ path: `${SHOTS}/loja-produto.png` });
const href = await page.getAttribute("a:has-text('Comprar na Shopee')", "href");
const go = await page.request.get(`${BASE}${href}`, { maxRedirects: 0 });
ok(go.status() === 302 && go.headers().location === "https://s.shopee.com.br/DEMO1", "botão Comprar redireciona ao link de afiliado");
ok(Number(psql("select count(*) from clicks")) === 1, "clique registrado");

await page.goto(`${BASE}/busca?q=laser`);
await page.waitForSelector("text=Nível a laser");
ok(true, "busca funciona");

// Produto próprio: botão de orçamento
await page.goto(`${BASE}/`);
await page.click("text=Argamassa AC-III");
await page.waitForSelector("text=Pedir orçamento");
ok(true, "produto OLV Infra com botão de orçamento");

// Celular
const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await mobile.goto(`${BASE}/`);
await mobile.waitForSelector("text=Destaques");
await mobile.screenshot({ path: `${SHOTS}/loja-celular.png` });

// Dashboard e agentes
await page.goto(`${BASE}/admin/agentes`);
await page.click("button:has-text('Executar agora') >> nth=0");
await page.waitForSelector("text=Executar agora");
await page.goto(`${BASE}/admin`);
await page.waitForSelector("text=Cliques nos links");
await page.waitForTimeout(800);
await page.screenshot({ path: `${SHOTS}/painel-dashboard.png`, fullPage: true });

ok(errors.length === 0, `sem erros de JavaScript no navegador (${errors.join(" | ")})`);
await browser.close();
console.log("\nE2E concluído com sucesso.");

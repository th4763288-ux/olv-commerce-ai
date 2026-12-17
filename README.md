# OLV COMMERCE AI

Plataforma de e-commerce de afiliados com agentes autônomos.
**Etapa 1: estrutura, loja virtual, painel e agente de pesquisa. Custo de operação: R$ 0.**

| Tela | |
|---|---|
| Loja | ![Loja](docs/screenshots/loja-home.png) |
| Painel | ![Painel](docs/screenshots/painel-dashboard.png) |

## Como funciona (custo zero)

```
Visitante ─► Loja (Vercel, grátis) ─► /go/:id ─► conta o clique ─► link de afiliado validado
Você ─────► Painel /admin (Vercel) ─► aprova produtos, importa CSV, controla agentes e orçamento
                     │
                     ▼
            PostgreSQL (Supabase, grátis)  ◄── fila de tarefas + agendamento + logs
                     ▲
GitHub Actions (grátis, de hora em hora) ─► roda os agentes ─► Telegram (grátis)
```

Nada depende do seu computador ligado nem do Claude Code: a loja roda na Vercel e os agentes rodam no GitHub Actions.

### Regras implementadas
- **Aprovação manual:** todo produto entra como "aguardando"; os encontrados por agentes sempre passam por você.
- **Link validado:** produto só aparece na loja com link de afiliado válido. O link precisa ser https, vir do host da loja, conter sua identificação de afiliado e responder. Revalidação a cada 24 h.
- **Sem dados inventados:** preço, avaliação, vendas e comissão vêm só das fontes. Dado ausente aparece como ausente.
- **Desconto real:** calculado contra o histórico de preços coletado pelo próprio sistema, nunca contra o "preço de" do vendedor.
- **Amazon:** preço nunca exibido até existir a API oficial (exigência do contrato).
- **Preço vencido:** some da loja depois do prazo da fonte (padrão 24 h).
- **Concorrentes da OLV Infra:** produtos com termos da lista são rejeitados automaticamente.
- **Guardião de Orçamento:** toda chamada paga futura passa por ele. Com limite US$ 0 (padrão), nada pago é chamado. Inclui kill switch.
- **LGPD:** cliques guardam só um hash diário anônimo, nunca o IP.

## Estrutura

```
packages/core   banco (Drizzle), fila, agentes, pontuação, links, orçamento, importador CSV
apps/server     API (Fastify): loja pública, /go, painel admin
apps/web        React + Vite + Tailwind: loja e painel
api/index.ts    adaptador da API para a Vercel
.github/        agentes de hora em hora + CI
scripts/e2e.mjs teste ponta a ponta no navegador
```

## Rodar localmente

Requisitos: Node 22, pnpm 10 e PostgreSQL 16.

```bash
pnpm install
cp .env.example .env          # ajuste DATABASE_URL, ADMIN_PASSWORD, SESSION_SECRET
pnpm db:migrate               # cria tabelas e dados iniciais
pnpm --filter @olv/server dev # API em http://localhost:3001
pnpm --filter @olv/web dev    # loja em http://localhost:5173 e painel em /admin
pnpm agents:once              # roda um ciclo dos agentes
pnpm test                     # testes (usa o banco olv_test)
```

## Colocar no ar de graça (passo a passo)

1. **Supabase:** crie um projeto em supabase.com. Em *Project Settings › Database › Connection string*, copie a URL do **Transaction pooler** (porta 6543). Ela será o `DATABASE_URL`.
2. **GitHub:** suba este código para um repositório (pode ser privado). Em *Settings › Secrets and variables › Actions*, crie o segredo `DATABASE_URL`.
   O workflow **Agentes OLV** passa a rodar de hora em hora. Rode-o uma vez manualmente em *Actions › Agentes OLV › Run workflow*: ele também cria as tabelas.
3. **Vercel:** em vercel.com, importe o repositório (a configuração já está em `vercel.json`). Em *Environment Variables*, defina:
   `DATABASE_URL`, `ADMIN_PASSWORD`, `SESSION_SECRET` (gere com `openssl rand -hex 32`), `PUBLIC_URL` (a URL do site), `DB_POOL_MAX=1` e `NODE_ENV=production`.
4. **Telegram (opcional):** fale com o @BotFather, crie um bot e pegue o token. Mande uma mensagem para o bot e pegue seu `chat_id` em `https://api.telegram.org/bot<TOKEN>/getUpdates`.
   Cadastre `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID` nos segredos do GitHub.
5. Acesse `https://seu-site.vercel.app/admin`, configure o WhatsApp, os concorrentes e as **Fontes e links** (ajuste o padrão com um link de afiliado real seu).

Limites gratuitos:
- **Supabase:** 500 MB de banco. O projeto pausa após 7 dias sem uso, o que não acontece aqui porque os agentes acessam o banco de hora em hora.
- **GitHub Actions:** 2.000 min/mês em repositório privado; cada ciclo leva cerca de 1 min, o que dá uns 750 min/mês.
- **Vercel Hobby:** uso pessoal e não comercial. Quando a loja gerar receita, avalie o plano Pro ou Cloudflare Pages.

## Fluxo diário (Etapa 1)
1. Gere links no painel de cada programa de afiliados e importe por CSV (modelo em *Importar CSV*) ou cadastre em *Produtos*.
2. Aprove em *Aprovações*; a pontuação mostra desconto real, avaliação, procura e comissão.
3. O Validador de Links confere os links; os aprovados com link válido aparecem na loja.
4. Acompanhe cliques, agentes, custos e atividades no painel.

## O que depende de aprovação externa
- **Shopee Affiliate Open API:** pesquisa automática. O adaptador será ativado quando as credenciais chegarem.
- **Amazon Creators API:** exige 10 vendas em 30 dias.
- **Feeds de redes de afiliados (Lomadee, Awin):** já suportados; basta cadastrar a URL do feed em *Configurações*.
- **Mercado Livre:** sem API pública de link de afiliado; os links são gerados no painel do programa e importados.

Planejamento completo: [docs/PLANEJAMENTO.md](docs/PLANEJAMENTO.md).

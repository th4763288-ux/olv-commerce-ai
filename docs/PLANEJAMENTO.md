# OLV COMMERCE AI — Planejamento Técnico (v1)

> Status: **Etapa 1 implementada (modo custo zero)**. Ver README.md.
> Mudança aprovada: os agentes rodam no GitHub Actions (grátis) em vez de um servidor pago; o mesmo código roda num worker contínuo (`pnpm agents:forever`) quando valer a pena.
> Data: 17/12/2026. Preços em US$ (a maioria dos serviços cobra em dólar).

---

## 0. Resumo executivo

- **É viável** construir a plataforma como pedido, rodando 24h numa nuvem própria, sem depender do Claude Code. O Claude Code fica só para desenvolver e manter.
- **O gargalo não é técnico, é de acesso.** Quase toda automação "de verdade" depende de aprovações externas que levam de dias a semanas: API de afiliados da Shopee, Creators API da Amazon (exige vendas prévias), auditoria da API de postagem do TikTok, App Review da Meta e auditoria da API do YouTube. **Recomendo solicitar essas aprovações já**, em paralelo com o desenvolvimento da Etapa 1.
- **O maior custo é a geração de vídeo por IA** (US$ 0,08–0,15 por segundo gerado). Todo o resto cabe em ~US$ 10–40/mês na fase de validação.
- **Custo estimado na validação: ~US$ 40–60/mês** (1 vídeo/dia no modo econômico). Detalhes na seção 7.
- Alguns pedidos precisam de ajuste por limitação real das plataformas (seção 4.3): por exemplo, o Mercado Livre não tem API pública para gerar link de afiliado, e a Amazon proíbe exibir preço que não venha da API oficial dela.

---

## 1. Arquitetura proposta

### 1.1 Visão geral

```
                    ┌────────────────────────── NUVEM (24h) ──────────────────────────┐
                    │                                                                  │
 Consumidor ──────► │  LOJA (React Router 7 + Vite, SSR p/ SEO)  ──►  /go/:id          │
                    │        │                                       (redirect +       │
                    │        │                                        contagem clique) │
 Você (admin) ────► │  DASHBOARD (React + Vite + Tailwind)                             │
                    │        │                                                         │
                    │        ▼                                                         │
                    │  API (Node.js + Fastify + TypeScript)                            │
                    │        │                                                         │
                    │        ▼                                                         │
                    │  PostgreSQL (Supabase)  ◄──── filas + agendamentos (pg-boss) ───┐│
                    │        ▲                                                         ││
                    │        │                                                        ││
                    │  WORKER (Node.js, sempre ligado, Docker)  ◄─────────────────────┘│
                    │   ├─ Agente de Pesquisa      ├─ Agente de Redes Sociais          │
                    │   ├─ Agente de Catálogo      ├─ Agente de Métricas               │
                    │   ├─ Estúdio de Vídeo        ├─ Agente de Otimização             │
                    │   └─ Guardião de Orçamento (bloqueia qualquer chamada paga)      │
                    │        │                                                         │
                    │        ▼                                                         │
                    │  Armazenamento de mídia (Cloudflare R2 / Supabase Storage)       │
                    └────────┬─────────────────────────────────────────────────────────┘
                             ▼
     APIs externas: marketplaces · redes de afiliados · LLM · imagem · vídeo · voz · redes sociais
     Notificações: Telegram (grátis) e e-mail
```

### 1.2 Decisões e justificativas

| Camada | Escolha | Por quê |
|---|---|---|
| Monorepo | pnpm workspaces + TypeScript | Um repositório, tipos compartilhados entre loja, API e agentes |
| Loja pública | React Router 7 (modo framework, roda sobre Vite) + Tailwind | Mantém React/Vite, mas com SSR: loja de afiliados vive de SEO, e SPA pura indexa mal |
| Dashboard | React + Vite + Tailwind + Recharts | Pedido original; atualização em tempo real via SSE |
| API | Fastify + Zod | Leve, rápido, validação forte |
| Banco | PostgreSQL no Supabase + Drizzle ORM | Persistente, plano grátis, backups, auth pronto para o admin |
| Filas e agendamento | **pg-boss** (filas dentro do próprio Postgres) | Dispensa Redis (menos um serviço pago); tem retry, backoff, cron, dead-letter |
| Worker | Container Docker em Railway, Render ou Fly.io | Processo sempre ligado e reinício automático em caso de queda |
| Renderização de vídeo | FFmpeg + Remotion (templates em React) | Legendas, logo, CTA e transições como código; custo zero por render |
| Mídia | Cloudflare R2 | 10 GB grátis e **sem custo de saída** (vídeo consome muita banda) |
| IA de texto | API da Anthropic: Claude Haiku 5.5 para tarefas em massa, Claude Sonnet 5.5 para roteiros | Haiku custa US$ 0,10/0,50 por milhão de tokens; Batch API dá 50% de desconto no que não é urgente |
| Monitoramento | Endpoint de saúde + "heartbeat" de cada agente + Sentry (plano grátis) + alertas no Telegram | Você é avisado se algum agente parar |

### 1.3 Princípio de design dos agentes

Os "agentes" serão **pipelines determinísticos com IA em pontos específicos**, e não um LLM livre decidindo tudo. Exemplo: o código busca, filtra e calcula a comissão; o LLM só classifica o potencial viral e escreve o roteiro. Motivos:
1. **Custo previsível**: cada etapa tem custo conhecido e passa pelo Guardião de Orçamento.
2. **Não inventar dados**: preço, desconto, avaliação e comissão vêm **sempre** da fonte, nunca do LLM. O LLM recebe esses dados como entrada e não pode alterá-los (validação por schema).
3. **Auditável**: cada passo grava um log em `agent_runs` e `activity_log`.

### 1.4 Independência do Claude Code

| Componente | Onde roda | Depende do seu PC ou do Claude? |
|---|---|---|
| Loja e dashboard | Vercel ou Cloudflare Pages | Não |
| API e worker | Railway, Render ou Fly.io | Não |
| Banco, filas e agendamentos | Supabase | Não |
| IA (texto, imagem, voz, vídeo) | APIs pagas por uso, com chave própria | Não. A API da Anthropic é **separada** da sua assinatura do Claude e cobrada por uso |
| Código-fonte | GitHub, com deploy automático a cada push | Não |

---

## 2. Agentes e fluxo 24h

| Agente | Frequência padrão | O que faz | Usa IA paga? |
|---|---|---|---|
| Pesquisa | a cada 2–4 h, respeitando o rate limit de cada fonte | Busca ofertas nas APIs e feeds, normaliza, deduplica e compara preços entre lojas (por EAN/GTIN ou similaridade de título) | Só para classificar (Haiku, centavos) |
| Pontuação | após cada pesquisa | Score = desconto real (vs. histórico de preço **próprio**) + avaliação + vendas + comissão estimada + potencial viral; gera o ranking | Haiku (barato) |
| Catálogo | após aprovação | Publica na loja, gera descrição e SEO, valida o link de afiliado | Haiku |
| Atualizador de preços | a cada 6–24 h (a Amazon exige ≤ 24 h) | Atualiza preço e estoque; despublica o que ficou indisponível | Não |
| Estúdio de vídeo | conforme cota diária | Roteiro → narração → cenas → render → legendas → CTA → exporta 9:16 | **Sim, o principal custo** |
| Redes sociais | conforme agenda | Legenda, hashtags, agendamento, publicação via API oficial | Haiku |
| Métricas | a cada 6 h | Coleta views, curtidas e comentários das redes, cliques próprios e conversões dos relatórios de afiliado | Não |
| Otimização | 1×/dia | Relatório diário e recomendações; ajusta pesos do score e horários | Sonnet, 1 chamada/dia |
| Guardião | antes de toda chamada paga | Reserva o custo estimado; bloqueia e pausa a fila se o limite estourar | Não |

**Fluxo:** pesquisa → filtro → **[aprovação manual]** → loja → vídeo → **[aprovação manual]** → publicação → métricas → otimização → repete.
Cada etapa é um job na fila, com retry exponencial, fila de erros (dead-letter), idempotência (não posta duas vezes) e log.

---

## 3. Modelo de dados (principais tabelas)

`sources` (marketplaces/redes) · `affiliate_accounts` (tags/IDs, credenciais criptografadas) · `products` · `offers` (produto × loja, preço, comissão, link afiliado, `link_validated_at`) · `price_history` · `categories` · `research_runs` · `product_scores` · `approvals` · `scripts` · `media_assets` · `videos` · `social_accounts` · `posts` · `post_metrics` · `clicks` (via `/go/:id`, IP com hash — LGPD) · `conversions` (importadas dos relatórios de afiliado) · `api_costs` (cada chamada paga: serviço, unidades, US$) · `budgets` · `settings` · `agent_runs` · `activity_log` · `notifications`.

---

## 4. Integrações: o que existe de fato

### 4.1 Marketplaces e afiliados

| Fonte | API oficial para buscar produtos/preços | Link de afiliado automático | Aprovação necessária | Observações |
|---|---|---|---|---|
| **Shopee** | Sim: Affiliate Open API (GraphQL, endpoint BR) com ofertas, preços, comissão | **Sim** (a própria API devolve link rastreado) | Programa de Afiliados + pedido de acesso à Open API (relatos de 5–15 dias; não confirmado oficialmente) | **Melhor fonte para começar.** Também tem relatório de conversões |
| **Mercado Livre** | Sim: API de itens, preços e avaliações (app no DevCenter + OAuth) | **Não encontrei API pública**: o link é gerado no painel "Afiliados e Criadores" | Programa de Afiliados ML + app de desenvolvedor | Alternativa: fluxo semiautomático. O sistema monta a lista; você gera os links no painel (em lote); o sistema importa e valida. Verificarei de novo antes de implementar |
| **Amazon BR** | Creators API (substituiu a PA-API 5) | Sim, pela tag de associado | Amazon Associados **+ 10 vendas qualificadas nos últimos 30 dias** para liberar a API | Antes disso: link manual com sua tag e **sem exibir preço** ("Ver preço na Amazon"), porque o contrato proíbe exibir preço que não venha da API ou que tenha mais de 24 h |
| **TikTok Shop** | Existem "Affiliate APIs", mas **não confirmei disponibilidade no Brasil** | Na prática, a afiliação é feita pelo app (vitrine do criador) | Conta de criador elegível (fontes divergem: 1.000 a 5.000 seguidores) | Fica para depois; o sistema registra produtos manualmente |
| **Redes de afiliados** (Awin, Lomadee, Rakuten etc.) | Sim: feeds de produtos (CSV/XML/API) com deep links | Sim | Cadastro na rede + aprovação por anunciante | Ótimo para "outros marketplaces"; muitos feeds são grátis |

**Validação de links (regra obrigatória):** nenhum link vai para a loja ou para um post sem que o sistema confirme que (a) foi gerado pela API/painel oficial ou contém sua tag/ID, (b) resolve com HTTP 200 para o produto certo e (c) foi verificado nas últimas N horas.

**Sem raspagem (scraping):** os termos de uso dessas plataformas proíbem ou restringem raspagem. Usarei só APIs, feeds e ações suas no painel. Se algo não tiver fonte autorizada, o sistema mostra "sem dado", nunca um valor inventado.

### 4.2 Redes sociais

| Rede | Publicar via API | Restrições reais | Métricas |
|---|---|---|---|
| **TikTok** | Content Posting API | Até passar na **auditoria do TikTok**, posts saem **privados**, com no máximo 5 usuários/24 h. Mesmo auditado, há teto diário de criadores | Display API (views, curtidas, comentários dos seus vídeos) |
| **Instagram Reels** | Graph API (conta Profissional ligada a uma Página do Facebook) | **App Review da Meta** para a permissão de publicação; limite diário de posts via API (verificar o valor atual) | Insights API |
| **YouTube Shorts** | Data API v3 | Cota de 10.000 unidades/dia; cada upload custa ~1.600, então **~6 uploads/dia**. Projetos não auditados têm uploads travados como privados até a auditoria | YouTube Analytics API |

Alternativa enquanto as aprovações não saem: o sistema prepara vídeo + legenda + hashtags e manda para seu celular (Telegram), e você publica em ~30 s por post. Também dá para usar o modo "rascunho/inbox" do TikTok, se disponível para o app.

**Cliques:** medidos por nós mesmos (todo link passa por `/go/:id`), sem depender das redes. **Conversões e comissões confirmadas** vêm dos relatórios oficiais: API na Shopee; import de CSV no ML e na Amazon até termos API.

### 4.3 Ajustes que proponho aos pedidos originais

1. **"Vídeo mostrando o funcionamento do produto"**: modelos de vídeo por IA **não reproduzem fielmente um produto específico**. Eles inventam detalhes (botões, formato, acessórios). Isso pode virar **publicidade enganosa (CDC, art. 37)** e gerar reclamação ou banimento. Proposta: **formato híbrido**:
   - fotos oficiais do produto (com animação de câmera, recorte e motion graphics) nas cenas em que aparece **o produto**;
   - vídeo por IA só para **contexto e situação de uso** (ex.: "sala com pelo de cachorro no sofá", "carro sujo"), sem mostrar uma versão inventada do produto;
   - roteiro limitado às características que constam na ficha oficial.
   O resultado parece publicidade comercial e não é "slideshow", mas também não promete o que o produto não faz.
2. **Direitos de imagem**: as fotos dos anúncios pertencem a vendedores ou marcas. Exibi-las na loja via API é o uso previsto; usá-las em anúncios é zona cinzenta. O sistema registrará a origem de cada imagem, e você decide a política (as redes de afiliados costumam liberar o material para divulgação).
3. **Publicação 100% automática em massa**: TikTok e YouTube penalizam conteúdo "repetitivo/produzido em massa" e exigem **rótulo de conteúdo gerado por IA** quando realista. O CONAR exige identificar publicidade (#publi / "link de afiliado"). O sistema aplica rótulo e aviso automaticamente e limita a frequência por conta.
4. **"Descontos reais"**: o desconto é calculado contra o **nosso próprio histórico de preços** (salvo a cada coleta), e não contra o "preço de" informado pelo vendedor, que costuma ser inflado. Nas primeiras semanas o histórico é curto, e o sistema avisa isso.

---

## 5. Estúdio de vídeo (Etapa 2): pipeline

1. **Seleção**: top do ranking aprovado, respeitando a cota diária.
2. **Análise**: LLM lê a ficha oficial e extrai benefícios, público e objeções (só fatos da ficha).
3. **Roteiro**: 20–35 s, estrutura gancho (0–2 s) → problema → solução → 3 benefícios → CTA. Saída JSON com cenas, texto de tela e falas.
4. **Narração pt-BR**: TTS com timestamps por palavra (ElevenLabs devolve o alinhamento), o que gera **legendas sincronizadas grátis** sem rodar transcrição.
5. **Cenas**:
   - econômico: fotos do produto + motion graphics (Remotion) + 1–2 clipes de IA de contexto (5 s cada);
   - premium: 3–4 clipes de IA (imagem→vídeo a partir de cenas geradas) + fotos do produto.
6. **Montagem** (Remotion/FFmpeg): legendas animadas, marca OLV, CTA "link na bio", trilha livre de direitos, rótulo de IA.
7. **Exporta** 1080×1920 MP4 para TikTok, Reels e Shorts, com capa.
8. **Biblioteca**: vídeo, roteiro, custo, status de aprovação e métricas posteriores.

**Custo estimado por vídeo de ~30 s:**

| Item | Econômico | Premium |
|---|---|---|
| Roteiro + legendas sociais (LLM) | ~US$ 0,01 | ~US$ 0,03 |
| Imagens de cena (2–4 × ~US$ 0,04) | US$ 0,08 | US$ 0,16 |
| Vídeo IA (Veo 3.1 Fast / Kling ≈ US$ 0,08–0,15/s) | 10 s ≈ US$ 1,00–1,50 | 20 s ≈ US$ 2,00–3,00 |
| Narração (TTS) | ~US$ 0,00–0,10 (cota grátis do Google/Azure) | ~US$ 0,10–0,20 (ElevenLabs) |
| Render (no nosso worker) | US$ 0 | US$ 0 |
| **Total** | **~US$ 1,10–1,70** | **~US$ 2,30–3,40** |

Há ainda um **modo zero custo** (só fotos + motion graphics + TTS grátis), útil para testar o pipeline e os nichos antes de gastar com IA de vídeo.
*Preços de vídeo IA mudam rápido e vieram de fontes secundárias. Confirmarei na página oficial de cada provedor e trarei para sua aprovação antes de integrar.*

---

## 6. Controle de custos (desde a Etapa 1)

- Tabela `api_costs`: **toda** chamada paga é registrada (serviço, modelo, unidades, US$).
- **Guardião de Orçamento**: antes da chamada, reserva o custo estimado; se o gasto do dia/mês + a reserva passar do limite, **não chama**, pausa a fila daquele serviço e notifica você.
- Limites configuráveis: US$/dia e US$/mês (global e por serviço), vídeos/dia, produtos pesquisados/dia, posts/dia por rede.
- Seletor de modelo por tarefa (econômico × qualidade), com custo exibido.
- Cache: não reprocessa produto sem mudança, não regera roteiro já aprovado; usa prompt caching e Batch API da Anthropic.
- **Kill switch** no dashboard: pausa todos os agentes com um clique.
- Padrão inicial sugerido: US$ 2/dia e US$ 50/mês; 1 vídeo/dia; 300 produtos pesquisados/dia.

---

## 7. Estimativa de custo mensal

| Item | Validação (mês 1–2) | Crescimento | Escala |
|---|---|---|---|
| Hospedagem loja/dashboard (Vercel/Cloudflare Pages) | US$ 0 | US$ 0–20 | US$ 20 |
| Worker + API (Railway/Render) | US$ 5–7 | US$ 10–20 | US$ 25–50 |
| Banco (Supabase) | US$ 0 (free)¹ | US$ 25 (Pro) | US$ 25+ |
| Mídia (Cloudflare R2) | US$ 0 (10 GB free) | US$ 1–3 | US$ 5–10 |
| Domínio .com.br | ~US$ 1 (≈ R$ 40/ano) | ~US$ 1 | ~US$ 1 |
| LLM (Anthropic API) | US$ 2–5 | US$ 10–20 | US$ 30–60 |
| Voz (TTS) | US$ 0 (cota grátis) | US$ 5–22 | US$ 22–99 |
| Vídeo IA | ~US$ 35–50 (1/dia econômico) | ~US$ 200–300 (3/dia misto) | US$ 700–1.000+ (10/dia) |
| Monitoramento (Sentry/Telegram) | US$ 0 | US$ 0 | US$ 0–26 |
| **Total aproximado** | **~US$ 45–65/mês** | **~US$ 250–400/mês** | **~US$ 850–1.300/mês** |

¹ O plano grátis do Supabase pausa projetos inativos; com o worker acessando o banco todo dia, isso não ocorre, mas não há backup diário. Recomendo o Pro quando houver dados importantes.
**Sem o vídeo IA (modo zero custo), a operação inteira roda por ~US$ 10–15/mês.**

---

## 8. O que dá para fazer já × o que depende de terceiros

### 8.1 Implementável imediatamente (sem credenciais pagas)
- Monorepo, banco, migrações, filas, agendador, logs, retry, notificações (Telegram é grátis)
- Dashboard completo (identidade preta/dourada/prateada), área dos agentes, configurações, aprovações, kill switch e orçamento
- Loja virtual completa: home, categorias, busca, página de produto, `/go/:id` com contagem de cliques, SEO
- Cadastro manual e importação CSV de produtos e links de afiliado (funciona com qualquer marketplace)
- Validador de links de afiliado
- Agente de pesquisa com **adaptadores** por fonte e testes com dados de exemplo (fixtures **marcados como teste**, nunca exibidos como reais)
- Templates de vídeo (Remotion) e modo de vídeo "zero custo"
- Deploy local com Docker Compose

### 8.2 Depende de credenciais/aprovações (peça já, porque levam tempo)

| # | O que solicitar | Custo | Desbloqueia |
|---|---|---|---|
| 1 | Programa de Afiliados Shopee + acesso à **Affiliate Open API** | Grátis | Pesquisa e links automáticos (fonte principal) |
| 2 | Programa de Afiliados **Mercado Livre** + app no DevCenter | Grátis | Dados de produtos; links via painel |
| 3 | **Amazon Associados BR** | Grátis | Links com tag; Creators API após 10 vendas/30 dias |
| 4 | Cadastro em **Lomadee** e/ou **Awin** | Grátis | Feeds de outras lojas |
| 5 | Conta **Supabase**, **Railway/Render**, **Cloudflare**, **GitHub** | Grátis no início | Infra |
| 6 | Domínio (ex.: olvcommerce.com.br) | ~R$ 40/ano | Loja no ar |
| 7 | Chave da **API da Anthropic** (Console, separada da assinatura) | Pré-pago, ~US$ 5 iniciais | Agentes de IA |
| 8 | **TikTok for Developers**: app + Content Posting API + auditoria | Grátis | Postagem pública no TikTok |
| 9 | **Meta for Developers**: app + Instagram Profissional + App Review | Grátis | Postagem no Instagram |
| 10 | **Google Cloud**: YouTube Data API + auditoria | Grátis | Postagem no YouTube |
| 11 | Provedores de imagem/vídeo/voz (Google Veo/Gemini, Kling, ElevenLabs etc.) | Pago, **só após sua aprovação** | Estúdio de vídeo |

Nada pago será integrado sem eu apresentar o custo e você aprovar (item 11 é o principal).

---

## 9. Plano por etapas, com critérios de aceite

### ETAPA 1: Estrutura e loja (≈ 4 entregas)
- **1A. Fundação**: monorepo, Postgres + Drizzle, pg-boss, worker com heartbeat, logs, Telegram, Docker Compose, CI no GitHub.
  *Aceite:* `docker compose up` sobe tudo; um job de teste roda, falha, faz retry e aparece no log.
- **1B. Dashboard**: login admin, KPIs (com zero, sem números falsos), área dos agentes, configurações, orçamento, aprovações, kill switch.
  *Aceite:* alterar um limite no painel realmente bloqueia o agente.
- **1C. Loja**: home, categorias, busca, página de produto, redirect `/go/:id`, SEO/sitemap, aviso de afiliado.
  *Aceite:* produto aprovado aparece na loja; clique é contado; link inválido nunca é exibido.
- **1D. Agente de pesquisa v1**: adaptador Shopee (quando a API for liberada), adaptador ML (dados) + importação de links, CSV/feeds, score e ranking, histórico de preços.
  *Aceite:* rodada agendada gera ranking com dados reais e rastreáveis até a fonte; custo registrado.
- **Deploy em nuvem** e teste de 72 h rodando sozinho.

### ETAPA 2: Produção de conteúdo
Roteiros → TTS → legendas → templates Remotion → integração de imagem/vídeo IA (após aprovação de custos) → biblioteca → fila de aprovação de vídeos.
*Aceite:* 5 vídeos de produtos reais, aprovados por você, com custo por vídeo dentro da meta.

### ETAPA 3: Automação e operação autônoma
Publicação oficial (conforme cada aprovação sair), agenda, métricas, relatórios de conversão, otimização diária, ativação gradual de automação por tarefa ("já testado → pode rodar sem aprovação").
*Aceite:* 14 dias de operação sem intervenção além das aprovações, com alertas funcionando.

Cada etapa só avança com seu OK, depois de testes automatizados e uma demonstração.

---

## 10. Riscos e conformidade

- **LGPD:** cliques registrados com IP anonimizado (hash), política de privacidade e banner de cookies na loja.
- **CONAR / CDC:** identificação de publicidade e de link de afiliado em posts e na loja; roteiro só com fatos da ficha.
- **Termos das plataformas:** sem raspagem, só APIs e feeds oficiais, respeitando rate limits; rótulo de IA nos vídeos.
- **Dependência de aprovação:** se TikTok, Meta ou YouTube negarem a publicação automática, o modo "preparar e enviar ao celular" continua funcionando.
- **Receita:** não há garantia de vendas. O plano prioriza validar nicho e conversão com gasto mínimo antes de escalar.

---

## 11. Decisões que preciso de você

1. **Nicho inicial**: um nicho focado (ex.: casa e limpeza, pets, automotivo) converte e treina o algoritmo melhor que "tudo".
2. **Hospedagem**: Railway (mais simples) ou Render/Fly.io?
3. **Orçamento inicial**: aprova o teto padrão de US$ 50/mês (US$ 2/dia)?
4. **Formato de vídeo**: aceita o formato híbrido (fotos reais do produto + IA só para cenas de contexto)?
5. **Quais programas de afiliado você já tem** (Shopee, ML, Amazon, Lomadee/Awin)?
6. **Domínio e nome da loja**: "OLV COMMERCE AI" também é o nome que o consumidor verá, ou a loja terá marca própria?
7. Onde guardar o código: posso criar um repositório no GitHub para o projeto?

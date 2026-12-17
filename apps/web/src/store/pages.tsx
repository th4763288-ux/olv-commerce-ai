import { Link, useOutletContext, useParams, useSearchParams } from "react-router";
import { useEffect, useState } from "react";
import { ArrowRight, BadgeCheck, ExternalLink, MessageCircle, Star } from "lucide-react";
import { useApi, brl, timeAgo } from "../lib/hooks";
import type { Category, PublicProduct, StoreConfig } from "../lib/types";
import { ProductGrid, ProductImage } from "./ProductCard";

type Ctx = { cfg: StoreConfig | null; cats: Category[] | null };

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="card px-6 py-16 text-center text-silver-400">{children}</div>;
}

function Section({ title, subtitle, children, action }: { title: string; subtitle?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="mx-auto mt-14 max-w-7xl px-4 sm:px-6">
      <div className="mb-5 flex items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-silver-100 sm:text-2xl">{title}</h2>
          {subtitle && <p className="mt-1 text-sm text-silver-400">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function HomePage() {
  const { cfg, cats } = useOutletContext<Ctx>();
  const { data, loading } = useApi<{ featured: PublicProduct[]; latest: PublicProduct[]; own: PublicProduct[] }>("/api/store/home");
  const visibleCats = (cats ?? []).filter((c) => c.count > 0);
  return (
    <>
      <section className="relative overflow-hidden border-b border-white/[0.06]">
        <div className="bg-grid absolute inset-0 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" />
        <div className="absolute -top-40 left-1/2 h-80 w-[48rem] -translate-x-1/2 rounded-full bg-gold-400/10 blur-3xl" />
        <div className="relative mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24">
          <span className="badge bg-gold-400/10 text-gold-300 ring-1 ring-gold-400/30"><BadgeCheck className="h-3.5 w-3.5" /> Ofertas com links verificados</span>
          <h1 className="font-display mt-5 max-w-3xl text-4xl font-semibold leading-[1.08] tracking-tight sm:text-6xl">
            <span className="text-silver">Ferramentas, obra e casa.</span><br /><span className="text-gold">Só o que vale a pena.</span>
          </h1>
          <p className="mt-5 max-w-xl text-base text-silver-400 sm:text-lg">{cfg?.tagline}</p>
          {visibleCats.length > 0 && (
            <div className="mt-8 flex flex-wrap gap-2">
              {visibleCats.slice(0, 6).map((c) => (
                <Link key={c.slug} to={`/c/${c.slug}`} className="btn-ghost">{c.name}<span className="text-silver-500">{c.count}</span></Link>
              ))}
            </div>
          )}
        </div>
      </section>

      {loading ? <div className="mx-auto mt-14 max-w-7xl px-4 text-silver-500 sm:px-6">Carregando…</div> : (
        <>
          <Section title="Destaques" subtitle="As melhores oportunidades segundo nosso ranking."
            action={<Link to="/busca" className="hidden items-center gap-1 text-sm text-gold-300 hover:text-gold-200 sm:flex">Ver tudo <ArrowRight className="h-4 w-4" /></Link>}>
            {data?.featured.length ? <ProductGrid items={data.featured} /> : <Empty>Em breve, as primeiras ofertas selecionadas.</Empty>}
          </Section>
          {data?.own.length ? (
            <Section title="Produtos OLV Infra" subtitle="Materiais de construção da nossa própria empresa, com orçamento direto.">
              <ProductGrid items={data.own} />
            </Section>
          ) : null}
          {data && data.latest.length > 0 && (
            <Section title="Recém-chegados"><ProductGrid items={data.latest} /></Section>
          )}
        </>
      )}
    </>
  );
}

function Pager({ page, total, pageSize, onPage }: { page: number; total: number; pageSize: number; onPage: (p: number) => void }) {
  const pages = Math.ceil(total / pageSize);
  if (pages <= 1) return null;
  return (
    <div className="mt-8 flex items-center justify-center gap-3 text-sm">
      <button className="btn-ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>Anterior</button>
      <span className="text-silver-400">Página {page} de {pages}</span>
      <button className="btn-ghost" disabled={page >= pages} onClick={() => onPage(page + 1)}>Próxima</button>
    </div>
  );
}

export function ListingPage() {
  const { slug } = useParams();
  const { cats } = useOutletContext<Ctx>();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const page = Number(params.get("page") ?? 1);
  const qs = new URLSearchParams({ ...(q ? { q } : {}), ...(slug ? { categoria: slug } : {}), page: String(page) });
  const { data, loading } = useApi<{ items: PublicProduct[]; total: number; page: number; pageSize: number }>(`/api/store/products?${qs}`);
  const cat = cats?.find((c) => c.slug === slug);
  const title = slug ? cat?.name ?? "Categoria" : q ? `Resultados para “${q}”` : "Todos os produtos";
  useEffect(() => { document.title = `${title} · OLV Commerce`; }, [title]);
  return (
    <Section title={title} subtitle={data ? `${data.total} produto(s)` : undefined}>
      {loading ? <p className="text-silver-500">Carregando…</p> : data?.items.length ? (
        <>
          <ProductGrid items={data.items} />
          <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={(p) => { params.set("page", String(p)); setParams(params); }} />
        </>
      ) : <Empty>Nenhum produto encontrado{q ? " para essa busca" : ""}.</Empty>}
    </Section>
  );
}

export function ProductPage() {
  const { slug } = useParams();
  const { cfg } = useOutletContext<Ctx>();
  const { data: p, error, loading } = useApi<PublicProduct>(`/api/store/products/${slug}`);
  const [img, setImg] = useState(0);
  useEffect(() => { if (p) document.title = `${p.title} · OLV Commerce`; }, [p]);
  if (loading) return <div className="mx-auto max-w-7xl px-4 py-16 text-silver-500 sm:px-6">Carregando…</div>;
  if (error || !p) return <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6"><Empty>Produto não encontrado ou indisponível. <Link className="text-gold-300" to="/">Voltar à loja</Link></Empty></div>;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <nav className="mb-6 text-xs text-silver-500">
        <Link to="/" className="hover:text-silver-200">Início</Link>
        {p.category?.slug && <> / <Link to={`/c/${p.category.slug}`} className="hover:text-silver-200">{p.category.name}</Link></>}
      </nav>
      <div className="grid gap-8 lg:grid-cols-2">
        <div>
          <div className="card overflow-hidden"><ProductImage src={p.images[img]} alt={p.title} className="aspect-square w-full p-6" /></div>
          {p.images.length > 1 && (
            <div className="mt-3 flex gap-2 overflow-x-auto">
              {p.images.map((src, i) => (
                <button key={src} onClick={() => setImg(i)} className={`h-16 w-16 shrink-0 overflow-hidden rounded-lg border ${i === img ? "border-gold-400" : "border-white/10"}`}>
                  <ProductImage src={src} alt="" className="h-full w-full p-1" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="space-y-6">
          <div>
            {p.brand && <p className="text-xs font-semibold uppercase tracking-wider text-silver-500">{p.brand}</p>}
            <h1 className="font-display mt-1 text-2xl font-semibold leading-tight text-silver-100 sm:text-3xl">{p.title}</h1>
            {p.rating != null && p.reviewsCount ? (
              <p className="mt-2 flex items-center gap-1.5 text-sm text-silver-400"><Star className="h-4 w-4 fill-gold-400 text-gold-400" />{p.rating.toFixed(1)} · {p.reviewsCount} avaliações na loja de origem</p>
            ) : null}
          </div>

          <div className="card-gold divide-y divide-white/[0.06]">
            {p.offers.map((o) => (
              <div key={o.id} className="flex flex-wrap items-center justify-between gap-4 p-5">
                <div>
                  <p className="text-xs uppercase tracking-wider text-silver-500">{o.kind === "own" ? "Venda direta" : "Vendido por"} {o.source}</p>
                  {o.price != null ? (
                    <>
                      <p className="font-display text-3xl font-semibold text-silver-100">{brl(o.price)}</p>
                      <p className="text-[11px] text-silver-500">Preço verificado {timeAgo(o.priceUpdatedAt)} · pode mudar na loja</p>
                    </>
                  ) : <p className="font-display text-xl font-semibold text-gold-300">{o.priceNote}</p>}
                </div>
                {o.kind === "own" ? (
                  <a href={o.goUrl} rel="nofollow noopener" target="_blank" className="btn-gold"><MessageCircle className="h-4 w-4" /> Pedir orçamento</a>
                ) : (
                  <a href={o.goUrl} rel="sponsored nofollow noopener" target="_blank" className="btn-gold">Comprar na {o.source} <ExternalLink className="h-4 w-4" /></a>
                )}
              </div>
            ))}
          </div>
          <p className="text-xs leading-relaxed text-silver-500">
            {p.type === "own" ? "Produto da OLV Infra. Você será levado ao nosso WhatsApp para orçamento." :
              "Você será redirecionado para a loja parceira para concluir a compra. Este é um link de afiliado: podemos receber comissão, sem custo extra para você."}
            {cfg?.whatsapp && p.type !== "own" && <> Dúvidas? <a className="text-gold-300" href={`https://wa.me/${cfg.whatsapp}`} target="_blank" rel="noopener">Fale conosco</a>.</>}
          </p>
          {p.description && (
            <div>
              <div className="hairline mb-5" />
              <h2 className="font-display mb-3 text-lg font-semibold text-silver-100">Sobre o produto</h2>
              <p className="whitespace-pre-line text-sm leading-relaxed text-silver-300">{p.description}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-12 text-sm leading-relaxed text-silver-300 sm:px-6">
      <h1 className="font-display text-3xl font-semibold text-silver-100">Política de privacidade</h1>
      <p>Esta loja não pede cadastro e não coleta dados pessoais como nome, e-mail ou telefone.</p>
      <p>Quando você clica em “Comprar”, registramos o clique para medir o interesse pelos produtos. Guardamos apenas um identificador
        anônimo, gerado a partir do seu endereço IP e navegador combinados com uma chave que muda todo dia — não guardamos o IP em si
        e não é possível identificar você a partir dele (LGPD, art. 12).</p>
      <p>Ao seguir para a loja parceira (Shopee, Mercado Livre, Amazon e outras), valem as políticas de privacidade dessa loja.
        Os links são de afiliado: a loja parceira sabe que a visita veio daqui para pagar nossa comissão.</p>
      <p>Para dúvidas ou pedidos sobre seus dados, entre em contato pelo nosso WhatsApp.</p>
    </div>
  );
}

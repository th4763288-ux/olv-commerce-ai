import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from "react-router";
import { useEffect, useState } from "react";
import { Search, ShieldCheck } from "lucide-react";
import { useApi } from "../lib/hooks";
import type { Category, StoreConfig } from "../lib/types";

export function Logo({ size = "md" }: { size?: "sm" | "md" }) {
  return (
    <span className="flex items-center gap-2.5">
      <img src="/favicon.svg" alt="" className={size === "sm" ? "h-7 w-7" : "h-9 w-9"} />
      <span className="font-display leading-none">
        <span className={`text-gold font-bold tracking-[0.18em] ${size === "sm" ? "text-base" : "text-lg"}`}>OLV</span>
        <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-[0.35em] text-silver-400">Commerce</span>
      </span>
    </span>
  );
}

export function StoreLayout() {
  const { data: cfg } = useApi<StoreConfig>("/api/store/config");
  const { data: cats } = useApi<Category[]>("/api/store/categories");
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const nav = useNavigate();
  const loc = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  useEffect(() => { if (cfg?.name) document.title = cfg.name; }, [cfg?.name]);

  return (
    <div className="min-h-screen bg-ink-900">
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-ink-900/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3 sm:flex-nowrap sm:px-6">
          <Link to="/" aria-label="Página inicial"><Logo /></Link>
          <form className="relative w-full sm:ml-auto sm:max-w-md" onSubmit={(e) => { e.preventDefault(); nav(`/busca?q=${encodeURIComponent(q)}`); }}>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-silver-500" />
            <input className="input pl-9" placeholder="Buscar ferramentas, materiais, casa…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar produtos" />
          </form>
        </div>
        <nav className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 pb-2 sm:px-6" aria-label="Categorias">
          {(cats ?? []).filter((c) => c.count > 0).map((c) => (
            <NavLink key={c.slug} to={`/c/${c.slug}`} className={({ isActive }) =>
              `whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition ${isActive ? "bg-gold-400/15 text-gold-200" : "text-silver-400 hover:text-silver-100"}`}>
              {c.name}
            </NavLink>
          ))}
        </nav>
      </header>

      {params.get("indisponivel") && (
        <div className="mx-auto mt-4 max-w-7xl px-4 sm:px-6">
          <div className="card px-4 py-3 text-sm text-silver-300">Essa oferta não está mais disponível. Veja outras opções abaixo.</div>
        </div>
      )}

      <main><Outlet context={{ cfg, cats }} /></main>

      <footer className="mt-24 border-t border-white/[0.06] bg-ink-950">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-3">
          <div className="space-y-3">
            <Logo size="sm" />
            <p className="text-sm text-silver-400">{cfg?.tagline}</p>
          </div>
          <div className="text-sm text-silver-400 md:col-span-2">
            <p className="flex items-start gap-2"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-gold-400" />
              <span><strong className="text-silver-200">Transparência:</strong> participamos de programas de afiliados. Ao comprar por nossos links,
              podemos receber uma comissão, sem custo extra para você. A compra é feita diretamente na loja parceira, que é responsável
              pelo preço, entrega e garantia. Preços e disponibilidade podem mudar a qualquer momento — confira na loja antes de comprar.</span>
            </p>
            <p className="mt-4"><Link to="/privacidade" className="text-silver-300 underline-offset-4 hover:underline">Política de privacidade</Link></p>
          </div>
        </div>
      </footer>
    </div>
  );
}

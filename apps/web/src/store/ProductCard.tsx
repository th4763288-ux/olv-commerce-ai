import { Link } from "react-router";
import { Package, Star } from "lucide-react";
import { brl } from "../lib/hooks";
import type { PublicProduct } from "../lib/types";

export function ProductImage({ src, alt, className = "" }: { src?: string; alt: string; className?: string }) {
  if (!src) return <div className={`flex items-center justify-center bg-ink-950 ${className}`}><Package className="h-10 w-10 text-silver-500/50" /></div>;
  return <img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" className={`object-contain bg-white/[0.97] ${className}`} />;
}

export function ProductCard({ p, i = 0 }: { p: PublicProduct; i?: number }) {
  const first = p.offers[0];
  return (
    <Link to={`/p/${p.slug}`} style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}
      className="card animate-fade-up group flex flex-col overflow-hidden transition duration-300 hover:-translate-y-0.5 hover:border-gold-400/30">
      <div className="relative aspect-square overflow-hidden">
        <ProductImage src={p.images[0]} alt={p.title} className="h-full w-full p-3 transition duration-500 group-hover:scale-[1.03]" />
        {p.type === "own" && <span className="badge absolute left-3 top-3 bg-ink-950/90 text-gold-300 ring-1 ring-gold-400/40">OLV Infra</span>}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        {p.brand && <span className="text-[11px] font-semibold uppercase tracking-wider text-silver-500">{p.brand}</span>}
        <h3 className="line-clamp-2 text-sm font-medium leading-snug text-silver-100">{p.title}</h3>
        {p.rating != null && p.reviewsCount ? (
          <span className="flex items-center gap-1 text-xs text-silver-400"><Star className="h-3.5 w-3.5 fill-gold-400 text-gold-400" />{p.rating.toFixed(1)} <span className="text-silver-500">({p.reviewsCount})</span></span>
        ) : null}
        <div className="mt-auto flex items-end justify-between pt-2">
          {p.bestPrice != null
            ? <span className="font-display text-lg font-semibold text-silver-100">{brl(p.bestPrice)}</span>
            : <span className="text-sm font-medium text-gold-300">{first?.priceNote ?? "Ver preço"}</span>}
          <span className="text-[11px] text-silver-500">{p.offers.length > 1 ? `${p.offers.length} lojas` : first?.source}</span>
        </div>
      </div>
    </Link>
  );
}

export function ProductGrid({ items }: { items: PublicProduct[] }) {
  return <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">{items.map((p, i) => <ProductCard key={p.id} p={p} i={i} />)}</div>;
}

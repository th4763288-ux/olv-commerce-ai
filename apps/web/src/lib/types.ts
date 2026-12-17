export interface PublicOffer { id: number; source: string; sourceId: string; kind: string; goUrl: string; price: number | null; priceUpdatedAt: string | null; priceNote: string | null }
export interface PublicProduct {
  id: number; slug: string; title: string; brand: string | null; description: string | null; images: string[];
  type: "affiliate" | "own"; rating: number | null; reviewsCount: number | null;
  category: { slug?: string; name?: string } | null; bestPrice: number | null; offers: PublicOffer[];
}
export interface StoreConfig { name: string; tagline: string; whatsapp: string | null }
export interface Category { slug: string; name: string; count: number }

import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import * as Icons from 'lucide-react';
import {
  ArrowLeft, Zap, Truck, ShieldCheck, Sparkles, ChevronLeft, BadgeCheck,
  Tag, TrendingUp, Clock, ShoppingBag,
} from 'lucide-react';
import { useData, formatMoney, topCategories, productMinPrice } from '@/data/store';
import { mostSold, newArrivals, trending, boughtTogether } from '@/data/recommendations';
import { ProductCard } from '@/components/store/ProductCard';
import { getRecentlyViewed } from '@/state/recentlyViewed';
import type { Category, Product } from '@/types';

/**
 * Mobile-first landing page (Design 1 — App Storefront), chosen by the client.
 *
 * Phone-first throughout: single column, thumb-width snapping shelves, 44px+
 * touch targets, logical (RTL-safe) spacing. Desktop widens the same layout
 * instead of swapping it out. Everything is live data — no hard-coded products.
 *
 * UX details that matter on a phone:
 *  - the design switcher is gone (the choice is final), so the hero is the
 *    first thing on screen;
 *  - categories use each category's real icon and never clip their name;
 *  - "recently viewed" (device-local) appears above the curated shelves as soon
 *    as the shopper has opened any product, so returning users can pick up
 *    where they left off;
 *  - "bought together" gives a real cross-sell for the current best seller.
 */

/** A horizontal, snapping shelf of product cards — the core mobile pattern. */
function Shelf({ title, eyebrow, products, href, icon, showAll = true }: {
  title: string; eyebrow?: string; icon?: React.ReactNode; products: Product[]; href?: string; showAll?: boolean;
}) {
  if (!products.length) return null;
  return (
    <section className="ml-shelf">
      <div className="ml-shelf-head">
        <div>
          {eyebrow && <span className="ml-eyebrow">{icon}{eyebrow}</span>}
          <h2 className="ml-shelf-title">{title}</h2>
        </div>
        {showAll && <Link to={href || '/store/categories'} className="ml-see-all">الكل <ChevronLeft size={15} /></Link>}
      </div>
      <div className="ml-shelf-track">
        {products.map((p) => (
          <div key={p.id} className="ml-shelf-item"><ProductCard product={p} /></div>
        ))}
      </div>
    </section>
  );
}

/** Category circles: each shows its own icon, and wraps instead of clipping. */
function CategoryRow({ categories }: { categories: Category[] }) {
  const iconFor = (name: string) =>
    (Icons as unknown as Record<string, React.ComponentType<{ size?: number }>>)[name] || Icons.Sparkles;
  return (
    <div className="ml-cats is-row">
      {categories.map((c) => {
        const IconComp = iconFor(c.icon);
        return (
          <Link key={c.id} to={`/store/category/${c.id}`} className="ml-cat">
            <span className="ml-cat-dot" style={{ background: c.color }}>
              <IconComp size={22} />
            </span>
            <span className="ml-cat-name">{c.nameAr}</span>
          </Link>
        );
      })}
    </div>
  );
}

export function MobileLanding() {
  const data = useData();

  // Recently viewed lives in localStorage; read once per mount.
  const recentIds = useMemo(() => getRecentlyViewed(), []);
  const recent = useMemo(() => {
    if (!data) return [];
    const byId = new Map(data.products.map((p) => [p.id, p]));
    return recentIds.map((id) => byId.get(id)).filter((p): p is Product => !!p && p.isActive).slice(0, 8);
  }, [data, recentIds]);

  if (!data) return null;

  const cats = topCategories(data).filter((c) => c.active).slice(0, 8);
  const sold = mostSold(data, 8);
  const fresh = newArrivals(data, 6);
  const trend = trending(data, 6);
  const offers = data.products.filter((p) => p.isActive && p.variants.some((v) => v.salePrice !== null)).slice(0, 6);
  const top = sold[0];
  const alsoBought = top ? boughtTogether(data, [top.id], 6) : [];

  return (
    <div className="ml ml1">
      {/* Quick actions — the three things a dealer opens the app for. */}
      <div className="container ml1-top">
        <div className="ml1-quick">
          <Link to="/store/bulk-order" className="btn btn-primary ml1-quick-cta"><Zap size={16} /> طلب بالجملة</Link>
          <Link to="/store/offers" className="btn btn-outline"><Tag size={15} /> العروض</Link>
        </div>
      </div>

      {top && (
        <div className="container ml1-hero-wrap">
          <Link to={`/store/product/${top.id}`} className="ml1-hero">
            <div className="ml1-hero-copy">
              <span className="ml1-hero-badge"><Sparkles size={12} /> الأكثر مبيعاً</span>
              <h1>{top.nameAr}</h1>
              <p>يبدأ من <strong>{formatMoney(productMinPrice(top))}</strong></p>
              <span className="ml1-hero-cta">تسوّق الآن <ArrowLeft size={15} /></span>
            </div>
            <img src={top.images[0]} alt={top.nameAr} />
          </Link>
        </div>
      )}

      {/* Category circles — real icons, names wrap to two lines max. */}
      <div className="container"><CategoryRow categories={cats} /></div>

      {/* Recently viewed — only when the shopper has opened a product before. */}
      <Shelf title="متابعة التصفح" eyebrow="آخر ما شاهدت" icon={<Clock size={12} />} products={recent} showAll={false} />

      <Shelf title="الأكثر مبيعاً" eyebrow="طلبات حقيقية" icon={<TrendingUp size={12} />} products={sold} />
      {alsoBought.length > 0 && (
        <Shelf title="يُشترى معه أيضاً" eyebrow="من طلبات العملاء" products={alsoBought} />
      )}
      <Shelf title="عروض وخصومات" eyebrow="أسعار أقل" icon={<Tag size={12} />} products={offers} href="/store/offers" />
      <Shelf title="وصل حديثاً" eyebrow="جديد" icon={<Clock size={12} />} products={fresh} />
      <Shelf title="الرائج الآن" eyebrow="الأكثر طلباً" icon={<TrendingUp size={12} />} products={trend} />

      <div className="container">
        <div className="ml-trust">
          <span><Truck size={15} /> شحن مجاني فوق {formatMoney(data.settings.freeShippingOver)}</span>
          <span><ShieldCheck size={15} /> منتجات أصلية</span>
          <span><BadgeCheck size={15} /> أسعار جملة</span>
          <span><ShoppingBag size={15} /> دفع عند الاستلام</span>
        </div>
      </div>
    </div>
  );
}

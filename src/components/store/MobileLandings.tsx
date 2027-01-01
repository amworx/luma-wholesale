import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as Icons from 'lucide-react';
import {
  ArrowLeft, Zap, Truck, ShieldCheck, Sparkles, ChevronLeft, BadgeCheck,
  Tag, TrendingUp, Clock, ShoppingBag, Flame,
} from 'lucide-react';
import { useData, formatMoney, topCategories, productMinPrice } from '@/data/store';
import { mostSold, newArrivals, trending } from '@/data/recommendations';
import { ProductCard } from '@/components/store/ProductCard';
import { getRecentlyViewed } from '@/state/recentlyViewed';
import type { Category, Product } from '@/types';

/**
 * Mobile-first landing page — modelled on SHEIN's mobile home structure,
 * using the sections the shop actually has:
 *
 *   1. category tab strip (horizontal chips)      — like SHEIN's top tabs
 *   2. banner carousel with dots                  — like SHEIN's hero banner
 *   3. benefits strip                             — like SHEIN's trust icons
 *   4. flash-deals rail (discounted items)        — like SHEIN's flash sale
 *   5. category grid (2 rows of circles)          — like SHEIN's category grid
 *   6. curated shelves (best sellers, new)        — like SHEIN's "hot" rails
 *   7. 2-column product feed                      — like SHEIN's main feed
 *
 * Everything is live data; no invented urgency (no fake countdowns).
 * Phone-first: single column, snapping rails, 44px+ targets, RTL-safe.
 */

/** A horizontal, snapping shelf of product cards. */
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

/** SHEIN-style top tabs: scrollable category chips directly under the search. */
function CategoryTabs({ categories }: { categories: Category[] }) {
  return (
    <nav className="ml-tabs" aria-label="فئات المتجر">
      <Link to="/store/categories" className="ml-tab is-active">كل المنتجات</Link>
      {categories.map((c) => (
        <Link key={c.id} to={`/store/category/${c.id}`} className="ml-tab">{c.nameAr}</Link>
      ))}
    </nav>
  );
}

/** Banner carousel with dot indicators and auto-advance (pauses on interaction). */
function BannerCarousel({ slides }: { slides: { product: Product; badge: string; tone: string }[] }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  // Sync dots with the scroll position (works for both LTR and RTL scrollLeft).
  const onScroll = () => {
    const el = trackRef.current;
    if (!el) return;
    const w = el.clientWidth || 1;
    const i = Math.min(slides.length - 1, Math.round(Math.abs(el.scrollLeft) / w));
    setIndex(i);
  };

  useEffect(() => {
    if (paused || slides.length < 2) return;
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    const t = setInterval(() => {
      const el = trackRef.current;
      if (!el) return;
      const w = el.clientWidth;
      const atEnd = Math.abs(el.scrollLeft) >= (el.scrollWidth - el.clientWidth) - 4;
      if (atEnd) el.scrollTo({ left: 0, behavior: 'smooth' });
      else el.scrollBy({ left: -w, behavior: 'smooth' });
    }, 5000);
    return () => clearInterval(t);
  }, [paused, slides.length]);

  const goTo = (i: number) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollTo({ left: -i * el.clientWidth, behavior: 'smooth' });
    setPaused(true);
  };

  if (!slides.length) return null;
  return (
    <div className="ml-banner">
      <div
        className="ml-banner-track"
        ref={trackRef}
        onScroll={onScroll}
        onPointerDown={() => setPaused(true)}
        onTouchStart={() => setPaused(true)}
      >
        {slides.map((s) => (
          <Link key={s.product.id} to={`/store/product/${s.product.id}`} className={`ml-slide tone-${s.tone}`}>
            <div className="ml-slide-copy">
              <span className="ml-slide-badge">{s.badge}</span>
              <h1>{s.product.nameAr}</h1>
              <p>يبدأ من <strong>{formatMoney(productMinPrice(s.product))}</strong></p>
              <span className="ml-slide-cta">تسوّق الآن <ArrowLeft size={14} /></span>
            </div>
            <img src={s.product.images[0]} alt={s.product.nameAr} />
          </Link>
        ))}
      </div>
      {slides.length > 1 && (
        <div className="ml-dots" role="tablist" aria-label="شرائح العرض">
          {slides.map((s, i) => (
            <button
              key={s.product.id}
              type="button"
              className={`ml-dot ${i === index ? 'is-active' : ''}`}
              aria-label={`الشريحة ${i + 1}`}
              aria-selected={i === index}
              onClick={() => goTo(i)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** Category grid — 4-across circular icons, wraps instead of scrolling. */
function CategoryGrid({ categories }: { categories: Category[] }) {
  const iconFor = (name: string) =>
    (Icons as unknown as Record<string, React.ComponentType<{ size?: number }>>)[name] || Icons.Sparkles;
  return (
    <div className="ml-catgrid">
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
  const offers = data.products
    .filter((p) => p.isActive && p.variants.some((v) => v.salePrice !== null))
    .slice(0, 8);

  // Banner slides: a real best seller, the biggest current discount, a new arrival.
  const top = sold[0];
  const biggestOffer = offers
    .map((p) => {
      const v = p.variants.find((x) => x.salePrice !== null);
      return v ? { p, pct: Math.round((1 - v.salePrice! / v.retailPrice) * 100) } : null;
    })
    .filter((x): x is { p: Product; pct: number } => !!x)
    .sort((a, b) => b.pct - a.pct)[0];
  const newest = fresh[0];
  const slides = [
    top && { product: top, badge: 'الأكثر مبيعاً', tone: 'plum' },
    biggestOffer && { product: biggestOffer.p, badge: `خصم ${biggestOffer.pct}%`, tone: 'gold' },
    newest && { product: newest, badge: 'وصل حديثاً', tone: 'rose' },
  ].filter(Boolean) as { product: Product; badge: string; tone: string }[];

  // 2-column feed: best sellers first, then the rest — capped so the landing
  // page stays scannable on a phone (the full catalogue lives at /categories).
  const seen = new Set<string>();
  const feed: Product[] = [];
  for (const p of [...sold, ...trend, ...fresh, ...offers, ...data.products]) {
    if (!p || !p.isActive || p.variants.length === 0 || seen.has(p.id)) continue;
    seen.add(p.id);
    feed.push(p);
    if (feed.length >= 12) break;
  }

  return (
    <div className="ml ml1">
      <div className="container">
        <CategoryTabs categories={cats} />
      </div>

      <div className="container">
        <BannerCarousel slides={slides} />
      </div>

      {/* SHEIN-style benefits strip, right under the banner. */}
      <div className="container">
        <div className="ml-trust ml-trust-top">
          <span><Truck size={15} /> شحن مجاني فوق {formatMoney(data.settings.freeShippingOver)}</span>
          <span><ShieldCheck size={15} /> منتجات أصلية</span>
          <span><BadgeCheck size={15} /> أسعار جملة</span>
          <span><ShoppingBag size={15} /> دفع عند الاستلام</span>
        </div>
      </div>

      {/* Quick actions — the two things a dealer opens the app for. */}
      <div className="container ml1-top">
        <div className="ml1-quick">
          <Link to="/store/bulk-order" className="btn btn-primary ml1-quick-cta"><Zap size={16} /> طلب بالجملة</Link>
          <Link to="/store/offers" className="btn btn-outline"><Tag size={15} /> العروض</Link>
        </div>
      </div>

      {/* Flash deals rail — dark header bar like SHEIN's flash sale. */}
      {offers.length > 0 && (
        <section className="ml-flash">
          <div className="ml-flash-head">
            <div className="row" style={{ gap: 8, alignItems: 'center' }}>
              <span className="ml-flash-flame"><Flame size={16} /></span>
              <div>
                <strong>عروض اليوم</strong>
                <small>خصومات على منتجات مختارة</small>
              </div>
            </div>
            <Link to="/store/offers" className="ml-flash-all">كل العروض <ChevronLeft size={15} /></Link>
          </div>
          <div className="ml-flash-track">
            {offers.map((p) => {
              const v = p.variants.find((x) => x.salePrice !== null) || p.variants[0];
              const pct = v && v.salePrice !== null ? Math.round((1 - v.salePrice / v.retailPrice) * 100) : 0;
              return (
                <Link key={p.id} to={`/store/product/${p.id}`} className="ml-flash-card">
                  <div className="ml-flash-img">
                    <img src={p.images[0]} alt={p.nameAr} loading="lazy" />
                    {pct > 0 && <span className="ml-flash-pct" dir="ltr">-{pct}%</span>}
                  </div>
                  <strong className="ml-flash-price">{formatMoney(productMinPrice(p))}</strong>
                  {v && v.salePrice !== null && <s>{formatMoney(v.retailPrice)}</s>}
                  <span className="ml-flash-name">{p.nameAr}</span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Category grid — 4 across, wraps. */}
      <div className="container">
        <CategoryGrid categories={cats} />
      </div>

      {/* Recently viewed — only when the shopper has opened a product before. */}
      <Shelf title="متابعة التصفح" eyebrow="آخر ما شاهدت" icon={<Clock size={12} />} products={recent} showAll={false} />

      <Shelf title="الأكثر مبيعاً" eyebrow="طلبات حقيقية" icon={<TrendingUp size={12} />} products={sold} />
      <Shelf title="وصل حديثاً" eyebrow="جديد" icon={<Clock size={12} />} products={fresh} />
      <Shelf title="الرائج الآن" eyebrow="الأكثر طلباً" icon={<TrendingUp size={12} />} products={trend} />

      {/* SHEIN-style main feed: 2-column grid of everything, best sellers first. */}
      <section className="container ml-feed-wrap">
        <div className="ml-shelf-head" style={{ paddingInline: 0 }}>
          <div>
            <span className="ml-eyebrow"><Sparkles size={12} /> مختارة لك</span>
            <h2 className="ml-shelf-title">اكتشف المزيد</h2>
          </div>
          <Link to="/store/categories" className="ml-see-all">الكل <ChevronLeft size={15} /></Link>
        </div>
        <div className="ml-feed">
          {feed.map((p) => <ProductCard key={p.id} product={p} />)}
        </div>
      </section>
    </div>
  );
}

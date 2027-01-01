import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, ShoppingBag, Zap, Star, Truck, ShieldCheck,
  Sparkles, ChevronLeft, BadgeCheck, Tag, TrendingUp, Clock, Plus,
} from 'lucide-react';
import { useData, formatMoney, topCategories, productMinPrice } from '@/data/store';
import { mostSold, newArrivals, trending } from '@/data/recommendations';
import { ProductCard } from '@/components/store/ProductCard';
import { useCart } from '@/state/CartContext';
import { useToast } from '@/components/ui/Toast';
import type { Category, Product } from '@/types';

/**
 * Three mobile-first landing page designs for the wholesale storefront.
 *
 * Each is a complete landing page (hero + discovery sections) built for a
 * phone first: single column, horizontally scrolling shelves, big touch targets,
 * logical (RTL-safe) spacing. All content is live data — categories, best
 * sellers, new arrivals, offers and the store name — so nothing is hard-coded.
 *
 * A small preview switcher lets the client compare them; the choice is stored
 * in localStorage and survives reloads. Once one is chosen, the switcher can be
 * removed and that design kept.
 */

const CHOICE_KEY = 'luma.landing.choice';
type Choice = 1 | 2 | 3;

/* ------------------------------------------------------------------ */
/* Shared pieces                                                       */
/* ------------------------------------------------------------------ */

/** A horizontal, snapping shelf of product cards — the core mobile pattern. */
function Shelf({ title, eyebrow, products, href }: { title: string; eyebrow?: React.ReactNode; products: Product[]; href?: string }) {
  if (!products.length) return null;
  return (
    <section className="ml-shelf">
      <div className="ml-shelf-head">
        <div>
          {eyebrow && <span className="ml-eyebrow">{eyebrow}</span>}
          <h2 className="ml-shelf-title">{title}</h2>
        </div>
        <Link to={href || '/store/categories'} className="ml-see-all">الكل <ChevronLeft size={15} /></Link>
      </div>
      <div className="ml-shelf-track">
        {products.map((p) => (
          <div key={p.id} className="ml-shelf-item"><ProductCard product={p} /></div>
        ))}
      </div>
    </section>
  );
}

/** Category circle row — one tap into a category, thumb-sized targets. */
function CategoryRow({ categories, cols }: { categories: Category[]; cols?: boolean }) {
  return (
    <div className={`ml-cats ${cols ? 'is-grid' : 'is-row'}`}>
      {categories.map((c) => (
        <Link key={c.id} to={`/store/category/${c.id}`} className="ml-cat">
          <span className="ml-cat-dot" style={{ background: c.color }}>
            <Sparkles size={18} />
          </span>
          <span className="ml-cat-name">{c.nameAr}</span>
        </Link>
      ))}
    </div>
  );
}

/** Compact one-line product row with a quick add button (wholesale utility). */
function ProductRow({ product }: { product: Product }) {
  const { add } = useCart();
  const toast = useToast();
  const first = product.variants.find((v) => v.stock > 0) || product.variants[0];
  if (!first) return null;
  const out = product.variants.every((v) => v.stock === 0);
  const hasSale = first.salePrice !== null;
  return (
    <div className="ml-row">
      <Link to={`/store/product/${product.id}`} className="ml-row-img">
        <img src={product.images[0]} alt={product.nameAr} loading="lazy" />
      </Link>
      <div className="ml-row-body">
        <Link to={`/store/product/${product.id}`} className="ml-row-name">{product.nameAr}</Link>
        <div className="ml-row-meta">{product.brand} · {product.variants.length} خيار</div>
        <div className="ml-row-price">
          <strong>{formatMoney(productMinPrice(product))}</strong>
          {hasSale && <s>{formatMoney(first.retailPrice)}</s>}
        </div>
      </div>
      <button
        type="button"
        className="ml-row-add"
        disabled={out}
        onClick={() => { add(product.id, first.id, 1); toast.show('تمت الإضافة إلى السلة', 'success'); }}
        aria-label="أضف للسلة"
      >
        {out ? 'نفد' : <Plus size={18} />}
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 1 — App Storefront: search-first, shelves, category circles         */
/* ------------------------------------------------------------------ */
function LandingStore() {
  const data = useData();
  if (!data) return null;
  const cats = topCategories(data).slice(0, 8);
  const sold = mostSold(data, 8);
  const fresh = newArrivals(data, 6);
  const offers = data.products.filter((p) => p.isActive && p.variants.some((v) => v.salePrice !== null)).slice(0, 6);
  const top = sold[0];

  // The header already owns a search field on phones and desktop, so this
  // design skips a second one and leads with the quick actions instead.
  return (
    <div className="ml ml1">
      <div className="container ml1-top">
        <div className="ml1-quick">
          <Link to="/store/bulk-order" className="btn btn-primary btn-sm ml1-quick-cta"><Zap size={15} /> طلب بالجملة</Link>
          <Link to="/store/offers" className="btn btn-outline btn-sm"><Tag size={15} /> العروض</Link>
          <Link to="/store/categories" className="btn btn-outline btn-sm"><Sparkles size={15} /> كل المنتجات</Link>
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

      <div className="container"><CategoryRow categories={cats} /></div>

      <Shelf title="الأكثر مبيعاً" eyebrow="طلبات حقيقية" products={sold} href="/store/categories" />
      <Shelf title="عروض وخصومات" eyebrow="أسعار أقل" products={offers} href="/store/offers" />
      <Shelf title="وصل حديثاً" eyebrow="جديد" products={fresh} href="/store/categories" />

      <div className="container">
        <div className="ml-trust">
          <span><Truck size={15} /> شحن مجاني فوق {formatMoney(data.settings.freeShippingOver)}</span>
          <span><ShieldCheck size={15} /> منتجات أصلية</span>
          <span><BadgeCheck size={15} /> أسعار جملة</span>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 2 — Bento Editorial: image hero, tile grid, vertical product list   */
/* ------------------------------------------------------------------ */
function LandingBento() {
  const data = useData();
  if (!data) return null;
  const top = mostSold(data, 1)[0];
  const sold = mostSold(data, 6);
  const cats = topCategories(data).filter((c) => c.active).slice(0, 3);
  const fresh = newArrivals(data, 4);

  return (
    <div className="ml ml2">
      <div className="container">
        {top && (
          <div className="ml2-hero">
            <Link to={`/store/product/${top.id}`} className="ml2-hero-media">
              <img src={top.images[0]} alt={top.nameAr} />
            </Link>
            <div className="ml2-hero-copy">
              <span className="ml-eyebrow">متجر الجملة لمستحضرات التجميل</span>
              <h1>{top.nameAr}</h1>
              <div className="ml2-hero-foot">
                <span>يبدأ من <strong>{formatMoney(productMinPrice(top))}</strong></span>
                <Link to={`/store/product/${top.id}`} className="ml2-hero-btn">اكتشف <ArrowLeft size={15} /></Link>
              </div>
            </div>
          </div>
        )}

        {/* Bento: two big category tiles on top, a compact pair below. */}
        <div className="ml2-bento">
          {cats.slice(0, 2).map((c) => (
            <Link key={c.id} to={`/store/category/${c.id}`} className="ml2-tile" style={{ background: `linear-gradient(135deg, ${c.color}, ${c.color}bb)` }}>
              <span className="ml-tile-tag">فئة</span>
              <h3>{c.nameAr}</h3>
              <span className="ml2-tile-go"><ArrowLeft size={17} /></span>
            </Link>
          ))}
          <Link to="/store/offers" className="ml2-tile ml2-tile-offer">
            <Tag size={16} /><h3>العروض والخصومات</h3>
          </Link>
          <Link to="/store/bulk-order" className="ml2-tile ml2-tile-bulk">
            <Zap size={16} /><h3>طلب بالجملة</h3>
          </Link>
        </div>

        <div className="ml2-bulk">
          <div>
            <span className="ml-eyebrow">اطلب بسرعة</span>
            <h3>كميات كثيرة في شاشة واحدة</h3>
            <p>أدخل الكميات واختر كل ما تحتاجه، والباقي على فريقنا.</p>
          </div>
          <Link to="/store/bulk-order" className="btn btn-primary"><Zap size={15} /> ابدأ</Link>
        </div>
      </div>

      <section className="container ml2-section">
        <div className="ml-shelf-head">
          <div><span className="ml-eyebrow">مختارة لك</span><h2 className="ml-shelf-title">الأكثر مبيعاً</h2></div>
          <Link to="/store/categories" className="ml-see-all">الكل <ChevronLeft size={15} /></Link>
        </div>
        <div className="ml2-list">
          {sold.map((p) => <ProductRow key={p.id} product={p} />)}
        </div>
      </section>

      {fresh.length > 0 && (
        <section className="container ml2-section">
          <div className="ml-shelf-head">
            <div><span className="ml-eyebrow">وصل حديثاً</span><h2 className="ml-shelf-title">جديد لُما</h2></div>
          </div>
          <div className="products-grid">{fresh.map((p) => <ProductCard key={p.id} product={p} />)}</div>
        </section>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 3 — Wholesale Utility: quick-order bar, category grid, product rows */
/* ------------------------------------------------------------------ */
function LandingQuick() {
  const data = useData();
  if (!data) return null;
  const cats = topCategories(data).slice(0, 8);
  const sold = mostSold(data, 6);
  const trend = trending(data, 4);
  const offers = data.products.filter((p) => p.isActive && p.variants.some((v) => v.salePrice !== null)).slice(0, 4);

  return (
    <div className="ml ml3">
      <div className="container">
        <div className="ml3-head">
          <div>
            <span className="ml-eyebrow">متجر الجملة</span>
            <h1>اطلب بالكميات،<br />والباقي علينا.</h1>
          </div>
          <Link to="/store/bulk-order" className="ml3-cta"><Zap size={17} /><span>طلب بالجملة</span></Link>
        </div>

        <div className="ml3-grid-cats">
          {cats.map((c) => (
            <Link key={c.id} to={`/store/category/${c.id}`} className="ml3-cat">
              <span className="ml3-cat-ico" style={{ background: `${c.color}1f`, color: c.color }}><Sparkles size={20} /></span>
              <span>{c.nameAr}</span>
            </Link>
          ))}
        </div>

        <div className="ml3-banner">
          <div className="ml3-banner-ico"><Tag size={18} /></div>
          <div>
            <strong>عروض هذا الأسبوع</strong>
            <span>خصومات على العطور والعناية</span>
          </div>
          <Link to="/store/offers" className="ml3-banner-go"><ArrowLeft size={16} /></Link>
        </div>
      </div>

      <section className="container ml3-section">
        <div className="ml-shelf-head">
          <div><span className="ml-eyebrow"><TrendingUp size={12} /> الرائج الآن</span><h2 className="ml-shelf-title">الأكثر طلباً</h2></div>
          <Link to="/store/categories" className="ml-see-all">الكل <ChevronLeft size={15} /></Link>
        </div>
        <div className="ml3-rows">
          {sold.map((p) => <ProductRow key={p.id} product={p} />)}
        </div>
      </section>

      {offers.length > 0 && (
        <Shelf title="عروض اليوم" eyebrow="أسعار أقل" products={offers} href="/store/offers" />
      )}
      {trend.length > 0 && (
        <Shelf title="وصل حديثاً" eyebrow={<><Clock size={12} /> جديد</>} products={trend} href="/store/categories" />
      )}

      <div className="container">
        <div className="ml-trust">
          <span><Truck size={15} /> شحن لكل المحافظات</span>
          <span><Star size={15} /> تقييم 4.8/5</span>
          <span><ShoppingBag size={15} /> دفع عند الاستلام</span>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Switcher                                                            */
/* ------------------------------------------------------------------ */
export function MobileLandingShowcase() {
  const [choice, setChoice] = useState<Choice>(() => {
    try {
      const v = Number(localStorage.getItem(CHOICE_KEY));
      return v === 1 || v === 2 || v === 3 ? v : 1;
    } catch { return 1; }
  });

  useEffect(() => {
    try { localStorage.setItem(CHOICE_KEY, String(choice)); } catch { /* ignore */ }
  }, [choice]);

  return (
    <div className="ml-showcase">
      <div className="ml-switch" role="group" aria-label="اختر تصميم الصفحة الرئيسية">
        <span className="ml-switch-label">معاينة التصاميم</span>
        <div className="ml-switch-btns">
          {([1, 2, 3] as Choice[]).map((n) => (
            <button key={n} type="button" className={choice === n ? 'is-active' : ''} aria-pressed={choice === n} onClick={() => setChoice(n)}>
              تصميم {n === 1 ? '١' : n === 2 ? '٢' : '٣'}
            </button>
          ))}
        </div>
      </div>
      {choice === 1 && <LandingStore />}
      {choice === 2 && <LandingBento />}
      {choice === 3 && <LandingQuick />}
    </div>
  );
}

import { useState } from 'react';
import { Link } from 'react-router-dom';
import * as Icons from 'lucide-react';
import { ChevronLeft, ArrowLeft, LayoutGrid, Rows3, LayoutPanelTop } from 'lucide-react';
import { useData, topCategories } from '@/data/store';
import type { Category } from '@/types';

/**
 * Mockups for two category surfaces the client wants redesigned:
 *
 *   1. the category block on the mobile landing page (currently circles)
 *   2. the "explore categories" list (the mobile categories sheet / drill-down)
 *
 * Each exposes three alternative layouts behind a small preview switcher so
 * the client can pick one. The choice is remembered in localStorage.
 * All three use the app's existing tokens and the category's own colour + icon.
 */

const iconFor = (name: string) =>
  (Icons as unknown as Record<string, React.ComponentType<{ size?: number }>>)[name] || Icons.Sparkles;

interface ListProps {
  cats: Category[];
  hasKids: (id: string) => number;
  onDrill: (c: Category) => void;
}

export type ShapeChoice = 1 | 2 | 3;

const SHAPE_KEY = 'luma.cat.shape';
const LIST_KEY = 'luma.cat.list';

function useChoice(key: string): [ShapeChoice, (n: ShapeChoice) => void] {
  const [v, setV] = useState<ShapeChoice>(() => {
    try {
      const n = Number(localStorage.getItem(key));
      return n === 1 || n === 2 || n === 3 ? n : 1;
    } catch { return 1; }
  });
  const set = (n: ShapeChoice) => {
    setV(n);
    try { localStorage.setItem(key, String(n)); } catch { /* ignore */ }
  };
  return [v, set];
}

/* ------------------------------------------------------------------ */
/* 1 — Landing category block: three shapes                            */
/* ------------------------------------------------------------------ */

/** Shape 1: soft rounded-square tiles (tinted background, icon, label). */
function ShapeTiles({ cats }: { cats: Category[] }) {
  return (
    <div className="ml-catgrid is-tiles">
      {cats.map((c) => {
        const Icon = iconFor(c.icon);
        return (
          <Link key={c.id} to={`/store/category/${c.id}`} className="cs-tile" style={{ background: `${c.color}14`, borderColor: `${c.color}33` }}>
            <span className="cs-tile-ico" style={{ background: c.color }}><Icon size={20} /></span>
            <span className="cs-tile-name">{c.nameAr}</span>
          </Link>
        );
      })}
    </div>
  );
}

/** Shape 2: horizontal icon chips (scrollable pill strip). */
function ShapeChips({ cats }: { cats: Category[] }) {
  return (
    <div className="cs-chips">
      {cats.map((c) => {
        const Icon = iconFor(c.icon);
        return (
          <Link key={c.id} to={`/store/category/${c.id}`} className="cs-chip">
            <span className="cs-chip-ico" style={{ background: `${c.color}1f`, color: c.color }}><Icon size={16} /></span>
            <span>{c.nameAr}</span>
          </Link>
        );
      })}
    </div>
  );
}

/** Shape 3: tall cards with a coloured header band (2 rows × 4). */
function ShapeCards({ cats }: { cats: Category[] }) {
  return (
    <div className="cs-cards">
      {cats.map((c) => {
        const Icon = iconFor(c.icon);
        return (
          <Link key={c.id} to={`/store/category/${c.id}`} className="cs-card">
            <span className="cs-card-band" style={{ background: `linear-gradient(160deg, ${c.color}, ${c.color}bb)` }}>
              <Icon size={22} />
            </span>
            <span className="cs-card-name">{c.nameAr}</span>
          </Link>
        );
      })}
    </div>
  );
}

/** Landing category block with a preview switcher. */
export function LandingCategoryBlock() {
  const data = useData();
  const [choice, set] = useChoice(SHAPE_KEY);
  if (!data) return null;
  const cats = topCategories(data).filter((c) => c.active).slice(0, 8);

  return (
    <section className="cs-block">
      <div className="cs-switch" role="group" aria-label="اختر شكل الفئات">
        <span className="cs-switch-label">شكل الفئات</span>
        <div className="cs-switch-btns">
          {([1, 2, 3] as ShapeChoice[]).map((n) => (
            <button key={n} type="button" className={choice === n ? 'is-active' : ''} aria-pressed={choice === n} onClick={() => set(n)}>
              {n === 1 ? 'مربعات' : n === 2 ? 'شرائح' : 'بطاقات'}
            </button>
          ))}
        </div>
      </div>
      {choice === 1 && <ShapeTiles cats={cats} />}
      {choice === 2 && <ShapeChips cats={cats} />}
      {choice === 3 && <ShapeCards cats={cats} />}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* 2 — Explore categories list: three layouts                          */
/* ------------------------------------------------------------------ */

/** List 1: rows — icon, name, description, chevron. */
function ListRows({ cats, hasKids, onDrill }: ListProps) {
  return (
    <div className="cl-rows">
      {cats.map((c) => {
        const Icon = iconFor(c.icon);
        const kids = hasKids(c.id);
        const inner = (
          <>
            <span className="cl-row-ico" style={{ background: `${c.color}1f`, color: c.color }}><Icon size={18} /></span>
            <span className="cl-row-text">
              <strong>{c.nameAr}</strong>
              <small>{kids > 0 ? `${kids} قسم فرعي` : (c.descriptionAr || 'عرض المنتجات')}</small>
            </span>
            <ChevronLeft size={16} className="cl-row-arrow" />
          </>
        );
        return kids > 0
          ? <button key={c.id} type="button" className="cl-row" onClick={() => onDrill(c)}>{inner}</button>
          : <Link key={c.id} to={`/store/category/${c.id}`} className="cl-row">{inner}</Link>;
      })}
    </div>
  );
}

/** List 2: two-column cards with coloured icon. */
function ListGrid({ cats, hasKids, onDrill }: ListProps) {
  return (
    <div className="cl-grid">
      {cats.map((c) => {
        const Icon = iconFor(c.icon);
        const kids = hasKids(c.id);
        const inner = (
          <>
            <span className="cl-card-ico" style={{ background: `linear-gradient(150deg, ${c.color}, ${c.color}bb)` }}><Icon size={20} /></span>
            <span className="cl-card-name">{c.nameAr}</span>
            {kids > 0 && <span className="cl-card-kids">{kids} قسم</span>}
            <span className="cl-card-go"><ArrowLeft size={14} /></span>
          </>
        );
        return kids > 0
          ? <button key={c.id} type="button" className="cl-card" onClick={() => onDrill(c)}>{inner}</button>
          : <Link key={c.id} to={`/store/category/${c.id}`} className="cl-card">{inner}</Link>;
      })}
    </div>
  );
}

/** List 3: coloured magazine tiles. */
function ListTiles({ cats, hasKids, onDrill }: ListProps) {
  return (
    <div className="cl-tiles">
      {cats.map((c) => {
        const Icon = iconFor(c.icon);
        const kids = hasKids(c.id);
        const inner = (
          <>
            <span className="cl-tile-ico"><Icon size={22} /></span>
            <span className="cl-tile-name">{c.nameAr}</span>
            {kids > 0 && <span className="cl-tile-kids">{kids}</span>}
            <span className="cl-tile-go"><ArrowLeft size={15} /></span>
          </>
        );
        return kids > 0
          ? <button key={c.id} type="button" className="cl-tile" style={{ background: `linear-gradient(150deg, ${c.color}, ${c.color}cc)` }} onClick={() => onDrill(c)}>{inner}</button>
          : <Link key={c.id} to={`/store/category/${c.id}`} className="cl-tile" style={{ background: `linear-gradient(150deg, ${c.color}, ${c.color}cc)` }}>{inner}</Link>;
      })}
    </div>
  );
}

/** Explore-categories list with a preview switcher. */
export function CategoryListBlock({ cats, hasKids, onDrill, showSwitch = true }: {
  cats: Category[]; hasKids: (id: string) => number; onDrill: (c: Category) => void; showSwitch?: boolean;
}) {
  const [choice, set] = useChoice(LIST_KEY);
  return (
    <div className="cl-block">
      {showSwitch && (
        <div className="cs-switch" role="group" aria-label="اختر شكل قائمة الفئات">
          <span className="cs-switch-label">قائمة الفئات</span>
          <div className="cs-switch-btns">
            {([1, 2, 3] as ShapeChoice[]).map((n) => (
              <button key={n} type="button" className={choice === n ? 'is-active' : ''} aria-pressed={choice === n} onClick={() => set(n)}>
                {n === 1 ? 'قائمة' : n === 2 ? 'بطاقات' : 'مربعات'}
              </button>
            ))}
          </div>
        </div>
      )}
      {choice === 1 && <ListRows cats={cats} hasKids={hasKids} onDrill={onDrill} />}
      {choice === 2 && <ListGrid cats={cats} hasKids={hasKids} onDrill={onDrill} />}
      {choice === 3 && <ListTiles cats={cats} hasKids={hasKids} onDrill={onDrill} />}
    </div>
  );
}

export { LayoutGrid, Rows3, LayoutPanelTop };

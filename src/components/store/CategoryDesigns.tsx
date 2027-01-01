import { useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import * as Icons from 'lucide-react';
import {
  ChevronLeft, ArrowLeft, LayoutGrid, Rows3, LayoutPanelTop, Sparkles,
} from 'lucide-react';
import { useData, topCategories } from '@/data/store';
import type { Category } from '@/types';

/**
 * Category presentation — three layouts each for the two category surfaces:
 *
 *   1. the category block on the landing page
 *   2. the "explore categories" list (the mobile categories sheet / drill-down)
 *
 * All options stay available: shoppers pick whichever shape they prefer with a
 * small control, and the choice is remembered on their device (favourites are
 * per-device too, so the pattern matches). The control is a real preference —
 * not a preview switcher — so there is no "design 1/2/3" framing.
 */

const iconFor = (name: string) =>
  (Icons as unknown as Record<string, React.ComponentType<{ size?: number }>>)[name] || Icons.Sparkles;

interface ListProps {
  cats: Category[];
  hasKids: (id: string) => number;
  onDrill: (c: Category) => void;
}

export type LayoutId = 1 | 2 | 3;

const SHAPE_KEY = 'luma.cat.shape';
const LIST_KEY = 'luma.cat.list';

/* ---- device-local preference, shared across every switch on screen ---- */

const preferenceListeners = new Set<() => void>();
const emitPreference = () => preferenceListeners.forEach((l) => l());

function readPreference(key: string): LayoutId {
  try {
    const n = Number(localStorage.getItem(key));
    if (n === 2) return 2;
    if (n === 3) return 3;
    return 1;
  } catch { return 1; }
}

function usePreference(key: string): [LayoutId, (n: LayoutId) => void] {
  const value = useSyncExternalStore<LayoutId>(
    (l) => { preferenceListeners.add(l); return () => { preferenceListeners.delete(l); }; },
    () => readPreference(key),
    () => 1,
  );
  const set = (n: LayoutId) => {
    try { localStorage.setItem(key, String(n)); } catch { /* ignore */ }
    emitPreference();
  };
  return [value, set];
}

/** Compact segmented control: one option per layout, icon + label. */
function ViewSwitch({ value, onChange, options, label }: {
  value: LayoutId;
  onChange: (v: LayoutId) => void;
  label: string;
  options: { value: LayoutId; label: string; icon: React.ReactNode }[];
}) {
  return (
    <div className="vs" role="group" aria-label={label}>
      <div className="vs-track">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            className={`vs-btn ${value === o.value ? 'is-active' : ''}`}
            aria-pressed={value === o.value}
            title={`${label}: ${o.label}`}
            onClick={() => onChange(o.value)}
          >
            {o.icon}
            <span>{o.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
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

/** Shape 3: tall cards with a coloured header band. */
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

/** Landing category block. The shopper picks the shape they like. */
export function LandingCategoryBlock() {
  const data = useData();
  const [choice, set] = usePreference(SHAPE_KEY);
  if (!data) return null;
  const cats = topCategories(data).filter((c) => c.active).slice(0, 8);
  if (!cats.length) return null;

  return (
    <section className="cs-block">
      <div className="cs-head">
        <div>
          <span className="ml-eyebrow"><Sparkles size={12} /> تسوّق حسب الفئة</span>
          <h2 className="ml-shelf-title">الفئات</h2>
        </div>
        <ViewSwitch
          value={choice}
          onChange={set}
          label="شكل الفئات"
          options={[
            { value: 1, label: 'مربعات', icon: <LayoutGrid size={14} /> },
            { value: 2, label: 'شرائح', icon: <Rows3 size={14} /> },
            { value: 3, label: 'بطاقات', icon: <LayoutPanelTop size={14} /> },
          ]}
        />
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

/** Explore-categories list. The shopper picks the layout they like. */
export function CategoryListBlock({ cats, hasKids, onDrill, showSwitch = true }: {
  cats: Category[]; hasKids: (id: string) => number; onDrill: (c: Category) => void; showSwitch?: boolean;
}) {
  const [choice, set] = usePreference(LIST_KEY);
  return (
    <div className="cl-block">
      {showSwitch && (
        <div className="cl-switch-row">
          <span className="vs-caption">طريقة العرض</span>
          <ViewSwitch
            value={choice}
            onChange={set}
            label="طريقة عرض الفئات"
            options={[
              { value: 1, label: 'قائمة', icon: <Rows3 size={14} /> },
              { value: 2, label: 'بطاقات', icon: <LayoutPanelTop size={14} /> },
              { value: 3, label: 'مربعات', icon: <LayoutGrid size={14} /> },
            ]}
          />
        </div>
      )}
      {choice === 1 && <ListRows cats={cats} hasKids={hasKids} onDrill={onDrill} />}
      {choice === 2 && <ListGrid cats={cats} hasKids={hasKids} onDrill={onDrill} />}
      {choice === 3 && <ListTiles cats={cats} hasKids={hasKids} onDrill={onDrill} />}
    </div>
  );
}

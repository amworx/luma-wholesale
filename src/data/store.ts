import { useSyncExternalStore } from 'react';
import type { AppData, Session, User, Category, Product, Order, StoreSettings } from '@/types';
import { createSeedData } from './seed';
import { cloudEnabled } from './cloud';
import * as remote from './remoteAdapter';
import { formatSyp, formatUsd as formatUsdMoney, legacyUsdCentsToSyp } from './money';
import { useSessionState, useAuth, getSessionSnapshot, initAuth, signOut, subscribeAuth } from './auth';
import { applyTheme } from './theme';

// v2 key is kept deliberately: we migrate old data in place so the client's
// edits (store name, users, settings, orders) survive app updates.
const DATA_KEY = 'luma.data.v2';

/** Base-aware URL for files in /public (works at a domain root or a /subpath/). */
export const assetUrl = (path: string) =>
  `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`;

/**
 * DataAdapter is the seam between the UI and the storage backend.
 * The demo uses LocalAdapter (localStorage). For production, implement this
 * interface with fetch() calls to your API and swap it in createStore().
 */
export interface DataAdapter {
  load(): Promise<AppData>;
  save(data: AppData): Promise<void>;
  reset(): Promise<AppData>;
}

/** Known seed products that should live under a subcategory (v4 migration). */
const SUBCATEGORY_BY_PRODUCT: Record<string, string> = {
  'p-lip-velvet': 'c-lips-matte', 'p-lip-coral': 'c-lips-matte', 'p-lip-nude': 'c-lips-matte',
  'p-lipgloss': 'c-lips-gloss', 'p-serum-glow': 'c-skin-serum', 'p-serum-ha': 'c-skin-serum',
  'p-cream': 'c-skin-cream', 'p-cleanser': 'c-skin-cream',
  'p-perfume-rose': 'c-fragrance-women', 'p-perfume-amber': 'c-fragrance-oud',
};

/**
 * Migrate legacy data in place, preserving every client edit. Applied to both
 * local and cloud data so an old shared document is upgraded on first load.
 */
function migrateData(parsed: AppData): AppData {
  const seed = createSeedData();
  parsed.products = (parsed.products || []).map((p) => ({
    ...p,
    images: (p.images || []).map((im) => im.startsWith('./') ? im.slice(1) : im),
  }));
  parsed.orders = (parsed.orders || []).map((o) => ({
    ...o,
    lines: (o.lines || []).map((l) => ({
      ...l, sku: l.sku ?? '', priceTier: l.priceTier ?? '', currency: l.currency ?? 'USD',
    })),
    address: {
      ...o.address,
      latitude: o.address?.latitude ?? null,
      longitude: o.address?.longitude ?? null,
      mapLabel: o.address?.mapLabel ?? '',
    },
  }));
  parsed.categories = (parsed.categories || []).map((c) => ({ ...c, parentId: c.parentId ?? null }));
  // v5: wholesale reference fields on users and variants.
  parsed.users = (parsed.users || []).map((u) => ({
    ...u,
    customerGroupId: u.customerGroupId ?? null,
    accountStatus: u.accountStatus ?? 'active',
    companyName: u.companyName ?? '',
  }));
  parsed.products = (parsed.products || []).map((p) => ({
    ...p,
    variants: (p.variants || []).map((v) => ({ ...v, packSize: v.packSize ?? 1, moq: v.moq ?? 1 })),
  }));
  const seedGroups = seed.customerGroups || [];
  const groupIds = new Set((parsed.customerGroups || []).map((g) => g.id));
  parsed.customerGroups = [...(parsed.customerGroups || []), ...seedGroups.filter((g) => !groupIds.has(g.id))];
  const seedRules = seed.priceRules || [];
  const ruleIds = new Set((parsed.priceRules || []).map((r) => r.id));
  parsed.priceRules = [...(parsed.priceRules || []), ...seedRules.filter((r) => !ruleIds.has(r.id))]
    .map((r) => ({ ...r, price: r.price ?? null, discountPct: r.discountPct ?? 0 }));
  const catIds = new Set(parsed.categories.map((c) => c.id));
  parsed.categories = [...parsed.categories, ...seed.categories.filter((c) => !catIds.has(c.id))];
  parsed.enquiries = parsed.enquiries || [];
  let migratedFavorites: string[] = parsed.favoriteIds || [];
  if (!parsed.favoriteIds) {
    try {
      const old = JSON.parse(localStorage.getItem('luma.favorites.v1') || '[]');
      if (Array.isArray(old)) migratedFavorites = old.filter((x) => typeof x === 'string');
    } catch { /* ignore */ }
  }
  parsed.favoriteIds = migratedFavorites;
  // Move known seed products into their subcategories; leave custom products alone.
  parsed.products = (parsed.products || []).map((p) =>
    SUBCATEGORY_BY_PRODUCT[p.id] && parsed.categories.find((c) => c.id === SUBCATEGORY_BY_PRODUCT[p.id])
      ? { ...p, categoryId: SUBCATEGORY_BY_PRODUCT[p.id] }
      : p
  );
  parsed.settings = { ...seed.settings, ...parsed.settings };
  // v6: currency split. Old data stored USD cents in every price field; the
  // selling prices are now SYP whole pounds. Convert once, preserving the
  // owner's own prices, using the reference rate they saved (or the seed's).
  // Cost prices stay USD cents and are deliberately untouched.
  if ((parsed.version || 0) < 6) {
    const rate = Number(parsed.settings.exchangeRate) > 0 ? parsed.settings.exchangeRate : seed.settings.exchangeRate;
    parsed.products = (parsed.products || []).map((p) => ({
      ...p,
      shippingFee: legacyUsdCentsToSyp(p.shippingFee || 0, rate),
      freeShippingOver: p.freeShippingOver === null || p.freeShippingOver === undefined
        ? null : legacyUsdCentsToSyp(p.freeShippingOver, rate),
      variants: (p.variants || []).map((v) => ({
        ...v,
        retailPrice: legacyUsdCentsToSyp(v.retailPrice || 0, rate),
        salePrice: v.salePrice === null || v.salePrice === undefined ? null : legacyUsdCentsToSyp(v.salePrice, rate),
      })),
    }));
    parsed.orders = (parsed.orders || []).map((o) => ({
      ...o,
      subtotal: legacyUsdCentsToSyp(o.subtotal || 0, rate),
      shippingFee: legacyUsdCentsToSyp(o.shippingFee || 0, rate),
      discount: legacyUsdCentsToSyp(o.discount || 0, rate),
      total: legacyUsdCentsToSyp(o.total || 0, rate),
      quotedTotal: o.quotedTotal === null || o.quotedTotal === undefined ? null : legacyUsdCentsToSyp(o.quotedTotal, rate),
      lines: (o.lines || []).map((l) => ({
        ...l,
        unitPrice: legacyUsdCentsToSyp(l.unitPrice || 0, rate),
        lineTotal: legacyUsdCentsToSyp(l.lineTotal || 0, rate),
        currency: 'SYP',
        exchangeRate: rate,
      })),
    }));
    parsed.priceRules = (parsed.priceRules || []).map((r) => ({
      ...r,
      price: r.price === null || r.price === undefined ? null : legacyUsdCentsToSyp(r.price, rate),
    }));
    parsed.settings.freeShippingOver = legacyUsdCentsToSyp(parsed.settings.freeShippingOver || 0, rate);
    parsed.settings.defaultShippingFee = legacyUsdCentsToSyp(parsed.settings.defaultShippingFee || 0, rate);
    parsed.settings.exchangeRate = rate;
  }
  parsed.settings.exchangeRate = Number(parsed.settings.exchangeRate) > 0
    ? parsed.settings.exchangeRate : seed.settings.exchangeRate;
  parsed.settings.currency = 'SYP';
  parsed.settings.currencySymbol = 'Ù„.Ø³';
  // Drop pre-SYP marketing copy (dollar mentions) so dealers never see USD again.
  if (Array.isArray(parsed.settings.announcementsAr)) {
    parsed.settings.announcementsAr = parsed.settings.announcementsAr
      .filter((a) => !a.includes('Ø¯ÙˆÙ„Ø§Ø±') && !a.includes('$'))
      .concat(seed.settings.announcementsAr.filter((a) => !parsed.settings.announcementsAr.includes(a)));
  }
  parsed.version = 6;
  return parsed;
}

export class LocalAdapter implements DataAdapter {
  async load(): Promise<AppData> {
    try {
      const raw = localStorage.getItem(DATA_KEY);
      if (raw) return migrateData(JSON.parse(raw) as AppData);
    } catch {
      // corrupted data falls back to seed
    }
    const seed = createSeedData();
    await this.save(seed);
    return seed;
  }
  async save(data: AppData): Promise<void> {
    localStorage.setItem(DATA_KEY, JSON.stringify(data));
  }
  async reset(): Promise<AppData> {
    const seed = createSeedData();
    await this.save(seed);
    return seed;
  }
}


type Listener = () => void;

class Store {
  private data: AppData | null = null;
  private listeners = new Set<Listener>();
  private ready = false;
  private readyListeners = new Set<Listener>();
  private adapter: DataAdapter;

  getAdapter(): DataAdapter { return this.adapter; }

  constructor(adapter: DataAdapter) {
    this.adapter = adapter;
    if (cloudEnabled) {
      // Any change pushed from another device reloads the dataset from the
      // per-table schema (debounced inside subscribeData).
      remote.subscribeData(() => { void this.reload(); });
    }
    // Identity comes from Supabase Auth (src/data/auth.ts). Its session and
    // profile are the only source of who is signed in; nothing is read from a
    // local password list or a client-writable session key any more.
    void initAuth();
    // Staff-only tables (orders, costs, groups) return 401 while signed out, so
    // reload the dataset once the user signs in or their profile settles.
    subscribeAuth((_ready, user) => { if (cloudEnabled && user) void this.reload(); });
    if (typeof window !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && cloudEnabled) void this.reload();
      });
    }
    void this.init();
  }

  private async init() {
    this.data = cloudEnabled ? await remote.loadAppData() : await this.adapter.load();
    // Paint the store's chosen brand colour before the first render.
    if (this.data?.settings?.themeColor) applyTheme(this.data.settings.themeColor);
    this.ready = true;
    // Notify data subscribers too: providers mounted above the ready gate
    // (CartProvider, FavoritesProvider) subscribed while data was still null
    // and would otherwise never re-render with the loaded data.
    this.listeners.forEach((l) => l());
    this.readyListeners.forEach((l) => l());
  }

  /** Reload from the per-table schema (after a remote change or on focus). */
  async reload(): Promise<void> {
    if (!cloudEnabled) return;
    const next = await remote.loadAppData();
    if (!next) return;
    // Keep local-only favorites across the reload.
    next.favoriteIds = this.data?.favoriteIds ?? next.favoriteIds;
    this.data = next;
    if (next.settings?.themeColor) applyTheme(next.settings.themeColor);
    this.listeners.forEach((l) => l());
  }

  subscribe = (l: Listener) => { this.listeners.add(l); return () => this.listeners.delete(l); };
  getSnapshot = () => this.data;
  subscribeReady = (l: Listener) => { this.readyListeners.add(l); return () => this.readyListeners.delete(l); };
  getReady = () => this.ready;

  private commit(next: AppData) {
    this.data = next;
    void this.adapter.save(next);
    this.listeners.forEach((l) => l());
  }

  logout() { void signOut(); }

  // ---- generic collection helpers ----
  private update(mutator: (d: AppData) => AppData) {
    if (!this.data) return;
    this.commit(mutator(this.data));
  }

  upsertUser(user: User) {
    this.update((d) => ({ ...d, users: d.users.some((u) => u.id === user.id)
      ? d.users.map((u) => u.id === user.id ? user : u) : [...d.users, user] }));
  }
  deleteUser(id: string) {
    this.update((d) => ({ ...d, users: d.users.filter((u) => u.id !== id) }));
  }
  // ---- writes: each goes to its own table (RLS enforces who may write) ----

  upsertCategory(category: Category) {
    this.update((d) => ({ ...d, categories: d.categories.some((c) => c.id === category.id)
      ? d.categories.map((c) => c.id === category.id ? category : c) : [...d.categories, category] }));
    void remote.saveCategory(category);
  }
  deleteCategory(id: string) {
    this.update((d) => ({ ...d, categories: d.categories.filter((c) => c.id !== id) }));
    void remote.removeCategory(id);
  }
  upsertProduct(product: Product) {
    this.update((d) => ({ ...d, products: d.products.some((p) => p.id === product.id)
      ? d.products.map((p) => p.id === product.id ? product : p) : [...d.products, product] }));
    void remote.saveProduct(product);
  }
  deleteProduct(id: string) {
    this.update((d) => ({ ...d, products: d.products.filter((p) => p.id !== id) }));
    void remote.removeProduct(id);
  }
  /** Staff order edit (status, handling, quote). Customer self-service goes
   *  through cancelOwnOrder/updateOwnOrder, which the server checks. */
  upsertOrder(order: Order) {
    this.update((d) => ({ ...d, orders: d.orders.some((o) => o.id === order.id)
      ? d.orders.map((o) => o.id === order.id ? order : o) : [...d.orders, order] }));
    void remote.saveOrderStaff(order);
  }
  deleteOrder(id: string) {
    this.update((d) => ({ ...d, orders: d.orders.filter((o) => o.id !== id) }));
    void remote.removeOrder(id);
  }
  upsertEnquiry(enquiry: import('@/types').ProductEnquiry) {
    this.update((d) => ({ ...d, enquiries: d.enquiries.some((e) => e.id === enquiry.id)
      ? d.enquiries.map((e) => e.id === enquiry.id ? enquiry : e) : [...d.enquiries, enquiry] }));
    void remote.createEnquiry(enquiry);
  }
  setEnquiryHandled(id: string, handled: boolean) {
    this.update((d) => ({ ...d, enquiries: d.enquiries.map((e) => e.id === id ? { ...e, handled } : e) }));
    void remote.markEnquiryHandled(id, handled);
  }
  deleteEnquiry(id: string) {
    this.update((d) => ({ ...d, enquiries: d.enquiries.filter((e) => e.id !== id) }));
    void remote.removeEnquiry(id);
  }
  /** Favorites stay on this device (per the hardening plan). */
  setFavorites(ids: string[]) {
    this.update((d) => ({ ...d, favoriteIds: ids }));
    void this.adapter.save(this.data!);
  }
  setSettings(settings: StoreSettings) {
    applyTheme(settings.themeColor);
    this.update((d) => ({ ...d, settings }));
    void remote.saveSettings(settings);
  }
  resetData() {
    void this.adapter.reset().then((seed) => {
      this.data = seed;
      this.listeners.forEach((l) => l());
    });
  }

  // Decrement stock when an order is placed.
  applyOrderStock(lines: { productId: string; variantId: string; quantity: number }[]) {
    this.update((d) => ({
      ...d,
      products: d.products.map((p) => {
        const touched = lines.filter((l) => l.productId === p.id);
        if (!touched.length) return p;
        return {
          ...p,
          variants: p.variants.map((v) => {
            const line = touched.find((l) => l.variantId === v.id);
            return line ? { ...v, stock: Math.max(0, v.stock - line.quantity) } : v;
          }),
        };
      }),
    }));
  }
}

// Per-table Supabase schema when configured; otherwise a per-device local store.
export const store = new Store(new LocalAdapter());

// Save-status: per-table writes are immediate, so the banner no longer has a
// queued snapshot to flush. Kept as a stable 'saved'/'offline' indicator for
// the layout that reads it.
export type SaveStatus = 'idle' | 'saving' | 'saved' | 'offline' | 'conflict' | 'error';
export function useSaveStatus(): SaveStatus {
  return 'saved';
}
export function retrySave(): void {
  void store.reload();
}

export function useData(): AppData | null {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
/** The signed-in user (from Supabase Auth + their profiles row), or null. */
export function useSession(): Session | null {
  return useSessionState();
}
/** The signed-in user's profile record (role, status, group, company). */
export function useCurrentUser(): User | null {
  const auth = useAuth();
  return auth.ready ? auth.user : null;
}
export { getSessionSnapshot };
export function useReady(): boolean {
  return useSyncExternalStore(store.subscribeReady, store.getReady, store.getReady);
}

// ---- selectors / helpers ----

/** All top-level categories (parentId === null), sorted. */
export const topCategories = (data: AppData) =>
  data.categories.filter((c) => c.parentId === null).sort((a, b) => a.sortOrder - b.sortOrder);

/** Direct children of a category, sorted and active-only. */
export const childCategoriesOf = (data: AppData, id: string) =>
  data.categories.filter((c) => c.parentId === id && c.active).sort((a, b) => a.sortOrder - b.sortOrder);

/** A category plus every descendant id (recursive). */
export function categorySubtreeIds(data: AppData, id: string): string[] {
  const out = new Set<string>([id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const c of data.categories) {
      if (c.parentId && out.has(c.parentId) && !out.has(c.id)) { out.add(c.id); changed = true; }
    }
  }
  return [...out];
}

/**
 * Ids whose products should appear when browsing a category. Normally the
 * category's own subtree. For a subcategory with no products assigned yet,
 * fall back to its parent's subtree so the page is never empty.
 */
export function categoryProductScope(data: AppData, id: string): string[] {
  const cat = data.categories.find((c) => c.id === id);
  const subtree = categorySubtreeIds(data, id);
  const hasProducts = data.products.some((p) => p.isActive && subtree.includes(p.categoryId));
  if (!hasProducts && cat?.parentId) return categorySubtreeIds(data, cat.parentId);
  return subtree;
}

export const effectivePrice = (v: { retailPrice: number; salePrice: number | null }) => v.salePrice ?? v.retailPrice;
export const productMinPrice = (p: Product) => Math.min(...p.variants.map(effectivePrice));
export const productStock = (p: Product) => p.variants.reduce((s, v) => s + v.stock, 0);

/**
 * Selling prices are stored as integer SYP whole pounds and displayed as
 * Arabic-Indic numbers with a "Ù„.Ø³" suffix. This is the single choke point
 * every storefront and dashboard display goes through.
 */
export const formatMoney = (syp: number) => formatSyp(syp);
/** Purchase cost is stored as integer USD cents. Used in the dashboard only. */
export const formatUsd = (cents: number) => formatUsdMoney(cents);

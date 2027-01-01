/**
 * RemoteAdapter — the app's data layer, backed by the per-table Supabase schema
 * (step 5 of the hardening plan).
 *
 * Replaces the single shared jsonb document (`luma_store`). Each table is the
 * source of truth and the database enforces who may read or write what:
 *   - catalog: public read, staff write
 *   - purchase cost: staff only (product_costs)
 *   - orders: customer sees own, staff sees all; customers have no INSERT policy
 *     (place_order is the only write path) and no direct UPDATE (cancel/edit go
 *     through the checked customer_* functions)
 *   - settings: public read, staff write
 *
 * Reads assemble the same `AppData` shape the UI already consumes. Writes are
 * targeted: a product edit only writes that product + its variants + its costs.
 *
 * `users` in AppData is the profiles list for staff screens. It is empty for
 * non-staff (RLS returns only their own row), so UI that needs the directory
 * uses auth's listProfiles() instead.
 */
import { supabase } from './cloud';
import { DEFAULT_THEME as DEFAULT_THEME_HEX } from './theme';
import type { AppData, Category, CustomerGroup, Order, OrderLine, PriceRule, Product, ProductEnquiry, ProductVariant, StoreSettings, User } from '@/types';

const CURRENCY = 'SYP';
const DEFAULT_RATE = 135;

// ---- row -> app shapes ----

interface ProductRow {
  id: string; name_ar: string; name_en: string; description_ar: string; short_description_ar: string;
  category_id: string | null; brand: string; tags: string[] | null; images: unknown;
  shipping: Product['shipping']; shipping_fee: number; free_shipping_over: number | null;
  is_featured: boolean; is_new: boolean; is_active: boolean; rating: number; review_count: number;
  created_at: string; updated_at: string;
}
interface VariantRow {
  id: string; product_id: string; name_ar: string; sku: string; barcode: string;
  retail_price: number; sale_price: number | null; stock: number; low_stock_threshold: number;
  weight_grams: number; color_hex: string | null; size_label: string | null; pack_size: number; moq: number;
}
interface CostRow { variant_id: string; cost_cents: number }

const num = (v: unknown, d = 0) => (v === null || v === undefined ? d : Number(v));

function toVariant(v: VariantRow, cost: number): ProductVariant {
  return {
    id: v.id, nameAr: v.name_ar, sku: v.sku, barcode: v.barcode,
    costPrice: cost, retailPrice: num(v.retail_price), salePrice: v.sale_price === null ? null : num(v.sale_price),
    stock: num(v.stock), lowStockThreshold: num(v.low_stock_threshold, 5), weightGrams: num(v.weight_grams, 100),
    colorHex: v.color_hex || undefined, sizeLabel: v.size_label || undefined,
    packSize: Math.max(1, num(v.pack_size, 1)), moq: Math.max(1, num(v.moq, 1)),
  };
}

function toProduct(p: ProductRow, variants: ProductVariant[]): Product {
  return {
    id: p.id, nameAr: p.name_ar, nameEn: p.name_en, descriptionAr: p.description_ar,
    shortDescriptionAr: p.short_description_ar, categoryId: p.category_id || '',
    brand: p.brand, tags: p.tags || [], images: (Array.isArray(p.images) ? p.images : []) as string[],
    variants, shipping: p.shipping, shippingFee: num(p.shipping_fee),
    freeShippingOver: p.free_shipping_over === null ? null : num(p.free_shipping_over),
    isFeatured: p.is_featured, isNew: p.is_new, isActive: p.is_active,
    rating: num(p.rating, 5), reviewCount: num(p.review_count),
    createdAt: p.created_at, updatedAt: p.updated_at,
  };
}

// ---- product/cost write helpers ----

function productRow(p: Product) {
  return {
    id: p.id, name_ar: p.nameAr, name_en: p.nameEn, description_ar: p.descriptionAr,
    short_description_ar: p.shortDescriptionAr, category_id: p.categoryId || null,
    brand: p.brand, tags: p.tags, images: p.images, shipping: p.shipping,
    shipping_fee: p.shippingFee, free_shipping_over: p.freeShippingOver,
    is_featured: p.isFeatured, is_new: p.isNew, is_active: p.isActive,
    rating: p.rating, review_count: p.reviewCount,
  };
}
function variantRow(v: ProductVariant, productId: string) {
  return {
    id: v.id, product_id: productId, name_ar: v.nameAr, sku: v.sku, barcode: v.barcode,
    retail_price: v.retailPrice, sale_price: v.salePrice, stock: v.stock,
    low_stock_threshold: v.lowStockThreshold, weight_grams: v.weightGrams,
    color_hex: v.colorHex || null, size_label: v.sizeLabel || null,
    pack_size: Math.max(1, v.packSize || 1), moq: Math.max(1, v.moq || 1),
  };
}

// =====================================================================
// READ
// =====================================================================

/** Load the whole app dataset from the per-table schema. */
export async function loadAppData(): Promise<AppData | null> {
  if (!supabase) return null;

  const [cats, prods, vars, costs, rules, groups, ords, items, enqs, settings] = await Promise.all([
    supabase.from('categories').select('*'),
    supabase.from('products').select('*'),
    supabase.from('product_variants').select('*'),
    supabase.from('product_costs').select('*'),
    supabase.from('price_rules').select('*'),
    supabase.from('customer_groups').select('*'),
    supabase.from('orders').select('*').order('created_at', { ascending: false }),
    supabase.from('order_items').select('*'),
    supabase.from('enquiries').select('*').order('created_at', { ascending: false }),
    supabase.from('store_settings').select('*').eq('id', 1).maybeSingle(),
  ]);

  // Only the public catalog is fatal; groups/orders/etc. are empty for an
  // anonymous visitor (401 = not your data), which is normal, not a failure.
  if (prods.error || vars.error || cats.error) return null;

  const costMap = new Map<string, number>();
  (costs.data as CostRow[] | null || []).forEach((c) => costMap.set(c.variant_id, num(c.cost_cents)));
  const varByProduct = new Map<string, ProductVariant[]>();
  (vars.data as VariantRow[] | null || []).forEach((v) => {
    const list = varByProduct.get(v.product_id) || [];
    list.push(toVariant(v, costMap.get(v.id) ?? 0));
    varByProduct.set(v.product_id, list);
  });

  const categories: Category[] = ((cats.data || []) as Record<string, unknown>[]).map((c) => ({
    id: String(c.id), nameAr: String(c.name_ar || ''), nameEn: String(c.name_en || ''),
    descriptionAr: String(c.description_ar || ''), icon: String(c.icon || 'Sparkles'),
    color: String(c.color || '#b3123f'), active: Boolean(c.active), sortOrder: num(c.sort_order),
    parentId: (c.parent_id as string) ?? null,
  }));

  const products: Product[] = ((prods.data || []) as unknown as ProductRow[]).map((p) =>
    toProduct(p, varByProduct.get(p.id) || []));

  const itemsByOrder = new Map<string, OrderLine[]>();
  ((items.data || []) as Record<string, unknown>[]).forEach((l) => {
    const oid = String(l.order_id);
    const list = itemsByOrder.get(oid) || [];
    list.push({
      productId: String(l.product_id ?? ''), variantId: String(l.variant_id ?? ''),
      productNameAr: String(l.product_name_ar ?? ''), variantNameAr: String(l.variant_name_ar ?? ''),
      image: String(l.image ?? ''), unitPrice: num(l.unit_price), quantity: num(l.quantity),
      lineTotal: num(l.line_total), sku: String(l.sku ?? ''), priceTier: String(l.price_tier ?? ''),
      currency: String(l.currency ?? CURRENCY), exchangeRate: num(l.exchange_rate, DEFAULT_RATE),
    });
    itemsByOrder.set(oid, list);
  });

  const orders: Order[] = ((ords.data || []) as Record<string, unknown>[]).map((o) => ({
    id: String(o.id), orderNumber: String(o.order_number), customerId: (o.customer_id as string) ?? null,
    customerName: String(o.customer_name ?? ''), customerPhone: String(o.customer_phone ?? ''),
    lines: itemsByOrder.get(String(o.id)) || [],
    subtotal: num(o.subtotal), shippingFee: num(o.shipping_fee), discount: num(o.discount),
    total: num(o.total), status: o.status as Order['status'],
    paymentMethod: o.payment_method as Order['paymentMethod'],
    address: (o.address as Order['address']) || ({} as Order['address']),
    handledBy: String(o.handled_by ?? ''), handlingNotes: String(o.handling_notes ?? ''),
    quotedTotal: o.quoted_total === null || o.quoted_total === undefined ? null : num(o.quoted_total),
    handledAt: String(o.handled_at ?? ''), createdAt: String(o.created_at ?? ''),
    updatedAt: String(o.updated_at ?? ''), notes: String(o.notes ?? ''),
  }));

  const priceRules: PriceRule[] = ((rules.data || []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id), scope: r.scope as PriceRule['scope'], scopeId: (r.scope_id as string) ?? null,
    productId: (r.product_id as string) ?? null, variantId: (r.variant_id as string) ?? null,
    minQty: num(r.min_qty, 1), price: r.price === null ? null : num(r.price),
    discountPct: num(r.discount_pct), validFrom: (r.valid_from as string) ?? null,
    validTo: (r.valid_to as string) ?? null, active: Boolean(r.active), noteAr: String(r.note_ar ?? ''),
  }));

  const customerGroups: CustomerGroup[] = ((groups.data || []) as Record<string, unknown>[]).map((g) => ({
    id: String(g.id), nameAr: String(g.name_ar ?? ''), descriptionAr: String(g.description_ar ?? ''),
    active: Boolean(g.active),
  }));

  const enquiries: ProductEnquiry[] = ((enqs.data || []) as Record<string, unknown>[]).map((e) => ({
    id: String(e.id), productId: String(e.product_id ?? ''), productNameAr: String(e.product_name_ar ?? ''),
    customerId: (e.customer_id as string) ?? null, customerName: String(e.customer_name ?? ''),
    customerPhone: String(e.customer_phone ?? ''), type: (e.type as ProductEnquiry['type']) || 'info',
    message: String(e.message ?? ''), handled: Boolean(e.handled), createdAt: String(e.created_at ?? ''),
  }));

  const s = (settings.data || {}) as Record<string, unknown>;
  const storeSettings: StoreSettings = {
    storeNameAr: String(s.store_name_ar ?? 'لُما'), storeNameEn: String(s.store_name_en ?? 'Luma'),
    taglineAr: String(s.tagline_ar ?? ''), currency: CURRENCY, currencySymbol: String(s.currency_symbol ?? 'ل.س'),
    currencyPosition: (s.currency_position as StoreSettings['currencyPosition']) || 'after',
    themeColor: String(s.theme_color ?? (typeof localStorage !== 'undefined' ? localStorage.getItem('luma.theme.pending') : '') ?? '') || DEFAULT_THEME_HEX,
    exchangeRate: num(s.exchange_rate, DEFAULT_RATE),
    defaultWholesalePct: num(s.default_wholesale_pct, 10),
    freeShippingOver: num(s.free_shipping_over, 15000), defaultShippingFee: num(s.default_shipping_fee, 1200),
    contactPhone: String(s.contact_phone ?? ''), contactEmail: String(s.contact_email ?? ''),
    addressAr: String(s.address_ar ?? ''), instagram: String(s.instagram ?? ''),
    whatsapp: String(s.whatsapp ?? ''), maintenanceMode: Boolean(s.maintenance_mode),
    announcementsAr: Array.isArray(s.announcements_ar) ? (s.announcements_ar as string[]) : [],
  };

  return {
    version: 7, users: [] as User[], customerGroups, priceRules, categories, products, orders,
    enquiries, favoriteIds: [], settings: storeSettings,
  };
}

// =====================================================================
// WRITE (targeted, staff-guarded by RLS)
// =====================================================================

export async function saveProduct(p: Product): Promise<void> {
  if (!supabase) return;
  await supabase.from('products').upsert(productRow(p), { onConflict: 'id' });
  const rows = p.variants.map((v) => variantRow(v, p.id));
  if (rows.length) await supabase.from('product_variants').upsert(rows, { onConflict: 'id' });
  // Remove variants deleted in the editor (not in the submitted list).
  const keep = p.variants.map((v) => v.id);
  const { data: existing } = await supabase.from('product_variants').select('id').eq('product_id', p.id);
  const drop = (existing || []).map((r) => String(r.id)).filter((id) => !keep.includes(id));
  if (drop.length) await supabase.from('product_variants').delete().in('id', drop);

  // Cost lives in its own staff-only table.
  const costRows = p.variants.map((v) => ({ variant_id: v.id, cost_cents: Math.max(0, Math.round(v.costPrice)), updated_at: new Date().toISOString() }));
  if (costRows.length) await supabase.from('product_costs').upsert(costRows, { onConflict: 'variant_id' });
}

export async function removeProduct(id: string): Promise<void> {
  if (!supabase) return;
  await supabase.from('products').delete().eq('id', id);
}

export async function saveCategory(c: Category): Promise<void> {
  if (!supabase) return;
  await supabase.from('categories').upsert({
    id: c.id, name_ar: c.nameAr, name_en: c.nameEn, description_ar: c.descriptionAr,
    icon: c.icon, color: c.color, active: c.active, sort_order: c.sortOrder, parent_id: c.parentId,
  }, { onConflict: 'id' });
}

export async function removeCategory(id: string): Promise<void> {
  if (!supabase) return;
  await supabase.from('categories').delete().eq('id', id);
}

/** Staff update of an order (status, payment, handling fields, quote). */
export async function saveOrderStaff(o: Order): Promise<void> {
  if (!supabase) return;
  await supabase.from('orders').update({
    status: o.status, payment_method: o.paymentMethod,
    handled_by: o.handledBy, handling_notes: o.handlingNotes,
    quoted_total: o.quotedTotal, handled_at: o.handledAt || null,
    notes: o.notes, updated_at: new Date().toISOString(),
  }).eq('id', o.id);
}

export async function removeOrder(id: string): Promise<void> {
  if (!supabase) return;
  await supabase.from('orders').delete().eq('id', id);
}

export async function saveSettings(s: StoreSettings): Promise<void> {
  if (!supabase) return;
  const base = {
    store_name_ar: s.storeNameAr, store_name_en: s.storeNameEn, tagline_ar: s.taglineAr,
    currency: CURRENCY, currency_symbol: s.currencySymbol, currency_position: s.currencyPosition,
    exchange_rate: Math.max(1, Math.round(s.exchangeRate || DEFAULT_RATE)),
    default_wholesale_pct: s.defaultWholesalePct, free_shipping_over: s.freeShippingOver,
    default_shipping_fee: s.defaultShippingFee, contact_phone: s.contactPhone,
    contact_email: s.contactEmail, address_ar: s.addressAr, instagram: s.instagram,
    whatsapp: s.whatsapp, maintenance_mode: s.maintenanceMode, announcements_ar: s.announcementsAr,
    updated_at: new Date().toISOString(),
  };
  // theme_color arrives with a migration; until it exists the update below
  // would fail on an unknown column, so fall back to saving the rest and keep
  // the chosen colour on this device.
  const withTheme = { ...base, theme_color: s.themeColor };
  const { error } = await supabase.from('store_settings').update(withTheme).eq('id', 1);
  if (error) {
    await supabase.from('store_settings').update(base).eq('id', 1);
    try { localStorage.setItem('luma.theme.pending', s.themeColor); } catch { /* ignore */ }
  } else {
    try { localStorage.removeItem('luma.theme.pending'); } catch { /* ignore */ }
  }
}

/** Customer or visitor submits a product enquiry. */
export async function createEnquiry(e: ProductEnquiry): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'غير متاح' };
  const { error } = await supabase.from('enquiries').insert({
    product_id: e.productId || null, product_name_ar: e.productNameAr,
    customer_id: e.customerId, customer_name: e.customerName, customer_phone: e.customerPhone,
    type: e.type, message: e.message, handled: false,
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function markEnquiryHandled(id: string, handled: boolean): Promise<void> {
  if (!supabase) return;
  await supabase.from('enquiries').update({ handled }).eq('id', id);
}

export async function removeEnquiry(id: string): Promise<void> {
  if (!supabase) return;
  await supabase.from('enquiries').delete().eq('id', id);
}

/** Customer cancels their own order within the 24h window (checked in SQL). */
export async function cancelOwnOrder(orderId: string): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'غير متاح' };
  const { error } = await supabase.rpc('customer_cancel_order', { p_order_id: orderId });
  return error ? { ok: false, error: error.message } : { ok: true };
}

/** Customer edits quantities of their own order within the 24h window.
 *  Totals are recomputed by the server from current prices. */
export async function updateOwnOrder(orderId: string, items: { variantId: string; quantity: number }[]): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'غير متاح' };
  const { error } = await supabase.rpc('customer_update_order', {
    p_order_id: orderId,
    p_items: items.map((i) => ({ variant_id: i.variantId, quantity: i.quantity })),
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}

/** Keep the in-memory stock numbers aligned after an order is placed. */
export async function decrementStock(items: { variantId: string; quantity: number }[]): Promise<void> {
  if (!supabase) return;
  // Stock changes are visible to staff only; a customer's own order does not
  // need to rewrite stock from the client. Staff-side stock edits go through
  // saveProduct below.
  void items;
  void supabase;
}

/**
 * Subscribe to changes on the tables the UI shows, so another device's edit
 * appears without a refresh. The callback is debounced: a burst of rows (one
 * product save writes products + variants + costs) causes one reload.
 */
export function subscribeData(onChange: () => void): () => void {
  if (!supabase) return () => {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  const fire = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; onChange(); }, 350);
  };
  const channel = supabase
    .channel('luma-tables-sync')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, fire)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'product_variants' }, fire)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'categories' }, fire)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, fire)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'order_items' }, fire)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'store_settings' }, fire)
    .subscribe();
  return () => {
    if (timer) clearTimeout(timer);
    void supabase?.removeChannel(channel);
  };
}

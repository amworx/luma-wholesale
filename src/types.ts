// Core domain types for the Luma wholesale demo store.
//
// Currency model (Syria):
//  - Selling prices (retail/sale, wholesale rules, order totals, shipping) are
//    stored as integer SYRIAN POUNDS (SYP, whole units — the pound has no
//    meaningful minor unit in dealer practice).
//  - Purchase cost is stored as integer US CENTS, because goods are bought in
//    USD. Cost is converted to SYP only for display, via settings.exchangeRate.
//  - Exchange rate is a manually-set reference rate (SYP per 1 USD) in settings,
//    because the SYP price of a dollar moves every day. Nothing is auto-updated.

export type Role = 'admin' | 'sales' | 'customer';

export type AccountStatus = 'active' | 'pending' | 'suspended' | 'rejected';

export interface User {
  id: string;
  name: string;
  email: string;
  /** From Supabase Auth + the profiles table; never a stored password. */
  role: Role;
  active: boolean;
  createdAt: string;
  avatarColor: string;
  // B2B customer fields. accountStatus gates wholesale ordering.
  customerGroupId: string | null;
  accountStatus: AccountStatus;
  companyName: string;
}

export interface CustomerGroup {
  id: string;
  nameAr: string;
  descriptionAr: string;
  active: boolean;
}

export interface Category {
  id: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  icon: string; // lucide icon name
  color: string;
  active: boolean;
  sortOrder: number;
  parentId: string | null; // null = top-level category; otherwise a subcategory
}

export interface ProductVariant {
  id: string;
  nameAr: string; // e.g. "عاجي 01", "50 مل"
  sku: string;
  barcode: string;
  costPrice: number; // USD cents (purchase cost, paid in USD)
  retailPrice: number; // SYP whole pounds (selling price)
  salePrice: number | null; // SYP whole pounds, null = no sale
  stock: number;
  lowStockThreshold: number;
  weightGrams: number;
  colorHex?: string;
  sizeLabel?: string;
  // Wholesale ordering reference data (demo).
  packSize: number;      // units per pack/carton; 1 = sold as singles
  moq: number;           // minimum order quantity in units
}

export type ShippingType = 'standard' | 'express' | 'free' | 'local_pickup';

export interface Product {
  id: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  shortDescriptionAr: string;
  categoryId: string;
  brand: string;
  tags: string[];
  images: string[]; // data URLs or remote URLs
  variants: ProductVariant[];
  shipping: ShippingType;
  shippingFee: number; // SYP whole pounds
  freeShippingOver: number | null; // SYP whole pounds
  isFeatured: boolean;
  isNew: boolean;
  isActive: boolean;
  rating: number;
  reviewCount: number;
  createdAt: string;
  updatedAt: string;
}

export type OrderStatus = 'new' | 'processing' | 'shipped' | 'delivered' | 'cancelled' | 'returned';
// Kept for sales-side manual recording only; customers never choose a payment method.
export type PaymentMethod = 'cod' | 'card' | 'bank_transfer' | 'pending';

export interface OrderLine {
  productId: string;
  variantId: string;
  productNameAr: string;
  variantNameAr: string;
  image: string;
  unitPrice: number; // SYP whole pounds, price snapshot at submission
  quantity: number;
  lineTotal: number; // SYP whole pounds
  sku: string;              // snapshot for the sales report
  priceTier: string;        // applied pricing tier label
  currency: string;         // snapshot: SYP
  exchangeRate: number;     // SYP per 1 USD at submission (for accounting)
}

export interface ShippingAddress {
  fullName: string;
  phone: string;
  city: string;
  area: string;
  street: string;
  notes: string;
  // Detailed shipping fields for wholesale delivery.
  companyName: string;       // business / pharmacy / salon name
  phone2: string;            // secondary phone
  email: string;
  building: string;          // building / floor / apartment
  landmarks: string;         // nearest landmark
  deliveryTime: string;      // preferred delivery time
  // Map-based location pick (OpenStreetMap / Leaflet, no API key needed).
  latitude: number | null;
  longitude: number | null;
  mapLabel: string;          // human-readable place name from the map
}

export interface Order {
  id: string;
  orderNumber: string;
  customerId: string | null;
  customerName: string;
  customerPhone: string;
  lines: OrderLine[];
  subtotal: number;
  shippingFee: number;
  discount: number;
  total: number;
  status: OrderStatus;
  paymentMethod: PaymentMethod; // sales-side only, set manually
  address: ShippingAddress;
  // Sales-side handling fields (manual, after the order report is received).
  handledBy: string;      // salesperson name
  handlingNotes: string;  // internal notes
  quotedTotal: number | null; // SYP whole pounds, final quoted price after sales review
  handledAt: string;
  createdAt: string;
  updatedAt: string;
  notes: string;
}

export interface CartLine {
  productId: string;
  variantId: string;
  quantity: number;
}

export type EnquiryType = 'info' | 'feedback';
export interface ProductEnquiry {
  id: string;
  productId: string;
  productNameAr: string;
  customerId: string | null;
  customerName: string;
  customerPhone: string;
  type: EnquiryType;
  message: string;
  handled: boolean;
  createdAt: string;
}

/**
 * Demo price rule. Prices are reference data for quotations, not a financial
 * authority. Resolution priority: customer > group > default, and within each
 * tier the smallest matching minQty wins. Date bounds are inclusive.
 */
export interface PriceRule {
  id: string;
  scope: 'default' | 'group' | 'customer';
  scopeId: string | null;   // group id or user id; null for 'default'
  productId: string | null; // null = applies to all products
  variantId: string | null; // null = applies to all variants of the product
  minQty: number;           // quantity tier threshold
  price: number | null;     // fixed SYP whole pounds; null = use discountPct off retail
  discountPct: number;      // 0-100 percentage off retail when price is null
  validFrom: string | null; // ISO date, null = no start bound
  validTo: string | null;   // ISO date, null = no end bound
  active: boolean;
  noteAr: string;
}

export interface StoreSettings {
  storeNameAr: string;
  storeNameEn: string;
  taglineAr: string;
  currency: string;              // SYP — all selling prices
  currencySymbol: string;        // ل.س
  currencyPosition: 'before' | 'after';
  /** Main brand colour (hex). The rest of the palette is derived from it. */
  themeColor: string;
  /** SYP per 1 USD. Manually set by the owner; used only to show USD costs in SYP. */
  exchangeRate: number;
  defaultWholesalePct: number;   // fallback discount when no price rule matches
  freeShippingOver: number;      // SYP whole pounds
  defaultShippingFee: number;    // SYP whole pounds
  contactPhone: string;
  contactEmail: string;
  addressAr: string;
  instagram: string;
  whatsapp: string;
  maintenanceMode: boolean;
  announcementsAr: string[];
}

export interface AppData {
  version: number;
  users: User[];
  customerGroups: CustomerGroup[];
  priceRules: PriceRule[];
  categories: Category[];
  products: Product[];
  orders: Order[];
  enquiries: ProductEnquiry[];
  favoriteIds: string[];
  settings: StoreSettings;
}

export interface Session {
  userId: string;
  role: Role;
  name: string;
}

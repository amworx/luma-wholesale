/**
 * Order placement — server side (step 4 of the hardening plan).
 *
 * The client sends only variant ids and quantities. Prices, MOQ/pack/stock
 * validation and the exchange-rate snapshot are computed by the database
 * function `place_order`, which is the only write path: customers have no
 * INSERT policy on orders or order_items.
 */
import { supabase } from './cloud';
import type { Order, OrderLine, ShippingAddress } from '@/types';

const ERROR_AR: Record<string, string> = {
  AUTH_REQUIRED: 'يجب تسجيل الدخول قبل إرسال الطلب',
  NOT_ELIGIBLE: 'حسابك غير مؤهل للطلب بالجملة بعد — بانتظار موافقة فريق المبيعات',
  EMPTY_ORDER: 'السلة فارغة',
  VARIANT_NOT_FOUND: 'أحد المنتجات في سلتك لم يعد متوفراً',
  PRODUCT_INACTIVE: 'أحد المنتجات في سلتك لم يعد معروضاً',
  INVALID_QUANTITY: 'كمية غير صالحة',
  QUANTITY_INVALID: 'الكمية غير مطابقة للحد الأدنى أو المتوفر',
  BELOW_MOQ: 'الكمية أقل من الحد الأدنى للطلب',
  PACK_MULTIPLE: 'الكمية يجب أن تكون بمضاعفات العبوة',
  INSUFFICIENT_STOCK: 'الكمية المطلوبة تتجاوز المخزون المتوفر',
};

/** Map the database order row (snake_case) into the app's Order shape. */
function rowToOrder(row: Record<string, unknown>, lines: OrderLine[]): Order {
  return {
    id: String(row.id),
    orderNumber: String(row.order_number),
    customerId: (row.customer_id as string) ?? null,
    customerName: String(row.customer_name ?? ''),
    customerPhone: String(row.customer_phone ?? ''),
    lines,
    subtotal: Number(row.subtotal ?? 0),
    shippingFee: Number(row.shipping_fee ?? 0),
    discount: Number(row.discount ?? 0),
    total: Number(row.total ?? 0),
    status: row.status as Order['status'],
    paymentMethod: row.payment_method as Order['paymentMethod'],
    address: (row.address as ShippingAddress) ?? ({} as ShippingAddress),
    handledBy: String(row.handled_by ?? ''),
    handlingNotes: String(row.handling_notes ?? ''),
    quotedTotal: row.quoted_total === null || row.quoted_total === undefined ? null : Number(row.quoted_total),
    handledAt: String(row.handled_at ?? ''),
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
    notes: String(row.notes ?? ''),
  };
}

/**
 * Place an order through the server pricing function.
 * Returns the created order on success, or an Arabic error message.
 */
export async function placeOrderRemote(
  address: ShippingAddress,
  items: { variantId: string; quantity: number }[]
): Promise<{ ok: true; order: Order } | { ok: false; error: string }> {
  if (!supabase) return { ok: false, error: 'خدمة الطلب غير متاحة حالياً' };

  const payload = {
    p_address: address,
    p_items: items.map((i) => ({ variant_id: i.variantId, quantity: i.quantity })),
  };
  const { data, error } = await supabase.rpc('place_order', payload);
  if (error) {
    const code = (error.message || '').trim().split('\n')[0];
    return { ok: false, error: ERROR_AR[code] || 'تعذّر إرسال الطلب، حاول مرة أخرى' };
  }
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown>;
  if (!row?.id) return { ok: false, error: 'تعذّر إرسال الطلب، حاول مرة أخرى' };

  // Read back the snapshot lines the server wrote (customer can read own items).
  const { data: itemRows } = await supabase
    .from('order_items')
    .select('product_id, variant_id, product_name_ar, variant_name_ar, unit_price, quantity, line_total, sku, price_tier, currency, exchange_rate')
    .eq('order_id', row.id);
  const lines: OrderLine[] = (itemRows || []).map((l) => ({
    productId: String(l.product_id ?? ''),
    variantId: String(l.variant_id ?? ''),
    productNameAr: String(l.product_name_ar ?? ''),
    variantNameAr: String(l.variant_name_ar ?? ''),
    image: '',
    unitPrice: Number(l.unit_price ?? 0),
    quantity: Number(l.quantity ?? 0),
    lineTotal: Number(l.line_total ?? 0),
    sku: String(l.sku ?? ''),
    priceTier: String(l.price_tier ?? ''),
    currency: String(l.currency ?? 'SYP'),
    exchangeRate: Number(l.exchange_rate ?? 0),
  }));

  return { ok: true, order: rowToOrder(row, lines) };
}

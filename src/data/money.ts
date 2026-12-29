/**
 * Currency helpers for the Syrian wholesale store.
 *
 * Storage model (see types.ts):
 *  - Selling prices: integer SYP whole pounds.
 *  - Purchase cost:  integer USD cents.
 *  - settings.exchangeRate = SYP per 1 USD (manually set, moves daily).
 *
 * Display: SYP uses Arabic-Indic thousand grouping with a "ل.س" suffix.
 * USD keeps the conventional $nn.nn form for accounting clarity.
 * Keep this module pure (no store imports) so it stays unit-testable.
 */

export const SYP_SYMBOL = 'ل.س';
export const USD_SYMBOL = '$';

const sypNum = new Intl.NumberFormat('ar-SY-u-nu-arab', { maximumFractionDigits: 0 });
const usdNum = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Format integer SYP pounds, e.g. 15000 -> "١٥٬٠٠٠ ل.س" */
export function formatSyp(syp: number): string {
  return `${sypNum.format(Math.round(syp))} ${SYP_SYMBOL}`;
}

/** Format integer USD cents, e.g. 450 -> "$4.50" */
export function formatUsd(cents: number): string {
  return `${USD_SYMBOL}${usdNum.format(cents / 100)}`;
}

/** SYP whole pounds -> USD cents at the given rate. */
export function sypToUsdCents(syp: number, rate: number): number {
  if (!rate || rate <= 0) return 0;
  return Math.round((syp / rate) * 100);
}

/** USD cents -> SYP whole pounds at the given rate. */
export function usdCentsToSyp(cents: number, rate: number): number {
  if (!rate || rate <= 0) return 0;
  return Math.round((cents / 100) * rate);
}

/** Cost in USD shown alongside its SYP equivalent, e.g. "$4.50 (≈ ٦٧٬٥٠٠ ل.س)". */
export function costDisplay(cents: number, rate: number): string {
  return `${formatUsd(cents)} (≈ ${formatSyp(usdCentsToSyp(cents, rate))})`;
}

/** Sale price next to its USD equivalent for dashboard accounting, e.g. "١٥٬٠٠٠ ل.س (≈ $1.00)". */
export function sypWithUsdEquivalent(syp: number, rate: number): string {
  return `${formatSyp(syp)} (≈ ${formatUsd(sypToUsdCents(syp, rate))})`;
}

/**
 * Convert a stored price between the two legacy/current representations.
 * Kept only for the v6 data migration: old data stored USD cents in all price
 * fields; multiplying by the rate/100 converts them to SYP whole pounds.
 */
export function legacyUsdCentsToSyp(cents: number, rate: number): number {
  if (!rate || rate <= 0) return 0;
  return Math.round((cents / 100) * rate);
}

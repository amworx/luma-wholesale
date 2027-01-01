/**
 * Recently viewed products — device-local (localStorage), same as favorites.
 * Recorded when a product page opens, read by the landing page shelf.
 * Purely a convenience: the list never leaves the device.
 */
const KEY = 'luma.recentlyViewed.v1';
const MAX = 12;

export function getRecentlyViewed(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((x): x is string => typeof x === 'string').slice(0, MAX);
  } catch {
    return [];
  }
}

/** Put this product at the front of the list (most recent first). */
export function recordRecentlyViewed(productId: string): void {
  try {
    const list = getRecentlyViewed().filter((id) => id !== productId);
    list.unshift(productId);
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {
    /* storage unavailable: no tracking, no problem */
  }
}

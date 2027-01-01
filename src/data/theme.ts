/**
 * Store theme: turns one admin-chosen main colour into the whole brand palette.
 *
 * The CSS uses a small set of custom properties (--plum-900 … --plum-500,
 * --rose-500 … --rose-50, --gold-500, --gold-300). Instead of asking the admin
 * to pick ten colours, we derive the shades from one hex value with plain RGB
 * mixing — deterministic, testable, no dependencies.
 *
 * Pure module (no store imports) so it runs under the node test runner.
 */

export const DEFAULT_THEME = '#7c1d4f';

export interface ThemePalette {
  'plum-900': string;
  'plum-800': string;
  'plum-700': string;
  'plum-600': string;
  'plum-500': string;
  'plum-300': string;
  'rose-500': string;
  'rose-300': string;
  'rose-200': string;
  'rose-100': string;
  'rose-50': string;
  'gold-500': string;
  'gold-300': string;
  'theme-rgb': string;
  'theme-deep-rgb': string;
}

/** Parse #rgb / #rrggbb into [r, g, b]. Returns null for anything else. */
export function parseHex(hex: string): [number, number, number] | null {
  const h = (hex || '').trim().replace('#', '');
  if (/^[0-9a-fA-F]{3}$/.test(h)) {
    return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
  }
  if (/^[0-9a-fA-F]{6}$/.test(h)) {
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  return null;
}

const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
const rgbHex = (c: [number, number, number]) => `#${toHex(c[0])}${toHex(c[1])}${toHex(c[2])}`;

/** Mix `amount` (0..1) of another colour into the base. */
function mix(base: [number, number, number], target: [number, number, number], amount: number): [number, number, number] {
  return [
    base[0] + (target[0] - base[0]) * amount,
    base[1] + (target[1] - base[1]) * amount,
    base[2] + (target[2] - base[2]) * amount,
  ];
}
const white: [number, number, number] = [255, 255, 255];
const black: [number, number, number] = [0, 0, 0];

/**
 * Build the full palette from one main colour. `gold` stays a fixed accent
 * (it reads as a metallic highlight, not a brand hue).
 */
export function derivePalette(hex: string): ThemePalette {
  const base = parseHex(hex) || parseHex(DEFAULT_THEME)!;
  const lighten = (a: number) => mix(base, white, a);
  const darken = (a: number) => mix(base, black, a);

  const p900 = darken(0.42);
  const p800 = darken(0.32);
  const p700 = base;
  const p600 = lighten(0.14);
  const p500 = lighten(0.28);
  const p300 = lighten(0.52);

  return {
    'plum-900': rgbHex(p900),
    'plum-800': rgbHex(p800),
    'plum-700': rgbHex(p700),
    'plum-600': rgbHex(p600),
    'plum-500': rgbHex(p500),
    'plum-300': rgbHex(p300),
    'rose-500': rgbHex(lighten(0.38)),
    'rose-300': rgbHex(lighten(0.58)),
    'rose-200': rgbHex(lighten(0.68)),
    'rose-100': rgbHex(lighten(0.82)),
    'rose-50': rgbHex(lighten(0.93)),
    'gold-500': '#c9a24a',
    'gold-300': '#e6cf94',
    'theme-rgb': `${Math.round(base[0])}, ${Math.round(base[1])}, ${Math.round(base[2])}`,
    'theme-deep-rgb': `${Math.round(p900[0])}, ${Math.round(p900[1])}, ${Math.round(p900[2])}`,
  };
}

/** Write the palette onto :root so every token-based rule follows the theme. */
export function applyTheme(hex: string): void {
  if (typeof document === 'undefined') return;
  const palette = derivePalette(hex || DEFAULT_THEME);
  const root = document.documentElement;
  for (const [name, value] of Object.entries(palette)) {
    root.style.setProperty(`--${name}`, value);
  }
}

/** Curated presets offered in the admin settings screen. */
export const THEME_PRESETS: { nameAr: string; hex: string }[] = [
  { nameAr: 'بنفسجي', hex: '#7c1d4f' },
  { nameAr: 'عنابي', hex: '#8e1f2f' },
  { nameAr: 'وردي', hex: '#b03a6b' },
  { nameAr: 'أزرق', hex: '#1f4e79' },
  { nameAr: 'أخضر', hex: '#1f6b4f' },
  { nameAr: 'ذهبي', hex: '#8a6a1f' },
  { nameAr: 'فحمي', hex: '#3a3a44' },
];

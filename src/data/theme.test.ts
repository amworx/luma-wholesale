import { test } from 'node:test';
import assert from 'node:assert/strict';
import { derivePalette, parseHex, DEFAULT_THEME, THEME_PRESETS } from './theme';

test('parseHex accepts 3- and 6-digit hex and rejects junk', () => {
  assert.deepEqual(parseHex('#7c1d4f'), [124, 29, 79]);
  assert.deepEqual(parseHex('7c1d4f'), [124, 29, 79]);
  assert.deepEqual(parseHex('#f0a'), [255, 0, 170]);
  assert.equal(parseHex('nope'), null);
  assert.equal(parseHex(''), null);
});

test('derivePalette keeps the chosen colour as plum-700 and produces shades around it', () => {
  const p = derivePalette('#7c1d4f');
  assert.equal(p['plum-700'], '#7c1d4f');
  // darker than base, lighter than base
  const lum = (h: string) => parseInt(h.slice(1, 3), 16) + parseInt(h.slice(3, 5), 16) + parseInt(h.slice(5, 7), 16);
  assert.ok(lum(p['plum-900']) < lum(p['plum-700']));
  assert.ok(lum(p['plum-500']) > lum(p['plum-700']));
  assert.ok(lum(p['rose-50']) > lum(p['rose-200']));
});

test('derivePalette changes every brand shade when the base changes', () => {
  const a = derivePalette('#7c1d4f');
  const b = derivePalette('#1f4e79');
  assert.notEqual(a['plum-700'], b['plum-700']);
  assert.notEqual(a['rose-100'], b['rose-100']);
  assert.notEqual(a['plum-900'], b['plum-900']);
});

test('derivePalette treats gold as a fixed accent', () => {
  assert.equal(derivePalette('#7c1d4f')['gold-500'], derivePalette('#1f4e79')['gold-500']);
});

test('derivePalette falls back to the default on an invalid colour', () => {
  assert.equal(derivePalette('oops')['plum-700'], DEFAULT_THEME);
  assert.equal(derivePalette('')['plum-700'], DEFAULT_THEME);
});

test('theme-rgb is a plain "r, g, b" triplet usable inside rgba()', () => {
  const p = derivePalette('#7c1d4f');
  assert.match(p['theme-rgb'], /^\d{1,3}, \d{1,3}, \d{1,3}$/);
});

test('every preset is a valid hex colour', () => {
  for (const preset of THEME_PRESETS) {
    assert.ok(parseHex(preset.hex), `${preset.nameAr} should be valid`);
  }
});

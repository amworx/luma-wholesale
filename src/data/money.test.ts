import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatSyp, formatUsd, sypToUsdCents, usdCentsToSyp, costDisplay, sypWithUsdEquivalent, legacyUsdCentsToSyp } from './money';

const RATE = 135; // new Syrian pounds per $1 (Central Bank sell rate, 22/12/2026)

test('formatSyp uses Arabic-Indic digits with ل.س suffix', () => {
  assert.equal(formatSyp(15000), '١٥٬٠٠٠ ل.س');
  assert.equal(formatSyp(0), '٠ ل.س');
  assert.equal(formatSyp(180000), '١٨٠٬٠٠٠ ل.س');
});

test('formatUsd keeps conventional dollars', () => {
  assert.equal(formatUsd(450), '$4.50');
  assert.equal(formatUsd(0), '$0.00');
  assert.equal(formatUsd(1890), '$18.90');
});

test('conversions use the rate in both directions', () => {
  assert.equal(usdCentsToSyp(450, RATE), 608);        // $4.50 * 135
  assert.equal(sypToUsdCents(608, RATE), 450);        // 608 / 135
  assert.equal(usdCentsToSyp(100, RATE), 135);        // $1.00
  assert.equal(sypToUsdCents(135, RATE), 100);        // 135 SYP = $1.00
});

test('conversions round and guard a bad rate', () => {
  assert.equal(usdCentsToSyp(999, RATE), 1349);        // 9.99 * 135
  assert.equal(usdCentsToSyp(450, 0), 0);
  assert.equal(sypToUsdCents(135, 0), 0);
  assert.equal(sypToUsdCents(135, -5), 0);
});

test('costDisplay shows USD with its SYP equivalent', () => {
  assert.equal(costDisplay(450, RATE), '$4.50 (≈ ٦٠٨ ل.س)');
});

test('sypWithUsdEquivalent shows SYP with USD equivalent', () => {
  assert.equal(sypWithUsdEquivalent(135, RATE), '١٣٥ ل.س (≈ $1.00)');
});

test('legacy USD cents convert to SYP whole pounds for migration', () => {
  assert.equal(legacyUsdCentsToSyp(1200, RATE), 1620); // $12.00 * 135
  assert.equal(legacyUsdCentsToSyp(800, RATE), 1080); // $8.00 * 135
});

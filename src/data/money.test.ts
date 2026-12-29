import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatSyp, formatUsd, sypToUsdCents, usdCentsToSyp, costDisplay, sypWithUsdEquivalent, legacyUsdCentsToSyp } from './money';

const RATE = 15000; // 15,000 SYP per $1 (example reference rate)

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
  assert.equal(usdCentsToSyp(450, RATE), 67500);        // $4.50 * 15000
  assert.equal(sypToUsdCents(67500, RATE), 450);        // 67500 / 15000
  assert.equal(usdCentsToSyp(100, RATE), 15000);        // $1.00
  assert.equal(sypToUsdCents(15000, RATE), 100);        // 15000 SYP = $1.00
});

test('conversions round and guard a bad rate', () => {
  assert.equal(usdCentsToSyp(999, RATE), 149850);       // 9.99 * 15000
  assert.equal(usdCentsToSyp(450, 0), 0);
  assert.equal(sypToUsdCents(15000, 0), 0);
  assert.equal(sypToUsdCents(15000, -5), 0);
});

test('costDisplay shows USD with its SYP equivalent', () => {
  assert.equal(costDisplay(450, RATE), '$4.50 (≈ ٦٧٬٥٠٠ ل.س)');
});

test('sypWithUsdEquivalent shows SYP with USD equivalent', () => {
  assert.equal(sypWithUsdEquivalent(15000, RATE), '١٥٬٠٠٠ ل.س (≈ $1.00)');
});

test('legacy USD cents convert to SYP whole pounds for migration', () => {
  assert.equal(legacyUsdCentsToSyp(1200, RATE), 180000); // $12.00
  assert.equal(legacyUsdCentsToSyp(800, RATE), 120000); // $8.00
});

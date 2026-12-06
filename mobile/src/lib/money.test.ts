// Unit tests for money math. Run with `npm test` (Node 22.18 or newer, no extra packages).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CENTAVOS, buildItems, centavosToInput, dues, houseRuleError, parsePesos, paymentKind, peso, totalOf,
} from './money.ts';

test('parsePesos reads whole pesos and centavos', () => {
  assert.equal(parsePesos('1500'), 150000);
  assert.equal(parsePesos('1500.5'), 150050);
  assert.equal(parsePesos('1500.05'), 150005);
  assert.equal(parsePesos('0.01'), 1);
  assert.equal(parsePesos('0'), 0);
  assert.equal(parsePesos('12.'), 1200);
});

test('parsePesos accepts commas, the peso sign and spaces', () => {
  assert.equal(parsePesos('1,500'), 150000);
  assert.equal(parsePesos('12,345,678.90'), 1234567890);
  assert.equal(parsePesos(' ₱ 2,000.00 '), 200000);
});

test('parsePesos has no floating-point drift', () => {
  // Math.round(parseFloat("19.99") * 100) style code gets some of these wrong.
  assert.equal(parsePesos('19.99'), 1999);
  assert.equal(parsePesos('0.29'), 29);
  assert.equal(parsePesos('1.15'), 115);
  assert.equal(parsePesos('4.35'), 435);
  assert.equal(parsePesos('8888.88'), 888888);
});

test('parsePesos refuses bad input', () => {
  for (const bad of ['', ' ', '-50', 'abc', '12abc', '1.005', '1.2.3', '1,50', '.5', 'NaN', '1e3', '₱']) {
    assert.equal(parsePesos(bad), null, `should refuse "${bad}"`);
  }
});

test('parsePesos refuses amounts too big for the database', () => {
  assert.equal(parsePesos('21474836.47'), MAX_CENTAVOS);
  assert.equal(parsePesos('21474836.48'), null);
  assert.equal(parsePesos('99999999999999999999'), null);
});

test('centavosToInput round-trips through parsePesos', () => {
  assert.equal(centavosToInput(150000), '1500');
  assert.equal(centavosToInput(150050), '1500.50');
  assert.equal(centavosToInput(5), '0.05');
  for (const c of [0, 1, 99, 100, 101, 150005, 999999, MAX_CENTAVOS]) {
    assert.equal(parsePesos(centavosToInput(c)), c);
  }
});

test('peso formats with two decimals and thousands separators', () => {
  assert.equal(peso(150000), '₱1,500.00');
  assert.equal(peso(5), '₱0.05');
  assert.equal(peso(0), '₱0.00');
});

test('totalOf adds valid lines and ignores blank or invalid ones', () => {
  assert.equal(totalOf(['1,500', '250.50', '', 'abc']), 175050);
  assert.equal(totalOf([]), 0);
});

test('buildItems makes items whose amounts add up to the total', () => {
  const r = buildItems([{ label: ' Rent ', amount: '3,000' }, { label: 'WiFi', amount: '299.99' }]);
  assert.ok(r.ok);
  if (r.ok) {
    assert.deepEqual(r.items, [{ label: 'Rent', amount_centavos: 300000 }, { label: 'WiFi', amount_centavos: 29999 }]);
    assert.equal(r.total, 329999);
    assert.equal(r.items.reduce((a, i) => a + i.amount_centavos, 0), r.total);
  }
});

test('buildItems refuses empty, unnamed, zero and invalid lines', () => {
  assert.deepEqual(buildItems([]), { ok: false, error: 'no_items' });
  assert.deepEqual(buildItems([{ label: '', amount: '100' }]), { ok: false, error: 'bad_item' });
  assert.deepEqual(buildItems([{ label: 'Rent', amount: '0' }]), { ok: false, error: 'bad_item' });
  assert.deepEqual(buildItems([{ label: 'Rent', amount: '1,50' }]), { ok: false, error: 'bad_item' });
  assert.deepEqual(buildItems([{ label: 'A', amount: '21474836' }, { label: 'B', amount: '1' }]),
    { ok: false, error: 'too_big' });
});

test('paymentKind compares against what is due', () => {
  assert.equal(paymentKind(100000, 150000), 'partial');
  assert.equal(paymentKind(150000, 150000), 'exact');
  assert.equal(paymentKind(150001, 150000), 'advance');
});

test('houseRuleError follows the house settings', () => {
  const strict = { accepts_partial: false, accepts_advance: false };
  const open = { accepts_partial: true, accepts_advance: true };
  assert.equal(houseRuleError(150000, 150000, strict), null);
  assert.equal(houseRuleError(100000, 150000, strict), 'partial_not_accepted');
  assert.equal(houseRuleError(200000, 150000, strict), 'advance_not_accepted');
  assert.equal(houseRuleError(100000, 150000, open), null);
  assert.equal(houseRuleError(200000, 150000, open), null);
});

test('dues gives owed or advance, never both, never negative', () => {
  assert.deepEqual(dues(300000, 100000), { owed: 200000, advance: 0 });
  assert.deepEqual(dues(300000, 300000), { owed: 0, advance: 0 });
  assert.deepEqual(dues(300000, 450000), { owed: 0, advance: 150000 });
  assert.deepEqual(dues(0, 0), { owed: 0, advance: 0 });
});

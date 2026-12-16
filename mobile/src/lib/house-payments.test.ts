// Unit tests for the per-house payment helpers (Feature 005). Run with `npm test` in mobile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { houseSummaries, monthGroups, monthKey, splitCurrentPast, toAdminPays, type AdminPay, type PayRow } from './house-payments.ts';

const pay = (id: string, house_id: string, amount: number, paid_at: string, status: AdminPay['status'] = 'confirmed'): AdminPay =>
  ({ id, house_id, amount_centavos: amount, paid_at, status, boarder_name: 'B', moved_out: false });

test('toAdminPays ties each payment to its house and boarder and marks moved-out boarders', () => {
  const rows: PayRow[] = [
    { id: 'p1', amount_centavos: 150000, paid_at: '2026-12-01T02:00:00Z', status: 'confirmed',
      memberships: { house_id: 'h1', status: 'active', profiles: { name: 'Ana' } } },
    { id: 'p2', amount_centavos: 90000, paid_at: '2026-11-01T02:00:00Z', status: 'pending',
      memberships: { house_id: 'h2', status: 'archived', profiles: null } },
    { id: 'p3', amount_centavos: 1, paid_at: '2026-11-01T02:00:00Z', status: 'confirmed', memberships: null },
  ];
  const out = toAdminPays(rows);
  assert.deepEqual(out.map(p => [p.id, p.house_id, p.boarder_name, p.moved_out, p.status]),
    [['p1', 'h1', 'Ana', false, 'confirmed'], ['p2', 'h2', '', true, 'pending']]);
});

test('houseSummaries keeps each house\'s money separate and lists houses with no payments', () => {
  const houses = [{ id: 'h2', name: 'Zamora House', landlord_name: 'L2' }, { id: 'h1', name: 'BH Ni Reynz', landlord_name: 'L1' },
    { id: 'h3', name: 'Empty House', landlord_name: null }];
  const pays = [pay('a', 'h1', 100000, '2026-11-05T00:00:00Z'), pay('b', 'h1', 50000, '2026-12-05T00:00:00Z', 'pending'),
    pay('c', 'h2', 70000, '2026-12-01T00:00:00Z'), pay('x', 'gone', 999, '2026-12-01T00:00:00Z')];
  const out = houseSummaries(houses, pays);
  assert.deepEqual(out.map(h => [h.id, h.count, h.total, h.waiting, h.latest]), [
    ['h1', 2, 150000, 1, '2026-12-05T00:00:00Z'],
    ['h3', 0, 0, 0, null],
    ['h2', 1, 70000, 0, '2026-12-01T00:00:00Z'],
  ]);
  assert.equal(out.reduce((a, h) => a + h.total, 0), 220000, 'a payment for an unknown house is not counted under another house');
});

test('monthKey uses Philippine time, so a payment early on the 1st counts in that month', () => {
  assert.equal(monthKey('2026-11-30T17:30:00Z'), '2026-12', '1:30 AM Dec 1 in Manila');
  assert.equal(monthKey('2026-11-30T15:59:59Z'), '2026-11', '11:59 PM Nov 30 in Manila');
  assert.equal(monthKey('2026-12-31T16:00:00+00:00'), '2027-01');
});

test('monthGroups puts the newest month first with its own total and newest payment first', () => {
  const out = monthGroups([pay('a', 'h', 100, '2026-10-03T00:00:00Z'), pay('b', 'h', 200, '2026-12-02T00:00:00Z'),
    pay('c', 'h', 300, '2026-12-20T00:00:00Z'), pay('d', 'h', 400, '2026-10-30T00:00:00Z')]);
  assert.deepEqual(out.map(g => [g.month, g.total, g.pays.map(p => p.id)]),
    [['2026-12', 500, ['c', 'b']], ['2026-10', 500, ['d', 'a']]]);
  assert.equal(monthGroups([]).length, 0);
});

test('splitCurrentPast keeps the order and puts houses the person no longer lives in or owns under past', () => {
  const hs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const out = splitCurrentPast(hs, ['c', 'a', 'zz']);
  assert.deepEqual(out.current.map(h => h.id), ['a', 'c']);
  assert.deepEqual(out.past.map(h => h.id), ['b']);
  assert.deepEqual(splitCurrentPast(hs, []).past.length, 3, 'nothing current: all past');
});

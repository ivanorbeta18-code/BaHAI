// Unit tests for the chat helpers. Run with `npm test` in mobile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canSendBody, isReadOnlyError, mergeMessages, sameChat, type Msg } from './chat.ts';

const H = 'house-a';
const M = 'membership-1';
const msg = (id: string, created_at: string, membership_id: string | null = null): Msg => ({
  id, house_id: H, membership_id, author_id: 'u1', author_name: 'Ana', body: id, payment_id: null,
  payment_amount_centavos: null, payment_paid_at: null, created_at,
});

test('mergeMessages shows a message once when it arrives from both the send and the live feed', () => {
  const sent = msg('a', '2026-12-07T10:00:00Z');
  const out = mergeMessages([sent], [{ ...sent }]);
  assert.equal(out.length, 1);
});

test('mergeMessages orders oldest first whatever order the lists come in', () => {
  const out = mergeMessages(
    [msg('c', '2026-12-07T10:02:00Z'), msg('a', '2026-12-07T10:00:00Z')],
    [msg('b', '2026-12-07T10:01:00Z')],
  );
  assert.deepEqual(out.map(m => m.id), ['a', 'b', 'c']);
});

test('canSendBody refuses blank and over-long text', () => {
  assert.equal(canSendBody(''), false);
  assert.equal(canSendBody('   '), false);
  assert.equal(canSendBody('x'.repeat(1001)), false);
});

test('canSendBody accepts 1 to 1,000 characters after trimming', () => {
  assert.equal(canSendBody(' hi '), true);
  assert.equal(canSendBody('x'.repeat(1000)), true);
});

test('sameChat keeps house-chat and private messages apart', () => {
  const houseRef = { houseId: H, membershipId: null };
  assert.equal(sameChat(msg('a', '2026-12-07T10:00:00Z'), houseRef), true);
  assert.equal(sameChat(msg('b', '2026-12-07T10:00:00Z', M), houseRef), false);
  assert.equal(sameChat(msg('b', '2026-12-07T10:00:00Z', M), { houseId: H, membershipId: M }), true);
});

test('isReadOnlyError spots a send refused by the access rules', () => {
  assert.equal(isReadOnlyError('new row violates row-level security policy for table "messages"'), true);
  assert.equal(isReadOnlyError('Failed to fetch'), false);
});

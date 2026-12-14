// Unit tests for the "Ask BaHAI" helpers. Run with `npm test` in mobile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canAsk, errorMessage, historyFor, plainText, readTextStream, MAX_QUESTION, type Turn } from './assistant.ts';

const t = (_k: string, en: string) => en;

test('canAsk needs some text and no answer in progress', () => {
  assert.equal(canAsk('Magkano utang ko?', false), true);
  assert.equal(canAsk('   \n', false), false);
  assert.equal(canAsk('hi', true), false);
  assert.equal(canAsk('x'.repeat(MAX_QUESTION + 1), false), false);
});

test('historyFor sends only finished turns, newest 10, without photos', () => {
  const turns: Turn[] = Array.from({ length: 12 }, (_, i) => ({
    id: String(i), role: i % 2 ? 'assistant' : 'user', text: `t${i}`, state: 'done' as const,
    image: i === 0 ? 'file://photo.jpg' : undefined,
  }));
  turns.push({ id: 'e', role: 'assistant', text: 'Could not answer', state: 'error' });
  turns.push({ id: 's', role: 'assistant', text: 'half', state: 'streaming' });
  const h = historyFor(turns);
  assert.equal(h.length, 10);
  assert.deepEqual(Object.keys(h[0]).sort(), ['role', 'text']);
  assert.equal(h.at(-1)!.text, 't11');
});

test('errorMessage: an off-topic question gets the fixed boarding-house-only message', () => {
  assert.match(errorMessage('out_of_scope', t), /only answer questions about your boarding house/);
});

test('errorMessage explains the daily limit, sign-in and photo size in plain words', () => {
  assert.match(errorMessage('daily_limit', t), /today/i);
  assert.match(errorMessage('unauthorized', t), /log in/i);
  assert.match(errorMessage('image_too_large', t), /photo/i);
  assert.match(errorMessage('boarders_only', t), /boarders/i);
  assert.match(errorMessage('anything_else', t), /try again/i);
});

test('readTextStream joins chunks, including a peso sign split across two chunks', async () => {
  const bytes = new TextEncoder().encode('Utang mo: ₱3,800.00');
  const cut = bytes.indexOf(0xe2) + 1; // inside the 3-byte "₱"
  const stream = new ReadableStream<Uint8Array>({
    start(c) { c.enqueue(bytes.slice(0, cut)); c.enqueue(bytes.slice(cut)); c.close(); },
  });
  const seen: string[] = [];
  const all = await readTextStream(stream, s => seen.push(s));
  assert.equal(all, 'Utang mo: ₱3,800.00');
  assert.equal(seen.at(-1), all);
  assert.ok(seen.every(s => !s.includes('�')), 'never shows a broken character');
});

test('errorMessage blames the connection only when the app could not reach the server', () => {
  assert.match(errorMessage('network', t), /connection/i);
  assert.doesNotMatch(errorMessage('server_error', t), /connection/i);
  assert.doesNotMatch(errorMessage('empty', t), /connection/i);
});

test('plainText drops Markdown marks but keeps the words and amounts', () => {
  assert.equal(plainText('You owe **₱0.00**. Advance: __₱483.00__.'), 'You owe ₱0.00. Advance: ₱483.00.');
  assert.equal(plainText('## Rules\n* No pets\n- Quiet after 10 PM'), 'Rules\n• No pets\n• Quiet after 10 PM');
  assert.equal(plainText('Half-streamed **₱4,2'), 'Half-streamed ₱4,2');
  assert.equal(plainText('2 * 3 = 6, rent is ₱1,000'), '2 * 3 = 6, rent is ₱1,000');
});

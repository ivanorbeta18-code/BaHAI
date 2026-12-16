// Unit tests for push alert text. Run with `npm test` in bahai-backend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { messageText, paymentText } from './messages.ts';

test('house chat alert names the sender and the house', () => {
  assert.equal(messageText('en', 'Ana', 'Casa Verde', 'Water is off', false).title, 'Ana · Casa Verde');
});

test('private chat alert is marked private in English and Tagalog', () => {
  assert.equal(messageText('en', 'Ana', 'Casa Verde', 'Hi', true).title, 'Ana (private)');
  assert.equal(messageText('tl', 'Ana', 'Casa Verde', 'Hi', true).title, 'Ana (pribado)');
});

test('long messages are cut to 80 characters plus an ellipsis', () => {
  const body = messageText('en', 'Ana', 'Casa Verde', 'x'.repeat(81), false).body;
  assert.equal(body, 'x'.repeat(80) + '…');
});

test('a message of exactly 80 characters is not cut', () => {
  assert.equal(messageText('en', 'Ana', 'Casa Verde', 'y'.repeat(80), false).body, 'y'.repeat(80));
});

test('recorded payment alert gives the amount and the house in English and Tagalog', () => {
  const en = paymentText('en', 100000, 'Casa Verde');
  assert.equal(en.title, 'Your payment was recorded');
  assert.equal(en.body, 'Your landlord recorded a payment of ₱1,000.00 at Casa Verde. Confirm it, or question it if it looks wrong.');
  const tl = paymentText('tl', 100000, 'Casa Verde');
  assert.equal(tl.title, 'Naitala ang bayad mo');
  assert.match(tl.body, /₱1,000\.00 sa Casa Verde/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanName, deleteRefusal, firstName, isDeletedAccountError, landlordStats, parseTab, tabLabel, TABS } from './tabs.ts';

test('every role gets Home, boarding houses and Account, in that order', () => {
  assert.deepEqual(TABS, ['home', 'houses', 'account']);
});

test('boarders read BH; landlords and the admin read Houses', () => {
  assert.equal(tabLabel('houses', 'boarder').en, 'BH');
  assert.equal(tabLabel('houses', 'landlord').en, 'Houses');
  assert.equal(tabLabel('houses', 'admin').en, 'Houses');
  assert.equal(tabLabel('home', 'admin').en, 'Home');
  assert.equal(tabLabel('account', 'boarder').en, 'Account');
});

test('the address can open a tab; anything else opens Home', () => {
  assert.equal(parseTab('account'), 'account');
  assert.equal(parseTab(['houses']), 'houses');
  assert.equal(parseTab('settings'), 'home');
  assert.equal(parseTab(undefined), 'home');
});

test('names are trimmed and must be 2 to 60 characters', () => {
  assert.equal(cleanName('  Maria   dela  Cruz '), 'Maria dela Cruz');
  assert.equal(cleanName(' a '), null);
  assert.equal(cleanName('x'.repeat(61)), null);
  assert.equal(firstName('Maria dela Cruz'), 'Maria');
  assert.equal(firstName(null), '');
});

test('database refusals are told apart', () => {
  assert.equal(deleteRefusal('P0001: last_admin'), 'last_admin');
  assert.equal(deleteRefusal('landlord_has_boarders'), 'landlord_has_boarders');
  assert.equal(deleteRefusal('already_inactive'), 'already_inactive');
  assert.equal(deleteRefusal('Failed to fetch'), 'other');
});

test('a deleted account is recognised at sign-in', () => {
  assert.equal(isDeletedAccountError({ code: 'user_banned', message: 'User is banned' }), true);
  assert.equal(isDeletedAccountError({ message: 'Invalid login credentials' }), false);
  assert.equal(isDeletedAccountError(null), false);
});

test('landlord dashboard counts boarders, unpaid boarders and what is left to collect', () => {
  const st = landlordStats([{ id: 'h1' }, { id: 'h2' }],
    [{ id: 'm1', house_id: 'h1' }, { id: 'm2', house_id: 'h1' }, { id: 'm3', house_id: 'h2' }, { id: 'm9', house_id: 'other' }],
    { m1: 150000, m2: 0, m3: 25000, m9: 99900 });
  assert.deepEqual(st, { houses: 2, boarders: 3, unpaid: 2, toCollect: 175000 });
});

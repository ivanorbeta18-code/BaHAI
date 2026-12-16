// Unit tests for the house rules helpers (Feature 004). Run with `npm test` in mobile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_RULE, RULE_CATEGORIES, groupRules, homeRulesStatus, needsRead, readSummary, ruleError, saveError, type Rule } from './rules.ts';

const rule = (id: string, category: string, position: number): Rule =>
  ({ id, house_id: 'h', category: category as Rule['category'], body: id, position, updated_at: '2026-12-15T00:00:00Z' });

test('ruleError refuses blank and over-long rules and accepts the rest', () => {
  assert.equal(ruleError(''), 'empty');
  assert.equal(ruleError(' \n\t '), 'empty');
  assert.equal(ruleError('x'.repeat(MAX_RULE + 1)), 'too_long');
  assert.equal(ruleError(`  ${'x'.repeat(MAX_RULE)}  `), null, 'spaces around the text do not count');
  assert.equal(ruleError('Gate closes at 11 PM.'), null);
});

test('groupRules keeps the category order and the landlord\'s order inside each category', () => {
  const out = groupRules([rule('c', 'other', 1), rule('b', 'curfew', 5), rule('a', 'curfew', 2), rule('d', 'quiet', 0)]);
  assert.deepEqual(out.map(g => g.category), ['curfew', 'quiet', 'other']);
  assert.deepEqual(out[0].rules.map(r => r.id), ['a', 'b']);
});

test('groupRules leaves out empty categories and files unknown ones under other', () => {
  const out = groupRules([rule('x', 'fines', 0)]);
  assert.deepEqual(out.map(g => g.category), ['other']);
  assert.equal(groupRules([]).length, 0);
});

test('the category list matches the database check in migration 022', () => {
  assert.deepEqual([...RULE_CATEGORIES], ['curfew', 'visitors', 'quiet', 'utilities', 'cleaning', 'payments', 'safety', 'other']);
});

test('needsRead is true only when there are rules the boarder has not read since the last change', () => {
  const changed = '2026-12-15T10:00:00.123456+00:00';
  assert.equal(needsRead(changed, null, 3), true, 'never read');
  assert.equal(needsRead(changed, '2026-12-15T09:59:59+00:00', 3), true, 'read before the change');
  assert.equal(needsRead(changed, '2026-12-15T10:00:01+00:00', 3), false, 'read after the change');
  assert.equal(needsRead(changed, changed, 3), false, 'read at the same moment');
  assert.equal(needsRead(changed, null, 0), false, 'no rules left to read');
  assert.equal(needsRead(null, null, 0), false, 'no rules ever');
});

test('readSummary counts boarders who read the latest rules', () => {
  const s = readSummary([
    { membership_id: '1', boarder_name: 'Ana', read_at: '2026-12-15T10:00:00Z', up_to_date: true },
    { membership_id: '2', boarder_name: 'Ben', read_at: null, up_to_date: false },
    { membership_id: '3', boarder_name: 'Cara', read_at: '2026-12-01T10:00:00Z', up_to_date: false },
  ]);
  assert.deepEqual(s, { read: 1, total: 3, notYet: ['Ben', 'Cara'] });
});

test('saveError turns database errors into a message key', () => {
  assert.equal(saveError('too_many_rules'), 'tooMany');
  assert.equal(saveError('rule_too_long'), 'tooLong');
  assert.equal(saveError('rule_empty'), 'empty');
  assert.equal(saveError('not_allowed'), 'notAllowed');
  assert.equal(saveError('TypeError: Failed to fetch'), 'saveFail');
});

test('home shows the rule count, and who read them once the house has boarders', () => {
  assert.deepEqual(homeRulesStatus(0, 0, 2), { kind: 'none' });
  assert.deepEqual(homeRulesStatus(3, 0, 0), { kind: 'count', count: 3 });
  assert.deepEqual(homeRulesStatus(3, 0, 1), { kind: 'countRead', count: 3, read: 0, total: 1 });
  assert.deepEqual(homeRulesStatus(4, 1, 1), { kind: 'countRead', count: 4, read: 1, total: 1 });
});

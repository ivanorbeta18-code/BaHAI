import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRIVACY_VERSION, needsPrivacyConsent, privacySections } from './privacy.ts';

test('a boarder or landlord who agreed to an older notice is asked again', () => {
  assert.equal(needsPrivacyConsent({ role: 'boarder', privacy_version: '2026-12-08' }), true);
  assert.equal(needsPrivacyConsent({ role: 'landlord', privacy_version: null }), true);
  assert.equal(needsPrivacyConsent(null), true);
});

test('a user who agreed to the current notice is not asked', () => {
  assert.equal(needsPrivacyConsent({ role: 'boarder', privacy_version: PRIVACY_VERSION }), false);
});

test('the admin is never asked', () => {
  assert.equal(needsPrivacyConsent({ role: 'admin', privacy_version: null }), false);
  assert.equal(needsPrivacyConsent({ role: 'admin', privacy_version: '2026-12-08' }), false);
});

test('the Ask BaHAI section names the current AI provider in both languages, not the old ones', () => {
  for (const lang of ['en', 'tl']) {
    const text = privacySections(lang).map(s => s.p).join(' ');
    assert.match(text, /Google \(Gemini\)/);
    assert.doesNotMatch(text, /Anthropic|OpenAI|AI Gateway/);
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const settings = read('src/pages/dashboard/Settings.jsx');
const preferences = read('src/pages/dashboard/AccountPreferences.jsx');
const security = read('src/components/dashboard/ConnectedAccountSecurity.jsx');
const css = read('src/styles/workspace-premium.css');
const copy = read('src/lib/settingsCopy.js');

test('Settings is one coherent page with direct access to every account group', () => {
  assert.match(settings, /className="v-page settings-page"/);
  assert.match(settings, /aria-label=\{t\('Settings sections'\)\}/);
  assert.match(settings, /href="#settings-preferences"/);
  assert.match(settings, /href="#settings-appearance"/);
  assert.match(settings, /href="#settings-security"/);
  assert.match(settings, /<AccountPreferences embedded \/>/);
  assert.match(settings, /<ConnectedAccountSecurity embedded \/>/);
  assert.doesNotMatch(settings, /WorkspaceDetails/, 'security and preferences are never buried in a collapsed disclosure');
});

test('The preferences component preserves its standalone personalization route', () => {
  assert.match(preferences, /AccountPreferences\(\{ embedded = false \}\)/);
  assert.match(preferences, /embedded \? 'settings-group settings-preferences' : 'v-page v-trust'/);
  assert.match(preferences, /embedded \? 'h2' : 'h1'/);
  assert.match(preferences, /embedded \? 'h3' : 'h2'/);
  assert.match(preferences, /role === 'organization'/);
  assert.match(preferences, /to="\/dashboard\/privacy"/);
});

test('Security remains visible, operable and focused on real session behavior', () => {
  assert.match(security, /id: 'settings-security'/);
  assert.match(security, /listAccountDevices\(accountId, cursor\)/);
  assert.match(security, /query.refetch\(\)/);
  assert.match(security, /logout\(\{ allDevices: true \}\)/);
  assert.match(security, /revokeButton.current\?\.focus\(\)/);
  assert.match(security, /confirmButton.current\?\.focus\(\)/);
  assert.match(security, /role="group" aria-label=\{t\('Sign out on all devices'\)\}/);
});

test('Settings controls use semantic surfaces and remain full-size at every width', () => {
  for (const selector of ['.settings-index a', '.settings-group .v-button', '.settings-accent-option']) {
    assert.ok(css.includes(selector), `${selector} has an explicit settings rule`);
  }
  assert.ok((css.match(/min-height: 44px/g) || []).length >= 3, 'navigation, actions and accent options keep 44px targets');
  assert.match(css, /background: var\(--v-canvas\)/);
  assert.match(css, /color: var\(--v-muted\)/);
  assert.match(css, /border-bottom: 1px solid var\(--v-border\)/);
  assert.match(css, /@media \(max-width: 767px\)/);
  assert.match(css, /@media \(forced-colors: active\)/);
  assert.doesNotMatch(settings, /bg-blue-|text-blue-|bg-white/, 'the redesigned composition uses product tokens rather than literal palette utilities');
});

test('The new settings labels have English fallback plus Hindi and Bengali copy', () => {
  for (const key of ['Settings', 'Organization settings', 'Organization preferences', 'Settings sections', 'Preferences', 'Guide preferences', 'Appearance', 'Account security']) {
    assert.ok(copy.includes(`'${key}':`), `${key} has localized copy`);
  }
  assert.match(copy, /Manage Guide preferences, appearance and account security\./);
  assert.match(copy, /Manage organization preferences and account security\./);
});

test('The authenticated browser gate expects the new page heading', () => {
  const review = read('scripts/design-quality-review.mjs');
  assert.match(review, /\['settings', '\/dashboard\/settings', 'Settings'\]/);
  assert.match(review, /\['personalization', '\/dashboard\/personalization', 'Make Guide work for you'\]/);
});

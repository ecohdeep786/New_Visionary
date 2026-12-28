import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const settings = read('src/pages/dashboard/Settings.jsx');
const workspaceSettings = read('src/components/dashboard/WorkspaceSettingsPage.jsx');
const preferences = read('src/pages/dashboard/AccountPreferences.jsx');
const security = read('src/components/dashboard/ConnectedAccountSecurity.jsx');
const css = read('src/styles/student-experience.css');
const copy = read('src/lib/settingsCopy.js');

test('Settings is merged into Personalization and the old route redirects', () => {
  assert.match(settings, /<Navigate to="\/dashboard\/personalization" replace \/>/);
  assert.match(workspaceSettings, /personalization \? 'Personalization' : 'Settings'/);
  assert.match(workspaceSettings, /aria-labelledby="settings-language-title"/);
  assert.match(workspaceSettings, /aria-labelledby="settings-appearance-title"/);
  assert.match(workspaceSettings, /aria-labelledby="settings-accessibility-title"/);
  assert.match(workspaceSettings, /<ConnectedAccountSecurity embedded \/>/);
  assert.match(workspaceSettings, /<SavedSectionNavigation/);
  // Founder trim: legacy accent colours, display density and the pending digest are gone.
  assert.doesNotMatch(workspaceSettings, /settings-accent|Accent color|googleColors|Display density|Digest schedule|Digest delivery is pending|WorkspaceOptions/);
  assert.match(workspaceSettings, /Reduce motion/);
});

test('Personalization is independent of identity and settings sync, and retains approved history transfer', () => {
  assert.match(preferences, /return <WorkspaceSettingsPage personalization \/>/);
  assert.doesNotMatch(preferences, /GuidePreferences|preference\?\.settings|Organization settings/);
  assert.match(preferences, /mentor_history_transfer/);
  assert.match(preferences, /<ConnectedMentorHistory/);
  assert.match(workspaceSettings, /htmlFor="settings-interface-language"/);
  assert.match(workspaceSettings, /updateDisplaySettings/);
  assert.match(workspaceSettings, /Applied until you reload/);
  const navigation = read('src/components/dashboard/SavedSectionNavigation.jsx');
  assert.match(navigation, /Boolean\(preference\?\.settings\)/);
  assert.match(navigation, /item.anchor === visible/);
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
  for (const selector of ['.settings-index a', '.settings-group', '.settings-group select.v-field']) {
    assert.ok(css.includes(selector), `${selector} has an explicit settings rule`);
  }
  assert.ok((css.match(/min-height: 44px/g) || []).length >= 3, 'navigation, actions and controls keep 44px targets');
  assert.match(css, /@media \(max-width: 767px\)/);
  assert.match(css, /@media \(forced-colors: active\)/);
  assert.doesNotMatch(settings, /bg-blue-|text-blue-|bg-white/, 'the redesigned composition uses product tokens rather than literal palette utilities');
});

test('The new settings labels have English fallback plus Hindi and Bengali copy', () => {
  for (const key of ['Settings', 'Organization settings', 'Organization preferences', 'Settings sections', 'Preferences', 'Ask preferences', 'Appearance', 'Account security']) {
    assert.ok(copy.includes(`'${key}':`), `${key} has localized copy`);
  }
  assert.match(copy, /Manage Ask preferences, appearance and account security\./);
  assert.match(copy, /Manage organization preferences and account security\./);
});

test('The authenticated browser gate expects settings to land on Personalization', () => {
  const review = read('scripts/design-quality-review.mjs');
  assert.match(review, /\['settings', '\/dashboard\/settings', 'Personalization'\]/);
  assert.match(review, /\['personalization', '\/dashboard\/personalization', 'Personalization'\]/);
});

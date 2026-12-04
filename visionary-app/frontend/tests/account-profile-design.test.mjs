import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const profile = readFileSync(join(root, 'src/components/dashboard/ConnectedProfile.jsx'), 'utf8');
const css = readFileSync(join(root, 'src/styles/workspace-premium.css'), 'utf8');

test('Profile uses the connected account grammar without hiding saved details', () => {
  assert.match(profile, /settings-page account-profile-page/);
  assert.match(profile, /settings-group/);
  assert.match(profile, /profile-plan-link/);
  assert.doesNotMatch(profile, /WorkspaceDetails|workspacePresentationCopy/);
  assert.match(profile, /settings-account-email/);
});

test('Profile keeps server writes, conflicts and recovery intact', () => {
  assert.match(profile, /updateUser\(\{ full_name: value.trim\(\) \}/);
  assert.match(profile, /expectedUserId: account.id, expectedProfileName: draft.base/);
  assert.match(profile, /error.status === 409/);
  assert.match(profile, /checkUserAuth\(\{ quiet: true, passive: true \}\)/);
  assert.match(profile, /setDraft\(null\)/);
  assert.match(profile, /Discard edits/);
});

test('Interface language remains an honest disabled preference', () => {
  assert.match(profile, /<select id="connected-interface-language" className="v-field settings-field"/);
  assert.match(profile, /disabled onChange=\{changeLanguage\}/);
  assert.match(profile, /interface not available yet/);
  assert.match(profile, /switching here is coming soon/);
});

test('Profile forms are token-based, responsive and full-size', () => {
  assert.match(profile, /className="v-field settings-field"/);
  assert.doesNotMatch(profile, /bg-blue-|rounded-xl border/);
  assert.match(css, /\.account-profile-page \.settings-field/);
  assert.match(css, /width: min\(100%, 480px\)/);
  assert.match(css, /min-height: 44px/);
  assert.match(css, /\.account-profile-page \.settings-form-actions/);
});

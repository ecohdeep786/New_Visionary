import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { accountContact } from '../src/lib/accountContact.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const profile = readFileSync(join(root, 'src/components/dashboard/ConnectedProfile.jsx'), 'utf8');
const photo = readFileSync(join(root, 'src/components/dashboard/ProfilePhotoEditor.jsx'), 'utf8');
const css = readFileSync(join(root, 'src/styles/workspace-premium.css'), 'utf8');

test('Profile uses the connected account grammar without hiding saved details', () => {
  assert.match(profile, /settings-page account-profile-page/);
  assert.match(profile, /settings-group/);
  assert.doesNotMatch(profile, /profile-plan-link|ConnectedPlanBadge/);
  assert.match(photo, /aria-label=\{photoAction \+ ' · ' \+ t\('Profile photo'\)/);
  assert.match(photo, /profileInitials\(account.full_name\) \+ ' ' \+ t\('Add photo'\)/);
  assert.match(photo, /<ProfileAvatar [^>]*\/>\{' '\}/);
  assert.doesNotMatch(profile, /WorkspaceDetails|workspacePresentationCopy/);
  assert.match(photo, /settings-account-email/);
});

test('Account details retain real addresses and phone numbers without presenting generated IDs', () => {
  const id = '378cefd2-24bb-4d45-8aab-c0aa71856cc7';
  assert.equal(accountContact(id + '@example.test'), '');
  assert.equal(accountContact(id + '@example.invalid', '+44111111111'), '+44111111111');
  assert.equal(accountContact(id + '@example.org'), id + '@example.org');
  assert.equal(accountContact('person@example.test'), 'person@example.test');
  assert.equal(accountContact(null, '+44111111111'), '+44111111111');
});

test('Profile keeps server writes, conflicts and recovery intact', () => {
  assert.match(profile, /useClassroomDraft\(savedDraft/);
  assert.match(profile, /display_name_edit: \{ version: 1, commandId, expectedRevision, payload \}/);
  assert.match(profile, /expectedUserId: account.id/);
  assert.match(profile, /draft.value.baseRevision !== nameRevision/);
  assert.match(profile, /checkUserAuth\(\{ quiet: true, passive: true \}\)/);
  assert.match(profile, /draft.setValue\(null\)/);
  assert.match(profile, /Discard edits/);
});

test('Interface language links to its one editable control, and profile edits use one save action', () => {
  assert.match(profile, /to="\/dashboard\/personalization\?section=language#settings-language"/);
  assert.doesNotMatch(profile, /connected-interface-language|Refresh profile|Save name/);
  assert.match(profile, /settingsCopy\('Save changes'\)/);
  assert.match(profile, /disabled=\{!canApply\}/);
  assert.match(profile, /<ClassroomDraftStatus.*autoSaveOnly/);
});

test('Profile forms are token-based, responsive and full-size', () => {
  assert.match(profile, /className="v-field settings-field"/);
  assert.doesNotMatch(profile, /bg-blue-|rounded-xl border/);
  assert.match(css, /\.account-profile-page \.settings-field/);
  assert.match(css, /width: min\(100%, 480px\)/);
  assert.match(css, /min-height: 44px/);
  assert.match(css, /\.account-profile-page \.settings-form-actions/);
});

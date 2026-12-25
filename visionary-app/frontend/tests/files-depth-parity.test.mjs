import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { workspaceFilesCopy } from '../src/lib/workspaceFilesCopy.js';
import { createWorkspaceFilesClient } from '../src/services/workspaceFilesClient.js';
import { linkExpiryPresets, linkExpiryRequest, linkExpiryDraft, linkExpiryInstant, linkState, linkStateLabel, linkExpirySummary } from '../src/lib/fileLinkExpiry.js';
import { activitySummary, activityActor } from '../src/lib/fileActivity.js';
import { grantInstant, suggestedGrantTime } from '../src/lib/fileGrantExpiry.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const create = request => createWorkspaceFilesClient({ workspaceId: 'class', getAccountId: () => 'learner', request });
const t = workspaceFilesCopy('en');

test('link expiry presets, custom instants and expired/revoked labels behave deterministically', () => {
  assert.deepEqual(linkExpiryPresets.map(row => row[0]), ['never', '24', '168', '720', 'custom']);
  assert.equal(linkExpiryRequest('never', ''), null);
  assert.equal(linkExpiryRequest('24', ''), 24);
  assert.equal(linkExpiryRequest('720', ''), 720);
  const custom = suggestedGrantTime();
  assert.equal(linkExpiryRequest('custom', custom), grantInstant(custom));
  assert.equal(linkExpiryRequest('custom', '2020-01-01T00:00'), undefined);
  assert.equal(linkExpiryInstant(null), null);
  assert.equal(linkExpiryInstant('2020-01-01T00:00'), undefined);

  const instant = new Date(Date.now() + 3600000).toISOString();
  const active = { id: crypto.randomUUID(), capability: 'viewer', expiresAt: instant, active: true, expired: false, revoked: false };
  assert.equal(linkState(active), 'active');
  assert.equal(linkStateLabel(active, t), 'Active');
  assert.match(linkExpirySummary(active, 'en', t), /^Expires /);
  assert.equal(linkExpiryDraft(active), linkExpiryDraft(active).slice(0, 16));
  const expired = { ...active, active: false, expired: true };
  assert.equal(linkState(expired), 'expired');
  assert.equal(linkStateLabel(expired, t), 'Expired');
  const revoked = { ...active, active: false, revoked: true, state: 'revoked', revokedAt: instant };
  assert.equal(linkState(revoked), 'revoked');
  assert.equal(linkStateLabel(revoked, t), 'Revoked');
  assert.match(linkExpirySummary(revoked, 'en', t), /^Revoked /);
  assert.equal(linkExpiryDraft({ ...active, expiresAt: null }), null);
  assert.match(linkExpiryDraft(active), /^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
  for (const key of ['Active', 'Revoked', 'Expired', 'Custom date and time', '7 days', '30 days', 'Never expires']) {
    assert.equal(t(key), key);
    for (const locale of ['hi', 'bn']) assert.notEqual(workspaceFilesCopy(locale)(key), key, `${key} has ${locale} copy`);
  }
});

test('Drive activity phrases and actor labels carry trilingual copy', () => {
  const kinds = ['files.upload.complete', 'files.folder.create', 'files.item.rename', 'files.item.description', 'files.item.move',
    'files.item.duplicate', 'files.item.shortcut', 'files.item.color', 'files.item.trash', 'files.item.restore', 'files.item.share',
    'files.item.share.revoke', 'files.item.share.change', 'files.item.link.create', 'files.item.link.update', 'files.item.link.revoke',
    'files.item.open', 'files.item.version.restore', 'files.item.comment', 'unknown.kind'];
  for (const kind of kinds) {
    assert.ok(activitySummary(kind, 'physics.pdf', t).includes('physics.pdf'), `${kind} includes the item name`);
    for (const locale of ['hi', 'bn']) {
      const copy = workspaceFilesCopy(locale);
      const phrase = activitySummary(kind, 'physics.pdf', copy);
      assert.ok(phrase.includes('physics.pdf') && phrase !== activitySummary(kind, 'physics.pdf', t), `${kind} is translated for ${locale}`);
    }
  }
  assert.equal(activityActor('me', 'me', t), 'You');
  assert.equal(activityActor('other', 'me', t), 'Collaborator');
});

test('client link creation supports hours and absolute date/time, update and bin/activity endpoints', async () => {
  const id = crypto.randomUUID(), linkId = crypto.randomUUID(), itemId = crypto.randomUUID();
  const calls = [];
  const expiresAt = new Date(Date.now() + 7200000).toISOString();
  const client = create(async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('/files')) return { items: [], usage: {} };
    if (url.endsWith('/trash/empty')) return { deleted: 2 };
    if (url.includes('/activity')) return { items: [{ id: 'wfiles-v1:learner:abc', kind: 'files.item.open', actorUid: 'learner', at: expiresAt,
      item: { id: itemId, kind: 'file', name: 'lab.txt', mimeType: 'text/plain', sizeBytes: 4, trashedAt: null, previewKind: 'text', starred: false } }], nextCursor: null };
    if (url.includes('/links') && options.method === 'POST' && url.endsWith('/links')) return { itemId: id, link: { id: linkId, capability: 'commenter', expiresAt, active: true }, url: '/dashboard/files?link=abc' };
    if (url.includes('/links/' + linkId)) return { itemId: id, link: { id: linkId, capability: 'editor', expiresAt: null, active: true } };
    return {};
  });
  const hours = await client.createLink(id, 'viewer', 24);
  assert.equal(hours.url, '/dashboard/files?link=abc');
  assert.equal(calls[0].options.body.expiresInHours, 24);
  assert.equal(calls[0].options.body.expiresAt, undefined);
  await client.createLink(id, 'commenter', expiresAt);
  assert.equal(calls[1].options.body.expiresAt, expiresAt);
  assert.equal(calls[1].options.body.expiresInHours, undefined);
  await client.createLink(id, 'viewer', null);
  assert.equal(calls[2].options.body.expiresInHours, null);
  assert.equal(calls[2].options.body.expiresAt, undefined);
  await client.updateLink(id, linkId, { capability: 'editor', expiresAt: null, expectedCapability: 'commenter', expectedExpiresAt: expiresAt });
  assert.equal(calls[3].url, `/workspaces/class/files/items/${id}/links/${linkId}`);
  assert.equal(calls[3].options.body.capability, 'editor');
  assert.equal(calls[3].options.body.expectedCapability, 'commenter');
  assert.equal(calls[3].options.body.expectedExpiresAt, expiresAt);
  await assert.rejects(create(async () => ({ itemId: id, link: { id: crypto.randomUUID() } })).updateLink(id, linkId, {
    capability: 'editor', expiresAt: null, expectedCapability: 'commenter', expectedExpiresAt: expiresAt,
  }), /Invalid link response/);
  assert.deepEqual(await client.emptyBin(), { deleted: 2 });
  assert.equal(calls.at(-1).url, '/workspaces/class/files/trash/empty');
  const activity = await client.activity(null);
  assert.equal(activity.items[0].item.id, itemId);
  assert.equal(calls.at(-1).url, '/workspaces/class/files/activity');
  await client.activity('cursor-1');
  assert.equal(calls.at(-1).url, '/workspaces/class/files/activity?after=cursor-1');
  await assert.rejects(create(async () => ({ items: [{ id: 'x', kind: 'files.item.open', at: 'bad', item: {} }] })).activity(), /Invalid activity response/);
});

test('Files depth UI wires Activity, bin retention, link editing, storage list, copy and drop flows', () => {
  const page = read('src/pages/dashboard/WorkspaceFiles.jsx');
  const css = read('src/styles/files-google-material3.css');
  const activity = read('src/lib/fileActivity.js');
  // Drive Activity rail view with backed endpoint, empty state and load more.
  assert.match(page, /\['activity', 'Activity', Activity\]/);
  assert.match(page, /const activityQuery = useInfiniteQuery\(\{/);
  assert.match(page, /client\.activity\(pageParam, signal\)/);
  assert.match(page, /openActivityItem\(event\)/);
  assert.match(page, /activitySummary\(event\.kind, event\.item\.name, t\)/);
  assert.match(page, /files-activity-view/);
  assert.match(page, /t\('No activity yet'\)/);
  // Bin retention display and bulk empty route with older-server fallback.
  assert.match(page, /item\.trashPurgeAt/);
  assert.match(page, /t\(item\.trashDaysRemaining <= 1 \? '1 day left' : '\{days\} days left'/);
  assert.match(page, /t\(trashRetention \? 'Items in bin are deleted forever after 30 days\. You can restore them any time before then\.' : 'Items in the bin stay here until you delete them forever\.'\)/);
  assert.match(page, /t\('Auto-delete'\)/);
  assert.match(page, /await client\.emptyBin\(\)/);
  assert.match(page, /\[404, 405\]\.includes\(error\?\.status\)/);
  // Link sharing controls: capability, custom date/time, edit/update, expired/revoked states, copy.
  assert.match(page, /linkExpiryPresets\.map/);
  assert.match(page, /Custom date and time/);
  assert.match(page, /FileLinkExpiryField/);
  assert.match(page, /beginEditLink\(link\)/);
  assert.match(page, /saveLink\(link\)/);
  assert.match(page, /client\.updateLink\(dialog\.item\.id, link\.id/);
  assert.match(page, /linkStateLabel\(link, t\)/);
  assert.match(page, /linkExpirySummary\(link, locale, t\)/);
  assert.match(page, /linkUrls\[link\.id\]/);
  assert.match(page, /t\(editing \? 'Cancel edit' : 'Edit link'\)/);
  assert.match(page, /t\('Link updated'\)/);
  assert.match(page, /Signed-in Visionary accounts with the link can open/);
  // Details/activity/preview depth.
  assert.match(page, /t\('Open in \{app\}', \{ app: t\(nativeLabels\[item\.kind\] \|\| 'Open'\) \}\)/);
  assert.match(page, /files-card-cover-text/);
  assert.match(page, /t\('Opened by you'\)/);
  assert.match(page, /t\('Shared with \{email\}', \{ email: share\.recipientEmail \}\)/);
  // Storage largest-files list.
  assert.match(page, /files-storage-files/);
  assert.match(page, /t\('Largest files'\)/);
  assert.match(page, /storageItems\.map\(item =>/);
  // Multi-select copy and dropping local files onto a folder row.
  assert.match(page, /submitBulkCopy\(parentId, audience\)/);
  assert.match(page, /type: 'copy', item: selectedItems\[0\], selection: selectedItems/);
  assert.match(page, /const acceptsUpload = event =>/);
  assert.match(page, /enqueueFiles\(droppedFiles\(event\.dataTransfer\), item\.id\)/);
  assert.match(activity, /export function activitySummary/);
  assert.match(css, /\.v-files-page \.files-activity-view/);
  assert.match(css, /\.v-files-page \.files-storage-row/);
  assert.match(css, /files-link-editor/);
});

test('new depth copy keys are complete in the repository artifact', () => {
  const artifact = join(root, '../artifacts/research/google-workspace-80/files-copy-keys.txt');
  if (!existsSync(artifact)) return;
  const keys = readFileSync(artifact, 'utf8').split(/\r?\n/).filter(Boolean);
  assert.ok(keys.length >= 45);
  for (const key of keys) {
    assert.equal(t(key), key, `English copy keeps ${key}`);
    for (const locale of ['hi', 'bn']) {
      const translated = workspaceFilesCopy(locale)(key);
      assert.ok(translated.trim() && translated !== key, `${key} has ${locale} copy`);
    }
  }
});

test('Files backend service and contract expose search, link update, retention and activity endpoints', () => {
  const base = join(root, '../backend/upstream/backend/src/workspace-files/');
  const contract = readFileSync(join(base, 'workspace-files.contract.ts'), 'utf8');
  const service = readFileSync(join(base, 'workspace-files.service.ts'), 'utf8');
  const controller = readFileSync(join(base, 'workspace-files.controller.ts'), 'utf8');
  assert.match(contract, /export function parseSearchRequest/);
  assert.match(service, /async search\(actor: Actor, input: unknown\)/);
  assert.match(service, /async updateLink\(actor: Actor, itemId: string, linkIdValue: unknown, input: unknown\)/);
  assert.match(service, /async emptyBin\(actor: Actor, input: unknown\)/);
  assert.match(service, /async activity\(actor: Actor, rawQuery/);
  assert.match(service, /private async purgeExpiredTrash/);
  assert.match(service, /interval '30 days'/);
  assert.match(service, /trashPurgeAt:/);
  assert.match(service, /trashDaysRemaining:/);
  assert.match(controller, /@Post\('search'\)/);
  assert.match(controller, /@Post\('items\/:itemId\/links\/:linkId'\)/);
  assert.match(controller, /@Post\('trash\/empty'\)/);
  assert.match(controller, /@Get\('activity'\)/);
});

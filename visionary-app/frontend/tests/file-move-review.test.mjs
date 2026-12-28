import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createWorkspaceFilesClient } from '../src/services/workspaceFilesClient.js';
import { workspaceFilesCopy } from '../src/lib/workspaceFilesCopy.js';
import { checkedMoveReview, forbiddenDestinations, folderChoices, folderPath, moveChange,
  moveConsent, rememberDestination, reviewIdentity } from '../src/lib/fileMoveReview.js';

const itemId = crypto.randomUUID(), parentId = crypto.randomUUID();
const base = {
  itemId, parentId, expectedUpdatedAt: '2026-12-22T03:15:00.000Z',
  sourceAudience: 'a'.repeat(64), audience: null, itemCount: 1,
  classworkCount: 0, shortcutCount: 0, suspendedCount: 0, people: [],
  links: { before: 0, after: 0, retained: 0, gained: 0, lost: 0 },
};
const person = { recipientEmail: 'student@example.test', direct: true, viaLink: false, before: 'viewer', after: 'viewer', itemCount: 1, includesRoot: true };

test('an incomplete, malformed or differently scoped review never authorizes a move', () => {
  assert.equal(checkedMoveReview(base, itemId, parentId), base);
  for (const change of [
    { itemId: parentId }, { parentId: null }, { expectedUpdatedAt: null }, { audience: '' },
    { sourceAudience: null }, { people: null }, { links: undefined }, { suspendedCount: -1 }, { itemCount: 0 },
    { shortcutCount: null }, { shortcutCount: 2 }, { links: { ...base.links, lost: 1 } }, { people: [{ ...person, after: 'owner' }] },
    { people: [{ ...person, itemCount: 2 }] }, { people: [{ ...person, before: null, after: null }] },
  ]) assert.throws(() => checkedMoveReview({ ...base, ...change }, itemId, parentId), /Incomplete/);
  for (const field of ['expectedUpdatedAt', 'sourceAudience', 'audience', 'parentId', 'itemId']) {
    assert.notEqual(reviewIdentity(base), reviewIdentity({ ...base, [field]: 'different' }));
  }
});

test('moving does not ask for permission if access is unchanged and explicitly marks losses, grants and role changes', () => {
  assert.equal(moveConsent(base), null);
  for (const [before, after, action, consent] of [
    ['viewer', 'viewer', 'keep', null], ['editor', 'viewer', 'change', 'changes'],
    ['commenter', null, 'loss', 'changes'], [null, 'viewer', 'gain', 'grant'],
  ]) {
    const row = { ...person, before, after };
    assert.equal(moveChange(row), action);
    assert.equal(moveConsent({ ...base, people: [row] }), consent);
  }
  assert.equal(moveConsent({ ...base, links: { ...base.links, gained: 1, after: 1 } }), 'grant');
  assert.equal(moveConsent({ ...base, links: { ...base.links, lost: 1, before: 1 } }), 'changes');
  assert.equal(moveConsent({ ...base, suspendedCount: 2 }), 'changes');
  assert.equal(moveConsent({ ...base, people: [{ ...person, before: null }, { ...person, after: null }] }), 'changes');
});

test('root has no folder parameter and a repeated move sends only the reviewed tokens, destination, timestamp and command ID', async () => {
  const calls = [], commandId = crypto.randomUUID();
  const client = createWorkspaceFilesClient({ getAccountId: () => 'teacher', workspaceId: 'school',
    request: async (path, { body }) => {
      calls.push({ path, body });
      if (body) return { item: { id: itemId, name: 'Worksheet', kind: 'file', parentId } };
      return { ...base, parentId: path.includes('?') ? parentId : null };
    } });
  await client.reviewMove(itemId, null);
  assert.equal(calls[0].path, '/workspaces/school/files/items/' + itemId + '/move-review');
  const data = await client.reviewMove(itemId, parentId);
  assert.equal(calls[1].path, calls[0].path + '?parentId=' + parentId);
  for (let i = 0; i < 2; ++i) await client.move(itemId, parentId, undefined, data.expectedUpdatedAt, data.audience, data.sourceAudience, commandId);
  assert.deepEqual(calls[2].body, { version: 1, commandId, parentId, expectedUpdatedAt: data.expectedUpdatedAt,
    audience: null, sourceAudience: data.sourceAudience });
  assert.deepEqual(calls[2], calls[3]);
  await assert.rejects(client.reviewMove(itemId, 'parent&spoof=true'));
  await assert.rejects(client.move(itemId, null, undefined, data.expectedUpdatedAt, null, data.sourceAudience, commandId), /Invalid move receipt/);
});

test('picker searches every depth, omits stale recents and blocks even reverse-ordered descendants', () => {
  const folders = Array.from({ length: 301 }, (_, n) => ({ id: 'f' + n, name: 'Lesson ' + n,
    parentId: n ? 'f' + (n - 1) : null, starred: n === 22 })).reverse();
  const byId = new Map(folders.map(f => [f.id, f]));
  const item = { kind: 'folder', id: 'f179' };
  const blocked = forbiddenDestinations(folders, item, 'move');
  assert.equal(blocked.size, 122);
  assert.equal(forbiddenDestinations(folders, item, 'shortcut').size, 0);
  const recent = rememberDestination(['gone', 'f47', 'f179'], 'f47');
  const choices = (tab, query) => folderChoices({ folders, byId, blocked, tab, query, recent });
  assert.deepEqual(choices('suggested', '').map(f => f.id), ['f47', 'f0', 'f22']);
  const result = choices('suggested', 'LESSON 300');
  assert.equal(result.length, 1);
  assert.ok(result[0].blocked);
  assert.match(result[0].path, /^Lesson 0 \/ Lesson 1 .*Lesson 300$/);
  assert.equal(choices('starred', '')[0].id, 'f22');
  assert.equal(choices('all', '').length, 301);
  assert.equal(rememberDestination(folders.map(x => x.id), 'new').length, 6);
  const cycle = { id: 'c', parentId: 'c', name: 'No loop' };
  assert.equal(folderPath(cycle, new Map([['c', cycle]])), 'No loop');
});

test('all destination review phrases have English, Hindi and Bengali copy', () => {
  const source = readFileSync(new URL('../src/components/dashboard/FileDestinationPicker.jsx', import.meta.url), 'utf8');
  const keys = [...source.matchAll(/\bt\('([^']+)'/g)].map(match => match[1]);
  keys.push('Gains access', 'Keeps access', 'Loses access', 'Changes role', 'Allow this access', 'Confirm access changes',
    'Including this folder · {count}', 'Items inside · {count}', 'Used in 1 assignment', 'Used in {count} assignments');
  for (const key of keys) for (const language of ['hi', 'bn']) {
    const result = workspaceFilesCopy(language)(key, { name: 'A', count: 2 });
    assert.notEqual(result, workspaceFilesCopy('en')(key, { name: 'A', count: 2 }), key);
    assert.doesNotMatch(result, /\{\w+\}/, key);
  }
});

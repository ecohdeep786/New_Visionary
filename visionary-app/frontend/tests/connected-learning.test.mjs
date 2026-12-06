import test from 'node:test';
import assert from 'node:assert/strict';
import { listSavedLearning } from '../src/services/connectedLearning.js';
import { readFileSync } from 'node:fs';

const id = '30ec069b-f5c7-41c1-820d-d487a666d838';
const cursor = '311a091b-28c3-4708-a76c-d487a666d830';
const item = { uid: 'learner', workspaceId: 'personal:student', sessionId: id, concept: { conceptId: 'motion' }, status: 'active', phase: 'check_passed', updatedAt: '2026-11-14T12:00:00Z' };
const page = { version: 1, uid: 'learner', items: [item], nextCursor: id };

test('saved learning sends the expected account and cursor and returns a display projection', async () => {
  const result = await listSavedLearning('learner', {
    after: cursor,
    workspaceId: 'personal:student',
    request: async (url, headers) => {
      assert.equal(url, '/sessions?limit=20&workspaceId=personal%3Astudent&after=' + cursor);
      assert.deepEqual(headers, { accountId: 'learner' });
      return page;
    },
  });
  assert.deepEqual(result, { nextCursor: id, items: [
    { id, concept: 'motion', status: 'active', phase: 'check_passed', updatedAt: item.updatedAt },
  ] });
});

test('saved learning rejects foreign records and non-advancing cursors', async () => {
  await assert.rejects(listSavedLearning('learner', { workspaceId: 'personal:student', request: async () => ({ ...page, items: [{ ...item, uid: 'another-account' }] }) }), /invalid learning history/);
  await assert.rejects(listSavedLearning('learner', { workspaceId: 'personal:student', request: async () => ({ ...page, items: [{ ...item, workspaceId: 'other:student' }] }) }), /invalid learning history/);
  await assert.rejects(listSavedLearning('learner', { workspaceId: 'personal:student', after: id, request: async () => page }), /invalid learning history/);
});

test('saved learning never makes an unscoped request', async () => {
  let called = false;
  const request = async () => { called = true; return page; };
  for (const workspaceId of [undefined, '', '../other', 'a'.repeat(129)]) {
    await assert.rejects(listSavedLearning('learner', { workspaceId, request }), /Invalid learning request/);
  }
  assert.equal(called, false);
});

test('the saved-learning view scopes its cache, request and pending close to the active workspace', () => {
  const view = readFileSync(new URL('../src/components/dashboard/ConnectedLearningHistory.jsx', import.meta.url), 'utf8');
  assert.match(view, /queryKey: \['account', accountId, 'saved-learning', workspaceId, after\]/);
  assert.match(view, /listSavedLearning\(accountId, \{ after, workspaceId \}\)/);
  assert.match(view, /enabled: Boolean\(accountId && workspaceId && status === 'ready'\)/);
  assert.match(view, /revision\.workspaceId !== workspaceId/);
  assert.match(view, /\}, \[accountId, workspaceId\]\)/);
  assert.match(view, /errorStatus === 401/);
  assert.match(view, /errorStatus === 403/);
  assert.match(view, /conflict = errorStatus === 409/);
  assert.match(view, /confirmFocus\.current\?\.focus\(\)/);
  assert.match(view, /closeTriggers\.current\.get\(returnFocus\.current\)/);
  assert.match(view, /target\?\.focus\(\{ preventScroll: true \}\)/);
});

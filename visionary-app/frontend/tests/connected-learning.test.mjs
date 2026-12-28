import test from 'node:test';
import assert from 'node:assert/strict';
import { listRecentLearning, listSavedLearning } from '../src/services/connectedLearning.js';
import { readFileSync } from 'node:fs';

const id = '30ec069b-f5c7-41c1-820d-d487a666d838';
const cursor = '311a091b-28c3-4708-a76c-d487a666d830';
const item = { uid: 'learner', workspaceId: 'personal:student', sessionId: id, concept: { conceptId: 'motion' }, status: 'active', phase: 'check_passed', updatedAt: '2026-11-14T12:00:00Z' };
const page = { version: 1, uid: 'learner', items: [item], nextCursor: id };

test('recent learning validates both the ordering of each page and its account at readback', async () => {
  const row = { sessionId: id, concept: 'motion', phase: 'explain', status: 'active', updatedAt: '2026-12-08T10:00:00.000Z' };
  const next = { ...row, sessionId: cursor, updatedAt: '2026-12-08T09:00:00.000Z' };
  const response = { version: 1, uid: 'learner', workspaceId: item.workspaceId, items: [row, next], nextCursor: null };
  let current = 'learner';
  const options = { workspaceId: item.workspaceId, currentAccount: () => current };
  const read = body => listRecentLearning('learner', { ...options, request: async () => body });
  assert.deepEqual((await read(response)).items.map(value => value.id), [id, cursor]);
  for (const changed of [{ items: [next, row] }, { items: [row, row] }, { workspaceId: 'another' }, { nextCursor: 'wrong' }]) {
    await assert.rejects(read({ ...response, ...changed }), /invalid learning history/);
  }
  await assert.rejects(listRecentLearning('learner', { ...options, after: row.updatedAt + '~' + id, request: async () => response }), /invalid learning history/);
  await assert.rejects(listRecentLearning('learner', { ...options, request: async () => { current = 'second'; return response; } }),
    error => error.status === 401);
});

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
  assert.match(view, /listRecentLearning\(accountId, \{ after, workspaceId, signal/);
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

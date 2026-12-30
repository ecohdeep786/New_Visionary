import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createWorkspaceAppsClient } from '../src/services/workspaceAppsClient.js';

const at = '2026-01-01T04:05:06.000Z';
const event = { app: 'calendar', id: randomUUID(), name: 'Class', kind: 'event', action: 'created', at, startsAt: at };
const task = { app: 'tasks', id: randomUUID(), name: 'Prepare', kind: 'task', action: 'completed', at, listId: randomUUID() };
const shortcut = { app: 'files', id: randomUUID(), name: 'Lesson', kind: 'shortcut', action: 'opened', at };
const makeClient = (request, getAccountId = () => 'owner') => createWorkspaceAppsClient({
  getAccountId, workspaceId: 'class/team', request,
});

test('activity sends scoped title queries and maps only the fields required to reopen work', async () => {
  const { signal } = new AbortController();
  const paths = [];
  const client = makeClient(async (path, options) => {
    paths.push(path);
    assert.equal(options.accountId, 'owner');
    assert.equal(options.signal, signal);
    assert.equal(options.method, undefined);
    assert.equal(options.body, undefined);
    options.beforeSend();
    if (paths.length === 1) return { items: [
      { ...event, url: 'https://example.test', creator: 'person' },
      { ...task, body: 'Message' },
      { ...shortcut, shortcutTargetId: randomUUID(), listId: randomUUID() },
    ], hasMore: true, cursor: 'unused' };
    return { items: [], hasMore: false };
  });
  assert.deepEqual(await client.activity({}, signal), { items: [event, task, shortcut], hasMore: true });
  assert.deepEqual(await client.activity({ q: 'Class & %_ 🎓', app: 'tasks', limit: 9, uid: 'outsider' }, signal),
    { items: [], hasMore: false });
  assert.deepEqual(paths, [
    '/workspaces/class%2Fteam/apps/activity',
    '/workspaces/class%2Fteam/apps/activity?q=Class+%26+%25_+%F0%9F%8E%93&app=tasks&limit=9',
  ]);
});

test('activity discards stale account responses, retries and aborted reads', async () => {
  const empty = { items: [], hasMore: false };
  const changed = { status: 409 };
  let account = 'owner';
  const lateResponse = makeClient(async (_path, options) => {
    options.beforeSend();
    account = 'friend';
    assert.throws(options.beforeSend, changed);
    return empty;
  }, () => account);
  await assert.rejects(lateResponse.activity(), changed);
  account = null;
  await assert.rejects(lateResponse.activity(), changed);
  let attempts = 0;
  const controller = new AbortController();
  const aborted = makeClient(async () => {
    attempts++;
    controller.abort();
    return empty;
  });
  await assert.rejects(aborted.activity({}, controller.signal), { name: 'AbortError' });
  await assert.rejects(aborted.activity({}, controller.signal), { name: 'AbortError' });
  assert.equal(attempts, 1);
});

test('activity rejects malformed responses, unsupported app routes and untrusted target IDs', async () => {
  const badItems = [
    null, { ...event, startsAt: null }, { ...event, startsAt: '2026-02-31T00:00:00.000Z' },
    { ...event, app: 'files' }, { ...task, listId: '../admin' }, { ...task, id: '' }, { ...event, at: 'soon' },
    { ...shortcut, action: 'fake' }, { ...task, kind: 'constructor' }, { ...task, name: ' ' },
  ];
  for (const reply of [
    null, { items: [] }, { items: {}, hasMore: false }, { items: Array(51).fill(task), hasMore: true },
    ...badItems.map(item => ({ items: [item], hasMore: false })),
  ]) await assert.rejects(makeClient(async () => reply).activity(), /Invalid app response/);
});

test('Home accepts a unified native and File feed only for a confirmed computer workspace', async () => {
  const separate = { storageLocation: 'computer', items: [shortcut], hasMore: false };
  const unified = { ...separate, workspaceApps: true, items: [task, shortcut] };
  const connected = reply => createWorkspaceAppsClient({
    getAccountId: () => 'owner', getComputerMode: () => true, workspaceId: 'class/team', request: async () => reply,
  });
  assert.deepEqual(await connected(unified).activity(), { items: [task, shortcut], hasMore: false });
  for (const reply of [separate, { ...unified, workspaceApps: false }, { ...unified, storageLocation: 'hosted' }]) {
    await assert.rejects(connected(reply).activity(), /Invalid app response/);
  }
  await assert.rejects(makeClient(async () => unified).activity(), /Invalid app response/);
  await assert.rejects(connected(unified).computerActivity(), /Invalid computer activity/);
  assert.deepEqual(await makeClient(async path => {
    assert.ok(path.endsWith('/files/activity?app=files'));
    return separate;
  }).computerActivity(), { items: [shortcut], hasMore: false });
});

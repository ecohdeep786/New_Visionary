import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { canReadAppWork, recentAppWork } from '../src/lib/recentAppWork.js';
import { workspaceFilesCopy } from '../src/lib/workspaceFilesCopy.js';

const day = '2026-12-15T11:00:00Z';
const item = (values = {}) => ({ id: randomUUID(), app: 'documents', kind: 'document', updatedAt: day, name: 'Energy', ...values });
const fetchWork = (appList, signal = new AbortController().signal) => recentAppWork({ appList }, signal);

test('use saved libraries only on an explicit storage-disabled overview', () => {
  const offline = { status: 404, code: 'files_unavailable' };
  const options = { online: true, view: 'home' };
  for (const view of ['my', 'recent', 'home']) assert.ok(canReadAppWork(offline, { ...options, view }));
  for (const details of [{ view: 'shared' }, { view: 'trash' }, { folderId: 'f' }, { selectedId: 'i' }, { online: false }, { linkToken: 'l' }])
    assert.ok(!canReadAppWork(offline, { ...options, ...details }));
  for (const err of [{ status: 404, code: 'file_unavailable' }, ...[401, 403, 409, 429, 500, 503].map(status => ({ ...offline, status })), null])
    assert.ok(!canReadAppWork(err, options));
});

test('limit concurrency, keep only valid references, label incoming shares and sort by recency', async () => {
  const incoming = item({ shared: true });
  const newer = item({ updatedAt: '2026-12-17T12:00:00Z' });
  let count = 0, high = 0;
  const apps = [];
  const result = await fetchWork(async (app, params, signal) => {
    assert.ok(signal); assert.deepEqual(params, {}); apps.push(app);
    high = Math.max(high, ++count);
    await new Promise(resolve => setImmediate(resolve)); count--;
    return { app, items: app === 'documents' ? [{ ...incoming, path: 'not a route', contents: 'private' }, newer, newer,
      item({ id: 'unknown' }), item({ kind: 'file' }), item({ app: 'forms' }), item({ trashedAt: day }), item({ updatedAt: '?' }), item({ name: ' ' }), null] : [] };
  });
  assert.equal(high, 3);
  assert.deepEqual(apps.sort(), ['canvas', 'documents', 'forms', 'notes', 'projects', 'sheets', 'slides']);
  assert.deepEqual(result, { partial: false, items: [{ ...newer, shared: false }, incoming] });
});

test('access changes discard earlier successful rows, including workspace denials returned as missing', async () => {
  for (const status of [401, 403, 404, 409, 429]) {
    const denied = Object.assign(Error('No longer available'), { status, code: status === 404 ? 'file_unavailable' : 'denied' });
    await assert.rejects(fetchWork(async app => {
      if (app === 'projects') throw denied;
      return { app, items: app === 'documents' ? [item()] : [] };
    }), error => error === denied);
  }
});

test('an isolated library outage is recoverable, and total failure never looks like an empty account', async () => {
  const result = await fetchWork(async app => {
    if (app === 'notes') throw Object.assign(Error(), { status: 404, code: 'app_unavailable' });
    return { app, items: app === 'documents' ? [item()] : [] };
  });
  assert.ok(result.partial); assert.equal(result.items.length, 1);
  await assert.rejects(fetchWork(async () => ({ app: 'wrong', items: [] })), /No app/);
  const controller = new AbortController();
  await assert.rejects(fetchWork(async app => { controller.abort(Error('workspace changed')); return { app, items: [] }; }, controller.signal), /workspace changed/);
});

test('app work, sharing and inspection help are translated', () => {
  for (const locale of ['bn', 'hi']) {
    const t = workspaceFilesCopy(locale);
    for (const label of ['Recent app work', 'Search recent work', 'No matching work.', 'Open Documents', 'Shared with me',
      'Some apps could not be checked. Try again to refresh the list.', 'The file did not pass inspection. Choose another file.',
      'Sharing is unavailable because file storage is not connected.']) assert.notEqual(t(label), label);
  }
});

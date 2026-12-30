import test from 'node:test';
import assert from 'node:assert/strict';
import { projectRunClient } from '../src/services/projectRunClient.js';

test('Build reconnect continues the saved cursor and rejects partial, out-of-scope or inconsistent histories', async () => {
  const runId = crypto.randomUUID();
  const when = '2026-12-15T00:00:00Z';
  const run = { runId, projectRevision: 2, contentDigest: 'a'.repeat(64), sourceDigest: 'b'.repeat(64), status: 'cancelled',
    createdAt: when, startedAt: null, finishedAt: when, resultCode: 'cancelled', hasPreview: false, eventCursor: 3 };
  const events = [2, 3].map(seq => ({ seq, kind: 'status', message: 'Event', createdAt: when }));
  const saved = { version: 1, uid: 'owner', workspaceId: 'ws', projectId: 'project', run, events,
    nextAfter: 3, hasMore: false, previewHtml: null };
  let page = saved;
  const connect = () => projectRunClient('owner', 'ws', id => '/projects/' + id, async url => {
    assert.ok(url.endsWith('/runs/' + runId + '/events?after=1'));
    return page;
  });
  const read = () => connect().events('project', runId, 1);
  assert.deepEqual((await read()).events, events);
  for (const change of [{ uid: 'other' }, { workspaceId: 'other' }, { projectId: 'other' },
    { events: [events[1]] }, { events: [events[0]], nextAfter: 2, hasMore: true },
    { run: { ...run, resultCode: 'program_error' } }, { run: { ...run, runId: crypto.randomUUID() } }]) {
    page = { ...saved, ...change };
    await assert.rejects(read(), { status: 503 });
  }
  page = saved;
  assert.equal((await read()).nextAfter, 3);
});

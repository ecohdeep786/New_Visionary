import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkspaceFilesClient } from '../src/services/workspaceFilesClient.js';
import { dispatchFileBatch, prepareFileBatch, restartFileBatch } from '../src/lib/fileBatch.js';
import { workspaceFilesCopy } from '../src/lib/workspaceFilesCopy.js';

const files = [true, false, false].map((starred, index) => ({
  id: crypto.randomUUID(), name: 'Worksheet ' + index, starred, updatedAt: new Date().toISOString(),
}));
const makeClient = request => createWorkspaceFilesClient({ getAccountId: () => 'teacher', workspaceId: 'school', request });
const deliver = (client, batch, controller = new AbortController(), notify = () => {}) =>
  dispatchFileBatch(client, batch, controller.signal, notify);

for (const action of ['star', 'trash', 'restore', 'delete']) {
  test(action + ' retries preserve version, ID and intent and exclude successes', async () => {
    const calls = [], snapshots = [];
    const plan = prepareFileBatch(action, [...files, files[1]]);
    const client = makeClient(async (path, { body }) => {
      const id = path.split('/').at(-2);
      calls.push({ id, body });
      if (calls.length === 2) throw Error('response lost');
      if (action === 'trash') return { id, trashed: true };
      if (action === 'delete') return { id, deleted: true };
      return { item: { id, starred: true, trashedAt: null } };
    });
    const first = await deliver(client, plan, undefined, snapshot => snapshots.push(snapshot));
    assert.equal(new Set(plan.rows.map(row => row.commandId)).size, 3);
    assert.deepEqual(snapshots[0].rows.map(row => row.status), ['complete', 'pending', 'pending']);
    assert.deepEqual(first.rows.map(row => row.status), ['complete', 'failed', 'complete']);
    const last = await deliver(client, restartFileBatch(first));
    assert.ok(last.rows.every(row => row.status === 'complete'));
    await deliver(client, restartFileBatch(last));
    assert.deepEqual(calls.map(c => c.id), [files[0].id, files[1].id, files[2].id, files[1].id]);
    assert.deepEqual(calls[3], calls[1]);
    if (action === 'star') assert.ok(calls.every(c => c.body.starred === true));
    else assert.equal(calls[3].body.expectedUpdatedAt, files[1].updatedAt);
  });
}

test('all-starred rows resolve to remove, never a per-item toggle', async () => {
  const plan = prepareFileBatch('star', files.map(item => ({ ...item, starred: true })));
  assert.equal(plan.starred, false);
  assert.throws(() => prepareFileBatch('move', files));
});

test('version or access conflicts need fresh review and missing versions never issue a destructive command', async () => {
  const plan = prepareFileBatch('delete', [...files, { id: crypto.randomUUID(), name: 'No version' }]);
  let calls = 0;
  const client = makeClient(async () => {
    throw Object.assign(Error('Private server details'), { code: ['item_changed', 'command_conflict', 'file_unavailable'][calls++] });
  });
  const report = await deliver(client, plan);
  assert.ok(report.rows.every(row => row.status === 'failed'));
  await deliver(client, restartFileBatch(report));
  assert.equal(calls, 3);
  assert.doesNotMatch(JSON.stringify(report), /Private server details/);
});

test('an unexpected receipt cannot mark another selected item as confirmed', async () => {
  const report = await deliver(makeClient(async () => ({ id: files[0].id, deleted: true })), prepareFileBatch('delete', files));
  assert.deepEqual(report.rows.map(row => row.status), ['complete', 'failed', 'failed']);
});

test('on account switch no remaining command or result is sent to the next workspace', async () => {
  const controller = new AbortController();
  let requests = 0;
  const result = await deliver(makeClient(async () => {
    requests++;
    controller.abort();
  }), prepareFileBatch('trash', files), controller, assert.fail);
  assert.equal(requests, 1);
  assert.equal(result, null);
});

test('both local languages explain retry, confirmation, conflicts, title and progress', () => {
  for (const language of ['hi', 'bn']) {
    const t = workspaceFilesCopy(language);
    for (const key of ['Batch results', 'Review results', 'Retry failed items', 'Show item IDs',
      'Could not confirm. Retry to check.', 'Item changed. Review it again.', 'Waiting', 'Complete']) {
      assert.notEqual(t(key), key);
    }
    assert.doesNotMatch(t('{done} of {total} complete', { done: 2, total: 4 }), /[{}]|complete/);
  }
});

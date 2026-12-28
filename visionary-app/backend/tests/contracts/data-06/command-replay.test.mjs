import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const req = createRequire(new URL('../../../upstream/backend/package.json', import.meta.url));
const { WorkspaceMetadataCommands } = req('./dist/src/commands/workspace-metadata.commands.js');

test('KAN-41 rechecks scope and tombstones before a receipt replay and emits one outbox entry', async () => {
  const target = { role: 'runtime', schema: 'workspace', database: 'test' };
  const command = { commandId: 'rename-1', workspaceId: 'class', operation: 'workspace.metadata.rename', expectedRevision: 0, value: 'Algebra' };
  const events = [];
  let receipt;
  let deleted = false;
  const tx = {
    $queryRawUnsafe: async () => [target],
    $queryRaw: async ([sql]) => sql.includes('clock_timestamp') ? [{ now: new Date(0) }] : [{ uid: 'teacher', id: 'class' }],
    deletionTombstone: { findFirst: async () => deleted },
    commandResult: { findUnique: async () => receipt, create: async ({ data }) => { receipt = data; } },
    workspaceCommandRevision: { upsert: async () => ({ revision: 0 }), updateMany: async () => ({ count: 1 }) },
    workspace: { update: async ({ data }) => ({ id: 'class', ...data }) },
    auditEvent: { create: async () => {} },
    outboxEvent: { create: async ({ data }) => events.push(data) },
  };
  const service = new WorkspaceMetadataCommands({ $transaction: action => action(tx) }, target);
  const result = await service.execute('teacher', command);
  assert.equal(result.revision, 1);
  assert.deepEqual(await service.execute('teacher', command), { ...result, replayed: true });
  await assert.rejects(service.execute('teacher', { ...command, value: 'Geometry' }), { code: 'conflict' });
  await assert.rejects(service.execute('student', command), { code: 'unauthorized' });
  deleted = true;
  await assert.rejects(service.execute('teacher', command), { code: 'unauthorized' });
  assert.equal(events.length, 1);
  assert.equal(events[0].payload.revision, result.revision);
});

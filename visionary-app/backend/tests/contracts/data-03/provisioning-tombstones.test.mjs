import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const req = createRequire(new URL('../../../upstream/backend/package.json', import.meta.url));
const { PostgresProvisionStore } = req('./dist/src/workspaces/provision-store.js');
const { WorkspaceProvisioner } = req('./dist/src/workspaces/workspace-provisioner.js');
const { provisionIdentity } = req('./dist/src/workspaces/provision-types.js');

const target = { environment: 'staging', environmentId: 'fixture', firebaseProject: 'fixture',
  firebaseDatabase: '(default)', firestoreMode: 'live', sqlProject: 'fixture', region: 'test',
  instance: 'test', database: 'fixture', schema: 'product' };
const uid = 'owner';
const ws = { id: 'personal', name: 'Personal workspace', slug: 'personal-owner' };
const removed = { uid, resourceType: 'person', resourceId: uid };
const closed = { uid, resourceType: 'workspace', resourceId: ws.id };

test('a different workspace deletion does not prevent replay for the current personal workspace', async () => {
  const { run, events } = provision({ ...closed, resourceId: 'different' }, true);
  assert.equal((await run()).personalWorkspaceId, ws.id);
  assert.deepEqual(events, ['membership', 'complete']);
});

function matches(row, where) {
  return Object.entries(where).every(([key, value]) => key === 'OR'
    ? value.some(condition => matches(row, condition)) : value === row[key]);
}

function provision(marker, replay, existing = replay) {
  const events = [];
  const command = { commandId: 'setup', payload: { source: replay ? 'manual' : 'onboarding' } };
  const identity = provisionIdentity(uid, command, target);
  const runtime = { role: 'provision', schema: target.schema, database: target.database };
  const tx = {
    $queryRawUnsafe: async () => [runtime],
    person: { upsert: async () => {}, update: async () => {} },
    commandResult: {
      findUnique: async () => replay ? { uid, kind: 'personal-workspace.provision', payloadDigest: identity.digest,
        status: 'COMMITTED', workspaceId: ws.id } : null,
      create: async () => events.push('receipt'),
    },
    workspace: { findFirst: async () => existing ? ws : null, create: async () => { events.push('create'); return ws; } },
    workspaceMembership: { findUnique: async () => null, create: async () => events.push('membership') },
    outboxEvent: { create: async () => events.push('outbox') },
    auditEvent: { create: async () => events.push('audit') },
    deletionTombstone: { findFirst: async ({ where }) => matches(marker, where) ? marker : null },
  };
  const store = new PostgresProvisionStore({ $transaction: run => run(tx) }, runtime);
  const links = { begin: async () => ({ recovered: replay }), complete: async () => events.push('complete') };
  const service = new WorkspaceProvisioner(store, links, target);
  return { events, run: () => service.provision(uid, command) };
}

for (const replay of [false, true]) {
  const action = replay ? 'repair on replay' : 'first setup';
  test(action + ' cannot restore the same workspace after its previous owner recorded deletion', async () => {
    const { run, events } = provision({ ...closed, uid: 'former-owner' }, replay, true);
    await assert.rejects(run, { status: 409, code: 'CONFLICT' });
    assert.deepEqual(events, []);
  });

  test(action + ' allows an existing workspace when another owner deleted a different workspace', async () => {
    const { run, events } = provision({ ...closed, uid: 'former-owner', resourceId: 'different' }, replay, true);
    assert.equal((await run()).personalWorkspaceId, ws.id);
    assert.deepEqual(events, replay ? ['membership', 'complete'] : ['membership', 'receipt', 'complete']);
  });

  for (const marker of [removed, closed]) {
    test(action + ' stops on a ' + marker.resourceType + ' deletion before workspace changes or link completion', async () => {
      const { run, events } = provision(marker, replay);
      await assert.rejects(run, { status: 409, code: 'CONFLICT' });
      assert.deepEqual(events, []);
    });
  }

  test(action + ' ignores another account’s deletion and preserves the original receipt behavior', async () => {
    const { run, events } = provision({ ...removed, uid: 'other', resourceId: 'other' }, replay);
    assert.equal((await run()).replay, replay);
    assert.deepEqual(events, replay ? ['membership', 'complete'] : ['create', 'membership', 'receipt', 'outbox', 'audit', 'complete']);
  });
}

test('with no workspace to recover, another account’s workspace deletion does not block setup', async () => {
  const { run, events } = provision({ ...closed, uid: 'other', resourceId: 'other-personal' }, false);
  assert.equal((await run()).personalWorkspaceId, ws.id);
  assert.deepEqual(events, ['create', 'membership', 'receipt', 'outbox', 'audit', 'complete']);
});

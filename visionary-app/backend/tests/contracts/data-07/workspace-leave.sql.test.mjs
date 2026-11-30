import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fixture from '../data-02/postgres-fixture.cjs';

const { req, backend, stagingDatabase } = fixture;
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { canonicalMigrations } = req('./dist/src/data/migration-registry.js');
const { PostgresOverviewStore } = req('./dist/src/overview/postgres-overview.store.js');
const { WorkspaceMembershipService } = req('./dist/src/workspaces/workspace-membership.service.js');
const { WorkspaceRuntimeConnection } = req('./dist/src/overview/workspace-runtime-connection.js');
const status = code => error => error.getStatus?.() === code;

test('self-leave binds the current grant and commits one receipt, audit and outbox event', async t => {
  const f = await stagingDatabase();
  t.after(() => f.close());
  await new MigrationRunner(f.store(), canonicalMigrations(backend)).applyAll();
  await f.grantRuntime();
  const url = new URL(f.config.runtimeUrl);
  url.searchParams.set('pool_timeout', '5');
  url.searchParams.set('connect_timeout', '5');
  const settings = { DATA_WORKSPACE_SELF_LEAVE_ENABLED: 'true', DATA_OVERVIEW_ENABLED: 'true', NODE_ENV: 'development',
    FIREBASE_PROJECT_ID: 'visionary-research', FIRESTORE_DATABASE_ID: 'default', DATA_WORKSPACE_DATABASE_MODE: 'synthetic',
    DATA_WORKSPACE_ENVIRONMENT_ID: 'leave-test', DATA_WORKSPACE_SCHEMA: f.schema, DATA_WORKSPACE_RUNTIME_ROLE: f.runtimeRole,
    DATA_WORKSPACE_RUNTIME_URL: String(url) };
  const config = { get: key => settings[key] };
  const connection = new WorkspaceRuntimeConnection(config);
  const commands = new WorkspaceMembershipService({ rateLimit: async () => {} }, config, connection);
  const rows = new PostgresOverviewStore(f.runtime, { role: f.runtimeRole, schema: f.schema, database: url.pathname.slice(1) },
    async () => { throw Error('unexpected account read'); }, undefined, () => true);
  try {
    await f.db.person.createMany({ data: ['owner', 'member', 'other'].map(uid => ({ uid })) });
    const { id } = await f.db.workspace.create({ data: { uid: 'owner', name: 'Review', slug: 'review' } });
    const sharedGrant = { uid: 'member', workspaceId: id, role: 'MEMBER', source: 'direct' };
    const where = { uid_workspaceId: { uid: 'member', workspaceId: id } };
    await f.db.workspaceMembership.create({ data: sharedGrant });
    const row = async uid => (await rows.workspaceRows(uid, null, 20)).rows[0];
    const original = await row('member');
    assert.equal(original.canLeave, true);
    assert.equal((await row('owner')).canLeave, undefined);
    const command = { commandId: randomUUID(), workspaceId: id, expectedMembershipRevision: original.membershipRevision };
    await assert.rejects(commands.leave('member', { ...command, uid: 'other' }), status(400));
    await assert.rejects(commands.leave('other', command), status(404));
    await assert.rejects(commands.leave('owner', command), status(409));
    settings.DATA_WORKSPACE_SELF_LEAVE_ENABLED = 'false';
    await assert.rejects(commands.leave('member', command), status(503));
    settings.DATA_WORKSPACE_SELF_LEAVE_ENABLED = 'true';
    await f.db.workspaceMembership.update({ where, data: { role: 'GUEST' } });
    await f.db.workspaceMembership.update({ where, data: { role: 'MEMBER' } });
    await assert.rejects(commands.leave('member', command), status(409));
    command.expectedMembershipRevision = (await row('member')).membershipRevision;

    // Force a failure after the grant deletion. All earlier writes must roll back.
    await f.admin.$executeRawUnsafe('REVOKE INSERT ON "' + f.schema + '"."audit_events" FROM "' + f.runtimeRole + '"');
    await assert.rejects(commands.leave('member', command), status(503));
    assert.ok(await f.db.workspaceMembership.findUnique({ where }));
    assert.equal(await f.db.commandResult.count(), 0);
    await f.admin.$executeRawUnsafe('GRANT INSERT ON "' + f.schema + '"."audit_events" TO "' + f.runtimeRole + '"');

    const receipts = await Promise.all([commands.leave('member', command), commands.leave('member', command)]);
    assert.deepEqual(receipts.map(r => r.replay).sort(), [false, true]);
    assert.equal(await row('member'), undefined);
    assert.equal(await f.db.commandResult.count(), 1);
    assert.equal(await f.db.auditEvent.count({ where: { operation: 'workspace.membership.left' } }), 1);
    assert.equal(await f.db.outboxEvent.count({ where: { topic: 'workspace.membership.left' } }), 1);
    await f.db.workspaceMembership.create({ data: sharedGrant });
    assert.notEqual((await row('member')).membershipRevision, command.expectedMembershipRevision);
    assert.equal((await commands.leave('member', command)).replay, true);
    await assert.rejects(commands.leave('member', { ...command, commandId: randomUUID() }), status(409));
    await assert.rejects(commands.leave('member', { ...command, expectedMembershipRevision: (await row('member')).membershipRevision }), status(409));
    assert.ok(await f.db.workspaceMembership.findUnique({ where }));
  } finally { await connection.onModuleDestroy(); }
});

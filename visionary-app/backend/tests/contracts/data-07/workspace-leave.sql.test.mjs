import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import fixture from '../data-02/postgres-fixture.cjs';

const { req, backend, stagingDatabase } = fixture;
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { canonicalMigrations, splitSql } = req('./dist/src/data/migration-registry.js');
const { PostgresOverviewStore } = req('./dist/src/overview/postgres-overview.store.js');
const { WorkspaceMembershipService } = req('./dist/src/workspaces/workspace-membership.service.js');
const { WorkspaceRuntimeConnection } = req('./dist/src/overview/workspace-runtime-connection.js');
const { OrganizationService, verifyOrganizationAccess } = req('./dist/src/organization/organization.service.js');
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

test('an approved owner removes the reviewed grant with the scoped organization runtime role', async t => {
  const f = await stagingDatabase();
  t.after(() => f.close());
  const registry = canonicalMigrations(backend);
  const store = f.store();
  await new MigrationRunner(store, registry.slice(0, -1)).applyAll();
  await f.db.person.create({ data: { uid: 'retained-owner' } });
  const migration = new MigrationRunner(store, registry);
  assert.equal((await migration.applyAll()).applied, 1);
  assert.equal((await migration.verify()).consistent, true);
  assert.ok(await f.db.person.findUnique({ where: { uid: 'retained-owner' } }));
  assert.match(f.schema, /^data02_[a-f0-9]{32}$/);
  assert.match(f.runtimeRole, /^data02r_[a-f0-9]{32}$/);
  const prefix = '"' + f.schema + '".', role = '"' + f.runtimeRole + '"';
  await f.db.$executeRawUnsafe('GRANT SELECT ON deletion_tombstones TO ' + role);
  const grants = readFileSync('infrastructure/gcp/organization/grants.sql', 'utf8');
  for (const statement of splitSql(grants.replace(/^--.*$/gm, ''))) {
    await f.db.$executeRawUnsafe(statement.replaceAll('product.', prefix).replaceAll('WORKSPACE_ROLE', role));
  }
  await f.runtime.$transaction(verifyOrganizationAccess);

  const url = new URL(f.config.runtimeUrl);
  url.searchParams.set('pool_timeout', '5');
  url.searchParams.set('connect_timeout', '5');
  const settings = { DATA_ORGANIZATION_ENABLED: 'true', DATA_OVERVIEW_ENABLED: 'true', NODE_ENV: 'development',
    FIREBASE_PROJECT_ID: 'visionary-research', FIRESTORE_DATABASE_ID: 'default', DATA_WORKSPACE_DATABASE_MODE: 'synthetic',
    DATA_WORKSPACE_ENVIRONMENT_ID: 'revoke-test', DATA_WORKSPACE_SCHEMA: f.schema, DATA_WORKSPACE_RUNTIME_ROLE: f.runtimeRole,
    DATA_WORKSPACE_RUNTIME_URL: String(url) };
  const config = { get: key => settings[key] };
  const connection = new WorkspaceRuntimeConnection(config);
  t.after(() => connection.onModuleDestroy());
  const accounts = {
    me: async uid => ({ identity: ['owner', 'administrator'].includes(uid) ? 'organization' : 'professional', onboarding_complete: true }),
    getDatabase: () => ({ collection: () => ({ doc: id => ({ id }) }), getAll: async () => [] }),
  };
  const organization = new OrganizationService(config, accounts, connection);
  const { db } = f;
  await db.person.createMany({ data: ['owner', 'administrator', 'member'].map(uid => ({ uid })) });
  const { id: workspaceId } = await db.workspace.create({ data: { uid: 'owner', name: 'Workshop', slug: 'workshop' } });
  const { id: personalId } = await db.workspace.create({ data: { uid: 'member', name: 'Personal', slug: 'private-member', isPersonal: true } });
  await db.workspaceMembership.createMany({ data: [
    { uid: 'owner', workspaceId, role: 'OWNER', source: 'direct' },
    { uid: 'administrator', workspaceId, role: 'ADMIN', source: 'direct' },
    { uid: 'member', workspaceId, role: 'MEMBER', source: 'direct' },
    { uid: 'member', workspaceId: personalId, role: 'OWNER', source: 'direct' },
  ] });
  await db.institutionApproval.create({ data: { id: randomUUID(), workspaceId, administratorUid: 'owner', reviewerUid: 'reviewer',
    evidenceRef: 'proof_membership_revocation_test', policy: 'institution-invitations-v1', approvedAt: new Date(),
    expiresAt: new Date(Date.now() + 86400000) } });
  await db.accountPreference.create({ data: { uid: 'member', lastWorkspaceId: workspaceId, revision: 4 } });
  const where = { uid_workspaceId: { uid: 'member', workspaceId } };
  const grant = await db.workspaceMembership.findUniqueOrThrow({ where });
  const memberRow = async () => (await organization.people('owner', workspaceId, { role: 'all', after: null })).entries
    .find(entry => entry.id === grant.id);
  const command = { membershipId: grant.id, commandId: randomUUID(), expectedMembershipRevision: (await memberRow()).membershipRevision };
  const admin = await organization.people('administrator', workspaceId, { role: 'all', after: null });
  assert.ok(admin.entries.every(row => row.membershipRevision === undefined));
  await assert.rejects(organization.revokeMember('administrator', workspaceId, command), status(404));
  await assert.rejects(organization.revokeMember('member', workspaceId, command), status(404));
  await assert.rejects(organization.revokeMember('owner', personalId, command), status(404));
  await assert.rejects(organization.revokeMember('owner', workspaceId, { ...command,
    membershipId: admin.entries.find(row => row.role === 'OWNER').id }), status(409));
  await db.workspaceMembership.update({ where, data: { role: 'GUEST' } });
  await db.workspaceMembership.update({ where, data: { role: 'MEMBER' } });
  await assert.rejects(organization.revokeMember('owner', workspaceId, command), status(409));
  command.expectedMembershipRevision = (await memberRow()).membershipRevision;

  await db.$executeRawUnsafe('REVOKE INSERT ("resourceId") ON audit_events FROM ' + role);
  await assert.rejects(organization.revokeMember('owner', workspaceId, command), status(503));
  assert.ok(await db.workspaceMembership.findUnique({ where }));
  assert.equal((await db.accountPreference.findUnique({ where: { uid: 'member' } })).lastWorkspaceId, workspaceId);
  assert.equal(await db.commandResult.count(), 0);
  await db.$executeRawUnsafe('GRANT INSERT ("resourceId") ON audit_events TO ' + role);

  const receipts = await Promise.all([
    organization.revokeMember('owner', workspaceId, command), organization.revokeMember('owner', workspaceId, command),
  ]);
  assert.deepEqual(receipts.map(item => item.replayed).sort(), [false, true]);
  assert.equal(await db.workspaceMembership.findUnique({ where }), null);
  assert.equal(await db.workspaceMembership.count({ where: { uid: 'member', workspaceId: personalId, role: 'OWNER' } }), 1);
  const preference = await db.accountPreference.findUnique({ where: { uid: 'member' } });
  assert.equal(preference.lastWorkspaceId, null);
  assert.equal(preference.revision, 5);
  assert.equal(await db.auditEvent.count({ where: { operation: 'workspace.membership.revoked', resourceId: grant.id } }), 1);
  assert.equal(await db.outboxEvent.count({ where: { uid: 'member', topic: 'workspace.membership.revoked' } }), 1);
  const replacement = await db.workspaceMembership.create({ data: { uid: 'member', workspaceId, role: 'MEMBER', source: 'direct' } });
  assert.equal((await organization.revokeMember('owner', workspaceId, command)).replayed, true);
  assert.equal((await db.workspaceMembership.findUnique({ where })).id, replacement.id);
});

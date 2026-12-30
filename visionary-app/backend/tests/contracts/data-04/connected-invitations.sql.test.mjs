import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import fixture from '../data-02/postgres-fixture.cjs';

const { backend, req, stagingDatabase } = fixture;
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { canonicalMigrations, splitSql } = req('./dist/src/data/migration-registry.js');
const { PostgresInvitationStore } = req('./dist/src/invitations/invitation-store.js');
const { InvitationService } = req('./dist/src/invitations/invitation.service.js');
const { verifyInvitationAccess } = req('./dist/src/invitations/invitation-access.js');
const { ProductInvitationService } = req('./dist/src/invitations/product-invitation.service.js');
const { ProductInvitationController } = req('./dist/src/invitations/product-invitation.controller.js');
const { OrganizationService } = req('./dist/src/organization/organization.service.js');
const { OrganizationAnalyticsService } = req('./dist/src/organization/organization-analytics.service.js');
const { OrganizationCurriculumService } = req('./dist/src/organization/organization-curriculum.service.js');
const { analyticsQuery } = req('./dist/src/organization/organization-analytics.contract.js');
const { organizationCurriculumQuery } = req('./dist/src/organization/organization-curriculum.contract.js');
const { PrivacyCoreService } = req('./dist/src/privacycore/privacy-core-service.js');
const reason = code => error => error.code === code;

let environment;
before(async () => {
  environment = await stagingDatabase();
  await new MigrationRunner(environment.store(), canonicalMigrations(backend)).applyAll();
  const { db, runtime, schema, runtimeRole } = environment;
  assert.match(schema, /^data02_[a-f0-9]{32}$/);
  assert.match(runtimeRole, /^data02r_[a-f0-9]{32}$/);
  // The curriculum catalogue uses the Prisma master tables outside the workspace registry.
  const migrations = join(backend, 'prisma/migrations');
  const master = readdirSync(migrations).filter(name => /^\d{14}_/.test(name) && name < '20261024000001_data_01_workspaces').sort();
  for (const name of [...master, '20261202000023_personal_curriculum', '20261204000024_curriculum_provenance_integrity']) {
    const sql = readFileSync(join(migrations, name, 'migration.sql'), 'utf8');
    for (const statement of splitSql(sql)) await db.$executeRawUnsafe(statement);
  }
  for (const file of ['student-admission/grants.sql', 'organization/grants.sql', 'organization/invitation-grants.sql',
    'organization-cohorts/grants.sql', 'organization-curriculum/grants.sql', 'organization-analytics/grants.sql']) {
    const grants = readFileSync('infrastructure/gcp/' + file, 'utf8').replace(/^--.*$/gm, '');
    for (const statement of splitSql(grants)) {
      await db.$executeRawUnsafe(statement.replaceAll('product.', '"' + schema + '".').replaceAll('WORKSPACE_ROLE', '"' + runtimeRole + '"'));
    }
  }
  await runtime.$transaction(verifyInvitationAccess);
});
after(() => environment?.close());

async function setup() {
  const { db, runtime, runtimeRole, schema } = environment;
  const target = { role: runtimeRole, schema, database: new URL(environment.config.runtimeUrl).pathname.slice(1) };
  const reviewer = 'reviewed-institution-admin', owner = 'owner-' + randomUUID(), recipient = 'recipient-' + randomUUID();
  const store = new PostgresInvitationStore(runtime, target, new Set([reviewer]), new Set([reviewer]));
  const service = new InvitationService(store);
  await db.person.createMany({ data: [owner, recipient].map(uid => ({ uid })) });
  const workspace = await db.workspace.create({ data: { uid: owner, name: 'Invitation workshop', slug: randomUUID() } });
  await db.workspaceMembership.create({ data: { uid: owner, workspaceId: workspace.id, role: 'OWNER', source: 'direct' } });
  const expiresAt = new Date(Date.now() + 86400_000);
  const { approvalId } = await store.approveInstitution({ workspaceId: workspace.id, reviewerUid: reviewer,
    administratorUid: owner, evidenceRef: 'proof_reviewed_institution_scope', expiresAt });
  const email = 'recipient@example.invalid';
  return { db, runtime, target, store, service, reviewer, owner, recipient, workspace, approvalId, expiresAt, email };
}

test('the scoped runtime invites a currently reviewed adult and closes a withdrawn delivery', async () => {
  const { db, store, service, reviewer, owner, recipient, workspace, approvalId, expiresAt, email } = await setup();
  await assert.rejects(service.invite(owner, workspace.id, { email, role: 'MEMBER' }), reason('unauthorized'));
  await db.admissionAssurance.createMany({ data: [owner, recipient].map(uid => ({
    uid, classification: uid === owner ? 'adult' : 'minor', reviewerUid: reviewer, issuedAt: new Date(), expiresAt,
    policy: 'admission-all-ages-v1', evidenceRef: 'proof_current_age_assurance', revision: 1,
  })) });
  const closed = await service.invite(owner, workspace.id, { email, role: 'MEMBER' });
  await assert.rejects(service.accept(recipient, closed.token, email), reason('unauthorized'));
  const list = await store.activePage(owner, workspace.id, null);
  assert.deepEqual(list.entries, [{ id: closed.invitationId, email, role: 'MEMBER', expiresAt: closed.expiresAt }]);
  await assert.rejects(store.activePage(recipient, workspace.id, null), reason('unauthorized'));
  const withdrawn = await store.revoke(owner, closed.invitationId, new Date(), workspace.id);
  assert.equal(withdrawn.status, 'revoked');
  assert.equal((await store.revoke(owner, closed.invitationId, new Date(), workspace.id)).replay, true);
  assert.equal((await store.activePage(owner, workspace.id, null)).entries.length, 0);
  await db.admissionAssurance.update({ where: { uid: recipient }, data: { classification: 'adult', revision: 2 } });
  await assert.rejects(service.accept(recipient, closed.token, email), reason('revoked'));
  const delivered = await service.invite(owner, workspace.id, { email, role: 'MEMBER' });
  await assert.rejects(service.accept(recipient, delivered.token, 'other@example.invalid'), reason('invalid_token'));
  assert.equal((await service.accept(recipient, delivered.token, email)).membershipRole, 'MEMBER');
  assert.equal((await service.accept(recipient, delivered.token, email)).replay, true);
  const saved = await db.workspaceMembership.findUnique({ where: { uid_workspaceId: { uid: recipient, workspaceId: workspace.id } } });
  assert.equal(saved.source, 'invitation');
  assert.equal(await db.auditEvent.count({ where: { operation: 'invitation.accepted', resourceId: delivered.invitationId } }), 1);
  assert.equal((await store.activePage(owner, workspace.id, null)).entries.length, 0);
  await store.revokeInstitution(reviewer, workspace.id, approvalId);
  await assert.rejects(store.activePage(owner, workspace.id, null), reason('unauthorized'));
});

// Use the product controller, invitation transaction and organization services.
// Identity and privacy are synthetic. The SQL store rechecks the adult proof.
async function productFixture(t) {
  const { db, runtime, target, reviewer, owner, recipient, workspace, expiresAt, email } = await setup();
  const workspaceId = workspace.id;
  await db.admissionAssurance.createMany({ data: [owner, recipient].map(uid => ({
    uid, classification: 'adult', reviewerUid: reviewer, issuedAt: new Date(), expiresAt,
    policy: 'admission-all-ages-v1', evidenceRef: 'proof_current_age_assurance', revision: 1,
  })) });
  const settings = { NODE_ENV: 'test', DATA_OVERVIEW_TEST_ENABLED: 'true', DATA_ADMISSION_ENABLED: 'true',
    DATA_ADMISSION_REVIEWER_UIDS: reviewer, DATA_INSTITUTION_INVITATIONS_ENABLED: 'true',
    DATA_ORGANIZATION_ENABLED: 'true', DATA_ORGANIZATION_ANALYTICS_ENABLED: 'true', DATA_ORGANIZATION_COHORTS_ENABLED: 'true',
    DATA_ORGANIZATION_CURRICULUM_ENABLED: 'true', DATA_PRIVACY_CONTROL_NAMESPACE: 'invitation-fixture',
    AUTH_RATE_LIMIT_KEY: randomUUID() };
  const config = { get: key => settings[key] };
  const connection = { connect: () => ({ client: runtime, identity: target }) };
  const profile = { id: recipient, identity: 'professional', onboarding_complete: true };
  const accounts = {
    authenticate: async () => ({ uid: recipient }), rateLimit: async () => {},
    me: async uid => uid === owner ? { id: owner, identity: 'organization' } : profile,
    currentVerifiedInvitationRecipient: async uid => ({ uid, verifiedEmail: email }),
    getDatabase: () => ({ collection: () => ({ doc: id => ({ id }) }), getAll: async () => [] }),
  };
  t.mock.method(PrivacyCoreService.prototype, 'admission', async () => ({ allowed: true, state: 'adult_current_boundary' }));
  const product = new ProductInvitationService(accounts, config, connection,
    { inspect: async () => ({ status: 'admitted', classification: 'adult' }) });
  const controller = new ProductInvitationController(accounts, config, product);
  const organization = new OrganizationService(config, accounts, connection);
  const curriculum = new OrganizationCurriculumService(config, organization);
  const analytics = new OrganizationAnalyticsService(config, organization);
  const csrf = 'b'.repeat(64);
  const req = { cookies: { 'visionary-csrf': csrf }, get: name => ({
    Origin: 'http://localhost:5173', 'X-CSRF-Token': csrf, 'X-Visionary-Account': recipient,
  })[name] };
  return { db, recipient, workspaceId, profile, settings, accounts,
    issue: role => product.issue(owner, workspaceId, { email, role }),
    accept: (token, extra) => controller.accept(req, { token, ...extra }),
    recover: invitationId => controller.membership(req, { workspaceId, invitationId }),
    people: () => organization.people(recipient, workspaceId, { role: 'all', after: null }),
    audit: () => organization.audit(recipient, workspaceId, null),
    curriculum: () => curriculum.list(recipient, workspaceId, organizationCurriculumQuery({})),
    analytics: () => analytics.list(recipient, workspaceId, analyticsQuery({}), 'analytics'),
  };
}

const deniedProfile = error => error.getStatus() === 403 && error.getResponse().code === 'organization_profile_required';
test('an administrator code stays pending until a matching organization profile can use the workspace', async t => {
  const f = await productFixture(t);
  const { recipient: uid, workspaceId } = f;
  const { token, invitationId } = await f.issue('ADMIN');
  await assert.rejects(f.accept(token, { identity: 'organization' }), error => error.getStatus() === 400);
  for (const identity of ['professional', 'student', 'parent', 'teacher']) {
    f.profile.identity = identity;
    await assert.rejects(f.accept(token), deniedProfile);
  }
  assert.equal((await f.db.invitation.findUniqueOrThrow({ where: { id: invitationId } })).status, 'PENDING');
  assert.equal(await f.db.workspaceMembership.count({ where: { uid, workspaceId } }), 0);
  assert.equal(await f.db.auditEvent.count({ where: { resourceId: invitationId, operation: 'invitation.accepted' } }), 0);
  assert.equal(await f.db.commandResult.count({ where: { uid, workspaceId } }), 0);
  assert.equal(await f.db.outboxEvent.count({ where: { uid, workspaceId } }), 0);
  await assert.rejects(f.people(), error => error.getStatus() === 404);

  f.profile.identity = 'organization';
  const receipt = { invitationId, workspaceId, role: 'ADMIN', replay: false };
  assert.deepEqual(await f.accept(token), receipt);
  assert.deepEqual(await f.accept(token), { ...receipt, replay: true });
  assert.deepEqual(await f.recover(invitationId), { workspaceId, role: 'ADMIN' });
  const people = await f.people();
  assert.equal(people.entries.find(row => row.currentAccount).role, 'ADMIN');
  assert.ok(people.entries.every(row => !row.membershipRevision));
  assert.ok((await f.audit()).entries.some(row => row.operation === 'invitation.accepted' && row.reference === invitationId));
  assert.equal((await f.curriculum()).workspaceId, workspaceId);
  assert.equal((await f.analytics()).workspaceId, workspaceId);
  f.profile.identity = 'professional';
  for (const read of [f.people, f.audit, f.curriculum, f.analytics]) {
    await assert.rejects(read(), error => error.getStatus() === 404);
  }
  await assert.rejects(f.accept(token), deniedProfile);
  await assert.rejects(f.recover(invitationId), deniedProfile);
  assert.equal(await f.db.auditEvent.count({ where: { resourceId: invitationId, operation: 'invitation.accepted' } }), 1);
  assert.equal(await f.db.commandResult.count({ where: { uid, workspaceId } }), 1);
  assert.equal(await f.db.outboxEvent.count({ where: { uid, workspaceId } }), 1);
});

test('provider mismatch and disabled or unavailable administration fail without consuming an administrator code', async t => {
  const f = await productFixture(t);
  const { token } = await f.issue('ADMIN');
  const provider = f.accounts.currentVerifiedInvitationRecipient;
  f.accounts.currentVerifiedInvitationRecipient = async uid => ({ uid, verifiedEmail: 'other@example.invalid' });
  await assert.rejects(f.accept(token), error => error.getStatus() === 404 && error.getResponse().code === 'invalid_token');
  f.accounts.currentVerifiedInvitationRecipient = provider;
  f.profile.identity = 'organization';
  f.settings.DATA_ORGANIZATION_ENABLED = 'false';
  await assert.rejects(f.accept(token), error => error.getStatus() === 503);
  f.settings.DATA_ORGANIZATION_ENABLED = 'true';
  const me = f.accounts.me;
  f.accounts.me = async () => { throw Error('Identity provider unavailable'); };
  await assert.rejects(f.accept(token), error => error.getStatus() === 503);
  f.accounts.me = me;
  assert.equal((await f.accept(token)).replay, false);
});

test('member invitations remain available and an existing member cannot be promoted by a second code', async t => {
  const f = await productFixture(t);
  f.settings.DATA_ORGANIZATION_ENABLED = 'false';
  const member = await f.issue('MEMBER');
  assert.equal((await f.accept(member.token)).role, 'MEMBER');
  assert.equal((await f.accept(member.token)).replay, true);
  assert.equal((await f.recover(member.invitationId)).role, 'MEMBER');
  f.settings.DATA_ORGANIZATION_ENABLED = 'true';
  const second = await f.issue('ADMIN');
  assert.equal((await f.accept(second.token)).role, 'MEMBER');
  await assert.rejects(f.people(), error => error.getStatus() === 404);
});

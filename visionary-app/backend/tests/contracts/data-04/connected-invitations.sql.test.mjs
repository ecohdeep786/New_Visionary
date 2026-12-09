import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import fixture from '../data-02/postgres-fixture.cjs';

const { backend, req, stagingDatabase } = fixture;
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { canonicalMigrations, splitSql } = req('./dist/src/data/migration-registry.js');
const { PostgresInvitationStore } = req('./dist/src/invitations/invitation-store.js');
const { InvitationService } = req('./dist/src/invitations/invitation.service.js');
const { verifyInvitationAccess } = req('./dist/src/invitations/invitation-access.js');
const reason = code => error => error.code === code;

test('the scoped runtime invites a currently reviewed adult and closes a withdrawn delivery', async t => {
  const f = await stagingDatabase();
  t.after(() => f.close());
  await new MigrationRunner(f.store(), canonicalMigrations(backend)).applyAll();
  const { db, runtime, schema, runtimeRole } = f;
  assert.match(schema, /^data02_[a-f0-9]{32}$/);
  assert.match(runtimeRole, /^data02r_[a-f0-9]{32}$/);
  for (const file of ['student-admission/grants.sql', 'organization/grants.sql', 'organization/invitation-grants.sql']) {
    const grants = readFileSync('infrastructure/gcp/' + file, 'utf8').replace(/^--.*$/gm, '');
    for (const statement of splitSql(grants)) {
      await db.$executeRawUnsafe(statement.replaceAll('product.', '"' + schema + '".').replaceAll('WORKSPACE_ROLE', '"' + runtimeRole + '"'));
    }
  }
  await runtime.$transaction(verifyInvitationAccess);
  const target = { role: runtimeRole, schema, database: new URL(f.config.runtimeUrl).pathname.slice(1) };
  const reviewer = 'reviewed-institution-admin', owner = 'organization-owner', recipient = 'verified-recipient';
  const store = new PostgresInvitationStore(runtime, target, new Set([reviewer]), new Set([reviewer]));
  const service = new InvitationService(store);
  await db.person.createMany({ data: [owner, recipient].map(uid => ({ uid })) });
  const workspace = await db.workspace.create({ data: { uid: owner, name: 'Invitation workshop', slug: randomUUID() } });
  await db.workspaceMembership.create({ data: { uid: owner, workspaceId: workspace.id, role: 'OWNER', source: 'direct' } });
  const expiresAt = new Date(Date.now() + 86400_000);
  const { approvalId } = await store.approveInstitution({ workspaceId: workspace.id, reviewerUid: reviewer,
    administratorUid: owner, evidenceRef: 'proof_reviewed_institution_scope', expiresAt });
  const email = 'recipient@example.invalid';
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

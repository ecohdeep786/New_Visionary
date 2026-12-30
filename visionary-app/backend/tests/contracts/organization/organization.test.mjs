/**
 * ROLE-06 (KAN-98) — organization membership/invitations/roles, approved
 * curriculum delivery/publication, settings permissions and scoped audited
 * administrative actions.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../upstream/backend');
const req = createRequire(resolve(backendRoot, 'package.json'));

const { OrganizationService } = req('./dist/contracts/organization/organization-service.js');
const { InMemoryOrganizationStore } = req('./dist/contracts/organization/organization-lookups.js');

const FOUNDER = { uid: 'uid_founder', workspaceId: 'ws_org' };
const ADMIN = { uid: 'uid_admin', workspaceId: 'ws_org' };
const MEMBER = { uid: 'uid_member', workspaceId: 'ws_org' };
const STRANGER = { uid: 'uid_stranger', workspaceId: 'ws_org' };

async function makeService(now) {
  const store = new InMemoryOrganizationStore();
  const service = new OrganizationService(store, now);
  const { orgId } = await service.createOrg(FOUNDER, 'Acme Learning');
  // Founder (owner) acts as admin: grant ADMIN a membership directly via invite+join.
  const inv = await service.inviteMember(FOUNDER, orgId, ADMIN.uid, 'admin', 60_000);
  await service.joinByInvite(ADMIN, inv.code);
  return { store, service, orgId };
}

// ---------------------------------------------------------------------------

test('membership lifecycle: admin invites with a bound role + opaque code; the exact invitee joins; duplicates are idempotent', async () => {
  const { service, orgId } = await makeService();
  const invite = await service.inviteMember(ADMIN, orgId, MEMBER.uid, 'member', 60_000);
  assert.notEqual(invite.code, invite.inviteId);
  assert.equal(invite.role, 'member');
  const membership = await service.joinByInvite(MEMBER, invite.code);
  assert.equal(membership.role, 'member');
  const again = await service.joinByInvite(MEMBER, invite.code);
  assert.equal(again.uid, MEMBER.uid);
});

test('uniform invite refusal: unknown code and wrong invitee are invite_invalid; revoked and expired refuse distinctly', async () => {
  const { service, orgId } = await makeService();
  const invite = await service.inviteMember(ADMIN, orgId, MEMBER.uid, 'member', 60_000);
  await assert.rejects(() => service.joinByInvite(STRANGER, invite.code), (e) => e.code === 'invite_invalid');
  await assert.rejects(() => service.joinByInvite(MEMBER, 'join_unknown'), (e) => e.code === 'invite_invalid');
  let clock = Date.now();
  // The timed instance is a FRESH service/store: it creates its own org (UUID
  // ids no longer accidentally collide across service instances).
  const { service: timed, orgId: timedOrgId } = await makeService(() => new Date(clock));
  const inv2 = await timed.inviteMember(ADMIN, timedOrgId, MEMBER.uid, 'member', 1000);
  clock += 2000;
  await assert.rejects(() => timed.joinByInvite(MEMBER, inv2.code), (e) => e.code === 'invite_expired');
});

test('ROLE checks: members refuse admin actions; unknown org denies uniformly', async () => {
  const { service, orgId } = await makeService();
  const invite = await service.inviteMember(ADMIN, orgId, MEMBER.uid, 'member', 60_000);
  await service.joinByInvite(MEMBER, invite.code);
  // A member cannot invite, change roles, publish or update settings.
  await assert.rejects(
    () => service.inviteMember(MEMBER, orgId, STRANGER.uid, 'member', 60_000),
    (e) => e.code === 'not_org_admin',
  );
  await assert.rejects(() => service.changeRole(MEMBER, orgId, STRANGER.uid, 'admin'), (e) => e.code === 'not_org_admin');
  await assert.rejects(() => service.updateSettings(MEMBER, orgId, { theme: 'dark' }), (e) => e.code === 'not_org_admin');
  // Unknown org: uniform not_owner (no existence leak).
  await assert.rejects(() => service.inviteMember(ADMIN, 'org_unknown', STRANGER.uid, 'member', 1000), (e) => e.code === 'not_owner');
});

test('APPROVED curriculum publication: publishing an unapproved item refuses; approval records the approver; members read published only', async () => {
  const { service, orgId } = await makeService();
  const inv = await service.inviteMember(ADMIN, orgId, MEMBER.uid, 'member', 60_000);
  await service.joinByInvite(MEMBER, inv.code);
  const item = await service.defineCurriculum(ADMIN, orgId, 'Orbits Basics', 'content_ref_1');
  await assert.rejects(
    () => service.publishCurriculum(ADMIN, orgId, item.curriculumId, item.version),
    (e) => e.code === 'curriculum_not_approved',
  );
  const approved = await service.approveCurriculum(FOUNDER, orgId, item.curriculumId, item.version);
  assert.equal(approved.approvedBy, FOUNDER.uid);
  // Still unpublished — members cannot read it yet.
  await assert.rejects(
    () => service.readCurriculum(MEMBER, orgId, item.curriculumId, item.version),
    (e) => e.code === 'not_org_member',
  );
  await service.publishCurriculum(ADMIN, orgId, item.curriculumId, item.version);
  const delivered = await service.readCurriculum(MEMBER, orgId, item.curriculumId, item.version);
  assert.equal(delivered.published, true);
  // A non-member cannot read published curriculum.
  await assert.rejects(
    () => service.readCurriculum(STRANGER, orgId, item.curriculumId, item.version),
    (e) => e.code === 'not_org_member',
  );
});

test('SETTINGS permissions: settings updates are admin-only', async () => {
  const { service, orgId } = await makeService();
  const inv = await service.inviteMember(ADMIN, orgId, MEMBER.uid, 'member', 60_000);
  await service.joinByInvite(MEMBER, inv.code);
  await service.updateSettings(ADMIN, orgId, { default_locale: 'en-IN' });
  await assert.rejects(
    () => service.updateSettings(MEMBER, orgId, { default_locale: 'bn' }),
    (e) => e.code === 'not_org_admin',
  );
  assert.deepEqual(await service.getSettings(ADMIN, orgId), { default_locale: 'en-IN' });
  await assert.rejects(service.getSettings(MEMBER, orgId), { code: 'not_org_admin' });
});

test('an administrator in the wrong workspace cannot access the audit, settings or invite controls', async () => {
  const { service, orgId } = await makeService();
  const wrong = { ...ADMIN, workspaceId: 'other' };
  await assert.rejects(service.getAuditLog(wrong, orgId), { code: 'not_owner' });
  await assert.rejects(service.updateSettings(wrong, orgId, { theme: 'light' }), { code: 'not_owner' });
  await assert.rejects(service.inviteMember(wrong, orgId, MEMBER.uid, 'member', 500), { code: 'not_owner' });
});

test('invitations bind workspace and role and cannot create a second owner', async () => {
  const { service, orgId } = await makeService();
  for (const role of ['owner', 'invalid']) {
    await assert.rejects(service.inviteMember(ADMIN, orgId, MEMBER.uid, role, 1000), { code: 'org_definition_invalid' });
    await assert.rejects(service.changeRole(FOUNDER, orgId, ADMIN.uid, role), { code: 'org_definition_invalid' });
  }
  const invite = await service.inviteMember(ADMIN, orgId, MEMBER.uid, 'member', 60000);
  await assert.rejects(service.joinByInvite({ ...MEMBER, workspaceId: 'other' }, invite.code), { code: 'invite_invalid' });
  const actor = { ...STRANGER };
  const pending = service.joinByInvite(actor, invite.code);
  Object.assign(actor, MEMBER);
  await assert.rejects(pending, { code: 'invite_invalid' });
  const results = await Promise.all([service.joinByInvite(MEMBER, invite.code), service.joinByInvite(MEMBER, invite.code)]);
  assert.deepEqual(results[0], results[1]);
  assert.equal((await service.getAuditLog(FOUNDER, orgId)).filter(e => e.action === 'member_joined' && e.actorUid === MEMBER.uid).length, 1);
});

test('a revoked invitation cannot be claimed and no invitation code is copied to the audit', async () => {
  const { service, orgId } = await makeService();
  const invite = await service.inviteMember(ADMIN, orgId, MEMBER.uid, 'member', 60000);
  await service.revokeInvite(ADMIN, orgId, invite.inviteId);
  await assert.rejects(service.joinByInvite(MEMBER, invite.code), { code: 'invite_revoked' });
  const entries = await service.getAuditLog(ADMIN, orgId);
  assert.equal(entries.at(-1).action, 'invite_revoked');
  assert.equal(JSON.stringify(entries).includes(invite.code), false);
});

test('approval needs a current administrator in the correct organization and cannot overwrite a published version', async () => {
  const { service, orgId } = await makeService();
  const item = await service.defineCurriculum(ADMIN, orgId, 'Algebra', 'course');
  await assert.rejects(service.approveCurriculum(STRANGER, orgId, item.curriculumId, 1), { code: 'not_owner' });
  await service.approveCurriculum(FOUNDER, orgId, item.curriculumId, 1);
  await service.publishCurriculum(ADMIN, orgId, item.curriculumId, 1);
  await assert.rejects(service.approveCurriculum(ADMIN, orgId, item.curriculumId, 1), { code: 'curriculum_not_approved' });
  const entries = await service.getAuditLog(ADMIN, orgId);
  assert.deepEqual(entries.filter(e => e.action.startsWith('curriculum_')).map(e => [e.action, e.actorUid]),
    [['curriculum_defined', ADMIN.uid], ['curriculum_approved', FOUNDER.uid], ['curriculum_published', ADMIN.uid]]);
});

test('an administrator of another organization cannot publish or read a foreign course', async () => {
  const { service, orgId } = await makeService();
  const other = await service.createOrg(STRANGER, 'Second');
  const item = await service.defineCurriculum(FOUNDER, orgId, 'Geometry', 'course');
  await service.approveCurriculum(FOUNDER, orgId, item.curriculumId, 1);
  await assert.rejects(service.publishCurriculum(STRANGER, other.orgId, item.curriculumId, 1), { code: 'org_definition_invalid' });
  await service.publishCurriculum(ADMIN, orgId, item.curriculumId, 1);
  await assert.rejects(service.readCurriculum(STRANGER, other.orgId, item.curriculumId, 1), { code: 'not_org_member' });
  await assert.rejects(service.readCurriculum({ ...ADMIN, workspaceId: 'other' }, orgId, item.curriculumId, 1), { code: 'not_org_member' });
});

test('settings and invitations roll back together with a failed audit entry', async () => {
  const { service, orgId, store } = await makeService();
  await service.updateSettings(ADMIN, orgId, { locale: 'en' });
  const before = await service.getAuditLog(FOUNDER, orgId);
  const transaction = store.transaction.bind(store);
  let attempted;
  store.transaction = work => transaction(tx => {
    const save = tx.saveInvite.bind(tx);
    tx.saveInvite = async row => { attempted = row; await save(row); };
    tx.appendAudit = async () => { throw new Error('audit unavailable'); };
    return work(tx);
  });
  await assert.rejects(service.updateSettings(ADMIN, orgId, { locale: 'bn' }), /audit unavailable/);
  await assert.rejects(service.inviteMember(ADMIN, orgId, MEMBER.uid, 'member', 1000), /audit unavailable/);
  assert.equal(await store.invite(attempted.inviteId), undefined);
  assert.deepEqual(await service.getSettings(ADMIN, orgId), { locale: 'en' });
  assert.deepEqual(await service.getAuditLog(FOUNDER, orgId), before);
});

test('queued calls use the starting identity and observe a prior administrator demotion', async () => {
  const { service, orgId } = await makeService();
  const current = { ...ADMIN };
  const demotion = service.changeRole(FOUNDER, orgId, ADMIN.uid, 'member');
  const denied = service.updateSettings(current, orgId, { default_locale: 'bn' });
  Object.assign(current, FOUNDER);
  await demotion;
  await assert.rejects(denied, { code: 'not_org_admin' });
  assert.deepEqual(await service.getSettings(FOUNDER, orgId), {});
});

test('SCOPED audited administrative actions: every admin action appends an immutable audit entry; the log is admin-readable only', async () => {
  const { service, orgId } = await makeService();
  const invite = await service.inviteMember(ADMIN, orgId, MEMBER.uid, 'member', 60_000);
  await service.joinByInvite(MEMBER, invite.code);
  const inv2 = await service.inviteMember(ADMIN, orgId, STRANGER.uid, 'member', 60_000);
  await service.joinByInvite(STRANGER, inv2.code);
  await service.changeRole(ADMIN, orgId, MEMBER.uid, 'admin');
  await service.updateSettings(ADMIN, orgId, { default_locale: 'en-IN' });
  const log = await service.getAuditLog(ADMIN, orgId);
  const actions = log.map((e) => e.action);
  assert.ok(actions.includes('member_invited'));
  assert.ok(actions.includes('role_changed'));
  assert.ok(actions.includes('settings_updated'));
  assert.ok(log.every((e) => e.orgId === orgId && e.actorUid && e.at));
  // Byte-stable: the log does not change on re-read.
  const again = await service.getAuditLog(ADMIN, orgId);
  assert.equal(JSON.stringify(log), JSON.stringify(again));
  // The audit log is admin-readable only (STRANGER stayed a member).
  await assert.rejects(() => service.getAuditLog(STRANGER, orgId), (e) => e.code === 'not_org_admin');
});

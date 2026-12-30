/**
 * BUILD-06 (KAN-80) — exact-revision accepted-recipient sharing, consent-bound
 * parent summaries and classroom-copy bridge; private drafts/conversations/
 * history stay private.
 *
 * Proven here:
 *   1. sharing binds ONE exact revision; later private edits never leak into
 *      the share (recipients see exactly what was shared),
 *   2. only ACCEPTED recipients can view; a non-listed actor is denied,
 *   3. parent summaries are consent-bound: revoked/expired consent blocks
 *      generation immediately,
 *   4. classroom copy creates a NEW private project with ONLY the shared
 *      revision payload; private state never crosses,
 *   5. unknown shares/revisions fail closed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../upstream/backend');
const req = createRequire(resolve(backendRoot, 'package.json'));

const { SharingService } = req('./dist/contracts/sharing/sharing-service.js');
const { InMemorySharingStore } = req('./dist/contracts/sharing/sharing-lookups.js');

const OWNER = { uid: 'uid_builder_1', workspaceId: 'ws_personal' };
const RECIPIENT = 'uid_teacher_9';
const STRANGER = 'uid_stranger';
const PROJECT = 'prj_solar';

async function makeService() {
  const store = new InMemorySharingStore();
  const svc = new SharingService(store);
  await store.recordProjectOwner(PROJECT, OWNER);
  await store.appendRevision(PROJECT, { doc: 'revision 1' });
  await store.appendRevision(PROJECT, { doc: 'revision 2' });
  return { store, svc };
}

// ---------------------------------------------------------------------------

test('sharing binds ONE exact revision; later private edits never leak into the share', async () => {
  const { store, svc } = await makeService();
  const share = await svc.shareRevision(OWNER, PROJECT, 1, [RECIPIENT]);
  await svc.acceptShare(share.shareId, RECIPIENT);
  assert.equal(share.revisionNo, 1);

  // Owner keeps editing privately: revision 3 lands after the share.
  await store.appendRevision(PROJECT, { doc: 'revision 3 private edit' });

  const view = await svc.viewShared(share.shareId, RECIPIENT);
  assert.deepEqual(view.payload, { doc: 'revision 1' }, 'recipient sees EXACTLY the shared revision');
  assert.notEqual(view.revisionNo, 3, 'later private work never leaks');
});

test('only ACCEPTED recipients can view; non-listed actors denied; unknown shares fail closed', async () => {
  const { svc } = await makeService();
  const share = await svc.shareRevision(OWNER, PROJECT, 2, [RECIPIENT]);
  await assert.rejects(svc.viewShared(share.shareId, RECIPIENT), { code: 'recipient_not_accepted' });
  await assert.rejects(svc.acceptShare(share.shareId, STRANGER), { code: 'recipient_not_accepted' });
  await svc.acceptShare(share.shareId, RECIPIENT);

  const ok = await svc.viewShared(share.shareId, RECIPIENT);
  assert.deepEqual(ok.payload, { doc: 'revision 2' });

  await assert.rejects(
    () => svc.viewShared(share.shareId, STRANGER),
    (e) => e.code === 'recipient_not_accepted',
    'a non-listed actor is denied',
  );
  await assert.rejects(
    () => svc.viewShared('shr_ghost', RECIPIENT),
    (e) => e.code === 'unknown_share',
  );
  await assert.rejects(
    () => svc.shareRevision(OWNER, PROJECT, 99, [RECIPIENT]),
    (e) => e.code === 'unknown_revision',
  );
});

test('acceptance is confined to one invitation and owner revocation blocks every later read and copy', async () => {
  const { svc, store } = await makeService();
  const teacher = { uid: RECIPIENT, workspaceId: 'class' };
  const first = await svc.shareRevision(OWNER, PROJECT, 1, [RECIPIENT]);
  const other = await svc.shareRevision(OWNER, PROJECT, 2, [RECIPIENT]);
  await svc.acceptShare(first.shareId, RECIPIENT);
  await assert.rejects(svc.viewShared(other.shareId, RECIPIENT), { code: 'recipient_not_accepted' });
  const initial = await svc.viewShared(first.shareId, RECIPIENT);
  initial.payload.doc = 'changed locally';
  assert.equal((await svc.viewShared(first.shareId, RECIPIENT)).payload.doc, 'revision 1');
  await assert.rejects(svc.revokeShare(teacher, first.shareId), { code: 'not_owner' });
  await svc.revokeShare(OWNER, first.shareId);
  store.setClassroomOwner(teacher);
  await assert.rejects(svc.viewShared(first.shareId, RECIPIENT), { code: 'unknown_share' });
  await assert.rejects(svc.acceptShare(first.shareId, RECIPIENT), { code: 'unknown_share' });
  await assert.rejects(svc.classroomCopy({ teacher, shareId: first.shareId, title: 'Copy' }), { code: 'unknown_share' });
});

test('each recipient must accept individually and malformed invitations fail closed', async () => {
  const { svc } = await makeService();
  for (const recipients of [[], ['   '], [null], new Array(1)]) {
    await assert.rejects(svc.shareRevision(OWNER, PROJECT, 1, recipients), { code: 'recipient_not_accepted' });
  }
  await assert.rejects(svc.shareRevision(OWNER, PROJECT, '1', [RECIPIENT]), { code: 'unknown_revision' });
  const share = await svc.shareRevision(OWNER, PROJECT, 1, [STRANGER, RECIPIENT]);
  await svc.acceptShare(share.shareId, RECIPIENT);
  await assert.rejects(svc.viewShared(share.shareId, STRANGER), { code: 'recipient_not_accepted' });
  await assert.rejects(svc.revokeShare({ ...OWNER, workspaceId: 'wrong' }, share.shareId), { code: 'not_owner' });
  assert.equal((await svc.viewShared(share.shareId, RECIPIENT)).revisionNo, 1);
});

test('another active relationship cannot receive a summary changed while awaiting consent', async () => {
  const { store, svc } = await makeService();
  const first = { guardianUid: 'parent', studentUid: OWNER.uid, projectId: PROJECT, summaryId: 'one', consentActive: true };
  const second = { guardianUid: 'different', studentUid: 'other', projectId: 'other-project', summaryId: 'two', consentActive: true };
  await store.recordProjectOwner(second.projectId, { uid: second.studentUid, workspaceId: 'second' });
  for (const r of [first, second]) await store.setConsent(r.guardianUid, r.studentUid, r.projectId, 'active');
  const request = { ...first };
  const sections = ['first learner'];
  const pending = svc.parentSummary(request, sections);
  Object.assign(request, second);
  sections[0] = 'another learner';
  assert.deepEqual(await pending, { summaryId: 'one', sections: ['first learner'] });
  assert.deepEqual(store.summaries, [{ request: first, sections: ['first learner'] }]);
});

test('consent withdrawn between a summary check and write prevents saving the summary', async () => {
  const { store, svc } = await makeService();
  const request = { summaryId: 'summary', guardianUid: 'parent', studentUid: OWNER.uid, projectId: PROJECT };
  await store.setConsent('parent', OWNER.uid, PROJECT, 'active');
  const save = store.saveSummary.bind(store);
  store.saveSummary = async (...args) => {
    await store.setConsent('parent', OWNER.uid, PROJECT, 'expired');
    return save(...args);
  };
  await assert.rejects(svc.parentSummary(request, ['sample']), { code: 'consent_not_active' });
  assert.equal(store.summaries.length, 0);
});

test('parent summaries are consent-bound: revoked/expired consent blocks generation immediately', async () => {
  const { store, svc } = await makeService();
  const active = { summaryId: 'sum_1', guardianUid: 'uid_parent', studentUid: OWNER.uid, projectId: PROJECT, consentActive: true };
  await store.setConsent('uid_parent', OWNER.uid, PROJECT, 'active'); // SERVER-DERIVED consent
  const summary = await svc.parentSummary(active, ['Completed 3 concepts', 'Struggled with fractions']);
  assert.equal(summary.summaryId, 'sum_1');

  const revoked = { ...active, summaryId: 'sum_2', consentActive: true };
  await store.setConsent('uid_parent', OWNER.uid, PROJECT, 'revoked'); // server-side revocation wins over any client flag
  await assert.rejects(
    () => svc.parentSummary(revoked, ['should not exist']),
    (e) => e.code === 'consent_not_active',
    'revoked consent blocks the summary immediately',
  );
});

test('classroom copy creates a NEW private project with ONLY the shared revision payload; private state never crosses', async () => {
  const { store, svc } = await makeService();
  const share = await svc.shareRevision(OWNER, PROJECT, 2, [RECIPIENT]);
  store.markPrivateState(PROJECT); // owner has private drafts/conversations/history

  const teacher = { uid: RECIPIENT, workspaceId: 'ws_class_9b' };
  await assert.rejects(svc.classroomCopy({ teacher, shareId: share.shareId, title: 'Copy' }), { code: 'recipient_not_accepted' });
  await svc.acceptShare(share.shareId, RECIPIENT);
  await assert.rejects(svc.classroomCopy({ teacher, shareId: share.shareId, title: 'Copy' }), { code: 'not_owner' });
  store.setClassroomOwner(teacher);
  await assert.rejects(svc.classroomCopy({ teacher: { ...teacher, workspaceId: 'other' }, shareId: share.shareId, title: 'Copy' }), { code: 'not_owner' });
  const copy = await svc.classroomCopy({ teacher, shareId: share.shareId, title: 'Class 9B — Solar model template' });
  assert.equal(copy.privateStateCopied, false, 'private state never crosses the boundary');
  assert.equal(copy.revisionNo, 1, 'the copy starts from the shared revision only');
  assert.deepEqual(await store.payloadAt(copy.newProjectId, 1), { doc: 'revision 2' });

  // The classroom copy is owned by the class teacher, not the original owner.
  assert.match(copy.newProjectId, /^prj_copy_\d+$/);

  // A non-recipient teacher cannot copy.
  await assert.rejects(
    () => svc.classroomCopy({ teacher: { uid: STRANGER, workspaceId: 'ws_other' }, shareId: share.shareId, title: 'x' }),
    (e) => e.code === 'recipient_not_accepted',
  );
});

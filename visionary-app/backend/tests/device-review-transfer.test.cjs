const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { migrationBatch, migrationDigest, migrationSession } =
  require('../upstream/backend/dist/src/migration/local-migration.contract.js');

const review = { id: randomUUID(), classId: randomUUID(), assignmentId: randomUUID(), assignmentVersion: 2,
  submissionRevision: 1, feedback: 'Compare the units.\nCheck your explanation.', points: 7 };
const batch = { version: 1, commandId: randomUUID(), batchIndex: 0, sourceDigest: 'sha256:' + 'a'.repeat(64),
  sourceWorkspaceId: 'owner:teacher', targetWorkspaceId: 'personal-owner', records: { reviewDrafts: [review] } };
const invalid = error => error.getStatus?.() === 400;

test('teacher transfer keeps the exact review and accepts only its typed submission draft', () => {
  assert.deepEqual(migrationBatch(batch).reviews, [review]);
  for (const draft of [{ ...review, points: '7' }, { ...review, points: -1 }, { ...review, submissionRevision: 0 },
    { ...review, feedback: '', points: null }, { ...review, criterionFeedback: {} }, { ...review, decision: 'graded' }]) {
    assert.throws(() => migrationBatch({ ...batch, records: { reviewDrafts: [draft] } }), invalid);
  }
  assert.throws(() => migrationBatch({ ...batch, records: { reviewDrafts: [review, review] } }), invalid);
});

test('review transfer manifests bind the signed-in teacher and scope the manifest to reviews', () => {
  function session(role, kind) {
    const target = { sourceWorkspaceId: 'owner:' + role, targetWorkspaceId: batch.targetWorkspaceId, role };
    const batches = [{ batchIndex: 0, digest: migrationDigest([review]), count: 1, kind }];
    return { version: 1, commandId: randomUUID(), sourcePersonId: 'owner', sourceDigest: migrationDigest([1, 'owner', target, batches]),
      targets: [target], batches };
  }
  assert.equal(migrationSession(session('teacher', 'reviewDrafts'), 'owner', 'teacher').role, 'teacher');
  assert.throws(() => migrationSession(session('teacher', 'reviewDrafts'), 'other-account', 'teacher'), invalid);
  assert.throws(() => migrationSession(session('student', 'reviewDrafts'), 'owner', 'student'), invalid);
  assert.throws(() => migrationSession(session('teacher', 'classworkDrafts'), 'owner', 'teacher'), invalid);
});

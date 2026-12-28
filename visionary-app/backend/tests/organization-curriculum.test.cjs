const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { emptyCurriculumDraft, organizationCurriculumCommand, organizationCurriculumQuery } =
  require('../upstream/backend/dist/src/organization/organization-curriculum.contract.js');

const invalid = error => error.getStatus?.() === 400;
const commandId = randomUUID();
const base = { version: 1, commandId, expectedRevision: 1 };

test('a saved draft can restore either selection while retaining the exact source and cohort revision', () => {
  const reference = { releaseId: 'cbse-release-2', topicId: 'a:subject:topic', digest: 'a'.repeat(64) };
  const cohortId = randomUUID();
  const draft = { ...base, action: 'draft', value: { cohortId, cohortRevision: 2, reference } };
  assert.deepEqual(organizationCurriculumCommand(draft).value, draft.value);
  assert.deepEqual(organizationCurriculumCommand({ ...draft, value: emptyCurriculumDraft }).value, emptyCurriculumDraft);
  for (const value of [{ ...draft.value, cohortRevision: null }, { ...draft.value, cohortId: null },
    { ...draft.value, reference: { ...reference, digest: 'other' } }, { ...draft.value, reference: { ...reference, source: 'foreign' } }]) {
    assert.throws(() => organizationCurriculumCommand({ ...draft, value }), invalid);
  }
});

test('assignment and withdrawal require confirmation and independent bounded view fields', () => {
  const assignmentId = randomUUID(), after = randomUUID(), topicAfter = 'a:subject:4';
  const query = organizationCurriculumQuery({ assignmentId, after, release: 'cbse-release-2', q: 'lesson', sourceAfter: topicAfter });
  assert.equal(query.view.after, after);
  assert.equal(query.view.source.after, topicAfter);
  assert.equal(query.view.assignmentId, assignmentId);
  assert.equal(organizationCurriculumQuery({ targetAfter: after }).view, null);
  assert.throws(() => organizationCurriculumQuery({ assignmentId, workspaceId: 'foreign' }), invalid);
  assert.throws(() => organizationCurriculumQuery({ release: 'cbse-release-2', topic: 'topic', q: 'topic' }), invalid);
  assert.equal(organizationCurriculumCommand({ ...base, action: 'withdraw', assignmentId, confirmed: true }).assignmentId, assignmentId);
  for (const input of [{ ...base, action: 'assign', confirmed: false }, { ...base, expectedRevision: 0, action: 'assign', confirmed: true },
    { ...base, action: 'withdraw', assignmentId, confirmed: true, cohortId: randomUUID() }]) {
    assert.throws(() => organizationCurriculumCommand(input), invalid);
  }
});

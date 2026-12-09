const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { cohortCommand, cohortQuery, defaultCohortPosition, emptyCohortDraft, savedCohortFields } =
  require('../upstream/backend/dist/src/organization/cohort.contract.js');

const invalid = error => error.getStatus?.() === 400;
const envelope = { version: 1, expectedRevision: 0, commandId: randomUUID() };

test('cohort drafts preserve partial fields and bind existing edits to a base revision', () => {
  const change = { ...envelope, action: 'draft', value: emptyCohortDraft };
  assert.deepEqual(cohortCommand(change).value, emptyCohortDraft);
  assert.throws(() => savedCohortFields(emptyCohortDraft), invalid);
  assert.deepEqual(savedCohortFields({ ...emptyCohortDraft, name: '  Cohort A  ' }), { name: 'Cohort A', purpose: '' });
  const cohortId = randomUUID();
  for (const value of [{ ...emptyCohortDraft, cohortId }, { ...emptyCohortDraft, baseRevision: 2 },
    { ...emptyCohortDraft, name: 'a\nb' }, { ...emptyCohortDraft, purpose: 'p'.repeat(1001) }]) {
    assert.throws(() => cohortCommand({ ...change, value }), invalid);
  }
  assert.equal(cohortCommand({ ...change, value: { ...emptyCohortDraft, cohortId, baseRevision: 2 } }).value.baseRevision, 2);
});

test('query and command selectors reject foreign identity fields and malformed revisions', () => {
  const cohortId = randomUUID();
  const position = { ...defaultCohortPosition, cohortId, search: ' evening ' };
  assert.deepEqual(cohortQuery({}), { view: null, membersAfter: null });
  assert.equal(cohortQuery({ status: 'all', cohortId }).view.cohortId, cohortId);
  assert.equal(cohortCommand({ ...envelope, action: 'position', value: position }).value.search, 'evening');
  assert.throws(() => cohortQuery({ membersAfter: 'member-2' }), invalid);
  assert.throws(() => cohortQuery({ workspaceId: 'foreign' }), invalid);
  assert.throws(() => cohortCommand({ ...envelope, action: 'save', confirmed: true }), invalid);
  assert.throws(() => cohortCommand({ ...envelope, action: 'save', expectedRevision: 1, confirmed: false }), invalid);
  assert.throws(() => cohortCommand({ ...envelope, action: 'member', expectedRevision: 1, cohortId, memberId: 'a/b', add: true }), invalid);
  assert.throws(() => cohortCommand({ ...envelope, action: 'archive', expectedRevision: 1, cohortId, archived: true, confirmed: false }), invalid);
});

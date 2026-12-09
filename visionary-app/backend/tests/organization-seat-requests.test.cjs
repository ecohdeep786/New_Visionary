const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { emptySeatDraft, seatCommand, seatHistoryQuery, seatSubmission } =
  require('../upstream/backend/dist/src/organization/seat-request.contract.js');

const { migrationSeatRequest, migrationSeatQuery, migrationSession, migrationDigest } =
  require('../upstream/backend/dist/src/migration/local-migration.contract.js');

const invalid = error => error.getStatus?.() === 400;
const envelope = { version: 1, commandId: randomUUID() };

test('a partial seat draft can be saved while submission requires a complete bounded value', () => {
  const draft = { ...envelope, action: 'draft', expectedRevision: 0, value: emptySeatDraft };
  assert.deepEqual(seatCommand(draft).value, emptySeatDraft);
  assert.throws(() => seatSubmission(emptySeatDraft), invalid);
  assert.deepEqual(seatSubmission({ seats: '100000', purpose: '  Equipment lab  ' }),
    { seats: 100000, purpose: 'Equipment lab' });
  for (const value of [{ seats: '100001', purpose: 'Lab' }, { seats: '0', purpose: 'Lab' },
    { seats: '9', purpose: '   ' }, { seats: '1.5', purpose: 'Lab' }, { seats: '9', purpose: 'a'.repeat(1001) },
    { seats: '9', purpose: String.fromCharCode(0) }]) assert.throws(() => seatSubmission(value), invalid);
});

test('a seat transfer preserves the earlier state and rejects billing or scope instructions', () => {
  const example = { id: randomUUID(), requestedBy: 'owner', organizationEmail: 'owner@example.test',
    seats: 24, purpose: 'School workshop', status: 'acknowledged', at: '2026-11-02T09:00:00.000Z',
    statusAt: '2026-11-04T11:00:00.000Z' };
  assert.deepEqual(migrationSeatRequest(example), example);
  for (const change of [{ entitlement: 'active' }, { status: 'approved' }, { status: 'pending' }, { statusAt: null },
    { statusAt: '2026-10-01T09:00:00.000Z' }, { seats: '24' }, { purpose: ' padded ' },
    { organizationEmail: 'another account' }, { organizationEmail: 'OWNER@example.test' }]) {
    assert.throws(() => migrationSeatRequest({ ...example, ...change }), invalid);
  }
  const sources = example.id;
  assert.deepEqual(migrationSeatQuery({ workspaceId: 'school', sources }), { workspaceId: 'school', sourceIds: [sources] });
  assert.throws(() => migrationSeatQuery({ workspaceId: 'school', record: sources, sources }), invalid);
  function plan(role, kind) {
    const target = { sourceWorkspaceId: 'owner:' + role, targetWorkspaceId: 'school', role };
    const batches = [{ batchIndex: 0, digest: migrationDigest([example]), count: 1, kind }];
    return { ...envelope, sourcePersonId: 'owner', targets: [target], batches, sourceDigest: migrationDigest([1, 'owner', target, batches]) };
  }
  assert.equal(migrationSession(plan('organization', 'seatRequests'), 'owner', 'organization').role, 'organization');
  assert.throws(() => migrationSession(plan('organization', 'seatRequests'), 'other', 'organization'), invalid);
  assert.throws(() => migrationSession(plan('student', 'seatRequests'), 'owner', 'student'), invalid);
  assert.throws(() => migrationSession(plan('organization', 'reviewDrafts'), 'owner', 'organization'), invalid);
});

test('submit and withdraw require explicit confirmation and reject foreign scope fields', () => {
  const submit = { ...envelope, action: 'submit', expectedRevision: 2, confirmed: true };
  const withdraw = { ...envelope, action: 'withdraw', requestId: randomUUID(), confirmed: true };
  assert.equal(seatCommand(submit).expectedRevision, 2);
  assert.equal(seatCommand(withdraw).requestId, withdraw.requestId);
  for (const command of [{ ...submit, confirmed: false }, { ...submit, expectedRevision: 0 },
    { ...submit, expectedRevision: 2147483647 }, { ...submit, value: emptySeatDraft }, { ...submit, uid: 'other' },
    { ...withdraw, confirmed: undefined }, { ...withdraw, action: 'approve' }, { ...withdraw, requestId: 'unknown' }]) {
    assert.throws(() => seatCommand(command), invalid);
  }
  assert.equal(seatHistoryQuery({}), null);
  assert.equal(seatHistoryQuery({ after: withdraw.requestId }), withdraw.requestId);
  assert.throws(() => seatHistoryQuery({ after: [withdraw.requestId] }), invalid);
});

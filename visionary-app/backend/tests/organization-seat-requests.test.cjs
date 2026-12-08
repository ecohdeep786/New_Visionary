const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { emptySeatDraft, seatCommand, seatHistoryQuery, seatSubmission } =
  require('../upstream/backend/dist/src/organization/seat-request.contract.js');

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

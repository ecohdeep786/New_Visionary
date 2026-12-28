const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { guardianActor, guardianAskCommand, guardianLinkCommand, guardianNoticeCommand, guardianPositionCommand,
  guardianReviewers, sharingExpiry } = require('../upstream/backend/dist/src/guardian/guardian.contract.js');

const linkId = randomUUID();
const commandId = randomUUID();
const snapshotId = randomUUID();
const invalid = error => error.getStatus?.() === 400;

test('guardian consent pins an explicit period and never accepts caller-set active or verified state', () => {
  const consent = { action: 'consent', commandId, linkId, expectedRevision: 3,
    from: '2026-12-06', to: '2026-12-07', expires: '2026-12-30', name: 'Jamie' };
  assert.deepEqual(guardianLinkCommand(consent), consent);
  for (const input of [{ ...consent, verified: true }, { ...consent, guardianUid: 'different-person' },
    { ...consent, from: '2026-12-08' }, { ...consent, from: '2026-02-29' }, { ...consent, from: '2026-08-01' }]) {
    assert.throws(() => guardianLinkCommand(input), invalid);
  }
  assert.throws(() => sharingExpiry('2027-01-01', new Date('2026-12-07Z'), new Date('2026-12-31Z')), invalid);
});

test('report position and questions accept only supported sections and an exact snapshot reference', () => {
  const position = { commandId, linkId, snapshotId, expectedRevision: 0, section: 'practice', scrollTop: 1200,
    prompt: 'learning', questionId: null };
  assert.deepEqual(guardianPositionCommand(position), position);
  assert.deepEqual(guardianAskCommand({ commandId, snapshotId, prompt: 'learning' }), { commandId, snapshotId, prompt: 'learning' });
  for (const input of [{ ...position, scrollTop: 12001 }, { ...position, questionId: '../private' },
    { ...position, section: 'raw-chat' }, { ...position, privateDraft: 'unshared' }]) {
    assert.throws(() => guardianPositionCommand(input), error => [400,404].includes(error.getStatus?.()));
  }
  assert.throws(() => guardianAskCommand({ commandId, snapshotId, prompt: 'learning', answer: 'untrusted' }), invalid);
  assert.deepEqual(guardianNoticeCommand({ commandId, id: null }), { commandId, id: null });
});

test('readiness requires named reviewer configuration and product role does not imply reviewer status', () => {
  assert.deepEqual([...guardianReviewers({ get: () => 'reviewer_one,reviewer_two' })], ['reviewer_one','reviewer_two']);
  for (const value of ['', 'reviewer_one,', 'reviewer_one,reviewer_one', '*']) {
    assert.throws(() => guardianReviewers({ get: () => value }), error => error.getStatus?.() === 503);
  }
  assert.equal(guardianActor({ id: 'payer', identity: 'organization', full_name: 'Taylor' }, 'ws').role, null);
});

/**
 * LEARN-11 (KAN-147) — versioned durable review scheduling from assessed
 * evidence with bounded baseline SRS rules, due-queue projections, command
 * deduplication, timezone/quiet/preference handling and two-device recovery.
 *   - scheduling only from ASSESSED evidence (self-rating never reschedules);
 *   - bounded versioned baseline (never unvalidated exponential);
 *   - calibration before personalized claims;
 *   - command dedup (same key + same payload idempotent; changed payload refuses);
 *   - deterministic due queue with understandable reasons;
 *   - quiet-hours/timezone preference handling;
 *   - two-device byte-stable recovery;
 *   - no retention TTLs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../upstream/backend');
const req = createRequire(resolve(backendRoot, 'package.json'));
const { ReviewScheduleService } = req('./dist/src/reviewschedule/reviewschedule-service.js');
const { InMemoryReviewScheduleStore } = req('./dist/src/reviewschedule/reviewschedule-lookups.js');

const OWNER = { uid: 'uid_learner_1', workspaceId: 'ws_1' };
const OTHER = { uid: 'uid_learner_2', workspaceId: 'ws_1' };
const ws2 = { uid: 'uid_learner_1', workspaceId: 'ws_2' };

// Bounded, approved baseline ladder: again < hard <= good <= easy.
const RULES = { rulesId: 'baseline_v1', version: 1, ladder: { again: 1, hard: 3, good: 5, easy: 10 }, maxIntervalDays: 30 };

async function makeService() {
  const store = new InMemoryReviewScheduleStore();
  const service = new ReviewScheduleService(store);
  await service.defineBaselineRules(RULES, 'approver_srs_board');
  return { store, service };
}

function fixedNow(iso = '2026-10-01T10:00:00.000Z') {
  return new Date(iso);
}

// ---------------------------------------------------------------------------

test('BOUNDED baseline SRS: an unapproved/unknown/invalid ladder refuses scheduling', async () => {
  const { service } = await makeService();
  // Unknown rules version.
  await assert.rejects(() => service.projectDueQueue(OWNER, 'baseline_v1', 99, ['c1']), (e) => e.code === 'rules_unknown');
  // Unapproved baseline (empty approver) refuses.
  const store2 = new InMemoryReviewScheduleStore();
  const s2 = new ReviewScheduleService(store2);
  await assert.rejects(() => s2.defineBaselineRules(RULES, '  '), (e) => e.code === 'rules_not_approved');
  // Invalid ladder (not monotonic / over max) refuses.
  await assert.rejects(
    () => s2.defineBaselineRules({ ...RULES, ladder: { again: 10, hard: 3, good: 5, easy: 10 } }, 'approver'),
    (e) => e.code === 'rules_invalid',
  );
  await assert.rejects(
    () => s2.defineBaselineRules({ ...RULES, ladder: { again: 1, hard: 60, good: 70, easy: 80 }, maxIntervalDays: 30 }, 'approver'),
    (e) => e.code === 'rules_invalid',
  );
  void service;
});

test('CALIBRATION before personalized claim: uncalibrated baseline carries no personalized claim; calibrate() enables it', async () => {
  const { service } = await makeService();
  await service.recordAssessedEvidence(OWNER, 'cmd-1', 'c1', 'good', 1);
  // Uncalibrated: the due item reason explicitly says "uncalibrated baseline ... no personalized claim".
  const uncal = await service.projectDueQueue(OWNER, 'baseline_v1', 1, ['c1'], fixedNow().toISOString());
  assert.equal(uncal.rules.calibrated, false);
  assert.ok(uncal.items[0].reason.includes('uncalibrated baseline'));
  // Uncalibrated explicitly declines any personalized claim.
  assert.ok(uncal.items[0].reason.includes('no personalized claim'));
  // Calibrate (measured), then the projection carries the calibrated baseline.
  await service.calibrateBaseline('baseline_v1', 1, 'measurement_team');
  const cal = await service.projectDueQueue(OWNER, 'baseline_v1', 1, ['c1'], fixedNow().toISOString());
  assert.equal(cal.rules.calibrated, true);
  assert.ok(cal.items[0].reason.includes('calibrated baseline v1'));
});

test('SCHEDULING FROM ASSESSED EVIDENCE ONLY: self-rating never reschedules', async () => {
  const { service } = await makeService();
  await service.recordAssessedEvidence(OWNER, 'cmd-2', 'c1', 'good', 1);
  const before = await service.projectDueQueue(OWNER, 'baseline_v1', 1, ['c1'], fixedNow().toISOString());
  // Record a self-rating for the same concept — the due date must NOT change.
  await service.recordSelfRating(OWNER, 'cmd-3', 'c1', 'easy', 1);
  const after = await service.projectDueQueue(OWNER, 'baseline_v1', 1, ['c1'], fixedNow().toISOString());
  const strip = (prj) => JSON.stringify(prj.items.map((i) => i.dueAt));
  assert.equal(strip(before), strip(after)); // self-rating changed nothing
});

test('COMMAND DEDUP: same key + same payload is idempotent; changed payload refuses', async () => {
  const { service } = await makeService();
  await service.recordAssessedEvidence(OWNER, 'dedup-1', 'c1', 'good', 1);
  // Replay the same command with the same payload — converges (no refusal).
  await service.recordAssessedEvidence(OWNER, 'dedup-1', 'c1', 'good', 1);
  // Same command key but a CHANGED payload — refuses.
  await assert.rejects(
    () => service.recordAssessedEvidence(OWNER, 'dedup-1', 'c1', 'easy', 1),
    (e) => e.code === 'command_changed',
  );
});

function replayFixture() {
  const store = new InMemoryReviewScheduleStore();
  const first = new ReviewScheduleService(store, () => fixedNow('2027-01-01T10:00Z'));
  const second = new ReviewScheduleService(store, () => fixedNow('2027-01-02T10:00Z'));
  return { store, first, second };
}

test('replaying an assessment returns its own immutable result and leaves later evidence in force', async () => {
  const { store, first, second } = replayFixture();
  const original = await first.recordAssessedEvidence(OWNER, 'A', 'c1', 'good', 1);
  const expected = { ...original };
  original.grade = 'easy';
  const later = await second.recordAssessedEvidence(OWNER, 'D', 'c1', 'hard', 1);
  const retry = await second.recordAssessedEvidence(OWNER, 'A', 'c1', 'good', 1);
  assert.deepEqual(retry, expected);
  assert.notEqual(later.evidenceId, expected.evidenceId);
  retry.grade = 'again';
  assert.deepEqual(await first.recordAssessedEvidence(OWNER, 'A', 'c1', 'good', 1), expected);
  assert.deepEqual(await store.latestAssessedEvidence(OWNER, 'c1'), later);
});

test('rating retries across devices only write one row, even while the first command is pending', async () => {
  const { store, first, second } = replayFixture();
  const rate = service => service.recordSelfRating(OWNER, 'B', 'c1', 'good', 1);
  const [original, concurrent] = await Promise.all([rate(first), rate(second)]);
  assert.deepEqual(concurrent, original);
  assert.deepEqual(await rate(second), original);
  assert.deepEqual(await store.selfRatings(OWNER, 'c1'), [original]);
});

test('postpone retries retain the first date and do not replace newer manual decisions', async () => {
  const { store, first, second } = replayFixture();
  const original = await first.postponeReview(OWNER, 'C', 'c1', 7, 30, 1);
  assert.equal(original.postponedTo, '2027-01-08T10:00:00.000Z');
  assert.deepEqual(await second.postponeReview(OWNER, 'C', 'c1', 7, 30, 1), original);
  const newer = await second.postponeReview(OWNER, 'E', 'c1', 9, 30, 1);
  assert.deepEqual(await second.postponeReview(OWNER, 'C', 'c1', 7, 30, 1), original);
  assert.equal(await store.latestPostpone(OWNER, 'c1'), newer.postponedTo);
  await assert.rejects(second.postponeReview(OWNER, 'C', 'c1', 7, 6, 1), { code: 'projection_definition_invalid' });
});

test('a command key belongs to one owner and workspace, including IDs with separators', async () => {
  const { store, first, second } = replayFixture();
  const left = { uid: 'a|b', workspaceId: 'c' };
  const right = { uid: 'a', workspaceId: 'b|c' };
  const scopes = [OWNER, OTHER, ws2, left, right];
  for (const [index, scope] of scopes.entries()) {
    const grade = index % 2 ? 'hard' : 'good';
    await first.recordSelfRating(scope, 'B', 'c1', grade, 1);
  }
  for (const [index, scope] of scopes.entries()) {
    const grade = index % 2 ? 'hard' : 'good';
    const original = await second.recordSelfRating(scope, 'B', 'c1', grade, 1);
    assert.deepEqual(await store.selfRatings(scope, 'c1'), [original]);
  }
});

test('command replay refuses invalid scope and changed operations, payloads or versions', async () => {
  const { store, first, second } = replayFixture();
  const original = await first.recordAssessedEvidence(OWNER, 'shared', 'self|c1', 'good', 1);
  await assert.rejects(second.recordAssessedEvidence({ ...OWNER, uid: '' }, 'shared', 'self|c1', 'good', 1), { code: 'not_owner' });
  await assert.rejects(second.recordAssessedEvidence({ ...OWNER, workspaceId: '' }, 'shared', 'self|c1', 'good', 1), { code: 'workspace_mismatch' });
  await assert.rejects(second.recordSelfRating(OWNER, 'shared', 'c1', 'good', 1), { code: 'command_changed' });
  await assert.rejects(second.recordAssessedEvidence(OWNER, 'shared', 'self|c1', 'good', 2), { code: 'command_changed' });
  await assert.rejects(second.postponeReview(OWNER, 'shared', 'c1', 7, 30, 1), { code: 'command_changed' });
  assert.deepEqual(await store.selfRatings(OWNER, 'c1'), []);
  assert.deepEqual(await second.recordAssessedEvidence(OWNER, 'shared', 'self|c1', 'good', 1), original);
});

test('competing commands cannot both claim the same key with different payloads', async () => {
  const { store, first, second } = replayFixture();
  const outcomes = await Promise.allSettled([
    first.recordSelfRating(OWNER, 'B', 'c1', 'good', 1),
    second.recordSelfRating(OWNER, 'B', 'c1', 'hard', 1),
  ]);
  assert.equal(outcomes[0].status, 'fulfilled');
  assert.equal(outcomes[1].reason.code, 'command_changed');
  assert.deepEqual(await store.selfRatings(OWNER, 'c1'), [outcomes[0].value]);
});

test('DETERMINISTIC due queue: projection is byte-stable and carries understandable reasons', async () => {
  const { service } = await makeService();
  await service.recordAssessedEvidence(OWNER, 'cmd-4', 'c1', 'good', 1);
  await service.recordAssessedEvidence(OWNER, 'cmd-5', 'c2', 'again', 1);
  const p1 = await service.projectDueQueue(OWNER, 'baseline_v1', 1, ['c1', 'c2'], fixedNow().toISOString());
  const p2 = await service.projectDueQueue(OWNER, 'baseline_v1', 1, ['c1', 'c2'], fixedNow().toISOString());
  // Same inputs -> identical digest + items.
  assert.equal(p1.digest, p2.digest);
  assert.deepEqual(p1.items, p2.items);
  // Sorted by dueAt; each item has an understandable reason.
  assert.ok(p1.items[0].dueAt <= p1.items[1].dueAt);
  for (const item of p1.items) assert.ok(item.reason.length > 0);
});

for (const [zone, start, end, due, expected] of [
  ['UTC', 1320, 420, '2026-10-06T21:59:59.999Z', '2026-10-06T21:59:59.999Z'],
  ['UTC', 1320, 420, '2026-10-06T22:00Z', '2026-10-07T07:00Z'],
  ['UTC', 1320, 420, '2026-10-06T23:00Z', '2026-10-07T07:00Z'],
  ['UTC', 1320, 420, '2026-10-06T03:00Z', '2026-10-06T07:00Z'],
  ['UTC', 1320, 420, '2026-10-06T07:00Z', '2026-10-06T07:00Z'],
  ['UTC', 540, 540, '2026-10-06T09:00Z', '2026-10-06T09:00Z'],
  // 09:00-11:00 in Kolkata is 03:30-05:30 UTC.
  ['Asia/Kolkata', 540, 660, '2026-10-06T10:00Z', '2026-10-06T10:00Z'],
  ['Asia/Kolkata', 540, 660, '2026-10-06T04:30Z', '2026-10-06T05:30Z'],
  ['Asia/Kolkata', 1320, 420, '2026-10-06T17:00Z', '2026-10-07T01:30Z'],
  ['Asia/Kolkata', 1320, 1440, '2026-10-06T17:00Z', '2026-10-06T18:30Z'],
  ['Asia/Kolkata', 0, 1440, '2026-10-06T17:00Z', '2026-10-06T18:30Z'],
  ['Asia/Kathmandu', 1320, 0, '2026-10-06T17:00Z', '2026-10-06T18:15Z'],
  // Spring forward skips 02:30. Use the first real allowed minute.
  ['America/New_York', 1320, 150, '2027-03-14T06:45Z', '2027-03-14T07:00Z'],
  // If all allowed minutes are skipped, the next opening is the following day.
  ['America/New_York', 180, 150, '2027-03-14T06:45Z', '2027-03-15T06:30Z'],
  ['America/New_York', 1320, 420, '2027-03-14T04:00Z', '2027-03-14T11:00Z'],
  ['Australia/Lord_Howe', 90, 130, '2027-10-02T15:15Z', '2027-10-02T15:30Z'],
  // Both copies of 01:15 occur before a real 01:30 in the fall back.
  ['America/New_York', 0, 90, '2027-11-07T05:15Z', '2027-11-07T05:30Z'],
  ['America/New_York', 0, 90, '2027-11-07T06:15Z', '2027-11-07T06:30Z'],
  ['America/New_York', 90, 150, '2027-11-07T05:45Z', '2027-11-07T06:00Z'],
  ['America/New_York', 1320, 420, '2027-11-07T03:00Z', '2027-11-07T12:00Z'],
]) {
  test(`quiet hours ${zone} [${start}, ${end}) for ${due}`, async () => {
    const assessedAt = new Date(Date.parse(due) - RULES.ladder.good * 86_400_000);
    const service = new ReviewScheduleService(new InMemoryReviewScheduleStore(), () => assessedAt);
    await service.defineBaselineRules(RULES, 'approver_srs_board');
    await service.recordAssessedEvidence(OWNER, 'cmd-6', 'c1', 'good', 1);
    await service.setPreferences(OWNER, zone, start, end);
    const projection = await service.projectDueQueue(OWNER, RULES.rulesId, 1, ['c1']);
    assert.equal(projection.items[0].dueAt, new Date(expected).toISOString());
    assert.ok(Date.parse(projection.items[0].dueAt) >= Date.parse(due));
  });
}

test('an unsupported zone cannot overwrite saved review preferences', async () => {
  const { service, store } = await makeService();
  const saved = await service.setPreferences(OWNER, 'Asia/Kolkata', 540, 660);
  await assert.rejects(service.setPreferences(OWNER, 'Invalid/Zone', 540, 660), { code: 'preferences_invalid' });
  assert.deepEqual(await store.preferences(OWNER), saved);
});

test('overnight quiet hours never undo a manual postponement', async () => {
  const service = new ReviewScheduleService(new InMemoryReviewScheduleStore(), () => fixedNow('2026-10-01T23:15Z'));
  await service.defineBaselineRules(RULES, 'approver_srs_board');
  await service.recordAssessedEvidence(OWNER, 'assess', 'c1', 'good', 1);
  await service.setPreferences(OWNER, 'UTC', 1320, 420);
  const postponed = await service.postponeReview(OWNER, 'postpone', 'c1', 6, 30, 1);
  const projection = await service.projectDueQueue(OWNER, RULES.rulesId, 1, ['c1']);
  assert.ok(projection.items[0].dueAt >= postponed.postponedTo);
  assert.equal(projection.items[0].dueAt, '2026-10-08T07:00:00.000Z');
});

test('TWO-DEVICE RECOVERY: two controllers over the same store observe the identical byte-stable queue', async () => {
  const { store, service } = await makeService();
  await service.recordAssessedEvidence(OWNER, 'cmd-7', 'c1', 'good', 1);
  await service.projectDueQueue(OWNER, 'baseline_v1', 1, ['c1'], fixedNow().toISOString());
  const deviceA = await service.resumeQueue(OWNER);
  const service2 = new ReviewScheduleService(store);
  const deviceB = await service2.resumeQueue(OWNER);
  assert.equal(deviceA.digest, deviceB.digest);
  assert.equal(deviceA.count, deviceB.count);
});

test('NO RETENTION TTL: no purge is applied; evidence and projections persist', async () => {
  const { store, service } = await makeService();
  await service.recordAssessedEvidence(OWNER, 'cmd-8', 'c1', 'good', 1);
  await service.projectDueQueue(OWNER, 'baseline_v1', 1, ['c1'], fixedNow().toISOString());
  const evidence = await store.latestAssessedEvidence(OWNER, 'c1');
  assert.ok(evidence); // evidence still present (no TTL purge)
  const projections = await store.projectionsFor(OWNER);
  assert.equal(projections.length, 1);
});

test('WORKSPACE/OWNER boundary: wrong owner or workspace cannot read the queue (no leak)', async () => {
  const { service } = await makeService();
  await service.recordAssessedEvidence(OWNER, 'cmd-9', 'c1', 'good', 1);
  const p = await service.projectDueQueue(OWNER, 'baseline_v1', 1, ['c1'], fixedNow().toISOString());
  // Projection owner-bound: other uid can't see it in their resume.
  const rOther = await service.resumeQueue(OTHER);
  assert.equal(rOther.count, 0);
  const rWs2 = await service.resumeQueue(ws2);
  assert.equal(rWs2.count, 0);
  void p;
});

test('MANUAL CONTROL is durable: a postponed concept due later with a visible reason; others unaffected', async () => {
  const { service } = await makeService();
  await service.recordAssessedEvidence(OWNER, 'cmd-p1', 'c1', 'good', 1);
  await service.recordAssessedEvidence(OWNER, 'cmd-p2', 'c2', 'good', 1);
  const before = await service.projectDueQueue(OWNER, 'baseline_v1', 1, ['c1', 'c2'], fixedNow().toISOString());
  const c1Before = before.items.find((i) => i.conceptId === 'c1');
  // Postpone c1 by 20 days (bounded by maxPostponeDays=30).
  await service.postponeReview(OWNER, 'cmd-p3', 'c1', 20, 30, 1);
  const after = await service.projectDueQueue(OWNER, 'baseline_v1', 1, ['c1', 'c2'], fixedNow().toISOString());
  const c1After = after.items.find((i) => i.conceptId === 'c1');
  const c2After = after.items.find((i) => i.conceptId === 'c2');
  assert.ok(new Date(c1After.dueAt) > new Date(c1Before.dueAt)); // pushed later
  assert.ok(c1After.reason.includes('manual postpone')); // visible, understandable
  assert.equal(c2After.dueAt, before.items.find((i) => i.conceptId === 'c2').dueAt); // others unaffected
  // Over-max postpone refuses.
  await assert.rejects(
    () => service.postponeReview(OWNER, 'cmd-p4', 'c1', 31, 30, 1),
    (e) => e.code === 'projection_definition_invalid',
  );
});

test('EVIDENCE REPLAY CONVERGENCE: a replayed command returns the ORIGINAL evidence (no duplicate rows)', async () => {
  const { store, service } = await makeService();
  const first = await service.recordAssessedEvidence(OWNER, 'cmd-r1', 'c1', 'good', 1);
  const replay = await service.recordAssessedEvidence(OWNER, 'cmd-r1', 'c1', 'good', 1);
  assert.equal(replay.evidenceId, first.evidenceId);
  assert.equal(replay.assessedAt, first.assessedAt);
  // The store holds exactly one evidence row for the concept (latest matches).
  const latest = await store.latestAssessedEvidence(OWNER, 'c1');
  assert.equal(latest.evidenceId, first.evidenceId);
});

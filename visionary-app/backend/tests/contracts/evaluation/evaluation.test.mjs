/**
 * LEARN-08 (KAN-74) — evaluate checks/practice using server-owned versioned
 * criteria and protected answer keys. Client pass/score/completion flags are
 * NEVER authoritative.
 *
 * Proven here:
 *   1. the server verdict comes from the protected key + versioned criteria —
 *      reproducible (same answer/key/criteria => identical verdict),
 *   2. a client claim that disagrees with the server verdict is OVERRULED and
 *      never flips the outcome (claim stored, verdict authoritative),
 *   3. the answer key never leaves the store — results expose only
 *      awarded/points/passed,
 *   4. every evaluation appends an immutable assessed outcome whose rubric ref
 *      IS the criteria version (LEARN-03's mastery evidence),
 *   5. unknown check/criteria refused (fail closed).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../upstream/backend');
const req = createRequire(resolve(backendRoot, 'package.json'));

const { EvaluationService } = req('./dist/src/evaluation/evaluation-service.js');
const { InMemoryEvaluationStore } = req('./dist/src/evaluation/evaluation-lookups.js');

const OWNER = { uid: 'uid_learner_1', workspaceId: 'ws_personal' };
const CHECK = { conceptId: 'c_integers', sourceVersion: '1.1.0', checkId: 'chk_1' };
const CORRECT = { choiceIndex: 2 };

function makeService() {
  const store = new InMemoryEvaluationStore();
  store.setAnswerKey(CHECK.conceptId, { checkId: CHECK.checkId, sourceVersion: CHECK.sourceVersion, key: CORRECT });
  store.setCriteria(CHECK.conceptId, CHECK.sourceVersion, CHECK.checkId, { criteriaVersion: 'crit-2024-v3', points: 10, passThreshold: 0.6 });
  return { store, svc: new EvaluationService(store) };
}

// ---------------------------------------------------------------------------

test('server verdict from protected key + versioned criteria; reproducible scoring (same inputs => identical verdict)', async () => {
  const { svc } = makeService();
  const r1 = await svc.evaluate({ owner: OWNER, submissionId: 's1', check: CHECK, answer: CORRECT });
  assert.equal(r1.passed, true);
  assert.equal(r1.awarded, 10);
  assert.equal(r1.points, 10);
  assert.equal(r1.criteriaVersion, 'crit-2024-v3');

  const r2 = await svc.evaluate({ owner: OWNER, submissionId: 's2', check: CHECK, answer: CORRECT });
  assert.equal(EvaluationService.verdictDigest(r1), EvaluationService.verdictDigest(r2), 'reproducible: identical inputs yield identical verdicts');

  const wrong = await svc.evaluate({ owner: OWNER, submissionId: 's3', check: CHECK, answer: { choiceIndex: 0 } });
  assert.equal(wrong.passed, false);
  assert.equal(wrong.awarded, 0);
});

test('client pass/score/completion claims are NEVER authoritative — a disagreeing claim is overruled', async () => {
  const { svc } = makeService();
  // Client claims PASS but the answer is wrong: server overrules.
  const overruled = await svc.evaluate({
    owner: OWNER, submissionId: 's1', check: CHECK, answer: { choiceIndex: 0 },
    claim: { claimedPass: true, claimedScore: 10 },
  });
  assert.equal(overruled.passed, false, 'server verdict stands');
  assert.equal(overruled.claimOverruled, true, 'the disagreeing claim is recorded as overruled');

  // Client claims FAIL but the answer is correct: server still passes them.
  const clientWrong = await svc.evaluate({
    owner: OWNER, submissionId: 's2', check: CHECK, answer: CORRECT,
    claim: { claimedPass: false, claimedScore: 0 },
  });
  assert.equal(clientWrong.passed, true, 'claim cannot lower the server verdict');
  assert.equal(clientWrong.claimOverruled, true);

  // Agreeing claim: no overrule.
  const agree = await svc.evaluate({
    owner: OWNER, submissionId: 's3', check: CHECK, answer: CORRECT,
    claim: { claimedPass: true, claimedScore: 10 },
  });
  assert.equal(agree.claimOverruled, false);
});

test('the answer key never leaves the store — results expose only awarded/points/passed', async () => {
  const { svc } = makeService();
  const result = await svc.evaluate({ owner: OWNER, submissionId: 's1', check: CHECK, answer: { choiceIndex: 0 } });
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes('key'), false, 'no answer key in the result');
  assert.equal(serialized.includes('choiceIndex'), false, 'no correct answer leaked');
  assert.deepEqual(Object.keys(result).sort(), ['awarded', 'checkId', 'claimOverruled', 'criteriaVersion', 'evaluatedAt', 'passed', 'points', 'submissionId']);
});

test('every evaluation appends an immutable assessed outcome whose rubric ref is the criteria version', async () => {
  const { store, svc } = makeService();
  await svc.evaluate({ owner: OWNER, submissionId: 's1', check: CHECK, answer: CORRECT });
  await svc.evaluate({ owner: OWNER, submissionId: 's2', check: CHECK, answer: { choiceIndex: 1 } });
  const outcomes = await store.outcomesFor(OWNER, CHECK.checkId);
  assert.equal(outcomes.length, 2, 'one immutable outcome per evaluation');
  for (const o of outcomes) {
    assert.equal(o.criteriaVersion, 'crit-2024-v3', 'rubric reference = criteria version');
    assert.ok(o.evaluatedAt, 'timestamped evidence');
  }
  const before = JSON.stringify(outcomes);
  await svc.evaluate({ owner: OWNER, submissionId: 's3', check: CHECK, answer: CORRECT });
  const after = await store.outcomesFor(OWNER, CHECK.checkId);
  assert.equal(JSON.stringify(after.slice(0, 2)), before, 'append-only: earlier outcomes unchanged');
});

test('assessment history is scoped to the learner, workspace and check together', async () => {
  const { store, svc } = makeService();
  const company = { ...OWNER, workspaceId: 'ws_company' };
  const colleague = { ...company, uid: 'uid_learner_2' };
  for (const [owner, submissionId] of [[OWNER, 'personal'], [company, 'company'], [colleague, 'colleague']]) {
    await svc.evaluate({ owner, submissionId, check: CHECK, answer: CORRECT });
  }
  const ids = async (owner) => (await store.outcomesFor(owner, CHECK.checkId)).map((outcome) => outcome.submissionId);
  assert.deepEqual(await ids(OWNER), ['personal']);
  assert.deepEqual(await ids(company), ['company']);
  assert.deepEqual(await ids(colleague), ['colleague']);
  assert.deepEqual(await ids({ ...OWNER, workspaceId: 'ws_other' }), []);
  assert.deepEqual(await store.outcomesFor(OWNER, 'another_check'), []);
});

test('editing the submitted answer cannot rewrite the recorded evidence', async () => {
  const { store, svc } = makeService();
  const answer = { steps: [{ choiceIndex: 0 }] };
  await svc.evaluate({ owner: OWNER, submissionId: 's1', check: CHECK, answer });
  answer.steps[0].choiceIndex = 2;
  const [record] = await store.outcomesFor(OWNER, CHECK.checkId);
  assert.deepEqual(record.answer, { steps: [{ choiceIndex: 0 }] });
});

test('editing a returned answer cannot change the next history read', async () => {
  const { store, svc } = makeService();
  await svc.evaluate({ owner: OWNER, submissionId: 's1', check: CHECK, answer: { selections: [1] } });
  const [first] = await store.outcomesFor(OWNER, CHECK.checkId);
  first.answer.selections.push(2);
  const [second] = await store.outcomesFor(OWNER, CHECK.checkId);
  assert.deepEqual(second.answer, { selections: [1] });
});

test('mutating the original or returned key cannot change a later verdict', async () => {
  const { store, svc } = makeService();
  const key = { selections: [2] };
  store.setAnswerKey(CHECK.conceptId, { checkId: CHECK.checkId, sourceVersion: CHECK.sourceVersion, key });
  key.selections[0] = 0;
  const read = await store.answerKey(CHECK);
  assert.deepEqual(read.key, { selections: [2] });
  read.key.selections[0] = 1;
  const result = await svc.evaluate({ owner: OWNER, submissionId: 's1', check: CHECK, answer: { selections: [2] } });
  assert.equal(result.passed, true);
});

test('in-flight edits cannot move an answer or mix the key and points of different checks', async () => {
  const { store } = makeService();
  const at = '2026-12-01T10:00:00.000Z';
  const svc = new EvaluationService(store, () => new Date(at));
  const business = { uid: 'uid_learner_2', workspaceId: 'ws_company' };
  const nested = (choice) => ({ steps: [{ answers: [choice] }] });
  for (const [checkId, choice, points] of [['A', 2, 7], ['B', 3, 10]]) {
    store.setAnswerKey(CHECK.conceptId, { checkId, sourceVersion: CHECK.sourceVersion, key: nested(choice) });
    store.setCriteria(CHECK.conceptId, CHECK.sourceVersion, checkId, { criteriaVersion: checkId, points, passThreshold: 1 });
  }
  const input = {
    owner: { ...OWNER }, submissionId: 'original', check: { ...CHECK, checkId: 'A' },
    answer: nested(0), claim: { claimedPass: true, claimedScore: 7 },
  };
  const pending = svc.evaluate(input);
  input.owner.workspaceId = business.workspaceId;
  input.owner.uid = business.uid;
  input.check.checkId = 'B';
  input.answer.steps[0].answers[0] = 2;
  input.claim.claimedPass = false;
  Object.assign(input, { submissionId: 'edited', owner: business, check: { ...CHECK, checkId: 'B' },
    answer: nested(2), claim: { claimedPass: false, claimedScore: 0 } });

  const result = await pending;
  assert.deepEqual(result, { submissionId: 'original', checkId: 'A', criteriaVersion: 'A', points: 7,
    awarded: 0, passed: false, claimOverruled: true, evaluatedAt: at });
  assert.deepEqual(await store.outcomesFor(OWNER, 'A'), [{ ...result, answer: nested(0) }]);
  assert.deepEqual(await store.outcomesFor(business, 'B'), []);
});

test('a store cannot change the pinned check or its returned answer key during the criteria lookup', async () => {
  const { store } = makeService();
  const key = await store.answerKey(CHECK);
  const criteria = await store.criteriaFor(CHECK);
  store.answerKey = async (check) => {
    check.checkId = 'changed';
    return key;
  };
  store.criteriaFor = async (check) => {
    assert.deepEqual(check, CHECK);
    key.key.choiceIndex = 0;
    return criteria;
  };
  const record = store.recordOutcome.bind(store);
  store.recordOutcome = async (owner, outcome, answer) => {
    await record(owner, outcome, answer);
    criteria.points = 99;
    outcome.points = 99;
  };
  const result = await new EvaluationService(store).evaluate({
    owner: OWNER, submissionId: 's1', check: { ...CHECK }, answer: { choiceIndex: 0 },
  });
  assert.equal(result.passed, false);
  assert.equal(result.points, 10);
  assert.equal(result.checkId, CHECK.checkId);
});

test('invalid submissions stop before any protected lookup and reveal no input details', async () => {
  const { store, svc } = makeService();
  let lookups = 0;
  const read = store.answerKey.bind(store);
  store.answerKey = async (check) => { lookups++; return read(check); };
  const valid = { owner: OWNER, submissionId: 's1', check: CHECK, answer: CORRECT };
  const cyclic = {};
  cyclic.privateValue = cyclic;
  for (const edit of [
    { owner: { ...OWNER, workspaceId: ' ' } }, { owner: { ...OWNER, uid: null } },
    { submissionId: '' }, { check: { ...CHECK, conceptId: '' } }, { check: { ...CHECK, sourceVersion: null } },
    { check: { ...CHECK, checkId: 1 } }, { claim: { claimedPass: 'yes', claimedScore: null } },
    { claim: { claimedPass: false, claimedScore: Infinity } }, { answer: { choiceIndex: NaN } },
    { answer: undefined }, { answer: { privateValue: () => 'privateValue' } }, { answer: cyclic },
  ]) {
    await assert.rejects(svc.evaluate({ ...valid, ...edit }), (error) =>
      ['not_owner', 'unknown_check', 'invalid_submission'].includes(error.code) && error.message === error.code);
  }
  assert.equal(lookups, 0);
  assert.deepEqual(await store.outcomesFor(OWNER, CHECK.checkId), []);
});

test('wrong key versions and invalid grading criteria cannot create an outcome', async () => {
  const { store, svc } = makeService();
  const key = await store.answerKey(CHECK);
  const criteria = await store.criteriaFor(CHECK);
  const submit = () => svc.evaluate({ owner: OWNER, submissionId: 's1', check: CHECK, answer: CORRECT });
  for (const edit of [{ checkId: 'other' }, { sourceVersion: 'stale' }, { key: undefined }]) {
    store.answerKey = async () => ({ ...key, ...edit });
    await assert.rejects(submit, (error) => error.code === 'unknown_check');
  }
  store.answerKey = async () => key;
  for (const edit of [{ criteriaVersion: '' }, { points: 0 }, { passThreshold: NaN }]) {
    store.criteriaFor = async () => ({ ...criteria, ...edit });
    await assert.rejects(submit, (error) => error.code === 'unknown_criteria');
  }
  assert.deepEqual(await store.outcomesFor(OWNER, CHECK.checkId), []);
});

test('unknown check or criteria refused (fail closed)', async () => {
  const { svc } = makeService();
  await assert.rejects(
    () => svc.evaluate({ owner: OWNER, submissionId: 's1', check: { ...CHECK, checkId: 'chk_missing' }, answer: CORRECT }),
    (e) => e.code === 'unknown_check',
  );
  // A check with a key but no criteria is also refused.
  const store2 = new InMemoryEvaluationStore();
  store2.setAnswerKey('c_x', { checkId: 'chk_x', sourceVersion: '1.0.0', key: 'a' });
  const svc2 = new EvaluationService(store2);
  await assert.rejects(
    () => svc2.evaluate({ owner: OWNER, submissionId: 's2', check: { conceptId: 'c_x', sourceVersion: '1.0.0', checkId: 'chk_x' }, answer: 'a' }),
    (e) => e.code === 'unknown_criteria',
  );
});

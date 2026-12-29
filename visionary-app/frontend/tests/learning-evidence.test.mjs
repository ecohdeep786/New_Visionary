import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSessionEvidence } from '../src/services/learningEvidence.js';

const scope = { accountId: 'owner', workspaceId: 'owner:student', sessionId: crypto.randomUUID() };
const pin = { topicId: 'chapter.1', title: 'Charge', digest: 'c'.repeat(64), releaseId: 'reviewed' };
const concept = { conceptId: 'published-topic:' + pin.digest, provider: 'Board', sourceId: pin.releaseId,
  sourceVersion: pin.digest, criteriaVersion: 'published-study-v1' };
const assessment = { id: crypto.randomUUID(), checkId: 'check-1', passed: false };
const lesson = () => ({ version: 1, session: { version: 1, uid: scope.accountId, workspaceId: scope.workspaceId,
  sessionId: scope.sessionId, title: pin.title, publishedTopic: pin, concept, phase: 'explain', status: 'active', revision: 2 },
  publishedLesson: { pin, source: { provider: 'Board', officialUrl: 'https://example.test/topic',
    version: '2026', verifiedOn: '2026-12-01' }, edition: pin.digest, locale: 'en', trail: ['Physics', 'Unit 1', 'Charge'],
    concepts: ['charge'], study: { sourceSection: 'p. 1', explanation: ['Lesson text'], practiceTotal: 1 } },
  effectiveStep: 'explain', resume: null, lastAssessment: assessment });
const estimate = () => ({ version: 1, uid: scope.accountId, workspaceId: scope.workspaceId, replay: false,
  conceptId: concept.conceptId, sourceVersion: pin.digest, criteriaVersion: concept.criteriaVersion,
  modelVersion: 'bkt-v1', revision: 2, lastSequence: 2, pKnown: 0.36, lastReceiptId: assessment.id,
  lastReceiptDigest: 'private-digest', assessedCount: 2 });
const read = options => readSessionEvidence(scope, { getAccountId: () => scope.accountId, resume: async () => lesson(), ...options });
const absent = () => { throw Object.assign(new Error('absent'), { status: 404 }); };

test('Progress separates an unsubmitted answer from checks and never projects reading or self-reviews', async () => {
  const view = lesson();
  delete view.lastAssessment;
  const load = () => read({ resume: async () => view, knowledge: assert.fail });
  assert.equal((await load()).result, 'none');
  Object.assign(view.session, { phase: 'check', check: { checkId: 'a', optionCount: 2 } });
  view.question = { checkId: 'a', prompt: 'private prompt', options: ['A', 'B'] };
  view.effectiveStep = 'check';
  view.resume = { version: 1, revision: 1, teachingRevision: 2, step: 'check', position: { anchor: 'lesson-view', offset: 0 },
    updatedAt: new Date().toISOString(), answerDraft: { checkId: 'a', selection: 1 } };
  const evidence = await load();
  assert.equal(evidence.result, 'draft');
  assert.doesNotMatch(JSON.stringify(evidence), /selection|private prompt|Lesson text/);
});

test('failed check is retained without an estimate, retry sends only immutable references and reopens on another client', async () => {
  const writes = [];
  const knowledge = async (path, options) => {
    if (path === 'project') {
      writes.push(options.body);
      return { ...estimate(), replay: writes.length > 1 };
    }
    assert.ok(path.startsWith('projections?'));
    assert.equal(new URLSearchParams(path.split('?')[1]).get('sourceVersion'), pin.digest);
    if (!writes.length) absent();
    return estimate();
  };
  const first = await read({ knowledge });
  assert.equal(first.result, 'review');
  assert.equal(first.estimate, null);
  assert.equal(first.updateReceipt, assessment.id);
  assert.equal(writes.length, 0);
  const saved = await read({ knowledge, updateReceipt: first.updateReceipt });
  await read({ knowledge, updateReceipt: first.updateReceipt });
  const second = await read({ knowledge });
  assert.deepEqual(saved, second);
  assert.deepEqual(second.estimate, { percent: 36, count: 2, model: 'bkt-v1', revision: 2 });
  assert.equal(second.updateReceipt, null);
  assert.doesNotMatch(JSON.stringify(second), /digest|Lesson text|selection/);
  const expected = { version: 1, sessionId: scope.sessionId, receiptId: assessment.id, commandId: assessment.id };
  assert.deepEqual(writes, [expected, expected]);
});

test('practice counts and due review come from confirmed practice evidence, separate from a passed check', async () => {
  const view = lesson();
  view.session.phase = 'check_passed';
  view.lastAssessment = { ...assessment, passed: true };
  view.practice = { round: 1, total: 1, question: null };
  view.practiceEvidence = [{ questionId: 'p-1', passed: false, assessedAt: new Date().toISOString() }];
  view.practiceReview = { due: true, dueAt: new Date().toISOString() };
  view.resume = { version: 1, revision: 1, teachingRevision: 2, step: 'practice', position: { anchor: 'lesson-view', offset: 0 },
    updatedAt: new Date().toISOString(), practice: { round: 1 } };
  view.effectiveStep = 'practice';
  const result = await read({ resume: async () => view, knowledge: estimate });
  assert.equal(result.result, 'passed');
  assert.deepEqual(result.practice, { count: 1, correct: 0, due: true });
});

test('withdrawn, cancelled, wrong owner, workspace, session, edition or replaced assessment cannot project', async () => {
  const changed = [
    view => { view.session.uid = 'other'; }, view => { view.session.workspaceId = 'other'; },
    view => { view.session.sessionId = crypto.randomUUID(); }, view => { view.session.status = 'cancelled'; delete view.lastAssessment; },
    view => { view.session.concept = { ...concept, sourceVersion: 'b'.repeat(64) }; },
    view => { view.lastAssessment = { ...assessment, id: crypto.randomUUID() }; }, absent,
  ];
  for (const change of changed) {
    let calls = 0;
    await assert.rejects(read({ resume: async () => { const view = lesson(); change(view); return view; },
      knowledge: () => { calls++; return estimate(); }, updateReceipt: assessment.id }));
    assert.equal(calls, 0);
  }
});

test('changed owner on empty projection, mismatched scope, bad counts, unavailable service and cancellation fail closed', async () => {
  let uid = scope.accountId;
  await assert.rejects(read({ getAccountId: () => uid, knowledge: () => { uid = 'other'; absent(); } }));
  for (const fields of [{ workspaceId: 'other' }, { sourceVersion: 'other' }, { assessedCount: 3 }, { mastered: true }]) {
    await assert.rejects(read({ knowledge: () => ({ ...estimate(), ...fields }) }));
  }
  await assert.rejects(read({ knowledge: () => { throw Object.assign(new Error('unavailable'), { status: 503 }); } }));
  const controller = new AbortController();
  await assert.rejects(read({ signal: controller.signal, knowledge: (_, options) => {
    assert.equal(options.signal, controller.signal);
    controller.abort();
    return estimate();
  } }), { name: 'AbortError' });
});

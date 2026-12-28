import assert from 'node:assert/strict';
import test from 'node:test';
import { classroomClient, confirmedSubmissionChange } from '../src/services/classroomClient.js';

const [classId, assignmentId, submissionId, questionId] = Array.from({ length: 4 }, () => crypto.randomUUID());
const time = '2026-12-01T00:00:00Z';
const assignment = { assignmentId, version: 2, draftRevision: 3, title: 'Fractions', instructions: 'Explain.',
  maxPoints: 10, publishedAt: time, dueDate: null, rubric: [] };
const envelope = role => ({ uid: 'member', workspaceId: 'personal', role, version: 1 });
const adapter = (request, role = 'learner', active = () => true) => classroomClient({
  personId: 'member', workspaceId: 'personal', role: role === 'teacher' ? 'teacher' : 'student',
}, active, () => 'member', request);
function attempts(from) {
  return { history: Array.from({ length: Math.min(10, from) }, (_, index) => ({
    revision: from - index, answer: 'Answer ' + (from - index), submittedAt: time, assignmentVersion: 2,
    review: { decision: 'returned', feedback: 'Feedback ' + (from - index), releasedAt: time,
      points: null, maxPoints: 10, rubricScores: [] },
  })), ...(from > 10 && { historyBeforeRevision: from - 9 }) };
}
function view(role = 'learner', revision = 21) {
  return { ...envelope(role), assignment, currentAssignmentVersion: 3,
    classroom: { classId, name: 'Math', subject: '', teacherName: 'Teacher', teacherDevice: 'laptop',
      createdAt: time, ...(role === 'teacher' && { joinCode: '12345678' }) },
    learnerName: role === 'teacher' ? 'Student' : null, learnerPhoto: role === 'teacher' ? '' : null,
    draft: null, reviewDraft: null, submission: { submissionId, revision, state: 'returned' }, ...attempts(revision) };
}
const page = (from = 11, role = 'learner') => ({ ...envelope(role), classroomId: classId, assignmentId,
  assignmentVersion: 2, submissionId, currentRevision: 21, ...attempts(from) });

test('both roles read 21 attempts in order without changing the latest response or grade', async () => {
  for (const role of ['learner', 'teacher']) {
    const paths = [];
    const { signal } = new AbortController();
    const client = adapter(async (path, options) => {
      paths.push(path);
      assert.equal(options.accountId, 'member');
      options.beforeSend();
      assert.equal(options.body, undefined);
      assert.equal(options.method ?? 'GET', 'GET');
      assert.equal(options.signal, signal);
      return paths.length === 1 ? view(role) : page(paths.length === 2 ? 11 : 1, role);
    }, role);
    const work = await client.submission(submissionId, signal);
    const initial = structuredClone(work);
    const next = await client.submissionHistory(work, work.historyBeforeRevision, signal);
    const oldest = await client.submissionHistory(work, next.historyBeforeRevision, signal);
    assert.deepEqual(work, initial);
    assert.deepEqual(next, attempts(11));
    assert.deepEqual(oldest, attempts(1));
    assert.equal(oldest.history[0].review.feedback, 'Feedback 1');
    const path = '/workspaces/personal/submissions/' + submissionId;
    assert.deepEqual(paths, [path, path + '/history?beforeRevision=12&currentRevision=21',
      path + '/history?beforeRevision=2&currentRevision=21']);
  }
});

test('legacy reads stay usable and only a valid server hint can offer more submissions', async () => {
  const legacy = view();
  delete legacy.historyBeforeRevision;
  assert.deepEqual(await adapter(async () => legacy).submission(submissionId), legacy);
  const client = adapter(() => assert.fail('must reject before network'));
  for (const original of [legacy, view('learner', 10), view('teacher'), { ...view(), workspaceId: 'other' }])
    await assert.rejects(client.submissionHistory(original, 12), { status: 404 });
  for (const before of [undefined, null, '12', 1, 2.5, 11, 13, 22])
    await assert.rejects(client.submissionHistory(view(), before), { status: 404 });
  for (const patch of [{ historyBeforeRevision: null }, { historyBeforeRevision: '12' },
    { historyBeforeRevision: 11 }, { history: attempts(20).history }, { history: view().history.slice(1) }])
    await assert.rejects(adapter(async () => ({ ...view(), ...patch })).submission(submissionId), { status: 503 });
});

test('older pages reject mixed identities, skipped revisions, stale versions, drafts and unreleased feedback', async () => {
  for (const patch of [{ uid: 'elsewhere' }, { workspaceId: 'other' }, { role: 'teacher' }, { submissionId: classId },
    { classroomId: assignmentId }, { assignmentId: classId }, { assignmentVersion: 3 }, { currentRevision: 22 },
    { draft: { answer: 'private' } }, { historyBeforeRevision: undefined }, { historyBeforeRevision: 3 },
    { history: [] }, { history: page().history.slice(1) }, { history: page().history.concat(attempts(1).history) }])
    await assert.rejects(adapter(async () => ({ ...page(), ...patch })).submissionHistory(view(), 12), { status: 503 });
  for (const patch of [{ revision: 12 }, { revision: 10 }, { assignmentVersion: 1 }, { answer: '' },
    { reviewDraft: {} }, { review: { ...page().history[0].review, decision: 'draft' } },
    { review: { ...page().history[0].review, releasedAt: null } }, { review: { ...page().history[0].review, draft: 'private' } }]) {
    const reply = page();
    Object.assign(reply.history[0], patch);
    await assert.rejects(adapter(async () => reply).submissionHistory(view(), 12), { status: 503 });
  }
  const end = page(1);
  await assert.rejects(adapter(async () => ({ ...end, historyBeforeRevision: 1 })).submissionHistory(view(), 2), { status: 503 });
});

test('an eleventh written answer must match the original published questions', async () => {
  const work = view('learner', 11);
  work.assignment = { ...assignment, checks: [{ id: questionId, prompt: 'Why?' }] };
  const reply = { ...page(1), currentRevision: 11 };
  for (const row of [...work.history, ...reply.history]) {
    row.answer = '';
    row.responses = [{ questionId, text: 'One half' }];
  }
  const client = adapter(async path => path.includes('/history?') ? reply : work);
  const initial = await client.submission(submissionId);
  const last = await client.submissionHistory(initial, 2);
  assert.equal(last.history[0].responses[0].text, 'One half');
  reply.history[0].responses[0].questionId = assignmentId;
  await assert.rejects(client.submissionHistory(initial, 2), { status: 503 });
});

test('lost membership, changed session and conflicting revision never yield older work', async () => {
  let active = true;
  const client = adapter(async () => { active = false; return page(); }, 'learner', () => active);
  await assert.rejects(client.submissionHistory(view(), 12), { status: 404 });
  for (const status of [403, 404, 409]) {
    const denied = adapter(async () => { throw Object.assign(new Error('Unavailable'), { status }); });
    await assert.rejects(denied.submissionHistory(view(), 12), { status });
  }
});

test('a successful submit can already have released feedback when its receipt is checked', async () => {
  const previous = view('learner', 0);
  previous.submission.state = 'draft';
  const receipt = { id: submissionId, revision: 1, state: 'submitted' };
  const work = view('learner', 1);
  const client = adapter(async () => work);
  for (const state of ['returned', 'graded', 'submitted']) {
    work.submission.state = state;
    const answer = work.history[0];
    if (state === 'graded') Object.assign(answer.review, { decision: state, points: 10 });
    if (state === 'submitted') answer.review = null;
    const confirmed = await confirmedSubmissionChange(client, previous, receipt, 'submitted');
    assert.deepEqual(confirmed, { item: answer, state });
  }
  for (const patch of [{ id: classId }, { revision: 2 }, { state: 'graded' }]) {
    await assert.rejects(confirmedSubmissionChange(client, previous, { ...receipt, ...patch }, 'submitted'), { status: 503 });
  }
});

test('a rapid resubmission confirms the returned review on the original attempt only', async () => {
  const original = view('teacher', 1);
  original.submission.state = 'submitted';
  original.history[0].review = null;
  const receipt = { id: submissionId, revision: 1, state: 'returned' };
  for (const count of [2, 10, 11, 20, 21]) {
    const current = view('teacher', count);
    current.submission.state = 'submitted';
    current.history[0].review = null;
    let reads = 0;
    const client = adapter(async path => {
      if (!path.includes('/history?')) return current;
      reads++;
      const before = (count % 10 || 10) + 1;
      assert.ok(path.endsWith('/history?beforeRevision=' + before + '&currentRevision=' + count));
      return { ...page(before - 1, 'teacher'), currentRevision: count };
    }, 'teacher');
    const checked = await confirmedSubmissionChange(client, original, receipt, 'returned');
    assert.equal(checked.item.review.feedback, 'Feedback 1');
    assert.equal(checked.state, 'submitted');
    assert.equal(reads, Number(count > 10));
  }
  const wrong = view('teacher', 2);
  wrong.history[1].review = null;
  await assert.rejects(confirmedSubmissionChange(adapter(async () => wrong, 'teacher'), original, receipt, 'returned'), { status: 503 });
  const legacy = view('teacher', 11);
  delete legacy.historyBeforeRevision;
  await assert.rejects(confirmedSubmissionChange(adapter(async () => legacy, 'teacher'), original, receipt, 'returned'), { status: 409 });
});

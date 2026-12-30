import test from 'node:test';
import assert from 'node:assert/strict';
import { liveClasswork } from '../src/services/studentLiveWorkspace.js';
import { classroomClient, classroomLink } from '../src/services/classroomClient.js';

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const physics = { classId: id(1), name: 'Physics' };
const math = { classId: id(2), name: 'Maths' };
const assignment = (n, title, dueDate, state = null) => ({
  assignmentId: id(n), submissionId: state ? id(n + 50) : null, version: 1, title, dueDate, state,
});
const page = (items, nextAfter = null) => ({ items, pending: [], nextAfter });
const detail = (classroom, assignments, nextAfter = null) => ({ classroom, assignments, nextAfter });
const view = (item, classroom, releasedAt) => ({
  classroom,
  assignment: { assignmentId: item.assignmentId, version: item.version },
  submission: { submissionId: item.submissionId, revision: 2, state: item.state },
  history: [{ revision: 2, answer: 'private response', review: {
    decision: 'graded', feedback: 'private review', points: 87, maxPoints: 100, rubricScores: [], releasedAt,
  } }],
});

function fixture(client, locale = 'en') {
  const routes = [];
  const controller = new AbortController();
  const context = { accountId: 'student1', workspaceId: 'personal', locale, signal: controller.signal,
    currentAccount: () => 'student1', current: () => true, navigate: path => routes.push(path) };
  const run = action => liveClasswork(action, context, (scope, active, account) => {
    assert.deepEqual(scope, { personId: 'student1', workspaceId: 'personal', role: 'student' });
    assert.equal(account(), scope.personId);
    assert.ok(active());
    return client;
  });
  return { run, routes, controller, context };
}

test('classes enumerates only approved classes, following cursors without fetching work', async () => {
  const cursors = [];
  const { run, routes, context } = fixture({
    list: async (after, signal) => {
      assert.equal(signal, context.signal);
      cursors.push(after);
      return after ? page([math]) : { ...page([physics], physics.classId), pending: [{ name: 'Not approved' }] };
    },
  });
  assert.equal(await run('classes'), 'You’re in Physics, Maths.');
  assert.deepEqual(cursors, [null, physics.classId]);
  assert.deepEqual(routes, []);
});

test('due uses the earliest actionable deadline across classes and pages, without opening on a question', async () => {
  const first = { ...assignment(10, 'Revise fractions', '2026-12-30', 'returned'), dueTime: '09:00 Asia/Kolkata' };
  const { run, routes, context } = fixture({
    list: async () => page([physics, math]),
    detail: async (room, after, signal) => {
      assert.equal(signal, context.signal);
      if (room === physics.classId) return detail(physics, [
        assignment(3, 'No date', null), assignment(4, 'Submitted', '2026-01-01', 'submitted'),
        assignment(5, 'Graded', '2026-01-01', 'graded'),
        { ...assignment(6, 'Closed', '2026-01-01'), lifecycle: { state: 'closed', released: true } },
        { ...assignment(7, 'Excused', '2026-01-01'), workMark: 'excused' },
        { ...assignment(8, 'Capacitance', first.dueDate), dueTime: '09:00 Europe/London' },
      ]);
      return after ? detail(math, [first]) : detail(math, [assignment(9, 'Algebra', '2027-01-03')], id(9));
    },
  });
  assert.match(await run('due'), /4 open assignments.*Revise fractions, Maths.*30 Dec 2026.*09:00 Asia\/Kolkata/);
  assert.deepEqual(routes, []);
  assert.match(await run('openDue'), /Opening Revise fractions/);
  assert.deepEqual(routes, [classroomLink(math.classId, { assignment: id(10), submission: id(60) })]);
});

test('unstarted work opens its existing assignment, with no submission ID or start command', async () => {
  const { run, routes } = fixture({
    list: async () => page([physics]),
    detail: async () => detail(physics, [assignment(3, 'Light', '2026-04-30')]),
  }, 'hi');
  assert.match(await run('openDue'), /Light.*तारीख/);
  assert.deepEqual(routes, [classroomLink(physics.classId, { assignment: id(3) })]);
});

test('latest feedback uses confirmed release time, not due date, and keeps reviews and answers private', async () => {
  const older = assignment(3, 'Previous', '2026-06-01', 'graded');
  const recent = assignment(4, 'Forces', '2026-01-01', 'graded');
  const { run, routes, context } = fixture({
    list: async () => page([physics, math]),
    detail: async room => room === physics.classId ? detail(physics, [older,
      { ...assignment(5, 'Excused', null, 'graded'), workMark: 'excused' },
      assignment(6, 'Redo', null, 'returned')]) : detail(math, [recent]),
    submission: async (submissionId, signal) => {
      assert.equal(signal, context.signal);
      if (submissionId === older.submissionId) return view(older, physics, '2026-10-10T15:30:00Z');
      assert.equal(submissionId, recent.submissionId);
      return view(recent, math, '2026-10-10T16:00:00Z');
    },
  });
  const summary = await run('feedback');
  assert.match(summary, /feedback on 2 assignments.*latest.*Forces, Maths/);
  assert.deepEqual(routes, []);
  const spoken = await run('openFeedback');
  assert.match(spoken, /Opening.*Forces/);
  assert.doesNotMatch(summary + spoken, /private|Previous|87|100|dashboard|00000/);
  assert.deepEqual(routes, [classroomLink(math.classId, { assignment: id(4), submission: id(54) })]);
});

test('missing or changed releases never navigate or reveal unconfirmed item details', async () => {
  const item = assignment(8, 'Secret', null, 'graded');
  for (const change of [
    result => { result.history[0].revision = 1; },
    result => { result.workMark = 'excused'; },
    result => { result.assignment.version++; },
    result => { result.classroom = math; },
    result => { result.history[0].review.releasedAt = 'unknown'; },
  ]) {
    const result = view(item, physics, '2026-10-10T15:30:00Z');
    change(result);
    const { run, routes } = fixture({ list: async () => page([physics]), detail: async () => detail(physics, [item]),
      submission: async () => result });
    assert.match(await run('openFeedback'), /try again/);
    assert.deepEqual(routes, []);
  }
});

test('empty, pending, undated, and no feedback states stay distinct, including Bengali replies', async () => {
  const empty = fixture({ list: async () => page([]) });
  assert.match(await empty.run('classes'), /no active classes/);
  const pending = fixture({ list: async () => ({ ...page([]), pending: [math] }) });
  assert.match(await pending.run('due'), /waiting for approval/);
  const { run, routes, context } = fixture({ list: async () => page([math]),
    detail: async () => detail(math, [assignment(3, 'Homework', null)]) });
  assert.match(await run('openDue'), /no due date/);
  context.locale = 'bn';
  assert.match(await run('openFeedback'), /মতামত/);
  assert.deepEqual(routes, []);
});

test('denial, interrupted pages, repeated cursors and cross-class results never reveal a partial winner', async () => {
  for (const mode of ['denied', 'partial', 'repeat', 'cross-class']) {
    const { run, routes } = fixture({
      list: async () => page([physics, math]),
      detail: async room => {
        if (room === physics.classId) return detail(physics, [assignment(3, 'Secret', '2026-09-01')]);
        if (mode === 'cross-class') return detail(physics, []);
        if (mode === 'repeat') return detail(math, [], id(4));
        throw Object.assign(new Error('Secret'), { status: mode === 'denied' ? 403 : 503 });
      },
    });
    const result = await run('openDue');
    assert.match(result, mode === 'denied' ? /can’t access/ : /try again/);
    assert.doesNotMatch(result, /Secret/);
    assert.deepEqual(routes, []);
  }
});

test('account changes, workspace changes and aborts silence stale results, unknown actions do not read', async () => {
  for (const mode of ['account', 'workspace', 'abort']) {
    let calls = 0;
    let account = 'student1';
    let current = true;
    const { run, context, routes, controller } = fixture({
      list: async () => { calls++; return page([physics]); },
      detail: async () => {
        if (mode === 'account') account = 'other';
        if (mode === 'workspace') current = false;
        if (mode === 'abort') controller.abort();
        return detail(physics, [assignment(3, 'Secret', '2026-09-01')]);
      },
    });
    context.currentAccount = () => account;
    context.current = () => current;
    assert.equal(await run('https://example.invalid'), null);
    assert.equal(await run('openDue'), null);
    assert.equal(await run('classes'), null);
    assert.equal(calls, 1);
    assert.deepEqual(routes, []);
  }
});

test('the real client rejects a mismatched private response from an injected transport', async () => {
  const { context, routes } = fixture({});
  const result = await liveClasswork('openDue', context, (scope, active, account) =>
    classroomClient(scope, active, account, async (path, options) => {
      assert.equal(path, '/workspaces/personal/classes');
      assert.equal(options.accountId, context.accountId);
      assert.equal(options.signal, context.signal);
      assert.equal(options.method, undefined);
      return { version: 1, uid: 'other', workspaceId: 'personal', role: 'learner', ...page([]) };
    }));
  assert.match(result, /try again/);
  assert.deepEqual(routes, []);
});

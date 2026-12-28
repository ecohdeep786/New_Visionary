import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';
import * as updates from '../src/components/dashboard/classroomUpdates.js';

const classId = crypto.randomUUID(), assignmentId = crypto.randomUUID();
const actor = { uid: 'learner-a', workspaceId: 'school', role: 'learner' };
const status = (state, revision) => ({ state, revision, released: true });
const handout = { ...actor, classroom: { classId }, assignmentId, lifecycle: status('open', 1),
  published: { version: 4, title: 'Private classwork' } };
const submission = { ...actor, classroom: { classId }, assignment: { assignmentId, version: 2 },
  lifecycle: status('open', 1), submission: { revision: 0, state: 'draft' }, draft: { answer: 'Saved text' } };
const detail = { classroom: { classId }, assignments: [] };
const study = { classId, assignmentId, draft: { question: 'Saved private question' } };

function monitor(data, read) {
  const scheduled = [], calls = [], denials = [];
  let current = data;
  const schedule = (delay, run, options) => {
    const job = { delay, run, ...options };
    scheduled.push(job);
    return () => { job.cancelled = true; };
  };
  const client = {
    async detail(id) { calls.push(['class', id]); return detail; },
    async assignment(id, signal) { calls.push(['assignment', id]); return read(signal); },
  };
  const stop = updates.watchClassroomAccess(client, classId, error => denials.push(error.status), schedule, null,
    { data, onLifecycle: lifecycle => { current = updates.applyAssignmentLifecycle(current, data, lifecycle); } });
  return { scheduled, calls, denials, stop, current: () => current, run: () => scheduled.at(-1).run() };
}

test('the open handout, response and private study revalidate one assignment even beyond page one', async () => {
  for (const data of [{ detail, assignment: handout }, { detail, submission }, { detail, submission, study }]) {
    let reply = { ...handout, lifecycle: status('closed', 2), published: { title: 'Never import refreshed content' } };
    const watcher = monitor(data, async () => reply);
    assert.equal(watcher.scheduled[0].delay, 8000);
    await watcher.run();
    assert.deepEqual(watcher.calls, [['assignment', assignmentId]]);
    const updated = watcher.current();
    const key = data.assignment ? 'assignment' : 'submission';
    assert.deepEqual(updated[key].lifecycle, status('closed', 2));
    assert.equal(updated[key].draft, data[key].draft);
    assert.equal(updated[key].assignment, data[key].assignment);
    assert.equal(updated[key].published, data[key].published);
    assert.equal(updated.study, data.study);
    assert.equal(updated.detail, detail);
    reply = handout;
    await watcher.run();
    assert.equal(watcher.current(), updated);
    reply = { ...handout, lifecycle: status('open', 3) };
    await watcher.run();
    assert.deepEqual(watcher.current()[key].lifecycle, status('open', 3));
    assert.equal(watcher.calls.length, 3);
    watcher.stop();
  }
});

test('archiving work with no submission removes the open editor or private study despite active enrollment', async () => {
  for (const data of [{ detail, submission }, { detail, submission, study }]) {
    const watcher = monitor(data, async () => { throw Object.assign(Error(), { status: 404 }); });
    await watcher.run();
    assert.deepEqual(watcher.denials, [404]);
    assert.equal(watcher.scheduled.length, 1);
    assert.deepEqual(watcher.calls, [['assignment', assignmentId]]);
    watcher.stop();
  }
});

test('assignment checks retain backoff, ignore responses after navigation and reject a different class', async () => {
  let respond;
  const watcher = monitor({ detail, submission }, async signal => {
    if (!respond) throw Object.assign(Error(), { status: 429 });
    return new Promise(resolve => { respond = () => { assert.equal(signal.aborted, true); resolve({ ...handout, lifecycle: status('closed', 2) }); }; });
  });
  await watcher.run();
  assert.equal(watcher.scheduled[1].delay, 60000);
  assert.equal(watcher.scheduled[1].backoff, true);
  respond = true;
  const check = watcher.run();
  watcher.stop();
  respond();
  await check;
  assert.equal(watcher.current().submission, submission);
  assert.equal(watcher.scheduled.length, 2);
  const mismatch = monitor({ detail, submission }, async () => ({ ...handout, classroom: { classId: crypto.randomUUID() } }));
  await mismatch.run();
  assert.equal(mismatch.denials.length, 1);
  mismatch.stop();
});

test('an assignment change cannot cross learners, workspaces, classrooms, assignments or a legacy page', () => {
  const original = { detail, submission };
  for (const change of [{ uid: 'other' }, { workspaceId: 'other' }, { role: 'teacher' }, { lifecycle: undefined },
    { classroom: { classId: crypto.randomUUID() } }, { assignment: { assignmentId: crypto.randomUUID() } }]) {
    const current = { detail, submission: { ...submission, ...change } };
    assert.equal(updates.applyAssignmentLifecycle(current, original, status('closed', 2)), current);
  }
});

test('older classrooms and unselected rooms keep the single class access check', async () => {
  for (const data of [{ detail }, { detail, submission: { ...submission, lifecycle: undefined } }, { detail, assignment: { ...handout, role: 'teacher' } }]) {
    const watcher = monitor(data, () => assert.fail('unexpected assignment read'));
    await watcher.run();
    assert.deepEqual(watcher.calls, [['class', classId]]);
    assert.equal(watcher.current(), data);
    watcher.stop();
  }
});

test('every learner assignment list refreshes after a release change, never an editor', () => {
  const input = { classId, online: true, tab: 'assignments', view: { data: { detail } } };
  for (const role of ['student', 'professional']) {
    assert.equal(updates.classroomRefreshDelay({ ...input, role }), 8000);
    assert.equal(updates.classroomRefreshDelay({ ...input, role, view: { data: { detail, submission } } }), false);
  }
  assert.equal(updates.classroomRefreshDelay({ ...input, role: 'teacher' }), false);
});

test('only a loaded learner library uses the normal visible-page interval and error backoff', () => {
  const input = { classId, online: true, tab: 'library', role: 'student', view: { data: { detail, library: { items: [] } } } };
  assert.equal(updates.classroomRefreshDelay(input), 8000);
  assert.equal(updates.classroomRefreshDelay({ ...input, role: 'professional' }), 8000);
  for (const change of [{ online: false }, { role: 'teacher' }, { view: { data: { detail } } },
    { view: { data: { ...input.view.data, submission, study } } }]) {
    assert.equal(updates.classroomRefreshDelay({ ...input, ...change }), false);
  }
  assert.equal(updates.classroomRefreshDelay({ ...input, view: { ...input.view, retry: true, failure: { status: 429 } } }), 60000);
});

test('recovery keeps only changed learner text, excluding saved answers, prompts and study choices', () => {
  const saved = { answer: 'Saved', responses: [{ questionId: 'q', text: 'Already saved' }] };
  assert.equal(updates.unsavedLearnerText(saved, saved), '');
  assert.equal(updates.unsavedLearnerText({ ...saved, position: 3 }, saved), '');
  assert.equal(updates.unsavedLearnerText({ ...saved, answer: 'Unsaved answer' }, saved), 'Unsaved answer');
  assert.equal(updates.unsavedLearnerText({ ...saved, responses: [...saved.responses,
    { questionId: 'private-id', prompt: 'Private prompt', text: 'New answer' }] }, saved), 'New answer');
  assert.equal(updates.unsavedLearnerText({ question: 'My private note', choice: 'private choice' }, { question: 'Old' }), 'My private note');
});

test('a mounted learner page applies closure in place, then clears the room and retains only local unsaved text on archival',
  t => verifyRecovery(t, false));
test('an older submissions denial captures unsaved learner text before the editor unmounts',
  t => verifyRecovery(t, true));

async function verifyRecovery(t, fromHistory) {
  const server = await screenServer({
    'hooks/useWorkspace.js': "export const useWorkspace = () => ({ ctx: { role: 'student', locale: 'en', workspaceId: 'school', personId: 'learner-a' } });",
    'lib/AuthContext.jsx': 'export const useAuth = () => ({});',
    'hooks/useClassroomClient.js': 'export const useClassroomClient = () => globalThis.testAssignmentAccess;',
    'hooks/useClassroomLive3d.js': 'export const useClassroomConnection = () => null;',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
  });
  t.after(() => server.close());
  const { default: Classroom } = await server.ssrLoadModule('/src/pages/dashboard/AccountClassroom.jsx');
  const { LearnerTextRecovery, useLearnerTextRecovery } = await server.ssrLoadModule('/src/components/dashboard/classroomUpdates.js');
  const submissionId = crypto.randomUUID();
  const selected = { ...submission, submission: { ...submission.submission, submissionId } };
  let tree, archived = false, classReads = 0, assignmentReads = 0;
  globalThis.testAssignmentAccess = {
    async detail() { classReads++; return { ...detail, role: 'learner' }; },
    async submission() { return selected; },
    async assignment() {
      assignmentReads++;
      if (archived) throw Object.assign(Error('hidden error body'), { status: 404 });
      return { ...handout, lifecycle: status('closed', 2) };
    },
  };
  const root = screenRoot(t);
  const timers = new Map();
  globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  window.setTimeout = (f, ms) => { timers.set(f, ms); return f; };
  window.clearTimeout = f => timers.delete(f);
  t.after(() => { delete globalThis.testAssignmentAccess; delete globalThis.document; });
  function Draft() {
    useLearnerTextRecovery({ dirty: true, saved: { value: selected.draft }, value: { answer: 'My unsaved response' } });
    return null;
  }
  function Harness() {
    const page = Classroom({});
    tree = page.type(page.props);
    const boundary = findElement(tree, el => el.type === LearnerTextRecovery.Provider);
    return boundary ? createElement(boundary.type, { value: boundary.props.value }, createElement(Draft)) : null;
  }
  const router = createMemoryRouter([{ path: '/dashboard/class/:classId', element: createElement(Harness) }], {
    initialEntries: ['/dashboard/class/' + classId + '?assignment=' + assignmentId + '&submission=' + submissionId],
  });
  t.after(() => router.dispose());
  await act(async () => root.render(createElement(RouterProvider, { router })));
  const room = () => findElement(tree, el => el.props?.view?.submission)?.props.view;
  assert.equal(room()?.submission, selected);
  async function tick() {
    assert.equal(timers.size, 1);
    const [[callback, delay]] = timers;
    assert.equal(delay, 8000);
    await act(async () => callback());
  }
  await tick();
  assert.equal(room().submission.lifecycle.state, 'closed');
  assert.equal(room().submission.draft, selected.draft);
  if (fromHistory) {
    const panel = findElement(tree, el => el.props?.view?.submission);
    await act(async () => panel.props.onAccessDenied({ status: 404 }));
  } else {
    archived = true;
    await tick();
  }
  assert.equal(classReads, 1);
  assert.equal(assignmentReads, fromHistory ? 1 : 2);
  assert.equal(timers.size, 0);
  assert.equal(room(), undefined);
  const text = findElement(tree, el => el.type === 'textarea');
  assert.ok(text?.props.readOnly);
  assert.equal(text.props.value, 'My unsaved response');
}

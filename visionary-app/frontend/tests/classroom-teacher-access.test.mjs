import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';
import { checkClassroomAccess } from '../src/components/dashboard/classroomUpdates.js';

const classId = crypto.randomUUID(), assignmentId = crypto.randomUUID();
const teacher = { role: 'teacher', uid: 'teacher-a', workspaceId: 'school' };
const classroom = { classId };
function review(state) {
  return { ...teacher, classroom, assignment: { assignmentId, version: 1 },
    submission: { submissionId: crypto.randomUUID(), state, revision: 1 },
    history: [{ revision: 1, answer: 'Private learner work' }],
    reviewDraft: state === 'submitted' ? { revision: 2, feedback: 'Private teacher draft' } : null };
}

test('an individual teacher review rechecks its submission without replacing edits and disappears after removal', async t => {
  const server = await screenServer({
    'hooks/useWorkspace.js': "export const useWorkspace = () => ({ ctx: { role: 'teacher', locale: 'en', workspaceId: 'school', personId: 'teacher-a' } });",
    'lib/AuthContext.jsx': 'export const useAuth = () => ({});',
    'hooks/useClassroomClient.js': 'export const useClassroomClient = () => globalThis.testTeacherAccess;',
    'hooks/useClassroomLive3d.js': 'export const useClassroomConnection = () => null;',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
  });
  t.after(() => server.close());
  const { default: Classroom } = await server.ssrLoadModule('/src/pages/dashboard/AccountClassroom.jsx');
  const pending = [];
  const selected = review('submitted');
  let tree, latest = selected;
  globalThis.testTeacherAccess = {
    async detail() { return { ...teacher, classroom, assignments: [] }; },
    async list() { return { items: [] }; },
    async reviewQueue() { return { items: [] }; },
    async submission(id, signal) {
      if (id === latest.submission.submissionId && !pending.length) return latest;
      const request = pending.shift();
      request.signal = signal;
      request.id = id;
      return request.promise;
    },
  };
  const root = screenRoot(t);
  const timers = new Map();
  globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  window.setTimeout = (callback, delay) => { timers.set(callback, delay); return callback; };
  window.clearTimeout = callback => timers.delete(callback);
  t.after(() => { delete globalThis.document; delete globalThis.testTeacherAccess; });
  function Harness() {
    const page = Classroom({});
    tree = page.type(page.props);
    return null;
  }
  const link = item => '/dashboard/class/' + classId + '?tab=review&submission=' + item.submission.submissionId;
  const router = createMemoryRouter([{ path: '/dashboard/class/:classId', element: createElement(Harness) }], {
    initialEntries: [link(selected)],
  });
  t.after(() => router.dispose());
  await act(async () => root.render(createElement(RouterProvider, { router })));
  const room = () => findElement(tree, el => el.props?.view?.submission)?.props.view;
  async function poll(delay = 8000) {
    assert.equal(timers.size, 1, 'a visible teacher submission must be reauthorized');
    const [[callback, ms]] = timers;
    assert.equal(ms, delay);
    const request = Promise.withResolvers();
    pending.push(request);
    await act(async () => callback());
    assert.equal(request.id, latest.submission.submissionId);
    return request;
  }
  assert.equal(room()?.submission, selected);
  const check = await poll();
  await act(async () => check.resolve({ ...selected, reviewDraft: { revision: 3, feedback: 'Different device' } }));
  assert.equal(room().submission, selected);
  const busy = await poll();
  await act(async () => busy.reject({ status: 429 }));
  assert.equal(room().submission, selected);
  const late = await poll(60000);
  latest = review('returned');
  await act(async () => router.navigate(link(latest)));
  assert.equal(late.signal.aborted, true);
  await act(async () => late.reject({ status: 404 }));
  assert.equal(room().submission, latest);
  for (const state of ['returned', 'graded', 'submitted']) {
    if (latest.submission.state !== state) {
      latest = review(state);
      await act(async () => router.navigate(link(latest)));
    }
    assert.equal(room().submission, latest);
    const denied = await poll();
    await act(async () => denied.reject({ status: 404 }));
    assert.equal(room(), undefined);
    assert.equal(findElement(tree, el => el.type === 'textarea'), undefined);
    assert.equal(findElement(tree, el => el.props?.blocked)?.props.error.status, 404);
    assert.equal(timers.size, 0);
  }
});

test('a teacher access check rejects a different viewer, classroom, assignment or submission', async () => {
  const submission = review('graded');
  for (const change of [{ uid: 'other' }, { workspaceId: 'other' }, { role: 'learner' },
    { classroom: { classId: crypto.randomUUID() } }, { assignment: { assignmentId: crypto.randomUUID() } },
    { submission: review('graded').submission }]) {
    const client = { submission: async () => ({ ...submission, ...change }), detail: async () => ({ classroom }) };
    const result = await checkClassroomAccess(client, classId, new AbortController().signal, { submission });
    assert.equal(result.denied?.status, 403);
  }
});

test('a denied review save or release reports lost access immediately, while a revision conflict keeps the editor', async t => {
  const server = await screenServer({
    'hooks/useWorkspace.js': 'export const useWorkspace = () => ({ ctx: {} });',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
  });
  t.after(() => server.close());
  const { ClassroomSubmissionPanel } = await server.ssrLoadModule('/src/components/dashboard/ClassroomWorkPanels.jsx');
  const view = review('submitted');
  Object.assign(view.assignment, { title: 'Forces', rubric: [], maxPoints: 10 });
  Object.assign(view.reviewDraft, { points: 8, rubricScores: [] });
  const denials = [];
  let failure = 409, editor, release;
  const reject = async () => { throw Object.assign(Error('private'), { status: failure }); };
  const client = { saveReview: reject, finalize: reject };
  function Harness() {
    const panel = ClassroomSubmissionPanel({ view, client, t: label => label, onAccessDenied: error => denials.push(error.status) });
    const review = findElement(panel, el => el.props?.onPending);
    const form = review.type(review.props);
    editor = findElement(form, el => el.props?.draft?.save).props.draft;
    release = findElement(form, el => el.props?.label === 'Release grade').props.onConfirm;
    return null;
  }
  const root = screenRoot(t);
  const router = createMemoryRouter([{ path: '/', element: createElement(Harness) }]);
  t.after(() => router.dispose());
  await act(async () => root.render(createElement(RouterProvider, { router })));
  await act(async () => release());
  assert.deepEqual(denials, []);
  failure = 403;
  await act(async () => release());
  failure = 404;
  await act(async () => editor.setValue({ ...editor.value, feedback: 'Unsaved teacher comment' }));
  await act(async () => editor.save());
  assert.deepEqual(denials, [403, 404]);
  const delayed = Promise.withResolvers();
  client.finalize = () => delayed.promise;
  let pending;
  await act(async () => { pending = release(); });
  await act(async () => root.render(null));
  await act(async () => { delayed.reject({ status: 404 }); await pending; });
  assert.deepEqual(denials, [403, 404]);
});

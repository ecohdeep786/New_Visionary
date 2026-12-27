import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMemoryRouter, StaticRouterProvider } from 'react-router-dom';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, Panel, copy;
before(async () => {
  server = await screenServer({
    'hooks/useWorkspace.js': 'export const useWorkspace = () => ({ ctx: {} });',
    'components/dashboard/ClassroomCurriculumLibrary.jsx': 'export const AssignedCurriculum = () => null, CurriculumPicker = () => null;',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
  });
  ({ ClassroomSubmissionPanel: Panel } = await server.ssrLoadModule('/src/components/dashboard/ClassroomWorkPanels.jsx'));
  ({ classroomCopy: copy } = await server.ssrLoadModule('/src/lib/classroomCopy.js'));
});
after(() => server.close());

const page = (first, length = 10) => Array.from({ length }, (_, i) => ({
  revision: first - i, assignmentVersion: 3, answer: 'Response #' + (first - i) + '.',
  review: { decision: 'returned', feedback: 'Feedback #' + (first - i) + '.', points: null, maxPoints: 10, rubricScores: [] },
}));
function example() {
  const history = page(22);
  history[0].review = { ...history[0].review, decision: 'graded', points: 8 };
  return {
    uid: 'learner', workspaceId: 'personal', role: 'learner', classroom: { classId: crypto.randomUUID() },
    assignment: { assignmentId: crypto.randomUUID(), version: 3, title: 'Forces', instructions: 'Sketch a force.', rubric: [] },
    submission: { submissionId: crypto.randomUUID(), revision: 22, state: 'graded' },
    currentAssignmentVersion: 3, history, historyBeforeRevision: 13,
  };
}

async function mount(t, initial = example(), locale = 'en', onAccessDenied) {
  const root = screenRoot(t);
  const calls = [], focused = [];
  let tree, refreshes = 0, open = true;
  const text = copy(locale);
  const client = {
    submissionHistory(view, before, signal) {
      const call = { view, before, signal, ...Promise.withResolvers() };
      calls.push(call);
      return call.promise;
    },
  };
  const find = match => findElement(tree, match);
  function Harness({ view }) {
    tree = Panel({ student: view.role === 'learner', view, client, t: text, locale, onAccessDenied, reload: () => { refreshes++; } });
    const heading = find(el => el.type === 'h4' && el.ref);
    if (heading) heading.ref.current = {
      focus: () => focused.push(heading.props.children),
      closest: () => ({ open }), ownerDocument: { activeElement: null, body: null },
    };
    return null;
  }
  const render = view => act(async () => root.render(createElement(Harness, { view })));
  await render(initial);
  const button = () => find(el => el.props?.onClick && el.props.children === text('Show older submissions'));
  const click = async (twice = false) => {
    const action = button();
    assert.ok(action, 'page action inside earlier submissions');
    await act(async () => {
      action.props.onClick();
      if (twice) action.props.onClick();
    });
    return calls.at(-1);
  };
  function html() {
    const router = createMemoryRouter([{ path: '/', element: tree }]);
    try { return renderToStaticMarkup(createElement(StaticRouterProvider, { router, context: { ...router.state }, hydrate: false })); }
    finally { router.dispose(); }
  }
  return { render, button, click, calls, focused, text, refreshes: () => refreshes, html,
    editor: () => find(el => el.props?.onPending), collapse: () => { open = false; } };
}

test('older servers keep the collapsed history and make no extra request', async t => {
  const view = example();
  delete view.historyBeforeRevision;
  const ui = await mount(t, view);
  assert.match(ui.html(), /<details class="v-details"><summary>Earlier submissions<\/summary>/);
  assert.equal(ui.button(), undefined);
  assert.equal(ui.calls.length, 0);
  await ui.render({ ...view, submission: { ...view.submission, revision: 3 }, history: page(3, 3) });
  assert.match(ui.html(), /Earlier submissions \(2\)/);
});

test('the learner loads one page per click, preserving current feedback and focusing the first added heading', async t => {
  const view = example();
  const ui = await mount(t, view);
  assert.match(ui.html(), /<details[^>]*><summary>Earlier submissions \(21\)<\/summary>[\s\S]*Show older submissions[\s\S]*<\/details>/);
  assert.equal(ui.calls.length, 0);
  const first = await ui.click(true);
  assert.equal(ui.calls.length, 1);
  assert.equal(first.view, view);
  assert.equal(first.before, 13);
  assert.match(ui.html(), /aria-busy="true"[^>]*>Loading older submissions…/);
  await act(async () => first.resolve({ history: page(12), historyBeforeRevision: 3 }));
  assert.deepEqual(ui.focused, [ui.text('Submission {number}', { number: 12 })]);
  const last = await ui.click();
  assert.equal(last.view, view);
  assert.equal(last.before, 3);
  ui.collapse();
  await act(async () => last.resolve({ history: page(2, 2) }));
  const html = ui.html();
  assert.equal(ui.focused.length, 1);
  assert.equal(ui.button(), undefined);
  assert.match(html, /Earlier submissions \(21\)/);
  assert.equal(html.split('Feedback #22.').length, 2);
  assert.match(html, /Feedback #22\.[\s\S]*8 of 10 points[\s\S]*Response #22\./);
  assert.deepEqual([...html.matchAll(/Response #(\d+)\./g)].map(m => Number(m[1])), Array.from({ length: 22 }, (_, i) => 22 - i));
  assert.match(html, /Response #1\.[\s\S]*Feedback #1\./);
});

test('a teacher can retry a temporary failure without losing rows or disclosing service errors', async t => {
  const ui = await mount(t, { ...example(), role: 'teacher' });
  const first = await ui.click();
  await act(async () => first.resolve({ history: page(12), historyBeforeRevision: 3 }));
  const second = await ui.click();
  await act(async () => second.reject(Object.assign(Error('private request details'), { status: 503 })));
  assert.doesNotMatch(ui.html(), /private request details/);
  assert.match(ui.html(), /Response #3\.[\s\S]*role="alert"/);
  assert.equal(ui.refreshes(), 0);
  const retry = await ui.click();
  assert.equal(retry.before, 3);
  await act(async () => retry.resolve({ history: page(2, 2) }));
  assert.doesNotMatch(ui.html(), /role="alert"/);
  assert.equal(ui.button(), undefined);
});

test('a revoked learner hands the denial to the page while their unsaved answer is still mounted', async t => {
  const view = example();
  view.submission.state = 'returned';
  view.history[0].review = { ...view.history[0].review, decision: 'returned', points: null };
  view.draft = { revision: 5, step: 'revise', answer: 'My saved response' };
  const calls = [];
  const ui = await mount(t, view, 'en', error => calls.push([error.status, Boolean(ui.editor())]));
  await act(async () => ui.editor().props.onPending(true));
  const pending = await ui.click();
  await act(async () => pending.reject({ status: 404 }));
  assert.deepEqual(calls, [[404, true]]);
  assert.equal(ui.refreshes(), 0);
  assert.equal(ui.editor(), undefined);
  assert.doesNotMatch(ui.html(), /Response #|Feedback #|My saved response/);
});

test('revocation or a conflicting revision clears history until a new authorized view arrives', async t => {
  const ui = await mount(t);
  for (const status of [401, 403, 404, 409, 410]) {
    const view = example();
    await ui.render(view);
    const first = await ui.click();
    await act(async () => first.resolve({ history: page(12), historyBeforeRevision: 3 }));
    const pending = await ui.click();
    await act(async () => pending.reject(Object.assign(Error('private error'), { status })));
    await ui.render({ ...view, lifecycle: { state: 'closed', revision: 2, released: true } });
    assert.doesNotMatch(ui.html(), /Response #|Feedback #|private error|Show older submissions/);
    assert.match(ui.html(), /role="alert"/);
    await ui.render({ ...view, history: page(22) });
    assert.match(ui.html(), /Response #22\./);
    assert.doesNotMatch(ui.html(), /Response #12\./);
  }
  assert.equal(ui.refreshes(), 5);
});

test('account, class, assignment, submission and revision changes abort old reads and discard late results', async t => {
  const original = example();
  const ui = await mount(t, original);
  for (const edit of [
    { uid: 'new' }, { workspaceId: 'different' }, { role: 'teacher' }, { classroom: example().classroom },
    { assignment: example().assignment }, { assignment: { ...original.assignment, version: 4 } },
    { currentAssignmentVersion: 4 }, { lifecycle: { state: 'closed', revision: 2, released: true } },
    { submission: example().submission }, { submission: { ...original.submission, revision: 23 } },
  ]) {
    const pending = await ui.click();
    await ui.render({ ...original, ...edit });
    assert.equal(pending.signal.aborted, true);
    await act(async () => pending.resolve({ history: page(12) }));
    assert.doesNotMatch(ui.html(), /Response #12\./);
    const next = await ui.click();
    await act(async () => next.resolve({ history: page(12), historyBeforeRevision: 3 }));
    await ui.render(original);
    assert.doesNotMatch(ui.html(), /Response #12\./);
  }
  assert.equal(ui.refreshes(), 0);
});

test('a conflict preserves the current review editor while refreshing and a late denial cannot affect the new page', async t => {
  const view = { ...example(), role: 'teacher', reviewDraft: { feedback: 'Saved note', revision: 2 } };
  const ui = await mount(t, view);
  const editor = ui.editor();
  await act(async () => editor.props.onPending(true));
  const stale = await ui.click();
  await act(async () => stale.reject({ status: 409 }));
  assert.equal(ui.editor().key, editor.key);
  assert.equal(ui.editor().props.view, view);
  assert.equal(ui.button(), undefined);
  assert.equal(ui.refreshes(), 1);
  await ui.render({ ...view, history: page(22) });
  assert.equal(ui.editor().key, editor.key);
  const pending = await ui.click();
  await ui.render(example());
  await act(async () => pending.reject({ status: 403 }));
  assert.equal(ui.refreshes(), 1);
  assert.ok(ui.button());
});

test('Hindi and Bengali include the history action, loading status and recovery text', () => {
  for (const locale of ['hi', 'bn']) {
    const t = copy(locale);
    for (const label of ['Earlier submissions', 'Show older submissions', 'Loading older submissions…', 'Could not load older submissions. Try again.']) {
      assert.notEqual(t(label), label);
    }
  }
});

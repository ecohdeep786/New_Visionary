import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMemoryRouter, RouterProvider, StaticRouterProvider } from 'react-router-dom';
import { classroomCopy } from '../src/lib/classroomCopy.js';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, AssignmentDraftPanel, PublishedClasswork, ClassroomSubmissionPanel;
before(async () => {
  server = await screenServer({
    'hooks/useWorkspace.js': 'export const useWorkspace = () => ({ ctx: {} });',
    'components/dashboard/ClassroomCurriculumLibrary.jsx': 'export const AssignedCurriculum = () => null, CurriculumPicker = () => null;',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
  });
  ({ AssignmentDraftPanel, PublishedClasswork, ClassroomSubmissionPanel } =
    await server.ssrLoadModule('/src/components/dashboard/ClassroomWorkPanels.jsx'));
});
after(() => server.close());

const scope = { personId: 'teacher', workspaceId: 'school', role: 'teacher' };
const classroom = { classId: crypto.randomUUID(), name: 'Physics', archived: false };
const assignmentId = crypto.randomUUID(), submissionId = crypto.randomUUID();
const published = { assignmentId, title: 'Which force?', instructions: 'Draw both forces.', version: 3,
  draftRevision: 4, maxPoints: 10, dueDate: null, checks: [], rubric: [] };
const assignment = { assignmentId, classroom, role: 'teacher', published,
  draft: { ...published, title: 'My unpublished draft', practice: [], revision: 5 } };
const lifecycle = (state, revision = 0) => ({ state, revision, released: true });
const review = { decision: 'returned', feedback: 'Show the other arrow.', points: null, maxPoints: 10, rubricScores: [] };
const returned = { role: 'learner', classroom, assignment: published, currentAssignmentVersion: 3,
  submission: { submissionId, revision: 2, state: 'returned' },
  draft: { revision: 3, step: 'review', answer: 'Private correction' },
  history: [{ revision: 2, assignmentVersion: 3, answer: 'Two forces', review },
    { revision: 1, assignmentVersion: 3, answer: 'First attempt', review: { ...review, feedback: 'Check units.' } }] };

function screen(Component, props, locale = 'en') {
  const element = createElement(Component, { scope, locale, t: classroomCopy(locale), ...props });
  const router = createMemoryRouter([{ path: '/', element }]);
  try { return renderToStaticMarkup(createElement(StaticRouterProvider, { router, context: { ...router.state }, hydrate: false })); }
  finally { router.dispose(); }
}
const teacher = (change, locale) => screen(AssignmentDraftPanel, { assignment: { ...assignment, ...change } }, locale);
const learner = (view, locale) => screen(ClassroomSubmissionPanel, { student: true, view }, locale);
const start = state => screen(PublishedClasswork, { student: true, assignment: { assignmentId, published, lifecycle: state, workMark: 'missing' } });

test('only released teacher work offers manual changes, naming the published copy and keeping drafts separate', () => {
  for (const change of [{}, { lifecycle: { ...lifecycle('open'), released: false } },
    { published: null, lifecycle: lifecycle('open') }, { role: 'learner', lifecycle: lifecycle('open') }]) {
    assert.doesNotMatch(teacher(change), /Close assignment|Archive assignment|Restore as closed|Reopen assignment/);
  }
  const open = teacher({ lifecycle: lifecycle('open') });
  assert.match(open, /Close assignment/);
  assert.match(open, /Archive assignment/);
  assert.doesNotMatch(open, /Restore as closed|Reopen assignment/);
  const dialogs = open.match(/<dialog\b[\s\S]*?<\/dialog>/g).filter(d => d.includes('Which force?'));
  assert.equal(dialogs.length, 2);
  for (const dialog of dialogs) {
    assert.match(dialog, /Cancel/);
    assert.doesNotMatch(dialog, /My unpublished draft/);
  }
  const closed = teacher({ lifecycle: lifecycle('closed', 1) });
  assert.match(closed, /Reopen assignment/);
  assert.match(closed, /Archive assignment/);
  assert.doesNotMatch(closed, /Close assignment|Restore as closed/);
  const archived = teacher({ lifecycle: lifecycle('archived', 2) });
  assert.match(archived, /Restore as closed/);
  assert.doesNotMatch(archived, /Reopen assignment|Close assignment|Archive assignment/);
  for (const state of [closed, archived]) {
    assert.match(state, /My unpublished draft/);
    assert.match(state, /<button[^>]*disabled=""[^>]*>Publish version<\/button>/);
  }
  assert.doesNotMatch(open, /<button[^>]*disabled=""[^>]*>Publish version<\/button>/);
});

test('closed and archived work keep attempts, released feedback, private study and a read-only draft', () => {
  for (const state of ['closed', 'archived']) {
    const change = lifecycle(state, 1);
    assert.doesNotMatch(start(change), /Open classwork|can still submit/);
    for (const step of ['review', 'revise']) {
      const html = learner({ ...returned, lifecycle: change, draft: { ...returned.draft, step } });
      assert.match(html, /Show the other arrow/);
      assert.match(html, /Two forces/);
      assert.match(html, /First attempt/);
      assert.match(html, /Check units/);
      assert.match(html, /Private correction/);
      assert.match(html, /Private study/);
      assert.doesNotMatch(html, /Revise answer|Submit revision|Review response|<textarea|Save draft/);
    }
    const teacherReview = screen(ClassroomSubmissionPanel, { view: { ...returned, lifecycle: change, role: 'teacher',
      submission: { submissionId, revision: 2, state: 'submitted' }, draft: null, learnerName: 'Mira',
      reviewDraft: { revision: 1, feedback: 'Check the scale.', points: 9, rubricScores: [] } } });
    assert.match(teacherReview, /Return for revision/);
    assert.match(teacherReview, /Release grade/);
    assert.doesNotMatch(teacherReview, /can submit a revision/);
  }
  for (const change of [undefined, lifecycle('open', 4)]) {
    assert.match(start(change), /Open classwork/);
    assert.match(learner({ ...returned, lifecycle: change }), /Submit revision/);
  }
});

test('both instructions and state labels are localized on teacher and student screens', () => {
  for (const locale of ['hi', 'bn']) {
    for (const state of ['closed', 'archived']) {
      const label = state === 'closed' ? 'Closed' : 'Archived';
      const translated = classroomCopy(locale)(label);
      assert.notEqual(translated, label);
      const html = teacher({ lifecycle: lifecycle(state) }, locale);
      assert.ok(html.includes(translated));
      assert.doesNotMatch(html, /Reopen assignment|Archive assignment|Restore as closed|Students who/);
      assert.doesNotMatch(learner({ ...returned, lifecycle: lifecycle(state) }, locale), /Submissions are closed|assignment is archived/);
    }
  }
});

test('manual changes bind the reviewed version and revision, verify readback and keep dirty drafts intact', async t => {
  const root = screenRoot(t);
  const writes = [];
  let tree, reads = 0, refreshes = 0, fresh = assignment;
  const client = {
    async changeAssignmentLifecycle(id, command) {
      writes.push({ id, ...command });
      return { assignmentId: id, commandId: command.commandId, lifecycle: lifecycle('closed', 9) };
    },
    async assignment(id) { assert.equal(id, assignmentId); reads++; return fresh; },
  };
  function Harness() {
    tree = AssignmentDraftPanel({ scope, assignment: { ...assignment, lifecycle: lifecycle('archived', 8) },
      client, locale: 'en', t: classroomCopy('en'), reload: () => refreshes++ });
    return null;
  }
  const router = createMemoryRouter([{ path: '/', element: createElement(Harness) }]);
  t.after(() => router.dispose());
  await act(async () => root.render(createElement(RouterProvider, { router })));
  const restore = () => findElement(tree, node => node.props?.label === 'Restore as closed')?.props;
  const title = () => findElement(tree, node => node.type === 'input' && node.props.value === 'My unpublished draft');
  assert.ok(restore() && !restore().disabled);
  const confirm = restore().onConfirm;
  await act(async () => { await Promise.all([confirm(), confirm()]); });
  assert.equal(writes.length, 1);
  assert.equal(reads, 1);
  assert.equal(refreshes, 0);
  assert.ok(findElement(tree, node => node.props?.action?.notice));
  const { commandId } = writes[0];
  assert.ok(commandId);
  assert.deepEqual(writes[0], { id: assignmentId, commandId, action: 'restore', expectedRevision: 8, expectedVersion: 3 });
  fresh = { ...assignment, lifecycle: lifecycle('closed', 9) };
  await act(async () => { await restore().onConfirm(); });
  assert.deepEqual(writes[1], writes[0]);
  assert.equal(reads, 2);
  assert.equal(refreshes, 1);
  assert.ok(title());
  await act(async () => title().props.onChange({ target: { value: '' } }));
  const changes = findElement(tree, node => ['Restore as closed', 'Reopen assignment'].includes(node.props?.label));
  assert.ok(changes.props.disabled);
  await act(async () => { await changes.props.onConfirm(); });
  assert.equal(writes.length, 2);
});

test('each explicit action confirms only its own saved state and never assumes restoration reopens work', async t => {
  const root = screenRoot(t);
  const sent = [];
  let tree, receipt, stored, reloads = 0, reads = 0;
  const client = {
    async changeAssignmentLifecycle(id, command) {
      sent.push({ id, ...command });
      return { assignmentId: id, commandId: command.commandId, ...receipt };
    },
    async assignment() { reads++; return stored; },
  };
  const active = { ...assignment, lifecycle: lifecycle('open') };
  function Harness() {
    tree = AssignmentDraftPanel({ scope, assignment: active, client, locale: 'en', t: classroomCopy('en'), reload: () => reloads++ });
    return null;
  }
  const router = createMemoryRouter([{ path: '/', element: createElement(Harness) }]);
  t.after(() => router.dispose());
  await act(async () => root.render(createElement(RouterProvider, { router })));
  const press = async label => {
    const action = findElement(tree, node => node.props?.label === label);
    assert.ok(action && !action.props.disabled, label);
    await act(async () => { await action.props.onConfirm(); });
  };
  receipt = { commandId: crypto.randomUUID(), lifecycle: lifecycle('closed', 1) };
  await press('Close assignment');
  assert.equal(reads, 0);
  assert.equal(reloads, 0);
  receipt = { lifecycle: lifecycle('closed', 1) };
  for (const wrong of [{ assignmentId: crypto.randomUUID() }, { published: { ...published, version: 4 } },
    { lifecycle: lifecycle('open', 1) }, { lifecycle: lifecycle('closed', 2) }, { classroom: { classId: crypto.randomUUID() } }]) {
    stored = { ...assignment, ...receipt, ...wrong };
    await press('Close assignment');
    assert.equal(reloads, 0);
  }
  for (const [label, action, revision, expected] of [
    ['Close assignment', 'close', 0, 'closed'], ['Archive assignment', 'archive', 1, 'archived'],
    ['Restore as closed', 'restore', 2, 'closed'], ['Reopen assignment', 'reopen', 3, 'open'],
    ['Archive assignment', 'archive', 4, 'archived'],
  ]) {
    receipt = { lifecycle: lifecycle(expected, revision + 1) };
    stored = { ...assignment, ...receipt };
    await press(label);
    const { commandId, ...properties } = sent.at(-1);
    assert.deepEqual(properties, { id: assignmentId, action, expectedRevision: revision, expectedVersion: 3 });
    assert.equal(reloads, revision + 1);
    if (action === 'close') assert.ok(sent.every(write => write.commandId === commandId));
    else assert.notEqual(commandId, sent.at(-2).commandId);
  }
});

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMemoryRouter, StaticRouterProvider } from 'react-router-dom';
import { screenServer } from './helpers/reactScreen.mjs';

let server, Study, Submission, copy;
before(async () => {
  server = await screenServer({
    'hooks/useWorkspace.js': 'export const useWorkspace = () => ({ ctx: {} });',
    'components/dashboard/ClassroomCurriculumLibrary.jsx': 'export const AssignedCurriculum = () => null, CurriculumPicker = () => null;',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
  });
  ({ default: Study } = await server.ssrLoadModule('/src/components/dashboard/ClassroomStudyPanel.jsx'));
  ({ ClassroomSubmissionPanel: Submission } = await server.ssrLoadModule('/src/components/dashboard/ClassroomWorkPanels.jsx'));
  ({ classroomCopy: copy } = await server.ssrLoadModule('/src/lib/classroomCopy.js'));
});
after(() => server.close());

const classId = '51bd120f-ad7f-4c93-9c54-e3fb31777b38';
const assignmentId = '927ec3fb-1336-42e9-9aab-8c6126d32de7';
const submissionId = 'a4845d84-a509-4fb0-8ab7-63ef3f6be398';
const review = { decision: 'returned', feedback: 'Show both vectors.', points: null, maxPoints: 10, rubricScores: [] };
const draft = { revision: 0, position: 0, mode: 'question', question: '', choice: null };
const study = { classId, assignmentId, submissionId, assignmentVersion: 3, title: 'Forces', instructions: 'Add the vectors.',
  questions: [], attempts: [], savedVersions: [3], draft };
const submission = { role: 'learner', classroom: { classId }, assignment: { assignmentId, version: 3 },
  submission: { submissionId, revision: 2, state: 'returned' }, draft: { step: 'revise' },
  history: [{ revision: 2, assignmentVersion: 3, answer: 'Net force is zero.', review }] };

function screen(element) {
  const router = createMemoryRouter([{ path: '/', element }], { initialEntries: [{ pathname: '/', state: { practiceFeedback: true } }] });
  try { return renderToStaticMarkup(createElement(StaticRouterProvider, { router, context: { ...router.state }, hydrate: false })); }
  finally { router.dispose(); }
}

function render(overrides, locale = 'en', work = submission) {
  return screen(createElement(Study, { student: true, submission: work, study: { ...study, ...overrides }, t: copy(locale) }));
}

const graded = { ...submission, draft: null, submission: { ...submission.submission, state: 'graded' },
  history: [{ ...submission.history[0], review: { ...review, decision: 'graded', points: 0 } }] };

function workPage(work, locale = 'en') {
  const view = { ...work, assignment: { ...work.assignment, title: 'Forces', instructions: 'Add the vectors.', rubric: [] } };
  return screen(createElement(Submission, { student: true, view, locale, t: copy(locale) }));
}

test('a returned answer offers revision ahead of private study and keeps both editor steps intact', () => {
  for (const step of ['revise', 'review']) {
    const work = { ...submission, draft: { step, revision: 2, answer: 'My unfinished correction' } };
    const page = workPage(work);
    assert.match(page, /Show both vectors[\s\S]*Revise answer[\s\S]*Private study/);
    assert.match(page, /My unfinished correction/);
    assert.doesNotMatch(page, /Practice this feedback|Review my work/);
    assert.doesNotMatch(workPage(work, 'hi'), /Revise answer/);
    assert.doesNotMatch(workPage(work, 'bn'), /Revise answer/);
  }
  assert.doesNotMatch(workPage({ ...submission, draft: null }), /Revise answer/);
});

test('both teacher decisions identify the assignment independently of the surrounding sentence', () => {
  const title = 'Where does the field vanish?';
  const view = { ...submission, role: 'teacher', learnerName: 'Sam', draft: null,
    assignment: { ...submission.assignment, title, instructions: 'Find the position.', maxPoints: 10, rubric: [] },
    submission: { ...submission.submission, state: 'submitted' },
    history: [{ ...submission.history[0], review: null }],
    reviewDraft: { feedback: 'Good reasoning.', points: 8, rubricScores: [], revision: 1 } };
  for (const locale of ['en', 'hi', 'bn']) {
    const html = screen(createElement(Submission, { view, student: false, locale, t: copy(locale) }));
    const dialogs = (html.match(/<dialog\b[\s\S]*?<\/dialog>/g) ?? []).filter(dialog => dialog.includes('Good reasoning.'));
    assert.equal(dialogs.length, 2);
    for (const dialog of dialogs) {
      assert.ok(dialog.includes('<bdi>' + title + '</bdi>'));
      assert.ok(dialog.includes('Sam') && dialog.includes('Good reasoning.'));
      assert.doesNotMatch(dialog, /vanish\?\./);
      if (locale !== 'en') assert.doesNotMatch(dialog, /will see your feedback/);
    }
    assert.match(dialogs[1], /8/);
    assert.match(dialogs[1], /10/);
  }
});

test('only the teacher of a current released grade can open a blank follow-up in that class', () => {
  const teacher = { ...graded, role: 'teacher', learnerName: 'Learner', currentAssignmentVersion: 3,
    reviewDraft: null, classroom: { classId, archived: false },
    assignment: { ...graded.assignment, title: 'Forces', instructions: 'Add the vectors.', rubric: [] } };
  const page = (changes = {}, locale = 'en') => screen(createElement(Submission, {
    view: { ...teacher, ...changes }, student: false, locale, t: copy(locale),
  }));
  const markup = page();
  assert.match(markup, /Create follow-up/);
  assert.match(page({ classroom: { classId, joinCode: '12345678' } }), /Create follow-up/);
  assert.doesNotMatch(page({ classroom: { classId } }), /Create follow-up/);
  assert.ok(markup.includes('href="/dashboard/class/' + classId + '?tab=overview#new-assignment"'));
  assert.doesNotMatch(markup, /Private study|Review my work|practiceFeedback/);
  for (const changes of [{ classroom: { classId, archived: true } }, { currentAssignmentVersion: 4 },
    { submission: { ...teacher.submission, revision: 3 } }, { role: 'learner' },
    { submission: submission.submission, history: submission.history }]) {
    assert.doesNotMatch(page(changes), /Create follow-up|#new-assignment/);
  }
  assert.doesNotMatch(workPage(graded), /Create follow-up|#new-assignment/);
  for (const locale of ['hi', 'bn']) {
    assert.match(page({}, locale), /#new-assignment/);
    assert.doesNotMatch(page({}, locale), /Create follow-up/);
  }
});

test('a released zero grade links to the matching study without promising a rehearsal', () => {
  const page = workPage(graded);
  assert.match(page, /0 of 10 points/);
  assert.match(page, /Review my work/);
  assert.ok(page.includes('/dashboard/class/' + classId + '?assignment=' + assignmentId + '&amp;submission=' + submissionId + '&amp;step=study'));
  assert.doesNotMatch(page, /Practice this feedback|Revise answer|short practice review/);
  for (const locale of ['hi', 'bn']) assert.doesNotMatch(workPage(graded, locale), /Review my work/);
  assert.doesNotMatch(workPage({ ...graded, submission: { ...graded.submission, revision: 3, state: 'submitted' } }), /Review my work/);
});

test('a confirmed empty rehearsal opens the comparison, keeping private questions secondary', () => {
  const page = render({}, 'en', graded);
  assert.match(page, /<details[^>]* open=""[^>]*><summary>Compare with my submission<\/summary>/);
  assert.match(page, /Only you/);
  assert.doesNotMatch(page, /Rehearsal|no rehearsal questions|Check answer|Try the task again/);
  assert.match(render({ draft: { ...draft, question: 'A private note' } }, 'en', graded), /A private note/);
  for (const locale of ['hi', 'bn']) assert.doesNotMatch(render({}, locale, graded), /Only you/);
});

test('private questions keep the same disclosure around the editor before and after a grade arrives', () => {
  const submitted = { ...graded, submission: { ...graded.submission, state: 'submitted' }, history: [{ ...graded.history[0], review: null }] };
  const pending = render({}, 'en', submitted);
  const released = render({}, 'en', graded);
  const resumed = render({ draft: { ...draft, question: 'Saved question' } }, 'en', graded);
  const editor = /<details class="v-details"([^>]*)><summary>[^<]+<\/summary><div class="v-details-body"><section[^>]+aria-label="Study workspace"/;
  assert.match(pending.match(editor)?.[1] ?? '', /open/);
  assert.equal(released.match(editor)?.[1], '');
  assert.match(resumed.match(editor)?.[1] ?? '', /open/);
});

test('one private question has no dead navigation or class submission and shows only confirmed results', () => {
  const question = { prompt: 'What direction?', options: ['West', 'East'] };
  const page = render({ questions: [question] }, 'en', graded);
  assert.match(page, /Only you/);
  assert.match(page, /Check answer/);
  assert.doesNotMatch(page, /Previous question|Next question|Submit response|Submit revision|Correct|Try another answer/);
  const many = render({ questions: [question, question] }, 'en', graded);
  assert.match(many, /Next question/);
  assert.doesNotMatch(render({ submissionId: 'other' }, 'en', graded), /Show both vectors|Net force is zero/);
  assert.doesNotMatch(render({ assignmentVersion: 2 }, 'en', graded), /Show both vectors|Net force is zero/);
});

test('the reviewed assignment without rehearsal remains useful and has an exact classwork return', () => {
  const page = render({});
  assert.match(page, /Show both vectors/);
  assert.match(page, /Compare with my submission/);
  assert.match(page, /Net force is zero/);
  assert.ok(page.includes('/dashboard/class/' + classId + '?assignment=' + assignmentId + '&amp;submission=' + submissionId + '&amp;step=revise'));
  assert.doesNotMatch(page, /dashboard\/practice/);
  for (const locale of ['hi','bn']) assert.doesNotMatch(render({},locale), /Compare with my submission/);
});
test('feedback opens the assigned rehearsal, preserves private text and shows the explanation on a checked response', () => {
  const questions = [{ prompt: 'Which vectors cancel?', options: ['Opposite', 'Parallel'] }];
  const page = render({ questions, draft: { ...draft, question: 'My private draft' } });
  assert.match(page, /Which vectors cancel/);
  assert.match(page, /Show both vectors/);
  assert.doesNotMatch(page, /My private draft/);
  const checked = render({ questions, draft: { ...draft, choice: 0, mode: 'practice' },
    result: { position: 0, choice: 0, correct: true, explanation: 'Equal and opposite forces cancel.' } });
  assert.match(checked, /Equal and opposite forces cancel/);
  const resumed = render({ questions, draft: { ...draft, question: 'My private draft', choice: 0 },
    result: { position: 0, choice: 0, correct: true, explanation: 'Equal and opposite forces cancel.' } });
  assert.match(resumed, /Equal and opposite forces cancel/);
  assert.match(resumed, /Resume rehearsal/);
  assert.doesNotMatch(resumed, /My private draft/);
  assert.doesNotMatch(render({ historic: true }), /Show both vectors/);
});

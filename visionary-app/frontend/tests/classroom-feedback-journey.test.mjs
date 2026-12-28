import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMemoryRouter, StaticRouterProvider } from 'react-router-dom';
import { screenServer } from './helpers/reactScreen.mjs';

let server, Study, copy;
before(async () => {
  server = await screenServer({
    'components/dashboard/ClassroomCurriculumLibrary.jsx': 'export const AssignedCurriculum = () => null, CurriculumPicker = () => null;',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
  });
  ({ default: Study } = await server.ssrLoadModule('/src/components/dashboard/ClassroomStudyPanel.jsx'));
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

function render(overrides, locale = 'en') {
  const router = createMemoryRouter([{ path: '/', element: createElement(Study, {
    student: true, submission, study: { ...study, ...overrides }, t: copy(locale),
  }) }], { initialEntries: [{ pathname: '/', state: { practiceFeedback: true } }] });
  try { return renderToStaticMarkup(createElement(StaticRouterProvider, { router, context: { ...router.state }, hydrate: false })); }
  finally { router.dispose(); }
}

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

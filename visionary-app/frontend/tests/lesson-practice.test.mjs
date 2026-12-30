import test from 'node:test';
import assert from 'node:assert/strict';
import { act, createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, StaticRouter } from 'react-router-dom';
import { screenRoot, screenServer } from './helpers/reactScreen.mjs';
import { lessonApplication } from '../src/lib/lessonApplications.js';
import { lessonCopy, lessonContent } from '../src/lib/visualLesson.js';

test('the real-world prediction and reason stay in the selected language and model', () => {
  for (const [model, correct] of Object.entries({ plates: 1, current: 2, chance: 2, slope: 0, frog: 1, matter: 0, field: 2 })) {
    const questions = new Set();
    for (const lang of ['en', 'hi', 'bn']) {
      const task = lessonApplication(model, lang);
      questions.add(task.question);
      assert.equal(task.correct, correct);
      assert.equal(new Set(task.choices).size, 3);
      assert.ok(task.hint && task.why && task.hint !== task.why);
      assert.notEqual(task.question, lessonContent(model, lang).question);
      if (lang !== 'en') {
        for (const key of ['Hint', 'Review in 3D', 'Save this self-check on this device',
          'Practice queue', 'Ungraded · Nothing is saved', 'Explain it in your own words']) {
          assert.notEqual(lessonCopy(lang)(key), key);
        }
      }
    }
    assert.equal(questions.size, 3);
  }
  for (const key of ['reading', 'unknown', 'constructor']) assert.equal(lessonApplication(key, 'en'), null);
});

test('KAN-73 a retry clears the response, keeps the device choice and returns to the selected model step', async t => {
  const server = await screenServer({
    'components/dashboard/ExploreStage.jsx': 'export default props => { window.stage = props; return null; };',
    'components/dashboard/LessonCanvas.jsx': 'export default () => null;',
    'hooks/useCurriculumProgress.js': 'export const useCurriculumOutline = () => ({});',
    'hooks/useExploreChecks.js': 'export const useExploreChecks = () => window.checks;',
  });
  t.after(() => server.close());
  const { default: Study } = await server.ssrLoadModule('/src/components/dashboard/StudyExample.jsx');
  const root = screenRoot(t);
  const node = { id: 'capacitor', title: 'Capacitance', kind: 'chapter' };
  const writes = [];
  window.checks = { summary: { attempts: [{ nodeId: node.id, example: 'plates', choice: 2 }] },
    record(item) { writes.push(item); return false; } };
  const stage = () => window.stage;
  const practice = () => stage().practice.props;
  const html = () => renderToStaticMarkup(h(StaticRouter, { location: '/' }, stage().practice));
  const heading = { current: { focus() { heading.called = true; } } };
  await act(async () => root.render(h(MemoryRouter, { initialEntries: ['/?explore=1&check=1&transcript=1&teach=en'] },
    h(Study, { model: 'plates', locale: 'en', heading, accountId: 'a', workspaceId: 'p',
      outline: { node, trail: [{ id: 'subject', title: 'Physics' }, node], children: [] } }))));
  assert.match(html(), /Review in 3D/);
  assert.match(html(), /Try again/);
  assert.doesNotMatch(html(), /Save a note|gap is in the denominator/);
  assert.equal(stage().completion, false);
  assert.equal(stage().practiceComplete, false);
  await act(async () => practice().onAnswer({ choice: null }));
  assert.doesNotMatch(html(), /review in 3D|Self-check saved/i);
  assert.match(html(), /disabled=""[^>]*>Check answer/);
  await act(async () => practice().setKeep(false));
  await act(async () => practice().onReview(1));
  assert.equal(stage().state.check, undefined);
  assert.equal(stage().state.transcript, undefined);
  assert.equal(stage().state.teach, 'en');
  assert.equal(stage().step, 2);
  assert.equal(stage().content.results[1], 'Capacitance = C/2');
  assert.equal(heading.called, true);
  await act(async () => stage().onState({ check: '1' }));
  assert.equal(practice().keep, false);
  assert.equal(practice().answer.choice, null);
  await act(async () => practice().onAnswer({ choice: 0, answered: true, saved: null }));
  assert.match(html(), /Explain it in your own words/);
  assert.match(html(), /Inside a microphone/);
  assert.match(html(), /Nothing is saved/);
  assert.ok(stage().completion);
  assert.equal(stage().practiceComplete, true);
  assert.deepEqual(writes, []);
  await act(async () => practice().onAnswer({ choice: 0, answered: true, saved: practice().record(0, true) }));
  assert.match(html(), /Couldn’t save this check on this device/);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].correct, true);
  assert.equal(writes[0].nodeId, node.id);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import React, { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { findElement, screenRoot } from './helpers/reactScreen.mjs';

// Exercise the real lesson and its autosave effect without starting a server.
const require = createRequire(import.meta.url);
const file = new URL('../src/components/dashboard/ConnectedLessonResume.jsx', import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
  fileName: file.pathname, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
    jsx: ts.JsxEmit.ReactJSX, allowJs: true, esModuleInterop: true },
});
const question = { prompt: 'Which ratio equals 0.75?', options: ['3/4', '7/5'] };

async function lesson(t, step) {
  const root = screenRoot(t);
  globalThis.document = new EventTarget();
  t.after(() => { delete globalThis.document; });
  const timers = new Set(), writes = [];
  window.setTimeout = fn => { timers.add(fn); return fn; };
  window.clearTimeout = fn => timers.delete(fn);
  const check = step === 'check';
  const data = {
    session: { id: 'lesson', status: 'active', phase: check ? 'check' : 'check_passed', revision: 2,
      sourceVersion: 'edition', criteriaVersion: 'criteria' },
    effectiveStep: step, publishedLesson: { title: 'Equivalent ratios', topicId: 'ratio', locale: 'en', study: true, trail: ['Math'] },
    resume: { step, revision: 5, teachingRevision: 2, ...(check && { answerDraft: { checkId: 'ratio', selection: 0 } }) },
    ...(check ? { question: { ...question, checkId: 'ratio' } } : { practice: { round: 0, total: 1, question, selection: 0 } }),
  };
  let tree, replace;
  const client = { async save(command) { writes.push(command); throw Object.assign(Error('Changed'), { status: 409 }); } };
  const empty = () => null;
  const fixtures = {
    'lucide-react': { ArrowLeft: empty, ArrowRight: empty, Bookmark: empty, ChevronDown: empty },
    '@/lib/AuthContext': { useAuth: () => ({ account: { id: 'owner' } }) },
    '@/hooks/useWorkspace': { useWorkspace: () => ({ ctx: { workspaceId: 'personal' } }) },
    '@/hooks/useLearningResume': {
      lessonAccessLost: () => false, useLearningIntelligence: () => ({}),
      useLearningResume() {
        const [current, setCurrent] = React.useState(data);
        replace = () => setCurrent({ ...data, session: { ...data.session, revision: 3, phase: 'check_passed' }, question: null });
        return { read: { data: current }, client };
      },
    },
    '@/hooks/useLessonTutor': { useLessonTutor: () => ({}) },
    '@tanstack/react-query': { onlineManager: { isOnline: () => true }, useIsRestoring: () => false, useQueryClient: () => ({}) },
    'react-router-dom': { useBlocker: () => ({ state: 'unblocked' }) },
    '@/services/learningResumeClient': { sameRepresentation: () => true },
    '@/components/dashboard/LessonTutor': { TutorSaveNotice: empty },
    '@/components/ui/ProductPanel': React.forwardRef(({ children }, _ref) => {
      tree = children;
      return findElement(children, node => node.props?.save && 'dirty' in node.props) ?? null;
    }),
  };
  for (const name of ['connectedSurfaceCopy', 'connectedReadState', 'learningSessionPresentation', 'lessonReadingPosition', 'practiceAnswerDraft'])
    fixtures['@/lib/' + name] = require('../src/lib/' + name + '.js');
  const exports = {};
  new Function('exports', 'require', outputText)(exports, name => fixtures[name] ?? (name.startsWith('@/') || name.endsWith('.css') ? empty : require(name)));
  await act(async () => root.render(createElement(exports.default, { locale: 'en', sessionId: data.session.id })));
  const find = predicate => findElement(tree, el => el.props && predicate(el.props));
  const action = label => find(props => props.onClick && props.children === label);
  const picker = () => find(props => props['aria-label'] === 'Lesson steps').props;
  const recovery = () => find(props => props.role === 'group' && props['aria-labelledby'] === 'lesson-unsaved-answer');
  const edit = selection => act(async () => {
    if (!check) find(props => props.practice && props.onSelect).props.onSelect(selection);
    else if (selection === null) action('Clear selection').props.onClick();
    else find(props => props.type === 'radio' && !props.checked).props.onChange();
  });
  const review = () => act(async () => picker().onChange({ target: { value: 'review' } }));
  const conflict = async () => {
    assert.equal(timers.size, 1);
    await act(async () => { for (const flush of [...timers]) flush(); });
    assert.equal(writes.length, 1);
    assert.equal(writes[0].step, 'review');
    assert.ok(picker().disabled);
    assert.ok(action('Load saved place'));
    return writes[0];
  };
  return { edit, review, conflict, recovery, action, replace: () => act(async () => replace()),
    alert: () => find(props => props.role === 'alert').props.children };
}

for (const step of ['check', 'practice']) {
  for (const selection of [1, null]) {
    test(step + ' keeps the ' + (selection === null ? 'cleared selection' : 'answer') + ' visible on a 409 before refresh', async t => {
      const page = await lesson(t, step);
      await page.edit(selection);
      await page.review();
      assert.equal(page.recovery(), undefined);
      const write = await page.conflict();
      if (step === 'check') assert.deepEqual(write.answerDraft, selection === null ? null : { checkId: 'ratio', selection });
      else assert.deepEqual(write.practice, { kind: 'draft', round: 0, selection });
      assert.ok(page.action('Keep this view'));
      assert.match(page.alert(), /This lesson changed on another device/);
      assert.ok(page.recovery(), 'The step picker is locked and the learner needs a copyable answer');
      const text = renderToStaticMarkup(page.recovery());
      assert.match(text, /Which ratio equals 0\.75\?/);
      assert.ok(text.includes(selection === null ? 'Selection cleared' : '7/5'));
    });
  }
}

test('a view-only 409 retains Keep this view without showing an answer', async t => {
  const page = await lesson(t, 'check');
  await page.review();
  await page.conflict();
  assert.ok(page.action('Keep this view'));
  assert.equal(page.recovery(), undefined);
});

test('a refreshed check with a different revision preserves the answer but cannot reapply it', async t => {
  const page = await lesson(t, 'check');
  await page.edit(1);
  await page.review();
  await page.replace();
  assert.match(renderToStaticMarkup(page.recovery()), /Which ratio equals 0\.75\?[\s\S]*7\/5/);
  assert.equal(page.action('Keep this view'), undefined);
});

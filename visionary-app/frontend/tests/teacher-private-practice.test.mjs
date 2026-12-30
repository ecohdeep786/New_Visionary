import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';
import { exampleModels } from '../src/lib/chapterExamples.js';

test('KAN-71 only preparation can open a private question from an example, never a live class or draft picker', async t => {
  const server = await screenServer({});
  t.after(() => server.close());
  const { default: ExampleLibrary } = await server.ssrLoadModule('/src/components/dashboard/ExampleLibrary.jsx');
  const root = screenRoot(t);
  const requests = [];
  let tree, closed = false;
  const previous = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => {};
  t.after(() => {
    if (previous) globalThis.requestAnimationFrame = previous;
    else delete globalThis.requestAnimationFrame;
  });
  function Screen(props) {
    tree = ExampleLibrary({ locale: 'en', teacher: text => text, onPick: assert.fail,
      onPrivateAsk: (...args) => requests.push(args), ...props });
    const dialog = findElement(tree, el => el.type === 'dialog');
    dialog.ref.current = { showModal() {}, close() { closed = true; } };
    return null;
  }
  const render = props => act(async () => root.render(h(Screen, props)));
  const action = () => findElement(tree, el => el.props?.children === 'Open private Ask');
  await render({});
  const tile = findElement(tree, el => el.props?.['data-example'] === 'current');
  await act(async () => tile.props.onClick());
  assert.ok(action());
  for (const props of [{ live: { audience: 'Class' } }, { compact: true }, { previewOnly: true }, { onPrivateAsk: undefined }]) {
    await render(props);
    assert.equal(action(), undefined);
  }
  assert.deepEqual(requests, []);
  await render({});
  await act(async () => action().props.onClick());
  assert.ok(closed);
  assert.equal(requests[0][0], 'current');
  assert.equal(requests[0].length, 2);
  assert.ok(Number.isInteger(requests[0][1]));
});

test('KAN-71 Teacher Ask restores only the selected step once and requires explicit attachment', async t => {
  const server = await screenServer({
    'components/dashboard/ExploreStage.jsx': 'export default props => { window.stage = props; return null; };',
  });
  t.after(() => server.close());
  const { default: TeacherPractice } = await server.ssrLoadModule('/src/components/dashboard/TeacherPractice.jsx');
  const { readExample, rememberExample } = await server.ssrLoadModule('/src/lib/lessonVisits.js');
  const scope = ['me', 'personal', 'teacher', null];
  const source = { kind: 'rehearsal', model: 'current', goal: 'mistake' };
  const position = { teach: 'hi', setting: '1', frame: '2', transcript: '1' };
  const returnKey = rememberExample(...scope, source, position);
  const root = screenRoot(t);
  let tree, shows = 0;
  const sent = [];
  function Screen() {
    tree = TeacherPractice({ locale: 'en', initial: readExample(returnKey, ...scope), returnKey,
      onQuestion: (...args) => sent.push(args) });
    const dialog = findElement(tree, el => el.type === 'dialog');
    dialog.ref.current = { showModal() { shows++; }, close: dialog.props.onClose };
    return dialog.props.children;
  }
  await act(async () => root.render(h(Screen)));
  assert.equal(shows, 1);
  assert.equal(readExample(returnKey, ...scope), null);
  assert.equal(window.stage.step, 2);
  assert.equal(window.stage.locale, 'hi');
  assert.equal(window.stage.practice.props.answer.choice, null);
  assert.equal(sent.length, 0);
  window.stage.onAsk('Question', false);
  window.stage.onAsk('Question', true);
  assert.deepEqual(sent, [[source, position, 'Question', false], [source, position, 'Question', true]]);
  await act(async () => window.stage.onBack());
  await act(async () => findElement(tree, el => el.props?.['aria-haspopup'] === 'dialog').props.onClick());
  assert.equal(window.stage.step, 0);
  assert.equal(window.stage.locale, 'en');
});

test('KAN-160 personal growth requires a teacher in the owner workspace and resets for another account', async t => {
  const server = await screenServer({
    'hooks/useWorkspace.js': 'export const useWorkspace = () => globalThis.growthScope;',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = { currentProfile: () => null };',
    'api/firebase/authTransport.js': 'export const createAuthTransport = () => () => { throw Error("unexpected transport"); };',
  });
  t.after(() => { delete globalThis.growthScope; return server.close(); });
  const { default: Career } = await server.ssrLoadModule('/src/pages/dashboard/AccountCareer.jsx');
  function view(role, owner, personal, personId = 'account', workspaceId = 'home') {
    globalThis.growthScope = { ctx: { locale: 'en', role, personId, workspaceId },
      active: { id: workspaceId, isPersonal: personal, role: owner ? 'OWNER' : 'MEMBER' } };
    return Career({ growth: true });
  }
  const member = view('teacher', false, true);
  const organization = view('teacher', true, false);
  for (const blocked of [member, organization]) {
    assert.equal(blocked.type, 'div');
    assert.ok(findElement(blocked, el => el.props?.to === '/dashboard/workspaces'));
  }
  assert.equal(view('professional', true, true).props.teaching, false);
  const page = view('teacher', true, true);
  assert.equal(page.props.teaching, true);
  assert.notEqual(page.key, view('teacher', true, true, 'other').key);
  assert.notEqual(page.key, view('teacher', true, true, 'account', 'other').key);
});

test('KAN-160 authored rehearsal covers every example and clears answers between sessions', async t => {
  const server = await screenServer({
    'components/dashboard/ExploreStage.jsx': 'export default props => { window.stage = props; return null; };',
  });
  t.after(() => server.close());
  const { default: TeacherPractice } = await server.ssrLoadModule('/src/components/dashboard/TeacherPractice.jsx');
  for (const locale of ['en', 'hi', 'bn']) {
    const markup = renderToStaticMarkup(h(TeacherPractice, { locale }));
    for (const key of exampleModels) assert.ok(markup.includes('value="' + key + '"'), key);
    assert.equal(markup.match(/<optgroup /g).length, 14);
    assert.match(markup, /disabled=""/);
    assert.doesNotMatch(markup, /<form|<textarea|<input|\[object Object\]|undefined/);
  }
  const root = screenRoot(t);
  let tree;
  const dialog = () => findElement(tree, el => el.type === 'dialog').props;
  const start = () => findElement(tree, el => el.props?.['aria-haspopup'] === 'dialog').props;
  function Screen() {
    tree = TeacherPractice({ locale: 'en' });
    findElement(tree, el => el.type === 'dialog').ref.current = { showModal() {}, close() { dialog().onClose(); } };
    return dialog().children;
  }
  await act(async () => root.render(h(Screen)));
  const select = value => findElement(tree, el => el.type === 'select' && el.props.value === value).props;
  await act(async () => select('').onChange({ target: { value: 'current' } }));
  await act(async () => select('explain').onChange({ target: { value: 'mistake' } }));
  assert.equal(start().disabled, false);
  await act(async () => start().onClick());
  const exercise = () => window.stage.practice.props;
  const html = () => renderToStaticMarkup(window.stage.practice);
  assert.equal(window.stage.model, 'current');
  for (const key of ['live', 'onAsk', 'teacher', 'savePlace', 'tools']) assert.equal(window.stage[key], undefined);
  assert.equal(exercise().record, undefined);
  await act(async () => window.stage.onState({ check: '1' }));
  assert.doesNotMatch(html(), /Teach it back|Save this self-check|That’s right/);
  await act(async () => exercise().onAnswer({ choice: 0, answered: true }));
  assert.match(html(), /Hint/);
  assert.equal(window.stage.practiceComplete, false);
  assert.doesNotMatch(html(), /Teach it back/);
  await act(async () => exercise().onReview(1));
  assert.equal(window.stage.step, 2);
  assert.equal(window.stage.state.check, undefined);
  await act(async () => window.stage.onState({ check: '1' }));
  await act(async () => exercise().onAnswer({ choice: 2, answered: true }));
  assert.match(html(), /Choose a wrong answer/);
  assert.equal(window.stage.practiceComplete, true);
  assert.match(html(), /A heated seat/);
  assert.match(html(), /Nothing is saved/);
  await act(async () => window.stage.onState({ teach: 'bn' }));
  assert.match(html(), /নিজের মতো করে শেখান/);
  await act(async () => window.stage.onBack());
  assert.equal(dialog().children, false);
  await act(async () => start().onClick());
  assert.equal(window.stage.step, 0);
  assert.equal(window.stage.locale, 'en');
  assert.equal(exercise().answer.choice, null);
  assert.doesNotMatch(html(), /Teach it back/);
});

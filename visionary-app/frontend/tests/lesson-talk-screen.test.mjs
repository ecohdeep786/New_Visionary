import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';
import { lessonContent, lessonFrames } from '../src/lib/visualLesson.js';
import { lessonApplication } from '../src/lib/lessonApplications.js';

async function conversation(t, teacher, step = 2) {
  const server = await screenServer({
    'lib/lessonTalkAudio.js': `export function lessonTalkAudio({ onQuestion }) {
      window.heard = onQuestion;
      return {
        stop() { window.spoken = null; },
        speak(lines) { window.spoken = lines; },
        dispose() { window.released = true; },
      };
    }`,
  });
  globalThis.document = new EventTarget();
  t.after(() => server.close());
  const root = screenRoot(t);
  t.after(() => { delete globalThis.document; });
  const { default: LessonTalk } = await server.ssrLoadModule('/src/components/dashboard/LessonTalk.jsx');
  const content = lessonContent('current', 'en');
  const frames = lessonFrames('current', content, 'en');
  let tree, practice = 0;
  const moves = [];
  function Screen() {
    tree = LessonTalk({ locale: 'en', content, frames, model: 'current', step: moves.at(-1) ?? step, teacher,
      practice: () => practice++, move: value => moves.push(value), close: assert.fail });
    return null;
  }
  await act(async () => root.render(h(Screen)));
  return {
    click: label => act(async () => {
      const control = findElement(tree, node => node.type === 'button' && node.props.children === label);
      assert.ok(control, label);
      control.props.onClick();
    }),
    say: text => act(async () => window.heard(text)),
    leaveLive: async line => {
      const launch = findElement(tree, node => node.props?.className === 'talk-active' && node.type === 'button');
      await act(async () => launch.props.onClick());
      assert.equal(tree.props.teacher, teacher);
      assert.equal(tree.props.hasExample, true);
      await act(async () => { tree.props.practice(line); });
    },
    html: () => renderToStaticMarkup(tree),
    practice: () => practice,
    moves,
    content,
  };
}

test('private Ask stops local speech without copying a turn, and stays off a classroom display', async t => {
  const server = await screenServer({
    'lib/lessonConversation.js': `export function lessonConversation({ update }) {
      return { setStep() {}, dispose() {}, stop() { window.stopped = true; },
        start() { update({ ready: true, lines: [], heard: 'Local turn', mic: 'off' }); } };
    }`,
  });
  t.after(() => server.close());
  globalThis.document = new EventTarget();
  const root = screenRoot(t);
  t.after(() => { delete globalThis.document; });
  const { default: Live } = await server.ssrLoadModule('/src/components/dashboard/LiveLessonConversation.jsx');
  let tree, opened;
  function Harness({ teacher }) {
    tree = Live({ teacher, onAsk: (...args) => { assert.ok(window.stopped); opened = args; } });
    return null;
  }
  const open = () => findElement(tree, node => node.props?.label === 'Open private Ask');
  await act(async () => root.render(h(Harness, { teacher: false })));
  await act(async () => open().props.onClick());
  assert.deepEqual(opened, ['', false]);
  await act(async () => root.render(h(Harness, { teacher: true, key: 'shared' })));
  assert.equal(open(), undefined);
});

test('a hosted label belongs only to a matched answer, while voice stays on the device', async t => {
  const server = await screenServer({
    'lib/lessonEngine.js': `export function lessonEngine() {
      return { open() {}, ask: text => text === 'Explain it another way' ?
        ({ index: 3, method: 'dialogue', hosted: true }) :
        ({ index: 2, method: 'semantic', hosted: window.hosted }), dispose() {} };
    }
    export async function loadLessonSample() { return null; }
    export function lessonAudioSample() { throw Error('unexpected sample'); }`,
    'lib/lessonTalkAudio.js': 'export const lessonTalkAudio = () => ({ stop() {}, speak() {}, dispose() {} });',
    'lib/lessonMicrophone.js': `export async function openLessonMic({ onStatus }) {
      onStatus('listening');
      return { close() {} };
    }`,
  });
  t.after(() => server.close());
  globalThis.document = new EventTarget();
  const root = screenRoot(t);
  t.after(() => { delete globalThis.document; });
  const { default: Live } = await server.ssrLoadModule('/src/components/dashboard/LiveLessonConversation.jsx');
  const content = lessonContent('current', 'en');
  const frames = lessonFrames('current', content, 'en');
  let tree;
  function Harness() {
    tree = Live({ content, frames, model: 'current', teacher: false, move() {}, step: 2 });
    return null;
  }
  await act(async () => root.render(h(Harness)));
  const html = () => renderToStaticMarkup(tree);
  const submit = async text => {
    const input = () => findElement(tree, node => node.type === 'input');
    await act(async () => input().props.onChange({ target: { value: text } }));
    await act(async () => findElement(tree, node => node.type === 'form').props.onSubmit({ preventDefault() {} }));
  };
  assert.match(html(), /Voice stays on this device/);
  assert.doesNotMatch(html(), /Lesson prepared/);
  await act(async () => findElement(tree, node => node.props?.className === 'talk-active').props.onClick());
  assert.match(html(), /Mic on · Voice stays on this device/);
  assert.match(html(), /Mic off/);
  await act(async () => findElement(tree, node => node.props?.label === 'Type instead').props.onClick());
  await submit('How does resistance affect current?');
  assert.match(html(), /Lesson prepared on this device/);
  window.hosted = true;
  await submit('How does resistance affect current?');
  assert.match(html(), /Lesson prepared in the cloud/);
  assert.doesNotMatch(html(), /Semantic match|Language model|lesson index/);
  await act(async () => findElement(tree, node => node.props?.label === 'Type instead').props.onClick());
  await act(async () => findElement(tree, node => node.props?.children === 'Another way').props.onClick());
  assert.match(html(), /Cloud tutor/);
  assert.ok(html().includes(frames[3].text));
  await act(async () => findElement(tree, node => node.props?.label === 'Type instead').props.onClick());
  await submit('Give me a hint');
  assert.ok(html().includes(content.hint));
  assert.doesNotMatch(html(), /Lesson prepared|Lesson control/);
});

test('class handoff keeps the suggested application visible and its answer hidden until reveal', async t => {
  const screen = await conversation(t, true);
  const application = lessonApplication('current', 'en');
  await screen.leaveLive(application.question);
  assert.equal(screen.practice(), 0);
  assert.ok(screen.html().includes(application.question));
  assert.doesNotMatch(screen.html(), /gives 4 A|Teacher AI|<input|Ask by voice/);
  await screen.click('Give a hint');
  assert.deepEqual(window.spoken, [application.hint]);
  await screen.click('Reveal answer');
  assert.equal(window.spoken.at(-1), application.why);
});

test('student handoff uses the matching ungraded application instead of the default practice', async t => {
  const screen = await conversation(t, false);
  const application = lessonApplication('current', 'en');
  await screen.leaveLive(application.question);
  assert.ok(screen.html().includes(application.question));
  assert.match(screen.html(), /Ungraded/);
  assert.equal(screen.practice(), 0);
});

test('other live replies still launch the usual lesson practice', async t => {
  const screen = await conversation(t, false);
  await screen.leaveLive(screen.content.why);
  assert.equal(screen.practice(), 1);
});

test('teacher can wait, discuss, give a hint and control exactly when a solution appears', async t => {
  const screen = await conversation(t, true);
  await screen.click('Predict');
  assert.deepEqual(window.spoken, [screen.content.question]);
  for (const label of ['Discuss in pairs', 'Give a hint', 'Back to question']) {
    await screen.click(label);
    assert.doesNotMatch(screen.html(), /Type a question|Ask by voice|It doubles|<input|draft|twice the current/i);
  }
  await screen.click('Reveal answer');
  assert.deepEqual(window.spoken, ['It doubles', screen.content.why]);
  await screen.click('Explain why');
  assert.match(window.spoken[0], /your own words/);
  assert.equal(screen.practice(), 0);
});

test('an explicit classroom hint points to the 6 V reading while leaving the solution hidden', async t => {
  const screen = await conversation(t, true, 3);
  await screen.click('A heated seat');
  assert.deepEqual(screen.moves, []);
  await screen.click('Give a hint');
  assert.deepEqual(screen.moves, [2]);
  assert.doesNotMatch(screen.html(), /gives 4 A|Type a question/);
});

test('student can interrupt to compare, then answer the same question and enter practice', async t => {
  const screen = await conversation(t, false);
  await screen.click('Predict');
  await screen.say('It halves');
  assert.deepEqual(window.spoken, [screen.content.hint, screen.content.question]);
  await screen.say('Compare these steps');
  assert.match(screen.html(), /Back to question/);
  await screen.click('Back to question');
  await screen.say('It doubles');
  assert.deepEqual(window.spoken, [screen.content.why]);
  await screen.say('Show me a real world example');
  await screen.say('9 A');
  assert.match(screen.html(), /6 V and 2 A/);
  await screen.say('four amps');
  assert.match(screen.html(), /gives 4 A/);
  await screen.say('practice');
  assert.equal(screen.practice(), 1);
});

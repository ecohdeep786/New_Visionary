import test from 'node:test';
import assert from 'node:assert/strict';
import { act, createElement as h } from 'react';
import { createStudentLive } from '../src/lib/studentLiveSession.js';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

test('Ask and Build use their active thread once, while Learn and Home still use the workspace planner', async t => {
  const modules = await screenServer({
    'lib/studentLiveSession.js': 'export const createStudentLive=()=>window.live, inactiveLive={};',
  });
  t.after(() => modules.close());
  const { StudentLiveProvider, StudentLiveBar, useStudentLive } =
    await modules.ssrLoadModule('/src/components/student/StudentLive.jsx');
  const root = screenRoot(t);
  globalThis.document = window.document = new EventTarget();
  t.after(() => { delete globalThis.document; });
  const inputs = [], readings = [], planner = [], userTurns = [];
  const pending = Promise.withResolvers();
  let live, draft, stopped = 0;
  window.live = createStudentLive({
    environment:window,
    connect({ events }) { inputs.push(events); return { discard() {} }; },
    play({ text, onState }) {
      const audio = {text};
      readings.push(audio);
      onState('speaking');
      return () => { audio.stopped = true; };
    },
  });
  function Probe({ contextKey, direct }) {
    live = useStudentLive({
      contextKey, direct, onInterrupt() { stopped++; },
      onTurn(text, { signal, spoken }) {
        userTurns.push({ contextKey, text, signal, spoken });
        return text === 'unfinished' ? pending.promise : { text: 'Reply for ' + contextKey };
      },
    });
    const bar = StudentLiveBar();
    const tree = bar.type(bar.props);
    draft = findElement(tree, node => node.type === 'input')?.props;
    return null;
  }
  function plan(text, { surface, history }) {
    planner.push({ text, contextKey:surface?.contextKey, history });
    return 'Planned';
  }
  const show = (contextKey, direct = false) => act(async () => {
    root.render(h(StudentLiveProvider, { locale:'en', onTurn:plan }, h(Probe, { contextKey, direct })));
  });
  await show('ask:one', true);
  await act(async () => live.start());
  const [mic] = inputs;
  await act(async () => { mic.ready(); mic.speech(); mic.partial('first'); });
  assert.equal(live.partial, 'first');
  assert.equal(userTurns.length, 0);
  await act(async () => mic.final('first question'));
  assert.equal(live.phase, 'speaking');
  assert.equal(live.caption, 'Reply for ask:one');
  await act(async () => live.send('typed follow-up'));
  assert.ok(readings[0].stopped);
  assert.deepEqual(userTurns.map(row => [row.text, row.spoken]), [['first question',true], ['typed follow-up',false]]);
  assert.equal(readings.length, 2);
  await act(async () => { mic.speech(); mic.final('unfinished'); });
  assert.equal(live.phase, 'processing');
  const beforeStop = stopped;
  await act(async () => live.interrupt());
  assert.equal(stopped, beforeStop + 1);
  assert.ok(userTurns[2].signal.aborted);
  await act(async () => draft.onChange({ target:{ value:'do not send' } }));
  assert.equal(draft.value, 'do not send');
  await show('build:two', true);
  assert.equal(draft.value, '');
  assert.equal(live.turn, null);
  await act(async () => { pending.resolve('late'); mic.final('build a chart'); });
  assert.equal(userTurns.at(-1).contextKey, 'build:two');
  assert.deepEqual(readings.map(row => row.text), ['Reply for ask:one','Reply for ask:one','Reply for build:two']);
  assert.equal(planner.length, 0);
  await show('lesson:three');
  assert.ok(readings[2].stopped);
  await act(async () => live.send('play the lesson'));
  await show(null);
  await act(async () => live.send('where am I?'));
  assert.deepEqual(planner.map(row => row.contextKey), ['lesson:three',undefined]);
  assert.deepEqual(planner[0].history, []);
  assert.equal(planner[1].history.length, 2);
  assert.equal(inputs.length, 1);
  await act(async () => live.end());
  assert.equal(live.phase, 'ended');
});

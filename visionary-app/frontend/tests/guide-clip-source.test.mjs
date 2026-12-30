import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';
import { guideClipMinimumBytes, guideClipPacketBytes } from '../src/services/guideClient.js';

let server, Composer, Controls, audio;
before(async () => {
  server = await screenServer({
    'hooks/useLiveVoice.js': `
      export const useLiveVoice = ({available}) => ({
        runtime: available ? 'ready' : 'awaiting_model_runtime', phase: 'idle', mode: 'text', loaded: true
      });`,
    'services/liveVoiceAudio.js': `
      export const audio = {};
      export class LiveVoiceAudio {
        constructor(send) { audio.send = send; }
        capture() { return audio.open(); }
        close() { audio.close(); }
      }`,
  });
  ({ audio } = await server.ssrLoadModule('/src/services/liveVoiceAudio.js'));
  ({ default: Composer } = await server.ssrLoadModule('/src/components/dashboard/GuideClipComposer.jsx'));
  ({ default: Controls } = await server.ssrLoadModule('/src/components/dashboard/LiveVoiceControls.jsx'));
});
after(() => server?.close());

const lesson = { kind: 'lesson', state: 'ready' };
const retired = { state: 'unavailable' };
const classwork = { kind: 'classwork', state: 'ready', historical: false, curriculum: { status: 'ready' } };
const withdrawn = { ...classwork, curriculum: { status: 'unavailable' } };
const transcript = { id: 'recording', status: 'ready', transcript: 'A synthetic question' };

async function mount(t, context, clip = null, live = false) {
  const root = screenRoot(t);
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    mediaDevices: { getUserMedia: () => assert.fail('Unexpected microphone access') },
  } });
  window.AudioContext = class {};
  window.AudioWorkletNode = class {};
  window.setTimeout = setTimeout;
  globalThis.document = new EventTarget();
  t.after(() => {
    delete globalThis.document;
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  });

  const calls = [], capture = [];
  audio.open = async () => true;
  audio.close = () => capture.push('closed');
  const onCaptureChange = active => capture.push(active);
  const client = {
    async uploadClip(id, clipId, data) { calls.push(['upload', id, clipId, data.size]); },
    async reviewClip(id, clipId, command) { calls.push([command.decision, id, clipId, command.expectedRevision]); },
    async detail() { return detail; },
  };
  let tree;
  const detail = { conversation: { id: 'thread' }, draft: { revision: 4 }, context, voiceClips: { state: 'ready', clip } };
  function Clip(props) {
    tree = Composer(props);
    return null;
  }
  function Harness({ available }) {
    const props = { detail, locale: 'en', ready: true, client, onRead: () => {}, onCaptureChange };
    if (!live) return createElement(Clip, props);
    const controls = Controls({ enabled: true, available, locale: 'en', clipProps: props });
    const child = findElement(controls, el => el.type === Composer);
    return child && createElement(Clip, { ...child.props, key: child.key });
  }
  const render = (next, state = 'ready', available = true) => act(async () => {
    detail.context = next;
    detail.voiceClips.state = state;
    root.render(createElement(Harness, { available }));
  });
  const button = label => findElement(tree, el => el.props?.onClick && [el.props.children].flat().includes(label))?.props;
  const click = label => act(async () => { await button(label).onClick(); });
  const frames = () => {
    for (let i = 0; i < guideClipMinimumBytes; i += guideClipPacketBytes) audio.send(new ArrayBuffer(guideClipPacketBytes));
  };
  await render(context);
  return { button, click, render, frames, calls, capture, client };
}

test('a staged recording and retry use the same blob and clip ID across live service loss and recovery', async t => {
  const page = await mount(t, lesson, null, true);
  const uploads = [];
  page.client.uploadClip = async (id, clipId, data, signal) => {
    uploads.push({ id, clipId, data, signal });
    if (uploads.length === 1) throw Error('Unconfirmed upload');
  };
  await page.click('Record a clip');
  page.frames();
  await page.render(lesson, 'ready', false);
  await page.click('Stop recording');
  await page.render(lesson, 'ready', true);
  await page.click('Transcribe clip');
  await page.render(lesson, 'ready', false);
  assert.ok(page.button('Retry upload'));
  await page.render(lesson, 'ready', true);
  await page.click('Retry upload');
  assert.equal(uploads.length, 2);
  assert.equal(uploads[0].clipId, uploads[1].clipId);
  assert.equal(uploads[0].data, uploads[1].data);
  assert.ok(uploads[0].data.size >= guideClipMinimumBytes);
  assert.equal(page.button('Discard recording'), undefined);
});

test('losing a lesson during microphone permission closes capture and ignores a late grant', async t => {
  const page = await mount(t, lesson);
  const permission = Promise.withResolvers();
  audio.open = () => permission.promise;
  let opening;
  await act(async () => { opening = page.button('Record a clip').onClick(); });
  await page.render(retired);
  await act(async () => { permission.resolve(true); await opening; page.frames(); });
  assert.deepEqual(page.capture, [true, 'closed', false]);
  assert.equal(page.button('Stop recording'), undefined);
  assert.equal(page.button('Transcribe clip'), undefined);
  assert.deepEqual(page.calls, []);
});

test('withdrawn classwork stops an active recording without staging audio or restarting', async t => {
  const page = await mount(t, classwork);
  await page.click('Record a clip');
  page.frames();
  assert.ok(page.button('Stop recording'));
  await page.render(withdrawn);
  page.frames();
  assert.deepEqual(page.capture, [true, 'closed', false]);
  assert.equal(page.button('Record a clip'), undefined);
  assert.equal(page.button('Transcribe clip'), undefined);
  await page.render(classwork);
  assert.ok(page.button('Record a clip'));
  assert.deepEqual(page.capture, [true, 'closed', false]);
});

for (const [name, current, lost] of [['lesson', lesson, retired], ['classwork', classwork, withdrawn]]) {
  test(name + ' source loss blocks staged upload but preserves local discard', async t => {
    const page = await mount(t, current);
    await page.click('Record a clip');
    page.frames();
    await page.click('Stop recording');
    await page.render(lost);
    const upload = page.button('Transcribe clip');
    await page.click('Transcribe clip');
    assert.deepEqual(page.calls, []);
    assert.equal(upload.disabled, true);
    assert.equal(page.button('Discard recording').disabled, false);
    await page.click('Discard recording');
    assert.equal(page.button('Transcribe clip'), undefined);
    assert.deepEqual(page.calls, []);
  });

  test(name + ' source loss prevents applying a transcript but still permits explicit discard', async t => {
    const page = await mount(t, current, transcript);
    await page.render(lost);
    const apply = page.button('Add to draft');
    await page.click('Add to draft');
    assert.deepEqual(page.calls, []);
    assert.equal(apply.disabled, true);
    assert.equal(page.button('Discard recording').disabled, false);
    await page.click('Discard recording');
    assert.deepEqual(page.calls, [['discard', 'thread', transcript.id, null]]);
  });
}

test('an unlinked conversation still supports a deliberate clip upload', async t => {
  const page = await mount(t, null);
  await page.click('Record a clip');
  page.frames();
  await page.click('Stop recording');
  assert.equal(page.button('Transcribe clip').disabled, false);
  await page.click('Transcribe clip');
  assert.equal(page.calls.length, 1);
  const [[action, id, clipId, size]] = page.calls;
  assert.ok(clipId);
  assert.deepEqual([action, id, size], ['upload', 'thread', guideClipMinimumBytes]);
});

test('a current classwork transcript remains reviewable during a transcription outage', async t => {
  const page = await mount(t, classwork, transcript);
  await page.render(classwork, 'degraded');
  assert.equal(page.button('Add to draft').disabled, false);
  await page.click('Add to draft');
  assert.deepEqual(page.calls, [['apply', 'thread', transcript.id, 4]]);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { lessonConversation } from '../src/lib/lessonConversation.js';
import { openLessonMic, recordedLessonTurn } from '../src/lib/lessonMicrophone.js';
import { lessonContent, lessonFrames } from '../src/lib/visualLesson.js';

// Run the real worklet against generated mono samples. No browser, media
// device, network connection or recording is required.
function fixture({ sampleRate = 48000, permission, load, onPause } = {}) {
  const abort = new AbortController();
  const statuses = [], turns = [], failures = [], candidates = [];
  const document = new EventTarget();
  const environment = Object.assign(new EventTarget(), { document });
  const track = Object.assign(new EventTarget(), {
    enabled: true, stopped: 0, stop() { this.stopped++; },
  });
  const stream = Object.assign(new EventTarget(), {
    getTracks: () => [track], getAudioTracks: () => [track],
  });
  const calls = { speech: 0, contextsClosed: 0, requests: [], disconnected: 0 };
  environment.navigator = {
    mediaDevices: { getUserMedia(constraints) {
      calls.requests.push(constraints);
      return permission ? permission(stream) : Promise.resolve(stream);
    } },
  };
  let node, processor, worklet;
  environment.AudioContext = class extends EventTarget {
    destination = {};
    state = 'running';
    async resume() {}
    async close() { calls.contextsClosed++; }
    createMediaStreamSource() {
      return { connect() {}, disconnect() { calls.disconnected++; } };
    }
    audioWorklet = {
      async addModule(path) {
        if (load) await load();
        runInNewContext(readFileSync(new URL(path), 'utf8'), {
          sampleRate, ArrayBuffer, DataView, Math,
          AudioWorkletProcessor: class {},
          registerProcessor(name, Worker) { worklet = { name, Worker }; },
        });
      },
    };
  };
  environment.AudioWorkletNode = class extends EventTarget {
    port = { onmessage: null, close() { this.closed = true; } };
    constructor(context, name) {
      super();
      assert.equal(name, worklet.name);
      node = this;
      processor = new worklet.Worker();
      processor.port = { postMessage: data => this.port.onmessage?.({ data }) };
    }
    connect() {}
    disconnect() { calls.disconnected++; }
  };
  function feed(ms, amplitude = 0) {
    const samples = Float32Array.from({ length: sampleRate * ms / 1000 },
      (_, i) => amplitude * Math.sin(i * 2 * Math.PI * 240 / sampleRate));
    processSamples(samples);
  }
  function processSamples(samples) {
    for (let i = 0; i < samples.length; i += 128) processor.process([[samples.subarray(i, i + 128)]]);
  }
  const open = () => openLessonMic({
    environment, signal: abort.signal,
    onStatus: status => statuses.push(status),
    onSpeech: () => calls.speech++,
    onFailure: reason => failures.push(reason),
    onPause,
    onAudio(turn, candidate) { turns.push(turn); candidates.push(candidate); },
  });
  function hide() {
    document.hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
  }
  return { open, calls, track, statuses, turns, candidates, failures, abort, hide, feed, processSamples, environment, node: () => node };
}

function offlineFixture({ load, beforeRender } = {}) {
  const mic = fixture({ sampleRate: 16000, load });
  const { environment, abort, calls } = mic;
  const audioBuffer = data => ({
    numberOfChannels: 1, sampleRate: 16000, length: data.length,
    duration: data.length / 16000,
    getChannelData(channel) { assert.equal(channel, 0); return data; },
    copyToChannel(source, channel) { this.getChannelData(channel).set(source); },
  });
  calls.offline = [];
  environment.OfflineAudioContext = class extends environment.AudioContext {
    constructor(channels, length, sampleRate) {
      super();
      calls.offline.push({ channels, sampleRate, length });
      this.length = length;
    }
    createBuffer(channels, length, sampleRate) {
      assert.equal(channels, 1);
      assert.equal(sampleRate, 16000);
      return audioBuffer(new Float32Array(length));
    }
    createBufferSource() {
      this.source = { connect() {}, start() { this.started = true; }, disconnect() { calls.disconnected++; } };
      return this.source;
    }
    async startRendering() {
      if (beforeRender) await beforeRender();
      assert.equal(this.source.started, true);
      // Just like an ended buffer source, do not supply silent packets
      // beyond the actual mono buffer configured by the controller.
      mic.processSamples(this.source.buffer.getChannelData(0).subarray(0, this.length));
    }
  };
  const render = data => recordedLessonTurn(environment, audioBuffer(data), abort.signal);
  return { ...mic, render };
}

const tone = (length, amplitude = .2) => Float32Array.from({ length },
  (_, i) => amplitude * Math.sin(i * 2 * Math.PI * 240 / 16000));

test('a recorded question ending mid-frame gets trailing silence for the real worklet detector', async () => {
  const clip = offlineFixture();
  const input = tone(6593);
  const answer = await clip.render(input);
  assert.equal(clip.calls.requests.length, 0);
  assert.equal(clip.calls.offline[0].channels, 1);
  assert.equal(clip.calls.offline[0].sampleRate, 16000);
  assert.ok(answer instanceof Float32Array);
  assert.ok(answer.length > input.length && answer.length < input.length + 3200);
  assert.ok(input.every((sample, i) => Math.abs(answer[i] - sample) <= 1 / 16384));
  assert.ok(answer.subarray(input.length).every(sample => sample === 0));
  assert.equal(clip.node().port.closed, true);
  assert.equal(clip.calls.disconnected, 2);
});

test('a pause at a comma keeps the premise and question together', async () => {
  const clip = offlineFixture();
  const input = new Float32Array(25600);
  input.set(tone(8000));
  input.set(tone(8000, .7), 17600);
  const turn = await clip.render(input);
  assert.ok(turn.length >= input.length);
  assert.ok(turn.subarray(17600).some(sample => sample > .6));
});

test('an offline clip containing two phrases returns only the first turn', async () => {
  const clip = offlineFixture();
  const input = new Float32Array(32000);
  input.set(tone(8000));
  input.set(tone(8000, .7), 24000);
  const answer = await clip.render(input);
  assert.ok(answer.length >= 8000 && answer.length < 16000);
  assert.ok(answer.every(sample => Math.abs(sample) < .21));
  assert.equal(clip.calls.requests.length, 0);
});

test('silence or an isolated click cannot become a recorded lesson question', async () => {
  for (const amplitude of [0, .4]) {
    const clip = offlineFixture();
    const input = new Float32Array(16000);
    input.set(tone(320, amplitude), 3200);
    await assert.rejects(clip.render(input), /sample/);
    assert.equal(clip.calls.requests.length, 0);
    assert.equal(clip.node().port.closed, true);
    assert.equal(clip.calls.disconnected, 2);
  }
});

// A simulated worklet stall must settle before the next event-loop turn
// once we advance the deadline. Do not wait on real wall-clock timers.
const settled = pending => Promise.race([pending, new Promise((_, reject) => {
  setImmediate(() => reject(Error('Still waiting for the worklet.')));
})]);

test('a stalled offline module yields the exact real worklet phrase with no late capture', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const input = new Float32Array(28713);
  input.set(tone(9100, 1.3), 3200);
  input.set(tone(6813, .3), 21900);
  const reference = offlineFixture();
  const expected = await reference.render(input);
  assert.equal(reference.node().port.closed, true);
  const loading = Promise.withResolvers();
  const clip = offlineFixture({ load: () => loading.promise });
  const pending = clip.render(input);
  t.mock.timers.tick(300);
  assert.deepEqual(await settled(pending), expected);
  assert.equal(clip.calls.requests.length, 0);
  loading.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(clip.node(), undefined);
});

test('a stalled render shares the module deadline, closes its ports and ignores late packets', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const input = tone(6501);
  const expected = await offlineFixture().render(input);
  const loaded = Promise.withResolvers(), started = Promise.withResolvers(), resume = Promise.withResolvers();
  const clip = offlineFixture({ load: () => loaded.promise,
    beforeRender: () => { started.resolve(); return resume.promise; } });
  const pending = clip.render(input);
  t.mock.timers.tick(220);
  loaded.resolve();
  await started.promise;
  t.mock.timers.tick(80);
  assert.deepEqual(await settled(pending), expected);
  assert.equal(clip.node().port.onmessage, null);
  assert.equal(clip.node().port.closed, true);
  assert.equal(clip.calls.disconnected, 2);
  resume.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(clip.calls.requests.length, 0);
});

test('the offline fallback detects silence and ignores a late module rejection', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const loading = Promise.withResolvers();
  const clip = offlineFixture({ load: () => loading.promise });
  const input = new Float32Array(9000);
  input.set(tone(320), 3200);
  const pending = clip.render(input);
  t.mock.timers.tick(300);
  await assert.rejects(settled(pending), /sample/);
  loading.reject(Error('Module ended late.'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(clip.node(), undefined);
  assert.equal(clip.calls.requests.length, 0);
});

test('offline capture rejects invalid or oversized decoded data before loading a worklet', async () => {
  const clip = offlineFixture();
  const audio = { numberOfChannels: 1, sampleRate: 16000, length: 8000 };
  for (const invalid of [{ numberOfChannels: 2 }, { sampleRate: 48000 }, { length: 0 }, { length: 240001 }]) {
    await assert.rejects(recordedLessonTurn(clip.environment, { ...audio, ...invalid }, clip.abort.signal), /sample/);
  }
  assert.equal(clip.calls.offline.length, 0);
  assert.equal(clip.calls.requests.length, 0);
});

test('cancelling a stalled module wins immediately even on the fallback deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const elapsed of [0, 300]) {
    const clip = offlineFixture({ load: () => new Promise(() => {}) });
    const pending = clip.render(tone(8000));
    t.mock.timers.tick(elapsed);
    clip.abort.abort();
    await assert.rejects(settled(pending), { name: 'AbortError' });
    assert.equal(clip.node(), undefined);
    assert.equal(clip.calls.requests.length, 0);
  }
});

test('cancelling before or during offline setup never creates a capture node', async () => {
  for (const early of [true, false]) {
    const loading = Promise.withResolvers();
    const clip = offlineFixture({ load: () => loading.promise });
    if (early) clip.abort.abort();
    const pending = clip.render(tone(8000));
    if (!early) clip.abort.abort();
    loading.resolve();
    await assert.rejects(pending, { name: 'AbortError' });
    assert.equal(clip.calls.offline.length, early ? 0 : 1);
    assert.equal(clip.node(), undefined);
    assert.equal(clip.calls.requests.length, 0);
  }
});

test('cancelling an offline render detaches the processor before late packets arrive', async () => {
  const started = Promise.withResolvers(), resume = Promise.withResolvers();
  const clip = offlineFixture({ beforeRender: () => { started.resolve(); return resume.promise; } });
  const pending = clip.render(tone(8000));
  await started.promise;
  clip.abort.abort();
  await assert.rejects(pending);
  assert.equal(clip.node().port.onmessage, null);
  assert.equal(clip.node().port.closed, true);
  assert.equal(clip.calls.disconnected, 2);
  resume.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(clip.calls.requests.length, 0);
});

for (const sampleRate of [44100, 48000]) {
  test('explicit mono capture at ' + sampleRate + ' Hz gives one 16 kHz float turn with preroll', async () => {
    const mic = fixture({ sampleRate });
    assert.equal(mic.calls.requests.length, 0);
    const control = await mic.open();
    const [{ audio, video }] = mic.calls.requests;
    assert.equal(audio.channelCount, 1);
    assert.equal(audio.echoCancellation, true);
    assert.equal(video, false);
    mic.feed(400);
    mic.feed(20, .4); // a click
    mic.feed(400, .002);
    assert.equal(mic.calls.speech, 0);
    mic.feed(500, .2);
    assert.equal(mic.calls.speech, 1);
    assert.equal(mic.statuses.at(-1), 'hearing');
    mic.feed(200);
    assert.equal(mic.turns.length, 0);
    mic.feed(300, .2);
    mic.feed(1000);
    assert.equal(mic.turns.length, 1);
    const [turn] = mic.turns;
    assert.ok(turn instanceof Float32Array);
    const first = turn.findIndex(n => Math.abs(n) > .1);
    const last = turn.findLastIndex(n => Math.abs(n) > .1);
    assert.ok(first >= 1200 && first < 6000, 'retains a short lead-in');
    assert.ok(Math.abs(last - first - 16000) < 80, 'one second of audio at 16 kHz');
    assert.ok(turn.every(n => Number.isFinite(n) && Math.abs(n) <= 1));
    assert.deepEqual(mic.statuses, ['listening', 'hearing', 'listening']);
    control.close();
  });
}

test('a short pause offers the exact final samples without completing or detaching the turn', async () => {
  const previews = [];
  const mic = fixture({ sampleRate: 16000, onPause(audio) {
    previews.push(structuredClone(audio, { transfer: [audio.buffer] }));
    return 'pending';
  } });
  const control = await mic.open();
  mic.feed(500, .2);
  mic.feed(220);
  assert.equal(previews.length, 0);
  mic.feed(20);
  assert.equal(previews.length, 1);
  mic.feed(440);
  assert.equal(mic.turns.length, 0);
  assert.equal(mic.statuses.at(-1), 'hearing');
  mic.feed(20);
  assert.deepEqual(mic.turns, previews);
  assert.deepEqual(mic.candidates, ['pending']);
  control.close();
});

test('resumed speech invalidates a short pause and cannot trigger repeated recognition', async () => {
  let attempts = 0;
  const mic = fixture({ sampleRate: 16000, onPause: () => ++attempts });
  const control = await mic.open();
  for (const amplitude of [.2, .3, .6]) {
    mic.feed(400, amplitude);
    mic.feed(600);
  }
  assert.equal(mic.turns.length, 0);
  mic.feed(100);
  assert.equal(attempts, 1);
  assert.deepEqual(mic.candidates, [undefined]);
  assert.ok(mic.turns[0].some(sample => sample > .5));
  control.close();
});

test('discarding an interrupted phrase drops the early reading before the next question', async () => {
  let attempts = 0;
  const mic = fixture({ onPause: () => ++attempts });
  const control = await mic.open();
  mic.feed(400, .5);
  mic.feed(300);
  control.discard();
  mic.feed(800);
  assert.equal(mic.turns.length, 0);
  mic.feed(400, .2);
  mic.feed(800);
  assert.deepEqual(mic.candidates, [2]);
  assert.ok(mic.turns[0].every(sample => Math.abs(sample) < .21));
  control.close();
});

test('one continuous sound is capped at twelve seconds and needs silence before another turn', async () => {
  const mic = fixture();
  const control = await mic.open();
  mic.feed(14300, .1);
  mic.feed(1000);
  assert.equal(mic.turns.length, 1);
  assert.equal(mic.turns[0].length, 192000);
  assert.equal(mic.calls.speech, 1);
  mic.feed(400, .12);
  mic.feed(1000);
  assert.equal(mic.turns.length, 2);
  control.close();
});

test('muting disables capture, discards speech in progress and starts with an empty buffer', async () => {
  const mic = fixture();
  const control = await mic.open();
  mic.feed(300, .7);
  control.setMuted(true);
  assert.equal(mic.track.enabled, false);
  mic.feed(600, .8);
  mic.feed(1000);
  assert.equal(mic.turns.length, 0);
  assert.equal(mic.calls.speech, 1);
  control.setMuted(false);
  assert.equal(mic.track.enabled, true);
  mic.feed(450, .1);
  mic.feed(1000);
  assert.equal(mic.turns.length, 1);
  assert.ok(mic.turns[0].every(n => Math.abs(n) < .11));
  control.close();
});

for (const [event, reason] of [['close'], ['abort'], ['hidden', 'hidden'], ['pagehide', 'hidden'],
  ['ended', 'missing'], ['mute', 'unavailable'], ['processorerror', 'unavailable']]) {
  test(event + ' releases tracks exactly once and never publishes a late turn', async () => {
    let attempted = 0;
    const mic = fixture({ onPause: () => ++attempted });
    const control = await mic.open();
    mic.feed(250, .12);
    mic.feed(300);
    assert.equal(attempted, 1);
    const late = mic.node().port.onmessage;
    if (event === 'close') control.close();
    else if (event === 'abort') mic.abort.abort();
    else if (event === 'hidden') mic.hide();
    else if (event === 'pagehide') mic.environment.dispatchEvent(new Event(event));
    else if (event === 'processorerror') mic.node().dispatchEvent(new Event(event));
    else mic.track.dispatchEvent(new Event(event));
    assert.equal(mic.track.stopped, 1);
    assert.equal(mic.node().port.closed, true);
    assert.equal(mic.calls.disconnected, 2);
    assert.equal(mic.calls.contextsClosed, 1);
    control.close();
    mic.abort.abort();
    mic.hide();
    for (let i = 0; i < 60; i++) late({ data: new ArrayBuffer(640) });
    assert.equal(mic.track.stopped, 1);
    assert.equal(mic.turns.length, 0);
    assert.deepEqual(mic.failures, reason ? [reason] : []);
  });
}

test('no request when already hidden or cancelled', async () => {
  for (const action of ['hide', 'abort']) {
    const mic = fixture();
    if (action === 'hide') mic.hide();
    else mic.abort.abort();
    const control = await mic.open();
    assert.equal(mic.calls.requests.length, 0);
    assert.deepEqual(mic.failures, action === 'hide' ? ['hidden'] : []);
    control.close();
  }
});

test('the local processor can load during an explicit permission request without starting capture', async () => {
  const permission = Promise.withResolvers();
  let loaded = false;
  const mic = fixture({ permission: stream => permission.promise.then(() => stream),
    load: () => { loaded = true; } });
  assert.equal(loaded, false);
  const pending = mic.open();
  await Promise.resolve();
  assert.equal(loaded, true);
  assert.equal(mic.node(), undefined);
  assert.deepEqual(mic.statuses, []);
  permission.resolve();
  const control = await pending;
  assert.deepEqual(mic.statuses, ['listening']);
  control.close();
});

test('private voice mutes a newly granted track during playback and resumes the worklet after interruption', async t => {
  const permission = Promise.withResolvers();
  const mic = fixture({ permission: stream => permission.promise.then(() => stream) });
  let state, speaking;
  const content = lessonContent('current', 'en');
  const questions = ['Ask me a question', 'Pause'];
  mic.environment.SpeechSynthesisUtterance = class {};
  mic.environment.speechSynthesis = {
    getVoices: () => [{ lang: 'en-IN', localService: true }],
    speak(item) { speaking = item; item.onstart(); },
    cancel() { speaking = null; },
  };
  const session = lessonConversation({
    environment: mic.environment, update: value => { state = value; }, move() {},
    lesson: { model: 'current', step: 0, content, frames: lessonFrames('current', content, 'en'), teacher: true, privateAsk: true },
    createEngine: () => ({ async open() {}, async hear() { return { transcript: questions.shift() }; }, dispose() {} }),
  });
  t.after(() => session.dispose());
  const phrase = async () => {
    mic.feed(450, .12);
    mic.feed(1000);
    await new Promise(resolve => setImmediate(resolve));
  };
  await session.start();
  const opening = session.microphone();
  await session.turn({ text: 'Ask me a question' });
  assert.equal(state.audio, 'speaking');
  permission.resolve();
  await opening;
  assert.equal(mic.track.enabled, false);
  await phrase();
  assert.equal(state.audio, 'speaking');
  assert.equal(questions.length, 2);
  session.interrupt();
  assert.equal(mic.track.enabled, true);
  await phrase();
  assert.equal(state.heard, 'Ask me a question');
  assert.equal(mic.track.enabled, false);
  speaking.onend();
  assert.equal(mic.track.enabled, true);
  await phrase();
  assert.equal(state.mic, 'off');
  assert.equal(mic.track.stopped, 1);
  assert.equal(mic.calls.requests.length, 1);
});

test('approval arriving after cancellation immediately releases the delayed microphone', async () => {
  let approve;
  const mic = fixture({ permission: stream => new Promise(resolve => { approve = () => resolve(stream); }) });
  const pending = mic.open();
  await Promise.resolve();
  mic.abort.abort();
  approve();
  const control = await pending;
  await Promise.resolve();
  assert.equal(mic.track.stopped, 1);
  assert.deepEqual(mic.statuses, []);
  assert.deepEqual(mic.failures, []);
  control.close();
});

test('a worklet failure releases the already granted microphone without disclosing details', async () => {
  const mic = fixture({ load: () => { throw Error('private diagnostic'); } });
  await mic.open();
  assert.equal(mic.track.stopped, 1);
  assert.deepEqual(mic.failures, ['unavailable']);
});

test('hiding a lesson during worklet setup releases the granted microphone immediately', async () => {
  let started, finish;
  const loading = new Promise(resolve => { started = resolve; });
  const mic = fixture({ load: () => new Promise(resolve => { finish = resolve; started(); }) });
  const pending = mic.open();
  await loading;
  mic.hide();
  assert.equal(mic.track.stopped, 1);
  assert.deepEqual(mic.failures, ['hidden']);
  finish();
  await pending;
  assert.deepEqual(mic.statuses, []);
  assert.equal(mic.node(), undefined);
});

test('an unavailable audio worklet never prompts for device access', async () => {
  const mic = fixture();
  const Context = mic.environment.AudioContext;
  mic.environment.AudioContext = class extends Context { audioWorklet = undefined; };
  await mic.open();
  assert.equal(mic.calls.requests.length, 0);
  assert.deepEqual(mic.failures, ['unavailable']);
  assert.equal(mic.calls.contextsClosed, 1);
});

test('an already-ended input or lost permission never leaves a stream open', async () => {
  for (const state of ['ended', 'inactive']) {
    const mic = fixture({ permission: async stream => {
      if (state === 'ended') stream.getAudioTracks()[0].readyState = 'ended';
      else stream.active = false;
      return stream;
    } });
    await mic.open();
    assert.equal(mic.track.stopped, 1);
    assert.deepEqual(mic.failures, ['missing']);
    assert.deepEqual(mic.statuses, []);
  }
});

test('permission and device errors disclose only the failure category', async () => {
  for (const [name, code] of [['NotAllowedError', 'denied'], ['NotFoundError', 'missing'], ['NotReadableError', 'unavailable']]) {
    const mic = fixture({ permission: async () => { throw new DOMException('private diagnostic', name); } });
    const control = await mic.open();
    control.close();
    assert.deepEqual(mic.failures, [code]);
    assert.deepEqual(mic.statuses, []);
    assert.equal(mic.calls.contextsClosed, 1);
  }
});

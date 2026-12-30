import test from 'node:test';
import assert from 'node:assert/strict';
import { lessonContent, lessonFrames } from '../src/lib/visualLesson.js';
import { lessonEngine, lessonAudioSample } from '../src/lib/lessonEngine.js';
import { lessonEvidence, groundedTurn, rankEvidence, followUpQuery, directedTurn, verifySpokenText,
  needsReadback, checkChoice, teachingStep, relatedMove } from '../src/lib/lessonIntelligence.js';

const content = lessonContent('plates', 'en');
const frames = lessonFrames('plates', content, 'en');
const lesson = { content, frames, model: 'plates', step: 1, teacher: false };
const teacher = { ...lesson, teacher: true };
const rows = lessonEvidence(lesson);

test('a follow-up prefers a fresh related explanation and ignores a low similarity scene', () => {
  const vectors = [[1,0], [0,1], [.8,.6], [.78,.626]];
  assert.equal(relatedMove(0, [0,1,2,3], vectors), 2);
  assert.equal(relatedMove(0, [0,1,2,3], vectors, 2), 3);
  assert.equal(relatedMove(0, [0,1], vectors), null);
  assert.equal(relatedMove(0, [0,1,2], vectors, 2), 2);
});

test('a teacher can draw attention to a relevant idea before advancing to another demonstration', () => {
  const vectors = [[.8,.6], [0,1], [1,0], [.78,.626], [0,1]];
  const order = [4,1,2,3,0];
  assert.equal(relatedMove(2, order, vectors, undefined, rows), 0);
  assert.equal(relatedMove(2, order, vectors, 0, rows), 3);
  assert.equal(relatedMove(2, order, vectors), 3);
  assert.equal(relatedMove(0, order, vectors, undefined, rows), 3);
});

test('a wrong choice on the microphone question rewinds the scene from 3d to 2d', () => {
  const check = teachingStep(lesson, frames.length - 1);
  const retry = checkChoice({ ...lesson, step: 3 }, check, 0);
  assert.match(retry.lines[0], /2d to d/);
  assert.equal(retry.step, 2);
  assert.equal(checkChoice(teacher, check, 0), null);
});

test('only row identifiers can select a response and a scene', () => {
  assert.deepEqual(groundedTurn(lesson, { index: 2, text: 'Untrusted', step: 5000, grade: 5 }),
    { kind: 'explain', lines: [frames[2].text], step: 2 });
  for (const index of ['2', NaN, -1, .3, undefined, rows.length]) assert.equal(groundedTurn(lesson, { index }), null);
});

test('the class has no solution row and can request a discussion prompt', () => {
  assert.ok(rows.some(row => row.text === content.why));
  assert.ok(!lessonEvidence(teacher).some(row => row.text === content.why));
  assert.deepEqual(directedTurn(teacher, 'What should I ask the class?').lines, [content.question]);
  assert.deepEqual(directedTurn(lesson, 'Can you test me?').lines, [content.question]);
});

test('precise details outweigh a nearby generic reading on the same object', () => {
  const scores = rows.map((_, i) => i === 1 ? .6 : i === 2 ? .57 : .35);
  const best = rankEvidence(scores, 1, 1, rows, 'What is the relationship between the separation of the plates and the charge?');
  assert.deepEqual(best.map(row => row.index), [2]);
  assert.match(groundedTurn(lesson, best[0]).lines[0], /charge at the same voltage/);
});

test('spoken and typed electrical readings cannot select a different value or unit in either role', () => {
  const content = lessonContent('current', 'en');
  const frames = lessonFrames('current', content, 'en');
  for (const teacher of [false, true]) {
    const circuit = lessonEvidence({ content, frames, model: 'current', teacher });
    const scores = circuit.map((_, i) => i === 2 ? .95 : .48);
    const rank = text => rankEvidence(scores, 2, 2, circuit, text).map(r => circuit[r.index].step);
    for (const reading of ['nine volt', '9V', 'nine-volt', '9 volts', '9.0 V']) {
      assert.deepEqual(rank('How many amperes flow with a ' + reading + ' supply?'), [3]);
    }
    assert.deepEqual(rank('What happens at three volts?'), [1]);
    assert.deepEqual(rank('What happens at 9 V with three ohms of resistance?'), [3]);
    for (const reading of ['9 amps', '900 V', '9.5 V', '-9V', 'minus nine volts', 'twenty-nine volts',
      'point nine volts', '9 volts and 2 amperes', '6 V or 9 V']) {
      assert.deepEqual(rank('What happens at ' + reading + '?'), [], reading);
    }
    assert.deepEqual(rankEvidence(scores.map(() => .1), 2, 2, circuit, 'at 9V'), []);
  }
});

test('a follow-up anchors to the last reviewed reading and avoids repeating it', () => {
  const follow = followUpQuery('Why is that?', 2, rows, 1);
  assert.deepEqual(follow, { text: frames[2].text, index: 2 });
  for (const phrase of ['Could you explain that in another way?', 'Please say it more simply.',
    'Would you explain this in simpler words, please?', 'Can you explain it differently?']) {
    assert.deepEqual(followUpQuery(phrase, 2, rows, 1), follow);
  }
  assert.equal(followUpQuery('Can you explain it another way at 9 V?', 2, rows, 1), null);
  assert.equal(followUpQuery('Why is the sky blue?', 2, rows, 1), null);
  assert.equal(followUpQuery('How so?', -1, rows, 3).index, 3);
  const ranked = rankEvidence(rows.map((_, i) => i === 2 ? .98 : .45), 2, 2, rows, 'Why?', follow);
  assert.ok(ranked.length > 0 && ranked.every(row => ['idea', 'reason'].includes(rows[row.index].kind)));
  assert.deepEqual(directedTurn(lesson, 'Say that again', { lines: [content.why] }).lines, [content.why]);
  assert.equal(directedTurn(teacher, 'Repeat', { lines: [content.why] }), null);
});

test('weak, malformed and ambiguous evidence have bounded outcomes', () => {
  for (const values of [null, [], [1], rows.map(() => .24), rows.map(() => NaN)]) {
    assert.deepEqual(rankEvidence(values, 1, 1, rows), []);
  }
  assert.equal(rankEvidence(rows.map(() => .5), 1, undefined, rows).length, 3);
  for (const value of ['', '(noise)', '[quiet]', {}, 'a'.repeat(401), '!!', 'abc\0']) assert.equal(verifySpokenText(value), '');
  assert.equal(verifySpokenText(' how \n  so?  '), 'how so?');
  for (const input of ['2d', 'nine', 'fifteen', 'forty', '30%', 'volts', 'minus', 'Ω']) assert.ok(needsReadback(input));
  assert.ok(!needsReadback('Show the next step.'));
});

function harness(t) {
  const updates = [], sends = [];
  const worker = {
    terminations: 0,
    postMessage(data, transfer) { sends.push({ data, transfer }); },
    terminate() { this.terminations++; },
    reply(id, body) { this.onmessage({ data: { id, ...body } }); },
  };
  const engine = lessonEngine({ ...teacher, account: 'private', sourceToken: 'redacted' }, update => updates.push(update), () => worker);
  t.after(() => engine.dispose());
  return { engine, worker, sends, updates };
}

test('opening is single-flight, uses only the lesson, and ignores delayed events', async t => {
  const { engine, worker, sends, updates } = harness(t);
  const open = engine.open();
  assert.deepEqual(sends[0].data, { id: 1, action: 'open', title: content.name, rows: lessonEvidence(teacher) });
  await assert.rejects(engine.ask('Hi'), /busy/);
  worker.reply(1, { state: 'model' });
  worker.reply(1, { result: { ready: true } });
  assert.deepEqual(await open, { ready: true });
  const audio = new Float32Array(16000);
  const hear = engine.hear(audio);
  assert.deepEqual(sends[1].transfer, [audio.buffer]);
  worker.reply(1, { state: 'late' });
  worker.reply(1, { result: { transcript: 'old' } });
  worker.reply(2, { result: { transcript: 'new' } });
  assert.deepEqual(await hear, { transcript: 'new' });
  assert.deepEqual(updates, ['model']);
  const reply = engine.ask('Why?', 2, 0);
  assert.deepEqual(sends[2].data, { id: 3, action: 'ask', text: 'Why?', step: 2, previous: 0, teacher: true });
  engine.dispose();
  worker.reply(3, { result: { index: 2 } });
  await assert.rejects(reply, /closed/);
  worker.onerror();
  assert.deepEqual(updates, ['model']);
  assert.equal(worker.terminations, 1);
});

test('partial speech is scoped to the active request, ordered and never authoritative', async () => {
  const updates = [];
  const worker = { postMessage() {}, terminate() {} };
  const engine = lessonEngine(lesson, (...args) => updates.push(args), () => worker);
  const result = engine.hear(new Float32Array(16000));
  const send = data => worker.onmessage({ data });
  send({ id: 1, partial: 'Right', revision: 2 });
  send({ id: 1, partial: 'Late', revision: 1 });
  send({ id: 1, partial: 'Duplicate', revision: 2 });
  send({ id: 0, partial: 'Stale', revision: 3 });
  send({ id: 1, result: { transcript: 'Final' } });
  send({ id: 1, partial: 'Late', revision: 4 });
  assert.deepEqual(await result, { transcript: 'Final' });
  assert.deepEqual(updates, [['transcribing', 'Right']]);
  engine.dispose();
});

test('preparing the voice session sends no audio or transcript and cannot resurrect a closed worker', async t => {
  const { engine, worker, sends } = harness(t);
  const open = engine.open();
  engine.warmSpeech();
  worker.reply(1, { result: { ready: true } });
  await open;
  engine.warmSpeech();
  engine.dispose();
  engine.warmSpeech();
  assert.deepEqual(sends.map(item => item.data.action), ['open', 'warm']);
  assert.deepEqual(sends[1].data, { action: 'warm' });
});

test('timeouts terminate the worker and idle worker loss is reported exactly once', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { engine, worker, updates } = harness(t);
  const pending = engine.open();
  t.mock.timers.tick(60001);
  await assert.rejects(pending, /closed/);
  assert.deepEqual(updates, ['unavailable']);
  assert.equal(worker.terminations, 1);
  const idle = harness(t);
  idle.worker.onerror();
  idle.worker.onmessageerror();
  assert.deepEqual(idle.updates, ['unavailable']);
  assert.equal(idle.worker.terminations, 1);
});

test('preparing the public sample shares only a decoded recording and still captures every turn', async () => {
  const { loadLessonSample } = await import('../src/lib/lessonEngine.js');
  const fetches = [];
  let turns = 0;
  const env = {
    async fetch(url) {
      fetches.push(url);
      return { ok: true, async json() { return { version: 1, locale: 'en', lines: [content.question] }; },
        async arrayBuffer() { return new ArrayBuffer(2); } };
    },
    OfflineAudioContext: class {
      async decodeAudioData() { return { numberOfChannels: 1, duration: 1 }; }
    },
  };
  const signal = new AbortController().signal;
  const clip = loadLessonSample(env, content.question, signal);
  const capture = () => ++turns;
  assert.equal(await lessonAudioSample(env, content.question, signal, capture, clip), 1);
  assert.equal(await lessonAudioSample(env, content.question, signal, capture, clip), 2);
  assert.equal(fetches.length, 2);
  await assert.rejects(lessonAudioSample(env, 'another topic', signal, capture, clip), /sample/);
  assert.equal(turns, 2);
});

test('the recorded sample fetches only a numbered local clip without credentials and decodes at 16 kHz', async () => {
  const calls = [], abort = new AbortController();
  const env = {
    async fetch(url, options) {
      calls.push(url);
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'error');
      if (url.endsWith('index.json')) {
        assert.equal(options.referrerPolicy, 'no-referrer');
        assert.equal(options.cache, 'no-store');
        assert.notEqual(options.signal, abort.signal);
      } else assert.equal(options.signal, abort.signal);
      return { ok: true, async json() { return { version: 1, locale: 'en', lines: ['other', content.question] }; },
        async arrayBuffer() { return new ArrayBuffer(10); } };
    },
    OfflineAudioContext: class {
      constructor(channels, length, hz) { assert.deepEqual([channels, length, hz], [1, 1, 16000]); }
      async decodeAudioData() { return { numberOfChannels: 1, duration: 2, getChannelData: () => [0, .25] }; }
    },
  };
  const capture = (environment, audio, signal) => {
    assert.equal(environment, env);
    assert.equal(signal, abort.signal);
    return new Float32Array(audio.getChannelData(0));
  };
  assert.deepEqual(await lessonAudioSample(env, content.question, abort.signal, capture), Float32Array.of(0, .25));
  assert.deepEqual(calls, ['/lesson-audio.local/en/index.json', '/lesson-audio.local/en/1.wav']);
  await assert.rejects(lessonAudioSample(env, 'never forward this', abort.signal), /sample/);
  assert.equal(calls.length, 2);
  abort.abort();
  await assert.rejects(lessonAudioSample(env, content.question, abort.signal), { name: 'AbortError' });
});

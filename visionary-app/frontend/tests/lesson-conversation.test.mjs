import assert from 'node:assert/strict';
import test from 'node:test';
import { lessonConversation } from '../src/lib/lessonConversation.js';
import { lessonContent, lessonFrames } from '../src/lib/visualLesson.js';

const settle = () => new Promise(resolve => setImmediate(resolve));
const samples = () => Float32Array.of(.02, -.18, .14, -.02);

// Only the device and inference boundaries are synthetic. Use the product
// lesson, scene navigation, readback rules and evidence selection end to end.
function classroom(t, { teacher = false, privateAsk = false, resumeIndex, authorized, open, hear, ask, sample } = {}) {
  const content = lessonContent('current', 'en');
  const frames = lessonFrames('current', content, 'en');
  const lesson = { model: 'current', step: 1, teacher, privateAsk, content, frames, resumeIndex };
  const updates = [], moves = [], spoken = [], engines = [], microphones = [];
  let ended, playback;
  const questions = [], recordings = [], phrases = [], samplesRequested = [];
  const session = lessonConversation({
    lesson, authorized, environment: {}, update: state => updates.push(state), move: step => moves.push(step),
    createAudio({ onState }) {
      playback = onState;
      ended = () => onState('idle');
      return {
        speak(lines) { spoken.push(lines); onState('speaking'); },
        stop() { onState('idle'); },
        dispose() {},
      };
    },
    createEngine(_lesson, progress) {
      const engine = {
        progress, disposed: false,
        async open() { return open?.(); },
        async hear(audio) {
          recordings.push(audio);
          return hear ? hear(audio) : { transcript: phrases.shift() };
        },
        async ask(text, step, previous, spoken) {
          questions.push({ text, step, previous, spoken });
          return ask ? ask(text) : { index: 2, method: 'language' };
        },
        dispose() { this.disposed = true; },
      };
      engines.push(engine);
      return engine;
    },
    async createMic(callbacks) {
      const control = {
        ...callbacks, muted: [], closed: false,
        setMuted(value) { this.muted.push(value); },
        close() { this.closed = true; },
      };
      microphones.push(control);
      callbacks.onStatus('listening');
      return control;
    },
    async sample(_environment, question, signal) {
      samplesRequested.push({ question, signal });
      return sample ? sample() : samples();
    },
  });
  t.after(() => session.dispose());
  const state = () => updates.at(-1);
  async function startVoice() {
    await session.start();
    await session.microphone();
    return microphones.at(-1);
  }
  async function say(text) {
    phrases.push(text);
    const mic = microphones.at(-1);
    mic.onSpeech();
    mic.onAudio(samples());
    await settle();
  }
  return { session, startVoice, say, state, content, frames, updates, moves, spoken, ended, playback,
    engines, microphones, questions, recordings, phrases, samplesRequested };
}

for (const teacher of [false, true]) test((teacher ? 'teacher' : 'student') +
  ' never falls back to a scene with conflicting or unsupported measurements', async t => {
  for (const index of [null, 2]) {
    const c = classroom(t, { teacher, ask: async () => ({ index, method: 'semantic', hosted: true }) });
    await c.session.start();
    await c.session.turn({ text: 'Show me 6 volts' });
    assert.deepEqual(c.moves, [2]);
    for (const text of ['What happens at 9 volts and 2 amperes?', 'What is the current at twelve volts?',
      'What happens at ten volts?', 'Show 30 millivolts', 'Show me -6 V', 'Show 9 V and 2 A']) {
      await c.session.turn({ text });
      assert.equal(c.state().error, 'outside', text);
      assert.equal(c.spoken.length, 1);
      assert.deepEqual(c.moves, [2]);
    }
    await c.session.turn({ text: 'Show 9 V' });
    assert.deepEqual(c.moves, [2, 3]);
  }
});

for (const teacher of [true, false]) test('a saved circuit follow-up keeps the selected reading, teacher=' + teacher, async t => {
  const c = classroom(t, { teacher, privateAsk: true, resumeIndex: 3, ask: () => ({ index: 1, method: 'semantic' }) });
  await c.session.start();
  assert.deepEqual(c.spoken, []);
  assert.equal(c.state().heard, '');
  assert.deepEqual(c.state().lines, [c.frames[3].text]);
  await c.session.turn({ text: 'Explain it another way' });
  assert.deepEqual(c.spoken, [[c.content.note, c.frames[3].text]]);
  await c.session.turn({ text: 'What happens at 3 volts?' });
  assert.equal(c.spoken.at(-1)[0], c.frames[1].text);
});

for (const teacher of [true, false]) test('the extra passage and replay keep the requested voltage, teacher=' + teacher, async t => {
  const c = classroom(t, { teacher, ask: () => ({ index: 3, method: 'semantic', hosted: true }) });
  await c.session.start();
  let calls = 0;
  c.engines[0].coach = async (...args) => {
    calls++;
    assert.equal(args.length, 1);
    assert.ok(args[0] instanceof AbortSignal);
    return { selections: [null,null,null,1,null,null] };
  };
  await c.session.turn({ text: 'What happens at nine volts?' });
  await settle();
  assert.equal(calls, 1);
  assert.deepEqual(c.state().lines, [c.frames[3].text]);
  assert.equal(c.state().method, 'semantic');
  c.session.repeat();
  assert.deepEqual(c.spoken, [[c.frames[3].text], [c.frames[3].text]]);
});

test('a verified account denial during a coaching turn clears the transcript and closes the microphone', async t => {
  const c = classroom(t);
  const mic = await c.startVoice();
  c.engines[0].coach = async () => ({ denied: true });
  await c.say('How does resistance affect current?');
  assert.equal(mic.closed, true);
  assert.equal(c.engines[0].disposed, true);
  assert.equal(c.state().error, 'access');
  assert.equal(c.state().heard, '');
  assert.deepEqual(c.state().lines, []);
  assert.equal(c.state().ready, false);
});

test('an interrupted or stopped turn never receives a late coaching answer', async t => {
  for (const action of ['interrupt', 'stop', 'dispose']) {
    const c = classroom(t);
    await c.session.start();
    const pending = Promise.withResolvers();
    let signal;
    c.engines[0].coach = async request => { signal = request; return pending.promise; };
    await c.session.turn({ text: 'How does resistance affect current?' });
    assert.deepEqual(c.spoken, [[c.frames[2].text]]);
    c.session[action]();
    assert.ok(signal.aborted);
    const count = c.updates.length;
    pending.resolve({ selections: [1,2,1,0,1,0,null] });
    await settle();
    assert.equal(c.updates.length, count);
    assert.equal(c.spoken.length, 1);
  }
});

test('a spoken walkthrough waits for each scene, stops for a question and resumes in the same example', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const c = classroom(t);
  const mic = await c.startVoice();
  await c.say('Can you walk me through this?');
  assert.deepEqual(c.spoken, [[c.frames[0].text]]);
  assert.deepEqual(c.moves, [0]);
  t.mock.timers.tick(5000);
  assert.equal(c.moves.length, 1);
  c.ended();
  t.mock.timers.tick(500);
  assert.deepEqual(c.moves, [0, 1]);
  c.ended();
  mic.onSpeech();
  t.mock.timers.tick(1100);
  assert.equal(c.moves.length, 2);
  assert.equal(c.state().narrating, false);
  assert.equal(c.state().canResume, true);
  await c.say('Give me a hint');
  assert.equal(c.spoken.at(-1)[0], c.content.hint);
  await c.say('Keep going');
  assert.deepEqual(c.moves, [0, 1, 2]);
  assert.equal(c.microphones.length, 1);
  await c.say('Stop listening');
  assert.equal(mic.closed, true);
  assert.equal(c.state().canResume, false);
  assert.equal(c.state().mic, 'off');
  assert.equal(c.state().heard, '');
});

for (const teacher of [false, true]) test((teacher ? 'teacher' : 'student') + ' reaches a real-world question without grading or automatic reveal', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const c = classroom(t, { teacher });
  await c.session.start();
  await c.session.turn({ text: 'Teach me' });
  for (let i = 1; i < c.frames.length; i++) {
    c.ended();
    t.mock.timers.tick(500);
  }
  assert.equal(c.state().narrating, false);
  assert.match(c.state().lines[0], /seat heater/);
  assert.deepEqual(c.moves, [0, 1, 2, 3]);
  const count = c.spoken.length;
  c.ended();
  t.mock.timers.tick(2000);
  assert.equal(c.spoken.length, count);
  if (teacher) {
    assert.equal(c.state().choices, undefined);
    c.session.choose(1);
    assert.equal(c.spoken.length, count);
  } else {
    const choices = c.state().choices;
    const correct = choices.indexOf('4 A');
    assert.ok(correct >= 0);
    c.session.choose((correct + 1) % choices.length);
    assert.match(c.state().lines[0], /6 V and 2 A/);
    assert.equal(c.moves.at(-1), 2);
    assert.deepEqual(c.state().choices, choices);
    c.session.choose(correct);
    assert.match(c.state().lines[0], /gives 4 A/);
    assert.equal(c.state().choices, undefined);
    c.session.choose(correct);
    assert.equal(c.spoken.length, count + 2);
  }
});

for (const early of [false, true]) test('recognition finishing ' + (early ? 'before' : 'after') +
  ' the final pause runs once and never leaks a partial caption', async t => {
  const pending = Promise.withResolvers();
  const c = classroom(t, { hear: () => pending.promise });
  const mic = await c.startVoice();
  mic.onSpeech();
  const candidate = mic.onPause(samples());
  assert.equal(c.recordings.length, 1);
  const finish = () => pending.resolve({ transcript: 'Give me a hint' });
  if (early) finish();
  await settle();
  assert.equal(c.state().busy, false);
  assert.deepEqual(c.spoken, []);
  assert.deepEqual(c.moves, []);
  mic.onAudio(samples(), candidate);
  if (!early) {
    c.engines[0].progress('transcribing', 'Teach me');
    finish();
  }
  await settle();
  assert.ok(c.updates.every(state => state.heard !== 'Teach me'));
  assert.deepEqual(c.spoken, [[c.content.hint]]);
  assert.equal(c.recordings.length, 1);
  assert.equal(c.state().busy, false);
});

test('an invalidated pause drains before the complete question touches the same worker', async t => {
  const pending = Promise.withResolvers();
  const first = samples(), full = samples();
  const c = classroom(t, { hear: audio => audio === first ? pending.promise : { transcript: 'Give me a hint' } });
  const mic = await c.startVoice();
  mic.onSpeech();
  mic.onPause(first);
  mic.onAudio(full);
  assert.equal(c.recordings.length, 1);
  c.engines[0].progress('transcribing', 'Teach me');
  pending.resolve({ transcript: 'Teach me' });
  await settle();
  assert.ok(c.updates.every(state => state.heard !== 'Teach me'));
  assert.deepEqual(c.moves, []);
  assert.equal(c.recordings[1], full);
  assert.deepEqual(c.spoken, [[c.content.hint]]);
  assert.equal(c.state().busy, false);
});

test('typing while a reading is pending never uses its words or runs two model requests', async t => {
  const pending = Promise.withResolvers();
  const c = classroom(t, { hear: () => pending.promise });
  const mic = await c.startVoice();
  mic.onPause(samples());
  await c.session.microphone();
  const answer = c.session.turn({ text: 'How does resistance affect current?' });
  assert.equal(c.questions.length, 0);
  c.engines[0].progress('transcribing', 'Teach me');
  pending.resolve({ transcript: 'Teach me' });
  await answer;
  assert.equal(c.state().busy, false);
  assert.ok(c.updates.every(state => state.heard !== 'Teach me'));
  assert.deepEqual(c.questions.map(q => q.text), ['How does resistance affect current?']);
});

test('a failed early reading retries only with the confirmed audio', async t => {
  const first = samples(), full = samples();
  const c = classroom(t, { hear: audio => {
    if (audio === first) throw Error('early failure');
    return { transcript: 'Show me 6 volts' };
  } });
  const mic = await c.startVoice();
  const candidate = mic.onPause(first);
  await settle();
  assert.equal(c.state().error, '');
  mic.onAudio(full, candidate);
  await settle();
  assert.equal(c.recordings[1], full);
  assert.equal(c.state().confirming, true);
  assert.deepEqual(c.moves, []);
});

test('hiding before the end of speech terminates pending recognition and ignores late results', async t => {
  const pending = Promise.withResolvers();
  const c = classroom(t, { hear: () => pending.promise });
  const mic = await c.startVoice();
  const candidate = mic.onPause(samples());
  mic.onFailure('hidden');
  assert.ok(c.engines[0].disposed);
  mic.onAudio(samples(), candidate);
  pending.resolve({ transcript: 'Teach me' });
  await settle();
  assert.equal(c.state().busy, false);
  assert.equal(c.state().error, 'hidden');
  assert.deepEqual(c.moves, []);
  assert.deepEqual(c.spoken, []);
});

test('interim speech cannot trigger a scene or a classroom caption', async t => {
  for (const teacher of [false, true]) {
    const pending = Promise.withResolvers();
    const c = classroom(t, { teacher, hear: () => pending.promise });
    const mic = await c.startVoice();
    mic.onAudio(samples());
    c.engines[0].progress('transcribing', 'Teach me');
    assert.equal(c.state().heard, teacher ? '' : 'Teach me');
    assert.equal(c.spoken.length, 0);
    assert.deepEqual(c.moves, []);
    pending.resolve({ transcript: '' });
    await settle();
    assert.equal(c.state().heard, '');
    assert.equal(c.state().error, 'unclear');
  }
});

test('a student can interrupt a spoken reading and ask a follow-up on the same microphone', async t => {
  const c = classroom(t);
  const mic = await c.startVoice();
  await c.say('How does resistance affect current?');
  assert.deepEqual(c.moves, [2]);
  assert.deepEqual(c.spoken, [[c.frames[2].text]]);
  assert.equal(c.state().audio, 'speaking');
  assert.equal(c.state().mic, 'listening');
  mic.onSpeech();
  assert.equal(c.state().audio, 'idle');
  c.phrases.push('Why?');
  mic.onAudio(samples());
  await settle();
  assert.equal(c.microphones.length, 1);
  assert.equal(mic.closed, false);
  assert.deepEqual(mic.muted, [true, false, true, false]);
  assert.deepEqual(c.questions, [
    { text: 'How does resistance affect current?', step: 1, previous: undefined, spoken: true },
    { text: 'Why?', step: 2, previous: 2, spoken: true },
  ]);
  assert.equal(c.spoken.length, 2);
  assert.equal(c.state().heard, 'Why?');
  assert.equal(c.state().canCorrect, true);
  assert.equal(c.state().busy, false);
});

test('an unclear student turn reopens listening without inventing a question or moving the model', async t => {
  const c = classroom(t);
  const mic = await c.startVoice();
  await c.say('[background noise]');
  assert.equal(c.state().error, 'unclear');
  assert.equal(c.state().heard, '');
  assert.equal(c.state().busy, false);
  assert.equal(mic.muted.at(-1), false);
  assert.deepEqual(c.moves, []);
  assert.deepEqual(c.questions, []);
  assert.deepEqual(c.spoken, []);
  await c.say('Give me a hint');
  assert.equal(c.state().error, '');
  assert.deepEqual(c.spoken, [[c.content.hint]]);
});

for (const teacher of [false, true]) {
  test('private ' + (teacher ? 'teacher' : 'student') + ' voice mutes replies and replays, then accepts a follow-up without reopening', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const c = classroom(t, { teacher, privateAsk: true });
    const mic = await c.startVoice();
    await c.say('How does resistance affect current?');
    assert.equal(c.state().heard, 'How does resistance affect current?');
    assert.equal(mic.closed, false);
    assert.equal(mic.muted.at(-1), true);
    // A queued packet from the speaker must not cancel or transcribe the reply.
    mic.onSpeech();
    mic.onPause(samples());
    mic.onAudio(samples());
    await settle();
    assert.equal(c.state().audio, 'speaking');
    assert.equal(c.recordings.length, 1);
    c.ended();
    assert.equal(mic.muted.at(-1), false);
    t.mock.timers.tick(31000);
    assert.equal(mic.closed, false);
    c.session.repeat();
    assert.equal(mic.muted.at(-1), true);
    c.session.interrupt();
    assert.equal(mic.muted.at(-1), false);
    await c.say('Why?');
    assert.equal(c.state().heard, 'Why?');
    assert.deepEqual(c.questions.at(-1), { text: 'Why?', step: 2, previous: 2, spoken: true });
    assert.equal(c.microphones.length, 1);
    c.playback('voice-unavailable');
    assert.equal(mic.muted.at(-1), false);
    await c.say('Pause');
    assert.equal(mic.closed, true);
    assert.equal(c.state().mic, 'off');
    assert.equal(c.state().ready, true);
  });
}

for (const phase of ['hear', 'ask']) test('turning private voice off during ' + phase + ' cancels late results', async t => {
  const pending = Promise.withResolvers();
  const c = classroom(t, { privateAsk: true, [phase]: () => pending.promise });
  const mic = await c.startVoice();
  await c.say('How does resistance affect current?');
  assert.equal(c.state().busy, true);
  await c.session.microphone();
  assert.equal(mic.signal.aborted, true);
  pending.resolve(phase === 'hear' ? { transcript: 'Teach me' } : { index: 2, method: 'language' });
  await settle();
  assert.equal(c.state().heard, '');
  assert.equal(c.state().busy, false);
  assert.deepEqual(c.spoken, []);
  assert.deepEqual(c.moves, []);
});

test('private voice stops at its deadline even if recognition has not returned', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = Promise.withResolvers();
  const c = classroom(t, { privateAsk: true, hear: () => pending.promise });
  const mic = await c.startVoice();
  t.mock.timers.tick(179000);
  mic.onAudio(samples());
  t.mock.timers.tick(1000);
  assert.equal(mic.closed, true);
  pending.resolve({ transcript: 'Teach me' });
  await settle();
  assert.deepEqual(c.spoken, []);
});

test('a private voice session checks current access before processing audio or speaking a pending answer', async t => {
  for (const revoke of ['capture', 'answer']) {
    let allowed = true;
    const pending = Promise.withResolvers();
    const c = classroom(t, { teacher: true, privateAsk: true, authorized: () => allowed, ask: () => pending.promise });
    const mic = await c.startVoice();
    if (revoke === 'capture') allowed = false;
    await c.say('How does resistance affect current?');
    allowed = false;
    pending.resolve({ index: 2, method: 'language' });
    await settle();
    assert.equal(mic.closed, true);
    assert.equal(c.state().error, 'access');
    assert.equal(c.state().heard, '');
    assert.equal(c.recordings.length, revoke === 'capture' ? 0 : 1);
    assert.deepEqual(c.spoken, []);
  }
});

test('revoked private access blocks interim captions while waiting for a transcript', async t => {
  let allowed = true;
  const pending = Promise.withResolvers();
  const c = classroom(t, { privateAsk: true, authorized: () => allowed, hear: () => pending.promise });
  const mic = await c.startVoice();
  mic.onAudio(samples());
  allowed = false;
  c.engines[0].progress('transcribing', 'Teach me');
  assert.equal(c.state().heard, '');
  assert.equal(c.state().error, 'access');
  assert.equal(mic.closed, true);
  pending.resolve({ transcript: 'Teach me' });
  await settle();
  assert.deepEqual(c.spoken, []);
});

test('teacher microphone closes before recognition and its transcript never appears on the classroom display', async t => {
  const pending = Promise.withResolvers();
  const c = classroom(t, { teacher: true, hear: () => pending.promise });
  const mic = await c.startVoice();
  assert.equal(mic.onPause, undefined);
  mic.onAudio(samples());
  assert.equal(mic.closed, true);
  assert.equal(mic.signal.aborted, true);
  assert.equal(c.state().mic, 'off');
  pending.resolve({ transcript: 'How does resistance affect current?' });
  await settle();
  assert.equal(c.questions.length, 1);
  assert.ok(c.updates.every(state => state.heard === ''));
  assert.ok(c.updates.every(state => !state.canCorrect));
  assert.deepEqual(c.spoken, [[c.frames[2].text]]);
  mic.onAudio(samples());
  mic.onSpeech();
  await settle();
  assert.equal(c.recordings.length, 1);
  assert.equal(c.state().audio, 'speaking');
  assert.equal(c.microphones.length, 1);
});

test('a teacher measurement stays private and cannot move the scene or reveal a solution', async t => {
  const c = classroom(t, { teacher: true });
  await c.startVoice();
  await c.say('Show me 6 volts');
  assert.equal(c.state().error, 'reading');
  assert.equal(c.state().confirming, false);
  assert.equal(c.state().mic, 'off');
  assert.ok(c.updates.every(state => state.heard === ''));
  assert.deepEqual(c.moves, []);
  assert.deepEqual(c.spoken, []);
  assert.deepEqual(c.questions, []);
});

test('spoken measurements require explicit confirmation and can only advance once', async t => {
  const c = classroom(t);
  const mic = await c.startVoice();
  await c.say('Show me 6 volts');
  assert.equal(c.state().confirming, true);
  assert.equal(c.state().heard, 'Show me 6 volts');
  assert.equal(mic.closed, true);
  await c.session.turn({ text: 'Go next' });
  await c.session.microphone();
  assert.equal(c.microphones.length, 1);
  assert.deepEqual(c.moves, []);
  assert.deepEqual(c.spoken, []);
  await c.session.confirm();
  await c.session.confirm();
  assert.equal(c.state().confirming, false);
  assert.deepEqual(c.moves, [2]);
  assert.deepEqual(c.spoken, [[c.frames[2].text]]);
});

test('correcting a reading discards the old measurement and uses only the typed replacement', async t => {
  const c = classroom(t);
  const mic = await c.startVoice();
  await c.say('Show me 6 volts');
  c.session.stop();
  assert.equal(c.state().heard, '');
  assert.equal(c.state().confirming, false);
  await c.session.confirm();
  mic.onAudio(samples());
  await c.session.turn({ text: 'Show 9 V' });
  assert.deepEqual(c.moves, [3]);
  assert.deepEqual(c.spoken, [[c.frames[3].text]]);
  assert.equal(c.recordings.length, 1);
});

test('a spelled-out number also pauses before an inferred scene change', async t => {
  const c = classroom(t);
  await c.startVoice();
  await c.say('What happens if I set it to eleven?');
  assert.equal(c.state().confirming, true);
  assert.deepEqual(c.moves, []);
  assert.deepEqual(c.questions, []);
});

for (const action of ['stop', 'dispose']) {
  test(action + ' during recognition rejects late microphone events and transcripts', async t => {
    const pending = Promise.withResolvers();
    const c = classroom(t, { hear: () => pending.promise });
    const mic = await c.startVoice();
    mic.onAudio(samples());
    assert.equal(c.state().busy, true);
    c.session[action]();
    assert.equal(c.engines[0].disposed, true);
    assert.equal(mic.closed, true);
    const before = c.updates.length;
    pending.resolve({ transcript: 'Go next' });
    mic.onStatus('hearing');
    mic.onFailure('missing');
    mic.onAudio(samples());
    mic.onSpeech();
    await settle();
    assert.equal(c.updates.length, before);
    assert.deepEqual(c.moves, []);
    assert.deepEqual(c.spoken, []);
    assert.equal(c.recordings.length, 1);
  });
}

test('a stopped model cannot report old progress into a new opening session', async t => {
  const old = Promise.withResolvers(), next = Promise.withResolvers();
  const queue = [old, next];
  const c = classroom(t, { open: () => queue.shift().promise });
  const first = c.session.start();
  c.session.stop();
  const second = c.session.start();
  c.engines[1].progress('language-model');
  c.engines[0].progress('speech-model');
  const opening = c.state().status;
  old.resolve();
  await first;
  assert.equal(c.state().ready, false);
  next.resolve();
  await second;
  assert.equal(c.state().ready, true);
  assert.equal(opening, 'language-model');
});

test('idle worker loss clears the current answer and permits a fresh model session', async t => {
  const c = classroom(t);
  const mic = await c.startVoice();
  await c.say('Give me a hint');
  assert.equal(c.state().audio, 'speaking');
  c.engines[0].progress('unavailable');
  assert.equal(c.state().busy, false);
  assert.equal(c.state().ready, false);
  assert.equal(c.state().status, 'paused');
  assert.equal(c.state().error, 'model');
  assert.equal(c.state().audio, 'idle');
  assert.deepEqual(c.state().lines, []);
  assert.equal(c.state().method, '');
  assert.equal(mic.closed, true);
  await c.session.start();
  assert.equal(c.engines.length, 2);
  c.engines[0].progress('unavailable');
  assert.equal(c.state().ready, true);
  await c.session.turn({ text: 'Give me a hint' });
  assert.deepEqual(c.state().lines, [c.content.hint]);
});

test('worker loss during recognition prevents stale playback and allows restart', async t => {
  const result = Promise.withResolvers();
  const c = classroom(t, { hear: () => result.promise });
  const mic = await c.startVoice();
  mic.onAudio(samples());
  c.engines[0].progress('unavailable');
  assert.equal(c.state().ready, false);
  assert.equal(c.state().busy, false);
  assert.equal(c.state().error, 'model');
  await c.session.start();
  result.resolve({ transcript: 'Next' });
  await settle();
  assert.equal(c.state().ready, true);
  assert.equal(c.state().error, '');
  assert.deepEqual(c.moves, []);
  assert.deepEqual(c.spoken, []);
});

test('device failure clears the previous method, transcript and answer and disables replay', async t => {
  const c = classroom(t);
  const mic = await c.startVoice();
  await c.say('Why?');
  assert.equal(c.state().method, 'language');
  mic.onFailure('missing');
  assert.equal(c.state().error, 'missing');
  assert.equal(c.state().ready, true);
  assert.equal(c.state().audio, 'idle');
  assert.equal(c.state().mic, 'off');
  assert.equal(c.state().method, '');
  assert.equal(c.state().heard, '');
  assert.deepEqual(c.state().lines, []);
  c.session.repeat();
  assert.equal(c.spoken.length, 1);
});

test('device failure during a pending turn cannot surface an answer after withdrawal', async t => {
  const result = Promise.withResolvers();
  const c = classroom(t, { hear: () => result.promise });
  const mic = await c.startVoice();
  mic.onAudio(samples());
  mic.onFailure('hidden');
  result.resolve({ transcript: 'Go next' });
  await settle();
  assert.equal(c.state().error, 'hidden');
  assert.deepEqual(c.moves, []);
  assert.deepEqual(c.spoken, []);
});

test('moving to another lesson step discards an in-flight answer for the previous step', async t => {
  const result = Promise.withResolvers();
  const c = classroom(t, { ask: () => result.promise });
  await c.session.start();
  const turn = c.session.turn({ text: 'How does resistance affect current?' });
  assert.equal(c.questions.length, 1);
  c.session.setStep(3);
  result.resolve({ index: 2, method: 'language' });
  await turn;
  assert.equal(c.state().heard, '');
  assert.deepEqual(c.state().lines, []);
  assert.deepEqual(c.moves, []);
  assert.deepEqual(c.spoken, []);
});

test('disposing a lesson prevents replay of the previous answer', async t => {
  const c = classroom(t);
  await c.session.start();
  await c.session.turn({ text: 'Give me a hint' });
  c.session.dispose();
  c.session.repeat();
  await c.session.microphone();
  await c.session.turn({ text: 'Next' });
  assert.deepEqual(c.spoken, [[c.content.hint]]);
  assert.deepEqual(c.microphones, []);
  assert.deepEqual(c.moves, []);
});

test('a voice answer cannot grade, submit, or play model-written feedback', async t => {
  const c = classroom(t, { ask: () => ({
    index: 4, method: 'language', grade: 'pass', kind: 'feedback', lines: ['Invented assessment'], step: 3,
  }) });
  await c.startVoice();
  await c.say('Predict');
  await c.say(c.content.choices[c.content.correct]);
  assert.deepEqual(c.spoken, [[c.content.question], [c.content.hint]]);
  assert.deepEqual(c.moves, []);
  assert.deepEqual(c.questions, []);
  assert.deepEqual(c.state().choices, c.content.choices);
  assert.ok(c.updates.every(state => !('grade' in state) && !('submitted' in state)));
});

test('the recorded example uses only the lesson question and needs no microphone', async t => {
  const audio = samples();
  const c = classroom(t, { sample: () => audio });
  c.phrases.push('How does resistance affect current?');
  await c.session.start();
  await c.session.turn({ example: true });
  assert.equal(c.samplesRequested[0].question, c.content.question);
  assert.equal(c.state().canCorrect, false);
  assert.equal(c.microphones.length, 0);
  assert.equal(c.recordings[0], audio);
  assert.deepEqual(c.spoken, [[c.frames[2].text]]);
  assert.equal(c.state().busy, false);
});

for (const teacher of [true, false]) test('a second recorded question uses fresh recognition in the same session, teacher=' + teacher, async t => {
  const c = classroom(t, { teacher, ask: text => text.startsWith('Can you') ?
    { index: 1, method: 'dialogue', hosted: true } : { index: 2, method: 'semantic', hosted: true } });
  await c.session.start();
  await c.session.turn({ example: true, followUp: true });
  assert.equal(c.recordings.length, 0);
  c.phrases.push('How does resistance affect current?', 'Can you explain it another way?');
  await c.session.turn({ example: true });
  assert.equal(c.state().sampleTime.followUp, false);
  await c.session.turn({ example: true, followUp: true });
  assert.equal(c.state().sampleTime.followUp, true);
  assert.deepEqual(c.samplesRequested.map(x => x.question), [c.content.question, 'Can you explain it another way?']);
  assert.equal(c.recordings.length, 2);
  assert.equal(c.state().method, 'dialogue');
  assert.deepEqual(c.moves, [2, 1]);
  assert.deepEqual(c.microphones, []);
  assert.equal(c.engines.length, 1);
  await c.session.turn({ example: true, followUp: true });
  assert.equal(c.recordings.length, 2);
});

test('stop cancels an in-flight sample before any audio reaches the model', async t => {
  const pending = Promise.withResolvers();
  const c = classroom(t, { sample: () => pending.promise });
  await c.session.start();
  const turn = c.session.turn({ example: true });
  c.session.stop();
  assert.equal(c.samplesRequested[0].signal.aborted, true);
  pending.resolve(samples());
  await turn;
  assert.deepEqual(c.recordings, []);
  assert.deepEqual(c.spoken, []);
  assert.deepEqual(c.moves, []);
});

test('a stalled sample releases the controls and a late decode cannot disturb the next lesson turn', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = Promise.withResolvers();
  const c = classroom(t, { sample: () => pending.promise });
  await c.session.start();
  const first = c.session.turn({ example: true });
  t.mock.timers.tick(8000);
  assert.equal(c.samplesRequested[0].signal.aborted, true);
  await first;
  assert.equal(c.state().ready, true);
  assert.equal(c.state().busy, false);
  assert.equal(c.state().error, 'sample');
  await c.session.turn({ text: 'Give me a hint' });
  pending.resolve(samples());
  await settle();
  assert.deepEqual(c.recordings, []);
  assert.deepEqual(c.spoken, [[c.content.hint]]);
  assert.equal(c.engines.length, 1);
  assert.deepEqual(c.microphones, []);
});

test('a failed example never falls back to recording the microphone', async t => {
  const c = classroom(t, { sample: () => { throw Error('device detail'); } });
  await c.session.start();
  await c.session.turn({ example: true });
  assert.equal(c.state().error, 'sample');
  assert.equal(c.state().busy, false);
  assert.deepEqual(c.microphones, []);
  assert.deepEqual(c.recordings, []);
  assert.deepEqual(c.spoken, []);
});

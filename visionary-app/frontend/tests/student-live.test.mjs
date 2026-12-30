import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStudentLive } from '../src/lib/studentLiveSession.js';
import { browserInput, lessonInput } from '../src/lib/studentLiveInput.js';

const tick = () => new Promise(resolve => setImmediate(resolve));

function setup(t, { onTurn = text => 'Reply to ' + text, connect } = {}) {
  const inputs = [], playback = [], turns = [];
  const environment = Object.assign(new EventTarget(), {
    document: Object.assign(new EventTarget(), { hidden: false }),
    navigator: { onLine: true },
  });
  let interrupted = 0;
  const session = createStudentLive({
    environment,
    connect: connect || (config => {
      inputs.push(config);
      return { discard() { config.discarded = true; } };
    }),
    play(config) {
      playback.push(config);
      config.onState('loading');
      return () => { config.stopped = true; };
    },
  });
  t.after(session.mount());
  const detach = session.attach({
    contextKey: 'lesson:motion', locale: 'en', onInterrupt() { interrupted++; },
    onTurn(text, options) {
      turns.push({ text, ...options });
      return onTurn(text, options);
    },
  });
  const state = session.snapshot;
  const phase = label => assert.equal(state().phase, label);
  return { session, phase, state, environment, inputs, playback, turns, detach, interrupted: () => interrupted };
}

test('permission is explicit, two free turns share one mic, and speech events drive captions and playback', async t => {
  const { session, phase, state, inputs, playback, turns } = setup(t);
  phase('idle');
  assert.equal(inputs.length, 0);
  session.start();
  session.start();
  phase('connecting');
  assert.equal(inputs.length, 1);
  const { events } = inputs[0];
  events.ready();
  phase('listening');
  events.speech();
  phase('hearing');
  events.processing();
  events.partial('would a heavier');
  assert.equal(state().partial, 'would a heavier');
  events.final('would a heavier trolley accelerate faster?');
  phase('processing');
  await tick();
  phase('processing');
  assert.equal(state().mic, 'listening');
  assert.equal(state().partial, '');
  playback[0].onState('speaking');
  phase('speaking');
  events.speech();
  phase('hearing');
  assert.equal(playback[0].stopped, true);
  playback[0].onState('idle');
  phase('hearing');
  events.processing();
  events.final('and with a larger force?');
  await tick();
  assert.equal(turns.length, 2);
  assert.equal(turns[1].history.length, 2);
  assert.equal(turns[1].spoken, true);
  playback[1].onState('speaking');
  phase('speaking');
  playback[1].onState('idle');
  phase('listening');
  assert.equal(inputs.length, 1);
  session.end();
  phase('ended');
  assert.equal(state().mic, 'off');
  assert.equal(inputs[0].signal.aborted, true);
  events.final('a stale recording');
  assert.equal(turns.length, 2);
  assert.deepEqual(state().transcript, []);
  session.dismiss();
  phase('idle');
});

test('speech and typed interruption abort pending answers, late responses cannot play', async t => {
  const old = Promise.withResolvers();
  const { session, inputs, turns, playback, state } = setup(t, {
    onTurn: text => text === 'first' ? old.promise : 'New reply',
  });
  session.start();
  const { events } = inputs[0];
  events.ready();
  events.speech();
  events.final('first');
  events.speech();
  assert.equal(turns[0].signal.aborted, true);
  events.processing();
  await session.send('second');
  assert.equal(inputs[0].discarded, true);
  assert.equal(turns[1].spoken, false);
  old.resolve('obsolete');
  await tick();
  assert.deepEqual(playback.map(row => row.text), ['New reply']);
  assert.equal(state().transcript.at(-1).text, 'New reply');
  session.interrupt();
  assert.ok(playback[0].stopped);
});

test('mute stops input only, pause releases both and resume keeps the student’s mute choice', async t => {
  const { session, phase, inputs, playback, state } = setup(t);
  session.start();
  inputs[0].events.ready();
  session.speak('The trolley');
  playback[0].onState('speaking');
  session.toggleMute();
  assert.ok(inputs[0].signal.aborted);
  assert.equal(state().mic, 'off');
  assert.equal(state().muted, true);
  assert.ok(!playback[0].stopped);
  phase('speaking');
  playback[0].onState('idle');
  phase('muted');
  await session.send('try a different example');
  playback[1].onState('speaking');
  session.pause();
  assert.ok(playback[1].stopped);
  phase('paused');
  assert.equal(state().active, false);
  session.resume();
  phase('muted');
  assert.equal(inputs.length, 1);
  session.toggleMute();
  phase('connecting');
  inputs[1].events.ready();
  phase('listening');
});

test('route changes discard incomplete turns, keep conversation and never send an old answer into Build', async t => {
  const pending = Promise.withResolvers();
  const { session, inputs, playback, turns, detach, state, phase } = setup(t, { onTurn: () => pending.promise });
  session.start();
  inputs[0].events.ready();
  inputs[0].events.final('add a load');
  detach();
  const build = session.attach({ contextKey: 'build:cart', locale: 'en', onTurn: text => 'Building ' + text });
  pending.resolve('old lesson response');
  await tick();
  assert.equal(inputs.length, 1);
  assert.equal(inputs[0].discarded, true);
  assert.equal(turns[0].signal.aborted, true);
  assert.equal(playback.length, 0);
  inputs[0].events.final('a cart');
  await tick();
  assert.equal(playback[0].text, 'Building a cart');
  build();
  await tick();
  phase('paused');
  assert.equal(state().mic, 'off');
  assert.equal(state().notice, 'waiting');
  assert.ok(inputs[0].signal.aborted);
  session.attach({ contextKey: 'ask', locale: 'bn', onTurn: () => 'নতুন' });
  phase('reconnecting');
  assert.equal(inputs[1].locale, 'bn');
  assert.equal(state().transcript[0].text, 'add a load');
  inputs[1].events.ready();
  phase('listening');
});

test('offline releases capture, reconnects when back online, tab suspension requires deliberate resume', t => {
  const { environment, inputs, session, phase, state } = setup(t);
  session.start();
  inputs[0].events.ready();
  environment.dispatchEvent(new Event('offline'));
  phase('reconnecting');
  assert.equal(state().notice, 'offline');
  assert.equal(state().mic, 'off');
  assert.ok(inputs[0].signal.aborted);
  environment.dispatchEvent(new Event('online'));
  phase('reconnecting');
  inputs[1].events.ready();
  phase('listening');
  environment.document.hidden = true;
  environment.document.dispatchEvent(new Event('visibilitychange'));
  phase('paused');
  assert.ok(inputs[1].signal.aborted);
  environment.document.hidden = false;
  environment.document.dispatchEvent(new Event('visibilitychange'));
  phase('paused');
  assert.equal(inputs.length, 2);
  session.resume();
  inputs[2].events.ready();
  phase('listening');
  environment.dispatchEvent(new Event('pagehide'));
  phase('paused');
  assert.ok(inputs[2].signal.aborted);
});

test('denied permission never reports listening, accepts text, releases stale callbacks and permits retry', async t => {
  const { session, inputs, playback, phase, state } = setup(t);
  session.start();
  inputs[0].events.fail('denied');
  inputs[0].events.ready();
  phase('paused');
  assert.equal(state().notice, 'denied');
  assert.equal(state().mic, 'off');
  await session.send('still here');
  assert.equal(state().transcript.at(-1).text, 'Reply to still here');
  assert.equal(playback.length, 0);
  phase('muted');
  assert.equal(state().textOnly,true);
  assert.equal(state().notice,'');
  assert.equal(inputs.length,1);
  session.toggleMute();
  inputs[1].events.ready();
  await session.send('another question');
  playback[0].onState('voice-unavailable');
  phase('listening');
  assert.equal(state().notice, 'voice');
});

test('local-only browser speech waits for audio, rejects network fallback and ignores old recognizers', async t => {
  const { session, environment, phase, state } = setup(t, { connect: browserInput });
  let opened = false;
  environment.SpeechRecognition = class { start() { opened = true; } abort() {} };
  session.start();
  assert.equal(opened, false);
  phase('paused');
  assert.equal(state().notice, 'language');
  let recognizer;
  environment.SpeechRecognition = class {
    processLocally = false;
    start() { recognizer = this; }
    abort() { this.closed = true; }
  };
  session.resume();
  assert.equal(recognizer.processLocally, true);
  assert.equal(recognizer.continuous, true);
  phase('connecting');
  recognizer.onaudiostart();
  phase('listening');
  recognizer.onspeechstart();
  phase('hearing');
  const result = Object.assign([{ transcript: 'how far' }], { isFinal: true });
  recognizer.onresult({ results: [result] });
  await tick();
  assert.equal(state().transcript[0].text, 'how far');
  session.pause();
  assert.ok(recognizer.closed);
  recognizer.onresult({ results: [result] });
  phase('paused');
  assert.equal(state().transcript.length, 2);
});

test('new speech supersedes queued speech recognition; only its caption can reach a turn', async t => {
  const reads = [];
  let mic, disposed;
  const { session, turns, state } = setup(t, {
    connect: config => lessonInput({
      ...config,
      microphone: async options => {
        mic = options;
        mic.onStatus('listening');
        return { close() {} };
      },
      engine: (_, update) => ({
        warmSpeech: () => update('voice-ready'),
        hear() { const task = Promise.withResolvers(); reads.push(task); return task.promise; },
        dispose() { disposed = true; },
      }),
    }),
  });
  session.start();
  await tick();
  mic.onSpeech();
  mic.onAudio(new Float32Array());
  await tick();
  mic.onSpeech();
  mic.onAudio(new Float32Array());
  reads[0].resolve({ transcript: 'discard this' });
  await tick();
  assert.equal(turns.length, 0);
  reads[1].resolve({ transcript: 'keep this' });
  await tick();
  assert.equal(state().transcript[0].text, 'keep this');
  session.end();
  assert.ok(disposed);
});

test('text-only start never requests audio; explicit unmute continues with the same history', async t => {
  const { session, inputs, playback, turns, state, phase } = setup(t);
  session.start({ muted: true });
  phase('muted');
  assert.ok(state().open && state().textOnly);
  await session.send('How does the trolley move?');
  assert.equal(state().transcript.at(-1).from, 'Visionary');
  assert.equal(playback.length, 0);
  session.pause();
  phase('paused');
  assert.ok(state().open && !state().active);
  session.resume();
  assert.equal(inputs.length, 0);
  session.toggleMute();
  phase('connecting');
  assert.equal(state().mic, 'opening');
  assert.equal(state().textOnly, false);
  inputs[0].events.ready();
  inputs[0].events.final('And when I double its load?');
  await tick();
  assert.equal(turns[1].history[0].text, 'How does the trolley move?');
  assert.equal(playback.length, 1);
  session.end();
  assert.equal(state().open, false);
});

test('only a completed audible reply permits a continuation', async t => {
  const { session, inputs, playback } = setup(t);
  assert.equal(await session.speak('before start'), false);
  session.start();
  inputs[0].events.ready();
  const first = session.speak('First explanation');
  playback[0].onState('speaking');
  inputs[0].events.speech();
  playback[0].onState('idle');
  assert.equal(await first, false);
  session.interrupt();
  const second = session.speak('This sentence is complete.');
  playback[1].onState('speaking');
  playback[1].onState('idle');
  assert.equal(await second, true);
  const unavailable = session.speak('Captions only');
  playback[2].onState('voice-unavailable');
  assert.equal(await unavailable, false);
  const interrupted = session.speak('Playing');
  session.end();
  assert.equal(await interrupted, false);
});

test('a shell fallback never takes over a mounted lesson and keeps a single microphone between screens', async t => {
  const { session, inputs, detach, state, phase, turns } = setup(t);
  const generic = [];
  session.start();
  inputs[0].events.ready();
  const leave = session.attach({ fallback: true, contextKey: 'home', locale: 'en',
    onTurn(text) { generic.push(text); return 'Opening the lesson'; } });
  assert.equal(state().contextKey, 'lesson:motion');
  inputs[0].events.final('Explain the force');
  await tick();
  assert.equal(turns.length, 1);
  assert.deepEqual(generic, []);
  detach();
  await tick();
  assert.equal(state().contextKey, 'home');
  phase('listening');
  inputs[0].events.final('Teach me about speed');
  await tick();
  assert.deepEqual(generic, ['Teach me about speed']);
  const close = session.attach({ contextKey: 'lesson:speed', locale: 'en', onTurn: () => 'Speed' });
  assert.equal(state().contextKey, 'lesson:speed');
  assert.equal(inputs.length, 1);
  assert.equal(inputs[0].signal.aborted, false);
  leave();
  close();
  await tick();
  assert.equal(inputs[0].signal.aborted, true);
  assert.equal(state().available, false);
  assert.ok(state().open);
  phase('paused');
  inputs[0].events.final('no destination');
  assert.equal(generic.length, 1);
});

test('a locale change rebinds capture, drops a stale transcription and respects permission failure', async t => {
  const { session, inputs, state, phase } = setup(t);
  session.start();
  inputs[0].events.ready();
  inputs[0].events.speech();
  inputs[0].events.processing();
  const words = [];
  const detach = session.attach({ contextKey: 'lesson:motion', locale: 'hi', onTurn: text => words.push(text) });
  phase('reconnecting');
  assert.equal(inputs[1].locale, 'hi');
  assert.ok(inputs[0].signal.aborted);
  inputs[0].events.final('late response');
  inputs[1].events.fail('denied');
  detach();
  await tick();
  phase('paused');
  assert.equal(state().notice, 'denied');
  assert.equal(inputs.length, 2);
  assert.deepEqual(words, []);
});

test('a real input stream precedes recognition readiness and the first phrase waits for the model', async t => {
  let microphone, update, reads = 0;
  const { session, state, phase, turns } = setup(t, {
    connect: config => lessonInput({
      ...config,
      microphone: async callbacks => {
        microphone = callbacks;
        callbacks.onStatus('listening');
        return { close() {} };
      },
      engine: (_, report) => {
        update = report;
        return { warmSpeech() {}, async hear() { reads++; return { transcript: 'why?' }; }, dispose() {} };
      },
    }),
  });
  session.start();
  await tick();
  phase('connecting');
  assert.equal(state().mic, 'listening');
  microphone.onSpeech();
  phase('hearing');
  microphone.onAudio(new Float32Array());
  phase('processing');
  await tick();
  assert.equal(reads, 0);
  update('voice-ready');
  await tick();
  assert.equal(reads, 1);
  assert.equal(turns[0].text, 'why?');
});

test('recent context is bounded and handlers cannot edit earlier captions through history', async t => {
  const { session, turns, state } = setup(t);
  session.start({ muted: true });
  for (let i = 0; i < 24; i++) await session.send('turn ' + i);
  assert.equal(state().transcript.length, 40);
  const { history } = turns.at(-1);
  assert.equal(history.length, 40);
  assert.equal(history[0].text, 'turn 3');
  assert.equal(history.at(-1).contextKey, 'lesson:motion');
  assert.equal(history.at(-1).locale, 'en');
  history.at(-1).text = 'changed';
  assert.equal(state().transcript.at(-3).text, 'Reply to turn 22');
});

test('native listening survives a quiet route change; a speaking student can interrupt and stop an old reply', async t => {
  const { session, environment, phase, playback, detach } = setup(t, { connect: browserInput });
  const recognizers = [];
  environment.SpeechRecognition = class {
    processLocally = false;
    start() { recognizers.push(this); }
    abort() { this.closed = true; }
  };
  session.start();
  const mic = recognizers[0];
  mic.onaudiostart();
  detach();
  session.attach({ contextKey: 'lesson:next', locale: 'en', onTurn: () => 'Try again.' });
  await tick();
  phase('listening');
  assert.equal(recognizers.length, 1);
  assert.equal(mic.closed, undefined);
  const reply = session.speak('Watch the wheels');
  playback[0].onState('speaking');
  mic.onspeechstart();
  assert.equal(await reply, false);
  phase('hearing');
  mic.onspeechend();
  phase('processing');
  mic.onresult({ results: [Object.assign([{ transcript: 'why?' }], { isFinal: true })] });
  await tick();
  assert.equal(playback[1].text, 'Try again.');
  session.end();
  assert.ok(mic.closed);
});

test('ending Live after a missing microphone clears the alert before reopening', t => {
  const {session,inputs,state}=setup(t);
  session.start();
  inputs[0].events.fail('missing');
  assert.equal(state().notice,'missing');
  session.end();
  assert.equal(state().notice,'');
  assert.equal(state().partial,'');
  assert.equal(state().source, null);
});

test('Live shows the provider of the most recent verified response and clears it on end', async t => {
  let source = 'local';
  const {session, state} = setup(t, {onTurn: () => ({text: 'Here is an example.', source})});
  session.start({muted:true});
  assert.equal(state().source, null);
  await session.send('Where did we leave off?');
  assert.equal(state().source, 'local');
  source = 'kimi';
  await session.send('Can we try another example?');
  assert.equal(state().source, 'kimi');
  session.end();
  assert.equal(state().source, null);
});

test('a direct conversation keeps typed and spoken turns together without replaying finalized native results', async t => {
  const {session, environment, state, playback, phase} = setup(t, {connect:browserInput});
  let mic;
  environment.SpeechRecognition = class {
    processLocally = false;
    start() { mic = this; }
    abort() {}
  };
  const turns = [];
  session.attach({contextKey:'ask:one', locale:'en', direct:true, onTurn(text, details) {
    turns.push({text,...details});
    return {text:'Answer ' + turns.length};
  }});
  session.start();
  mic.onaudiostart();
  const phrase = (transcript,isFinal) => Object.assign([{transcript}],{isFinal});
  mic.onresult({resultIndex:0,results:[phrase('explain',false)]});
  assert.equal(state().partial,'explain');
  assert.equal(turns.length,0);
  const first = phrase('explain momentum',true);
  mic.onresult({resultIndex:0,results:[first]});
  mic.onresult({resultIndex:0,results:[first]});
  await tick();
  assert.equal(playback.length,1);
  playback[0].onState('speaking');
  phase('speaking');
  const typed = 'Use this example ' + 'x'.repeat(3600);
  await session.send(typed);
  assert.ok(playback[0].stopped);
  assert.deepEqual(turns[1].history.map(row=>row.text),['explain momentum','Answer 1']);
  mic.onspeechstart();
  assert.ok(playback[1].stopped);
  mic.onresult({resultIndex:0,results:[first,phrase('what if I double it?',true)]});
  await tick();
  assert.deepEqual(turns.map(row=>[row.spoken,row.text]),[
    [true,'explain momentum'], [false,typed], [true,'what if I double it?'],
  ]);
  assert.equal(turns[2].history[2].text.length,3500);
  assert.deepEqual(playback.map(row=>row.text),['Answer 1','Answer 2','Answer 3']);
  assert.equal(state().transcript.length,6);
  playback[2].onState('speaking');
  playback[2].onState('idle');
  phase('listening');
});

test('leaving a direct thread aborts its stream and clears captions, provenance and planner context', async t => {
  const {session, state, inputs, turns, playback, phase} = setup(t);
  session.start();
  const {events} = inputs[0];
  events.ready();
  await session.send('workspace question');
  let interrupted = 0;
  const pending = Promise.withResolvers();
  const privateTurns = [];
  const detach = session.attach({
    direct:true, contextKey:'ask:one', locale:'en',
    onInterrupt() { interrupted++; },
    onTurn(text, details) {
      privateTurns.push(details);
      return text === 'more' ? pending.promise : {text:'Private answer',source:'kimi'};
    },
  });
  assert.ok(playback[0].stopped);
  assert.deepEqual(state().transcript,[]);
  events.speech();
  events.final('private question');
  await tick();
  assert.equal(state().source,'kimi');
  assert.deepEqual(privateTurns[0].history,[]);
  events.speech();
  events.final('more');
  phase('processing');
  assert.equal(interrupted,2);
  detach();
  const buildTurns = [];
  const leaveBuild = session.attach({direct:true,contextKey:'build:one',locale:'en',onTurn(text, details) {
    buildTurns.push(details);
    return 'Preview ready';
  }});
  assert.ok(privateTurns[1].signal.aborted);
  assert.equal(interrupted,3);
  assert.equal(state().source,null);
  assert.deepEqual(state().transcript,[]);
  pending.resolve('late private answer');
  await tick();
  assert.equal(playback.length,2);
  phase('listening');
  await session.send('new private project');
  assert.deepEqual(buildTurns[0].history,[]);
  leaveBuild();
  await tick();
  assert.ok(playback[2].stopped);
  assert.equal(state().direct,false);
  assert.deepEqual(state().transcript,[]);
  await session.send('return to the current lesson');
  assert.deepEqual(turns.at(-1).history,[]);
  assert.equal(inputs.length,1);
});

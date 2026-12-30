import assert from 'node:assert/strict';
import test from 'node:test';
import { lessonTalkAudio } from '../src/lib/lessonTalkAudio.js';

const voice = (lang, localService = true) => ({ lang, localService });
const result = (transcript, isFinal = true) => ({
  resultIndex: 0, results: [{ isFinal, 0: { transcript } }],
});

// Exercise the controller against browser events without accessing a microphone.
function device(locale = 'en', voices = [voice('en-IN')], playClips) {
  const states = [], questions = [], sessions = [], spoken = [], timers = new Map();
  const speech = {
    speaking: false, pending: false, cancelled: 0,
    getVoices: () => voices,
    speak(item) { this.speaking = true; spoken.push(item); item.onstart?.(); },
    cancel() { this.speaking = false; this.cancelled++; spoken.at(-1)?.onerror?.(); },
  };
  const environment = {
    SpeechRecognition: class {
      processLocally = false;
      start() { sessions.push(this); }
      abort() { this.aborted = true; this.onend?.(); }
    },
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    speechSynthesis: speech,
    setTimeout(callback, delay) { timers.set(callback, delay); return callback; },
    clearTimeout(callback) { timers.delete(callback); },
  };
  const audio = lessonTalkAudio({
    locale, environment, playClips, onState: state => states.push(state), onQuestion: text => questions.push(text),
  });
  return { audio, states, questions, sessions, spoken, speech, timers, environment };
}

test('one explicit tap admits just one bounded final question from the selected device language', () => {
  const { audio, sessions, questions, states, timers } = device('hi');
  assert.equal(sessions.length, 0);
  audio.listen();
  const [session] = sessions;
  assert.equal(session.processLocally, true);
  assert.equal(session.lang, 'hi-IN');
  assert.equal(session.continuous, false);
  assert.equal(session.interimResults, false);
  assert.equal(states.at(-1), 'listening');
  const deliver = session.onresult;
  deliver(result('अधूरा', false));
  deliver(result('   '));
  assert.deepEqual(questions, []);
  deliver({ resultIndex: 1, results: [result('old').results[0], result('  क्यों?  ').results[0]] });
  deliver(result('repeat'));
  assert.equal(session.aborted, true);
  assert.deepEqual(questions, ['क्यों?']);
  assert.equal(sessions.length, 1);
  assert.equal(states.at(-1), 'idle');
  assert.equal(timers.size, 0);
  audio.listen();
  sessions[1].onresult(result('x'.repeat(4000)));
  assert.equal(questions[1].length, 3500);
});

test('unavailable or remote-only recognition cannot start even when a prefixed API exists', () => {
  for (const kind of ['missing', 'remote', 'ignored', 'throws']) {
    const { environment, audio, states, sessions, timers } = device();
    delete environment.SpeechRecognition;
    if (kind !== 'missing') {
      environment.webkitSpeechRecognition = class {
        constructor() {
          if (kind === 'throws') throw new Error('blocked');
          if (kind === 'ignored') Object.defineProperty(this, 'processLocally', { get: () => false, set() {} });
        }
        start() { sessions.push(this); }
      };
    }
    audio.listen();
    assert.equal(states.at(-1), 'mic-unavailable', kind);
    assert.equal(sessions.length, 0, kind);
    assert.equal(timers.size, 0, kind);
  }
});

test('a missing mic response times out once and a late final cannot interrupt a new question', () => {
  const { audio, states, sessions, questions, timers, environment } = device('bn');
  environment.webkitSpeechRecognition = environment.SpeechRecognition;
  delete environment.SpeechRecognition;
  audio.listen();
  const [first] = sessions;
  assert.equal(first.lang, 'bn-IN');
  const late = first.onresult;
  const [[timeout, delay]] = timers;
  assert.ok(delay > 0 && delay <= 30000);
  timeout();
  assert.equal(first.aborted, true);
  assert.equal(timers.size, 0);
  assert.equal(states.at(-1), 'mic-unavailable');
  audio.listen();
  late(result('late'));
  timeout();
  assert.equal(states.at(-1), 'listening');
  sessions[1].onresult(result('কেন?'));
  assert.deepEqual(questions, ['কেন?']);
});

test('permission errors, silence and a thrown start never restart recording', () => {
  for (const kind of ['error', 'end', 'throw']) {
    const { audio, states, sessions, questions, timers, environment } = device();
    if (kind === 'throw') environment.SpeechRecognition.prototype.start = () => { throw new Error('denied'); };
    audio.listen();
    if (kind === 'end') sessions[0].onend();
    if (kind === 'error') sessions[0].onerror({ error: 'not-allowed' });
    assert.equal(states.at(-1), kind === 'end' ? 'idle' : 'mic-unavailable');
    assert.equal(sessions.length, kind === 'throw' ? 0 : 1);
    assert.equal(timers.size, 0);
    assert.deepEqual(questions, []);
  }
});

test('answers prefer the matching local voice in each lesson language', () => {
  for (const locale of ['en', 'hi', 'bn']) {
    const match = voice(locale + '-IN');
    const { audio, states, spoken, speech } = device(locale, [
      voice(locale + '-IN', false), voice('fr-FR'), voice(locale + '-X'), match,
    ]);
    audio.speak(['One.', 'Two.']);
    assert.equal(spoken.length, 1);
    assert.equal(spoken[0].voice, match);
    assert.equal(spoken[0].lang, locale + '-IN');
    assert.equal(spoken[0].text, 'One. Two.');
    assert.equal(states.at(-1), 'speaking');
    spoken[0].onend();
    assert.equal(states.at(-1), 'idle');
    audio.stop();
    assert.equal(speech.cancelled, 0);
  }
});

test('native speech reports playback only after start and times out if merely queued', () => {
  const { audio, speech, states, timers } = device();
  let queued;
  speech.speak = item => { queued = item; };
  audio.speak(['Waiting']);
  assert.deepEqual(states, ['loading']);
  const [[timeout, delay]] = timers;
  assert.ok(delay > 0 && delay <= 3000);
  timeout();
  queued.onstart();
  queued.onend();
  assert.equal(speech.cancelled, 1);
  assert.deepEqual(states, ['loading', 'voice-unavailable']);
  assert.equal(timers.size, 0);
});

test('a delayed startup timer cannot cancel audio that already began', () => {
  const { audio, speech, states, timers } = device();
  let queued;
  speech.speak = item => { queued = item; };
  audio.speak(['One']);
  const [[timeout]] = timers;
  queued.onstart();
  timeout();
  assert.deepEqual(states, ['loading', 'speaking']);
  assert.equal(speech.cancelled, 0);
  queued.onend();
  assert.equal(timers.size, 0);
});

test('a stalled recording switches once to local speech and ignores late events', async () => {
  const pending = Promise.withResolvers();
  let clip;
  const { audio, spoken, states, timers } = device('en', undefined, (lines, signal, playing) => {
    clip = { signal, playing };
    return pending.promise;
  });
  audio.speak(['One']);
  const [[timeout]] = timers;
  timeout();
  assert.ok(clip.signal.aborted);
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0].voice.localService, true);
  clip.playing();
  pending.reject(Error('late clip'));
  await Promise.resolve();
  assert.equal(spoken.length, 1);
  assert.deepEqual(states, ['loading', 'speaking']);
  spoken[0].onend();
  assert.equal(timers.size, 0);
});

test('a partially played comparison is not repeated through native fallback', async () => {
  const { audio, spoken, states, timers } = device('en', undefined, async (lines, signal, playing) => {
    playing();
    throw Error('second clip unavailable');
  });
  audio.speak(['One', 'Two']);
  await Promise.resolve();
  assert.deepEqual(states, ['loading', 'speaking', 'voice-unavailable']);
  assert.equal(spoken.length, 0);
  assert.equal(timers.size, 0);
});

test('no default, network, partial language match or unrelated busy voice may be used', () => {
  for (const busy of [null, 'speaking', 'pending', 'paused']) {
    const { audio, spoken, speech, states } = device('bn',
      busy ? [voice('bn-IN')] : [voice('bn-IN', false), voice('en-IN'), voice('bno-IN')]);
    if (busy) speech[busy] = true;
    audio.speak(['test']);
    assert.equal(states.at(-1), 'voice-unavailable');
    audio.dispose();
    assert.equal(spoken.length, 0);
    assert.equal(speech.cancelled, 0);
  }
});

test('interrupting an answer begins one question and stale callbacks cannot steal the next turn', () => {
  const { audio, sessions, spoken, speech, states, questions } = device();
  audio.speak(['one']);
  const late = spoken[0].onend;
  audio.listen();
  assert.equal(speech.cancelled, 1);
  late();
  assert.equal(states.at(-1), 'listening');
  const reply = sessions[0].onresult;
  audio.speak(['two']);
  assert.equal(sessions[0].aborted, true);
  reply(result('late'));
  assert.deepEqual(questions, []);
  assert.equal(states.at(-1), 'speaking');
  spoken[1].onerror();
  assert.equal(states.at(-1), 'voice-unavailable');
  audio.stop();
  assert.equal(states.at(-1), 'idle');
  assert.equal(speech.cancelled, 1);
});

test('stop and disposal invalidate outstanding callbacks and release only owned audio', () => {
  const { audio, states, questions, sessions, spoken, speech, timers } = device();
  audio.listen();
  const final = sessions[0].onresult;
  audio.stop();
  final(result('stale'));
  assert.equal(sessions[0].aborted, true);
  assert.equal(timers.size, 0);
  assert.deepEqual(questions, []);
  audio.speak(['lesson']);
  const late = spoken[0].onerror;
  const before = [...states];
  audio.dispose();
  audio.dispose();
  late();
  audio.listen();
  audio.speak(['another']);
  audio.stop();
  assert.deepEqual(states, before);
  assert.equal(speech.cancelled, 1);
  assert.equal(spoken.length, 1);
  assert.equal(sessions.length, 1);
});

test('a disposed microphone never forwards words or triggers another state change', () => {
  const { audio, states, sessions, questions, timers } = device();
  audio.listen();
  const { onresult, onend, onerror } = sessions[0];
  const [[timeout]] = timers;
  audio.dispose();
  assert.equal(timers.size, 0);
  assert.equal(sessions[0].aborted, true);
  onresult(result('no longer wanted'));
  onerror();
  onend();
  timeout();
  assert.deepEqual(questions, []);
  assert.deepEqual(states, ['listening']);
});

test('a microphone that cannot be interrupted must never start', () => {
  const { environment, audio, states, sessions, timers } = device();
  delete environment.SpeechRecognition.prototype.abort;
  audio.listen();
  assert.equal(sessions.length, 0);
  assert.equal(timers.size, 0);
  assert.equal(states.at(-1), 'mic-unavailable');
});

test('voice selection cannot silently switch to the default when the local voice is refused', () => {
  const { environment, audio, spoken, states } = device();
  environment.SpeechSynthesisUtterance = class {
    set voice(_) {}
    get voice() { return null; }
  };
  audio.speak(['Answer']);
  assert.equal(spoken.length, 0);
  assert.equal(states.at(-1), 'voice-unavailable');
});

test('a queued unrelated reader survives a stop even during same-language regional playback', () => {
  const regional = voice('bn-BD');
  const { audio, spoken, speech, states } = device('bn', [voice('bn-IN', false), regional]);
  audio.speak(['কেন?']);
  assert.equal(spoken[0].voice, regional);
  assert.equal(spoken[0].lang, 'bn-BD');
  speech.pending = true;
  audio.stop();
  spoken[0].onerror();
  assert.equal(speech.cancelled, 0);
  assert.equal(states.at(-1), 'idle');
});

import { lessonEngine } from './lessonEngine.js';
import { openLessonMic } from './lessonMicrophone.js';

// This adapter only emits transcripts. It never opens a remote recognizer
// or sends the microphone to a model provider.
export function studentLiveInput(options) {
  if (import.meta.env?.DEV && options.locale === 'en') return lessonInput(options);
  return browserInput(options);
}

// The existing public lesson worker can listen without indexing any lesson.
// Never send a student prompt or the active workspace into its warmup path.
export function lessonInput({ environment, signal, events, engine = lessonEngine, microphone = openLessonMic }) {
  let mic, generation = 0, reading, running = false, warmup, ready;
  let queued = Promise.resolve();
  const warmed = new Promise(resolve => { ready = resolve; });
  const model = engine({ teacher: false }, (state, words) => {
    if (signal.aborted) return;
    if (state === 'voice-unavailable' || state === 'unavailable') events.fail('language');
    if (state === 'voice-ready') {
      running = true;
      clearTimeout(warmup);
      ready(true);
      if (mic) events.ready();
    }
    if (state === 'transcribing' && words && generation === reading) events.partial(words);
  });
  signal.addEventListener('abort', () => {
    clearTimeout(warmup);
    ready(false);
    model.dispose();
  }, { once: true });
  // Request the device in the user's gesture. Keep listening during speech
  // so a new utterance can cut off a reply before transcription finishes.
  void microphone({
    environment, signal,
    onFailure: events.fail,
    onStatus(status) {
      if (status === 'listening' && !mic) events.opened();
    },
    onSpeech() {
      generation++;
      events.speech();
    },
    onAudio(samples) {
      const ticket = generation;
      events.processing();
      // The worker accepts one turn. Drain an interrupted read and keep
      // only the newest queued utterance, including its streamed captions.
      queued = queued.then(async () => {
        if (!await warmed || ticket !== generation || signal.aborted) return;
        reading = ticket;
        try {
          const result = await model.hear(samples);
          if (ticket === generation && !signal.aborted) events.final(result.transcript);
        } catch {
          if (ticket === generation && !signal.aborted) events.fail('language');
        }
      });
    },
  }).then(control => {
    if (signal.aborted) return control.close();
    mic = control;
    // Permission can take time. Give the model its own startup deadline.
    // Warm once, before any queued speech reaches the single-request worker.
    if (running) events.ready();
    else {
      warmup = setTimeout(() => events.fail('language'), 60000);
      model.warmSpeech();
    }
  }).catch(() => events.fail('unavailable'));
  return { discard() { generation++; mic?.discard(); } };
}

const languages = { en: 'en-IN', hi: 'hi-IN', bn: 'bn-IN' };

export function browserInput({ environment, locale, signal, events }) {
  const Recognition = environment.SpeechRecognition || environment.webkitSpeechRecognition;
  let input, retry, opening, ending, finalWait, hearing = false, misses = 0;
  function close() {
    clearTimeout(retry);
    clearTimeout(opening);
    clearTimeout(ending);
    clearTimeout(finalWait);
    hearing = false;
    const old = input;
    input = null;
    try { old?.abort(); } catch { /* Capture was already closed. */ }
  }
  function reopen() {
    close();
    if (signal.aborted) return;
    events.reconnecting();
    retry = setTimeout(start, 250);
  }
  function start() {
    if (signal.aborted) return;
    try {
      const mic = new Recognition();
      // Older browsers silently accept unknown properties. Never fall back
      // to the network recognizer if local processing cannot be enforced.
      if (!Object.hasOwn(languages, locale) || !('processLocally' in mic) || typeof mic.abort !== 'function') {
        return events.fail('language');
      }
      mic.processLocally = true;
      if (mic.processLocally !== true) return events.fail('language');
      input = mic;
      // Continuous recognition can return all earlier finalized phrases on
      // each event. A result belongs to a turn only once per recognizer.
      let committed = 0;
      const current = () => mic === input && !signal.aborted;
      mic.lang = languages[locale];
      mic.continuous = true;
      mic.interimResults = true;
      mic.onaudiostart = () => {
        if (!current()) return;
        clearTimeout(opening);
        misses = 0;
        events.ready();
      };
      mic.onspeechstart = () => {
        if (!current() || hearing) return;
        hearing = true;
        clearTimeout(finalWait);
        events.speech();
      };
      mic.onspeechend = () => {
        if (!current() || !hearing) return;
        events.processing();
        // A dropped final event must not strand an otherwise open session.
        clearTimeout(finalWait);
        finalWait = setTimeout(reopen, 5000);
      };
      mic.onresult = event => {
        if (!current()) return;
        let final = '', partial = '';
        for (let i = Math.max(committed, event.resultIndex ?? 0); i < event.results.length; i++) {
          const phrase = event.results[i];
          if (phrase.isFinal) {
            committed = i + 1;
            final += ' ' + phrase[0].transcript;
          }
          else partial += ' ' + phrase[0].transcript;
        }
        if (final.trim()) {
          clearTimeout(finalWait);
          hearing = false;
          events.final(final.trim().slice(0, 3500));
        }
        if (partial.trim()) {
          mic.onspeechstart();
          events.partial(partial.trim().slice(0, 3500));
        }
      };
      mic.onaudioend = () => {
        if (!current()) return;
        events.reconnecting();
        clearTimeout(ending);
        ending = setTimeout(reopen, 1500);
      };
      mic.onend = () => {
        if (!current()) return;
        if (++misses > 3) events.fail('unavailable');
        else reopen();
      };
      mic.onerror = event => {
        if (!current()) return;
        if (event.error === 'no-speech') return reopen();
        events.fail(({ 'not-allowed': 'denied', 'service-not-allowed': 'denied',
          'language-not-supported': 'language', 'audio-capture': 'missing' })[event.error] || 'unavailable');
      };
      opening = setTimeout(() => events.fail('unavailable'), 30000);
      mic.start();
    } catch (error) {
      events.fail(error?.name === 'NotAllowedError' ? 'denied' : 'language');
    }
  }
  signal.addEventListener('abort', close, { once: true });
  start();
  // A route change while waiting for the student doesn't require another
  // permission request. A half-spoken phrase belongs to the old screen.
  return { discard() { if (hearing) reopen(); } };
}

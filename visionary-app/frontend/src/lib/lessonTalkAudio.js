const languages = { en: 'en-IN', hi: 'hi-IN', bn: 'bn-IN' };
const questionLimit = 3500;
const micLimitMs = 20000;

// One explicit turn at a time. Audio and transcripts stay in memory.
export function lessonTalkAudio({ locale, environment = globalThis, onState, onQuestion, playClips }) {
  const lang = Object.hasOwn(languages, locale) ? languages[locale] : null;
  const clock = environment?.setTimeout && environment.clearTimeout ? environment : globalThis;
  let active = null;
  let disposed = false;
  let state = 'idle';

  function report(next) {
    if (disposed || next === state) return;
    state = next;
    onState(next);
  }

  // Invalidate callbacks before abort/cancel, which can fire events synchronously.
  function release(interrupt) {
    const turn = active;
    active = null;
    if (!turn) return;
    if (turn.timeout != null) clock.clearTimeout(turn.timeout);
    if (interrupt) {
      try { turn.interrupt(); } catch { /* The browser may have already ended this turn. */ }
    }
  }

  function finish(turn, next, interrupt = false) {
    if (active !== turn) return;
    release(interrupt);
    report(next);
  }

  function listen() {
    if (disposed) return;
    release(true);
    try {
      const Recognition = environment.SpeechRecognition || environment.webkitSpeechRecognition;
      if (!lang || !Recognition) return report('mic-unavailable');
      const mic = new Recognition();
      // Checking before assigning is essential. Older engines accept arbitrary
      // properties on this object while still using their network recognizer.
      if (!('processLocally' in mic) || typeof mic.abort !== 'function') return report('mic-unavailable');
      mic.lang = lang;
      mic.continuous = false;
      mic.interimResults = false;
      mic.processLocally = true;
      if (mic.processLocally !== true) return report('mic-unavailable');
      const turn = { interrupt: () => mic.abort() };
      active = turn;
      mic.onresult = event => {
        if (turn !== active) return;
        const result = event.results?.[event.resultIndex ?? 0];
        if (result?.isFinal !== true) return;
        const words = result[0]?.transcript;
        if (typeof words !== 'string' || !words.trim()) return;
        finish(turn, 'idle', true);
        if (!disposed) onQuestion(words.trim().slice(0, questionLimit));
      };
      mic.onerror = () => finish(turn, 'mic-unavailable', true);
      mic.onend = () => finish(turn, 'idle');
      turn.timeout = clock.setTimeout(() => finish(turn, 'mic-unavailable', true), micLimitMs);
      mic.start();
      if (active === turn) report('listening');
    } catch {
      release(true);
      report('mic-unavailable');
    }
  }

  function recordings(lines) {
    const controller = new AbortController();
    const turn = { interrupt: () => controller.abort() };
    active = turn;
    report('loading');
    turn.timeout = clock.setTimeout(() => finish(turn, 'voice-unavailable', true), 45000);
    playClips(lines, controller.signal, () => { if (active === turn) report('speaking'); })
      .then(() => finish(turn, 'idle'), () => {
        if (active === turn) speak(lines, true);
      });
  }

  function speak(lines, nativeOnly = false) {
    if (disposed) return;
    release(true);
    try {
      const { speechSynthesis: speech, SpeechSynthesisUtterance: Utterance } = environment;
      const text = (Array.isArray(lines) ? lines.join(' ') : lines)?.trim();
      if (!lang || !text || speech?.speaking || speech?.pending) {
        return report('voice-unavailable');
      }
      if (playClips && !nativeOnly) return recordings(lines);
      if (!Utterance || speech?.paused || typeof speech?.cancel !== 'function') return report('voice-unavailable');
      const voices = speech.getVoices().filter(voice =>
        voice.localService === true && voice.lang?.split('-')[0].toLowerCase() === locale);
      const voice = voices.find(item => item.lang.toLowerCase() === lang.toLowerCase()) ?? voices[0];
      if (!voice) return report('voice-unavailable');
      const item = new Utterance(text);
      item.voice = voice;
      if (item.voice !== voice) return report('voice-unavailable');
      item.lang = voice.lang;
      item.rate = .96;
      const turn = {
        interrupt() {
          // cancel() affects the whole browser queue. Leave other readers alone.
          if (!(speech.speaking && speech.pending)) speech.cancel();
        },
      };
      active = turn;
      item.onend = () => finish(turn, 'idle');
      item.onerror = () => finish(turn, 'voice-unavailable');
      speech.speak(item);
      if (active === turn) report('speaking');
    } catch {
      release(false);
      report('voice-unavailable');
    }
  }

  function stop() {
    release(true);
    report('idle');
  }

  function dispose() {
    disposed = true;
    release(true);
  }

  return { listen, speak, stop, dispose };
}

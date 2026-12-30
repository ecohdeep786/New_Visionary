import { studentLiveInput } from './studentLiveInput.js';
import { lessonTalkAudio } from './lessonTalkAudio.js';
import { lessonClips } from './lessonClips.js';

export const inactiveLive = Object.freeze({
  phase: 'idle', transcript: [], open: false, active: false, available: false, direct: false, mic: 'off', muted: false, textOnly: false, source: null, notice: '', partial: '',
});

function playLocal({ environment, locale, text, onState, cue }) {
  const audio = lessonTalkAudio({
    environment, locale, onState, cue, playClips: import.meta.env?.DEV ? lessonClips(environment, locale) : null,
  });
  audio.speak([text]);
  return audio.dispose;
}

// One instance per authorized personal workspace. No microphone or worker
// exists before Start. A route owns the meaning of a turn, never the device.
export function createStudentLive({
  environment = globalThis, connect = studentLiveInput, play = playLocal,
} = {}) {
  const listeners = new Set(), targets = new Set();
  let state = inactiveLive, target, capture, output, turn, serial = 0;
  let open = false, paused = false, offline = false, processing = false, recognizing = false, pauseReason = '';
  const hidden = () => environment.document?.hidden || environment.document?.visibilityState === 'hidden';
  const available = () => targets.has(target);
  const active = () => available() && open && !paused && !offline && !hidden();

  function phase(next) {
    if (!open) return next.phase;
    if (!available() || paused) return processing ? 'processing' : 'paused';
    if (offline) return 'reconnecting';
    if (output?.speaking) return 'speaking';
    if (processing || recognizing || output) return 'processing';
    if (next.muted) return 'muted';
    if (next.mic === 'hearing') return 'hearing';
    if (next.mic === 'listening' && capture?.ready) return 'listening';
    return capture?.reconnecting ? 'reconnecting' : 'connecting';
  }
  function show(change = {}) {
    const next = { ...state, ...change, open, available: available(), active: active(),
      contextKey: target?.contextKey, direct: Boolean(target?.direct), locale: target?.locale };
    next.phase = phase(next);
    state = next;
    for (const notify of listeners) notify();
  }
  function append(from, text, memory) {
    const entry = { id: ++serial, from, text, ...(memory && {memory}), contextKey: target.contextKey, locale: target.locale };
    show({ transcript: [...state.transcript.slice(-39), entry], partial: '', notice: paused ? pauseReason : '' });
  }
  function cancel() {
    const old = output;
    output = null;
    old?.resolve(false);
    old?.stop?.();
    const pending = turn;
    turn = null;
    processing = recognizing = false;
    pending?.abort();
  }
  function leaveSurface(owner) {
    const pending = owner?.direct && (turn || output);
    cancel();
    if (pending) owner.onInterrupt?.();
  }
  function disconnect() {
    const old = capture;
    capture = null;
    old?.controller.abort();
    recognizing = false;
  }
  function interrupt() {
    if (!open) return;
    const discard = recognizing || state.mic === 'hearing';
    cancel();
    if (discard && capture) {
      capture.heard = false;
      capture.input?.discard();
    }
    show({ partial: '', ...(state.mic === 'hearing' && { mic: 'listening' }) });
    target?.onInterrupt?.();
  }
  function speak(text, memory, cue) {
    if (!active() || typeof text !== 'string' || !text.trim()) return Promise.resolve(false);
    cancel();
    if (state.textOnly) {
      append('Visionary', text, memory);
      return Promise.resolve(false);
    }
    const session = output = {};
    const finished = new Promise(resolve => { session.resolve = resolve; });
    append('Visionary', text, memory);
    const onState = status => {
      if (session !== output) return;
      if (status === 'idle' || status === 'voice-unavailable') {
        output = null;
        session.resolve(status === 'idle' && session.speaking === true);
        session.stop?.();
        show({ notice: status === 'voice-unavailable' ? 'voice' : '' });
      } else {
        session.speaking = status === 'speaking';
        show({ notice: '' });
      }
    };
    try {
      session.stop = play({ environment, locale: target.locale, text, onState, cue });
      if (session !== output) session.stop?.();
    } catch { onState('voice-unavailable'); }
    return finished;
  }
  function typeInstead() {
    if (!open || !available() || hidden() || !paused ||
        !['missing','denied','unavailable','language'].includes(pauseReason)) return;
    // Failed capture already released the microphone. Commit the new mode
    // before resuming, so no listener or transient permission prompt starts.
    state = {...state, muted:true, textOnly:true};
    resume();
  }
  async function send(text, spoken = false) {
    if (!open || !available() || offline || hidden() || typeof text !== 'string' || (spoken && (!active() || state.muted))) return;
    // The active composer applies its own length and attachment rules.
    // Do not silently shorten a typed project prompt when Live is open.
    const words = target.direct && !spoken ? text.trim() : text.trim().slice(0, 3500);
    if (!words) return;
    // Typing after failed capture is an explicit switch to text. A manual
    // pause or background suspension still requires a deliberate resume.
    if (!spoken && paused) {
      typeInstead();
      if (offline) return;
    }
    if (!spoken) interrupt();
    else cancel();
    const request = turn = new AbortController();
    processing = true;
    // Offer only bounded copies of earlier turns. A handler can prefer the
    // matching context without losing a follow-up from the previous screen.
    const history = state.transcript.map(entry => ({ ...entry, text: entry.text.slice(0, 3500) }));
    append('You', words);
    try {
      const result = await target.onTurn(words, { signal: request.signal, history, spoken });
      const response = typeof result === 'string' ? result : result?.text;
      const memory = typeof result?.memory === 'string' ? result.memory.slice(0,500) : undefined;
      if (request.signal.aborted) return;
      processing = false;
      turn = null;
      const source = result?.source ?? null;
      if (source !== state.source) show({source});
      if (typeof response === 'string' && response.trim()) {
        if (active()) speak(response, memory);
        else append('Visionary', response, memory);
      } else show();
    } catch {
      if (request.signal.aborted) return;
      processing = false;
      turn = null;
      show({ notice: 'failed' });
    }
  }
  function pause(reason) {
    if (!open) return;
    cancel();
    disconnect();
    paused = true;
    pauseReason = typeof reason === 'string' ? reason : '';
    show({ mic: 'off', notice: pauseReason, partial: '' });
    target?.onInterrupt?.();
  }
  function listen(reconnecting = false) {
    if (!active() || state.muted || capture) return;
    const session = capture = { controller: new AbortController(), reconnecting, ready: false };
    const { signal } = session.controller;
    show({ mic: 'opening', notice: '' });
    const events = {
      // An open track and a ready recognizer are distinct. During cold
      // startup the mic is on but the first phrase may need to wait.
      opened() { show({ mic: 'listening' }); },
      ready() {
        session.ready = true;
        session.reconnecting = false;
        show({ mic: state.mic === 'hearing' ? 'hearing' : 'listening' });
      },
      reconnecting() {
        session.reconnecting = true;
        session.ready = false;
        session.heard = false;
        recognizing = false;
        show({ mic: 'opening', partial: '' });
      },
      speech() {
        session.heard = true;
        cancel();
        show({ mic: 'hearing', partial: '', notice: '' });
        target.onInterrupt?.();
      },
      processing() {
        recognizing = true;
        show({ mic: 'listening' });
      },
      partial(words) { show({ partial: words }); },
      final(words) {
        recognizing = false;
        // Some native recognizers skip speechstart for very short phrases.
        if (output || turn || (target.direct && !session.heard && words?.trim())) {
          cancel();
          target.onInterrupt?.();
        }
        session.heard = false;
        show({ mic: session.ready ? 'listening' : 'opening', partial: '', notice: words?.trim() ? '' : 'unclear' });
        if (words?.trim()) void send(words, true);
      },
      fail(reason) { pause(reason); },
    };
    // A late permission grant, partial transcript, or audio-end from a
    // previous capture cannot reclaim the microphone or submit a turn.
    const guarded = Object.fromEntries(Object.entries(events).map(([name, invoke]) =>
      [name, (...args) => { if (!signal.aborted && active()) invoke(...args); }]));
    try { session.input = connect({ environment, locale: target.locale, signal, events: guarded }); }
    catch { pause('unavailable'); }
  }

  function resume() {
    if (!available() || !open || hidden()) return;
    paused = false;
    pauseReason = '';
    offline = environment.navigator?.onLine === false;
    show({ notice: offline ? 'offline' : '' });
    listen();
  }
  function start(options) {
    if (!available() || open || hidden()) return;
    open = true;
    const textOnly = options?.muted === true;
    state = { ...inactiveLive, muted: textOnly, textOnly };
    resume();
  }
  function toggleMute() {
    if (!active()) return;
    if (!state.muted) {
      // Mute affects input only. An in-flight reply keeps playing.
      disconnect();
      show({ muted: true, mic: 'off', partial: '' });
    } else {
      show({ muted: false, textOnly: false });
      listen();
    }
  }
  function end() {
    if (!open) return;
    open = false;
    cancel();
    disconnect();
    paused = offline = false;
    pauseReason = '';
    show({ ...inactiveLive, phase: 'ended' });
    target?.onInterrupt?.();
  }
  function switchTarget(next) {
    const previous = target;
    if (previous === next) return;
    leaveSurface(previous);
    target = next;
    // A conversation has its own saved history. Its messages must never
    // become the next project's prompt or the workspace planner's history.
    if ((previous?.direct || next?.direct) &&
        (previous?.contextKey !== next?.contextKey || previous?.direct !== next?.direct)) {
      state = { ...state, transcript: [], source: null, partial: '' };
    }
    if (!open) { show(); return; }
    // Discard any unfinished utterance at a navigation boundary. Synchronous
    // route switches keep the same granted track and the loaded recognizer.
    if (!target || previous?.locale !== target.locale) disconnect();
    else if (capture) {
      capture.heard = false;
      capture.input?.discard();
    }
    const notice = !target ? 'waiting' : paused ? pauseReason : offline ? 'offline' : '';
    show({ mic: capture ? state.mic === 'hearing' ? 'listening' : state.mic : 'off', notice, partial: '' });
    listen(true);
  }
  function selectedTarget() {
    // The shell fallback may mount after a nested lesson's layout effect.
    // Never let mount order redirect a lesson turn to the generic handler.
    const ordered = Array.from(targets);
    return ordered.findLast(item => !item.fallback) ?? ordered.at(-1);
  }
  function attach(value) {
    targets.add(value);
    switchTarget(selectedTarget());
    return () => {
      targets.delete(value);
      if (target !== value) return;
      leaveSurface(value);
      // Let React install the next screen in the same commit. A loading
      // boundary without a consumer immediately releases capture afterwards.
      queueMicrotask(() => {
        if (target === value) switchTarget(selectedTarget());
      });
    };
  }
  function mount() {
    const lifetime = new AbortController();
    const options = { signal: lifetime.signal };
    const suspend = () => { if (open && !paused) pause('hidden'); };
    environment.document.addEventListener('visibilitychange', () => { if (hidden()) suspend(); }, options);
    environment.addEventListener('pagehide', suspend, options);
    environment.addEventListener('offline', () => {
      if (!open || paused) return;
      offline = true;
      cancel();
      disconnect();
      show({ mic: 'off', partial: '', notice: 'offline' });
      target?.onInterrupt?.();
    }, options);
    environment.addEventListener('online', () => {
      if (!open || !offline || paused) return;
      offline = false;
      if (hidden()) return suspend();
      show({ notice: target ? '' : 'waiting' });
      listen(true);
    }, options);
    return () => {
      lifetime.abort();
      open = false;
      cancel();
      disconnect();
      targets.clear();
      target = undefined;
      paused = offline = false;
      pauseReason = '';
      state = inactiveLive;
    };
  }
  return {
    subscribe(notify) { listeners.add(notify); return () => listeners.delete(notify); },
    snapshot: () => state,
    mount, attach, start, toggleMute, pause, resume, typeInstead, end, send, speak, interrupt,
    dismiss() { if (!open) show(inactiveLive); },
  };
}

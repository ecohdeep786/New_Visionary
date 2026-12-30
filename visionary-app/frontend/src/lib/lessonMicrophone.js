// Reuse the existing same-origin capture worklet. It downsamples to 20 ms
// packets of mono little-endian PCM16. This controller never sends audio.
const captureModule = new URL('../services/liveVoiceWorklet.js', import.meta.url).href;
const samples = 320;
const maxFrames = 12 * 50;
// Commas in spoken questions can last over half a second. Never split
// the premise from the question just to make the reply appear faster.
const silenceFrames = 35;
const earlyPauseFrames = 12;

function activityDetector(start, complete, onPause) {
  let frames, hearing, loud, quiet, waitForPause, noise, attempted, candidate;
  function reset() {
    frames = [];
    hearing = waitForPause = attempted = false;
    candidate = undefined;
    loud = quiet = 0;
    noise = .003;
  }
  reset();

  // Keep only the first 100 ms of a pause. A worker can take ownership of
  // this copy without detaching the frames needed if speech continues.
  function phrase() {
    const count = frames.length - Math.max(0, quiet - 5);
    const audio = new Float32Array(count * samples);
    for (let i = 0; i < count; i++) audio.set(frames[i], i * samples);
    return audio;
  }

  function push(data) {
    const view = new DataView(data);
    const frame = new Float32Array(samples);
    let total = 0, squares = 0;
    for (let i = 0; i < samples; i++) {
      const value = view.getInt16(i * 2, true) / 32768;
      frame[i] = value;
      total += value;
      squares += value * value;
    }
    // Ignore DC offset and isolated clicks. A lower release threshold
    // keeps quiet syllables attached to an already detected phrase.
    const level = Math.sqrt(Math.max(0, squares / samples - (total / samples) ** 2));
    const threshold = Math.max(.012, noise * 2.5);
    quiet = level < threshold * .55 ? quiet + 1 : 0;
    if (waitForPause) {
      if (quiet >= silenceFrames) reset();
      return;
    }
    frames.push(frame);
    if (!hearing) {
      if (frames.length > 14) frames.shift();
      loud = level >= threshold ? loud + 1 : 0;
      if (!loud) noise += .04 * (level - noise);
      if (loud >= 5) {
        hearing = true;
        start();
      }
      return;
    }
    if (!quiet) candidate = undefined;
    if (quiet < silenceFrames && frames.length < maxFrames) {
      if (onPause && !attempted && quiet === earlyPauseFrames && frames.length + silenceFrames - quiet <= maxFrames) {
        attempted = true;
        candidate = onPause(phrase());
      }
      return;
    }
    const capped = frames.length >= maxFrames && quiet < silenceFrames;
    const audio = phrase(), match = candidate;
    reset();
    waitForPause = capped;
    complete(audio, match);
  }
  return { push, reset };
}

function stopTracks(stream) {
  for (const track of stream?.getTracks() ?? []) track.stop();
}

// At 16 kHz liveVoiceWorklet.js emits one little-endian PCM16 value per
// input sample. Reproduce that packing for the already decoded mono clip
// if the offline graph stalls, including the final partial frame and pause.
function packRecordedTurn(channel, count, signal) {
  let phrase;
  const detector = activityDetector(() => {}, part => { phrase = part; });
  const packet = new DataView(new ArrayBuffer(samples * 2));
  for (let frame = 0; frame < count && !phrase; frame++) {
    signal.throwIfAborted();
    for (let i = 0; i < samples; i++) {
      const value = Math.max(-1, Math.min(1, channel[frame * samples + i] ?? 0));
      packet.setInt16(i * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true);
    }
    detector.push(packet.buffer);
  }
  if (!phrase) throw Error('sample');
  return phrase;
}

async function offlineCapture(environment, audio, count, signal) {
  const context = new environment.OfflineAudioContext(1, count * samples, 16000);
  let input, node;
  const done = Promise.withResolvers();
  const cancel = () => done.reject(signal.reason);
  const fail = () => done.reject(Error('sample'));
  // addModule has no cancellation API. If the deadline wins, a later
  // resolution must never allocate a node or start a second capture.
  const timer = setTimeout(() => done.resolve(null), 300);
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const loaded = await Promise.race([context.audioWorklet.addModule(captureModule).then(() => true), done.promise]);
    signal.throwIfAborted();
    if (!loaded) return null;
    input = context.createBufferSource();
    // An ended source provides no channels to the processor. Explicitly
    // keep the mono channel alive for the detector's trailing pause.
    const padded = context.createBuffer(1, count * samples, 16000);
    padded.copyToChannel(audio.getChannelData(0), 0);
    input.buffer = padded;
    node = new environment.AudioWorkletNode(context, 'visionary-live-voice');
    let received = 0, phrase;
    const detector = activityDetector(() => {}, part => { phrase ??= part; });
    node.addEventListener('processorerror', fail);
    node.port.onmessage = ({ data }) => {
      if (signal.aborted) return;
      if (!(data instanceof ArrayBuffer) || data.byteLength !== samples * 2) return fail();
      detector.push(data);
      if (++received === count) {
        if (phrase) done.resolve(phrase);
        else fail();
      }
    };
    input.connect(node);
    node.connect(context.destination);
    input.start();
    context.startRendering().catch(fail);
    return await done.promise;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
    if (node) {
      node.removeEventListener('processorerror', fail);
      node.port.onmessage = null;
      node.port.close();
      node.disconnect();
    }
    input?.disconnect();
  }
}

// Only the optional recorded question takes this offline path. The actual
// microphone always requires the live capture worklet and device permission.
export async function recordedLessonTurn(environment, audio, signal) {
  signal.throwIfAborted();
  if (audio.sampleRate !== 16000 || audio.numberOfChannels !== 1 ||
      !Number.isSafeInteger(audio.length) || audio.length < 1 || audio.length > 15 * 16000) throw Error('sample');
  const count = Math.ceil(audio.length / samples) + silenceFrames + 2;
  const turn = await offlineCapture(environment, audio, count, signal);
  signal.throwIfAborted();
  return turn ?? packRecordedTurn(audio.getChannelData(0), count, signal);
}

export async function openLessonMic({
  environment = window, signal, onStatus, onSpeech, onPause, onAudio, onFailure,
}) {
  const { document, navigator, AudioContext, AudioWorkletNode } = environment;
  const lifetime = new AbortController();
  const listeners = { signal: lifetime.signal };
  let context, stream, input, node, timer;
  let closed = false, muted = false, ready = false;
  const hidden = () => document?.hidden || document?.visibilityState === 'hidden';
  const active = () => ready && !closed && !muted && !hidden();
  const detector = activityDetector(() => {
    onStatus('hearing');
    if (active()) onSpeech();
  }, (audio, candidate) => {
    onStatus('listening');
    if (active()) onAudio(audio, candidate);
  }, onPause);

  function close() {
    if (closed) return;
    closed = true;
    lifetime.abort();
    clearTimeout(timer);
    detector.reset();
    stopTracks(stream);
    input?.disconnect();
    if (node) {
      node.port.onmessage = null;
      node.port.close();
      node.disconnect();
    }
    if (context && context.state !== 'closed') context.close().catch(() => {});
  }
  function fail(reason) {
    if (closed) return;
    close();
    onFailure(reason);
  }
  function setMuted(value) {
    if (closed || muted === Boolean(value)) return;
    muted = Boolean(value);
    detector.reset();
    for (const track of stream.getAudioTracks()) track.enabled = !muted;
    if (active()) onStatus('listening');
  }
  function discard() {
    detector.reset();
    if (active()) onStatus('listening');
  }
  const control = { close, setMuted, discard };
  if (signal?.aborted) { close(); return control; }
  if (hidden()) { fail('hidden'); return control; }
  if (import.meta.env?.PROD || !navigator?.mediaDevices?.getUserMedia || !AudioContext || !AudioWorkletNode) {
    fail('unavailable');
    return control;
  }

  const cancelled = new Promise(resolve => lifetime.signal.addEventListener('abort', () => resolve(null), { once: true }));
  signal?.addEventListener('abort', close, listeners);
  document.addEventListener('visibilitychange', () => { if (hidden()) fail('hidden'); }, listeners);
  environment.addEventListener('pagehide', () => fail('hidden'), listeners);
  const unavailable = () => fail('unavailable');
  const missing = () => fail('missing');
  timer = setTimeout(unavailable, 30000);
  try {
    context = new AudioContext();
    if (!context.audioWorklet?.addModule) { unavailable(); return control; }
    const request = navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    }).then(granted => {
      // The permission dialog can outlive the lesson and cannot be aborted.
      if (closed) { stopTracks(granted); return; }
      stream = granted;
      const tracks = stream.getAudioTracks();
      if (stream.active === false || !tracks.length || tracks.some(track => track.readyState === 'ended')) return missing();
      for (const track of tracks) {
        track.addEventListener('ended', missing, listeners);
        track.addEventListener('mute', unavailable, listeners);
      }
      stream.addEventListener('inactive', missing, listeners);
    });
    // Opening the mic is an explicit gesture. Prepare the same-origin
    // processor during permission UI, but only wire a granted, live stream.
    const processor = Promise.resolve().then(() => !closed && context.audioWorklet.addModule(captureModule));
    await Promise.race([cancelled, Promise.all([request, context.resume(), processor])]);
    if (closed) return control;
    if (hidden()) { fail('hidden'); return control; }
    input = context.createMediaStreamSource(stream);
    node = new AudioWorkletNode(context, 'visionary-live-voice');
    node.addEventListener('processorerror', unavailable, listeners);
    context.addEventListener('statechange', () => {
      if (context.state !== 'running') unavailable();
    }, listeners);
    node.port.onmessage = ({ data }) => {
      if (!active()) return;
      if (!(data instanceof ArrayBuffer) || data.byteLength !== samples * 2) return unavailable();
      detector.push(data);
    };
    input.connect(node);
    node.connect(context.destination);
    clearTimeout(timer);
    ready = true;
    onStatus('listening');
  } catch (error) {
    if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') fail('denied');
    else if (error?.name === 'NotFoundError') missing();
    else unavailable();
  }
  return control;
}

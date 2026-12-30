import { lessonEvidence } from './lessonIntelligence.js';
import { recordedLessonTurn } from './lessonMicrophone.js';
import { lessonClipId } from './lessonClips.js';

function startWorker() {
  // Request the source module only in Vite dev. A statically bundled worker
  // would pull an optional local runtime into production's dependency graph.
  if (!import.meta.env.DEV) throw Error('Local lessons only');
  return new Worker('/src/lib/lessonIntelligence.worker.js', { type: 'module' });
}

export function lessonEngine(lesson, onProgress, factory = startWorker) {
  const worker = factory();
  let current, sequence = 0, closed = false, preparation;
  function finish(message) {
    if (!closed && ['preparing', 'ready', 'unavailable'].includes(message.voice)) {
      onProgress('voice-' + message.voice);
      return;
    }
    if (!current || message.id !== current.id) return;
    if (Object.hasOwn(message, 'partial')) {
      if (current.action === 'hear' && !lesson.teacher && Number.isSafeInteger(message.revision)
        && message.revision > current.revision && typeof message.partial === 'string' && message.partial.length <= 400) {
        current.revision = message.revision;
        onProgress('transcribing', message.partial);
      }
      return;
    }
    if (message.state) { onProgress(message.state); return; }
    const { resolve, reject, timeout } = current;
    clearTimeout(timeout);
    current = null;
    if (message.error) reject(Error(message.error));
    else resolve(message.result);
  }
  function dispose() {
    if (closed) return;
    closed = true;
    preparation?.abort();
    worker.terminate();
    if (current) finish({ id: current.id, error: 'closed' });
  }
  // An idle worker can fail without a pending request to reject. Notify its
  // owner on actual loss, while explicit cancellation remains silent.
  function unavailable() {
    if (closed) return;
    dispose();
    onProgress('unavailable');
  }
  worker.onmessage = event => finish(event.data);
  worker.onerror = unavailable;
  worker.onmessageerror = unavailable;
  async function prepare(id, params) {
    preparation?.abort();
    preparation = new AbortController();
    const signal = AbortSignal.any([preparation.signal, AbortSignal.timeout(15000)]);
    const { prepareLesson, prepareDialogue } = await import('./lessonPreparation.js');
    // Prepare the same public branches for every session on this example.
    // No voice, transcript, answer, selected scene or follow-up is sent.
    void prepareDialogue(lesson.model, lesson.teacher, params, signal).then(order => {
      if (order && !signal.aborted) worker.postMessage({ action: 'dialogue', id, order });
    }).catch(() => {});
    const vectors = await prepareLesson(lesson.model, lesson.teacher, params, signal);
    if (vectors && !signal.aborted) worker.postMessage({ action: 'prepared', id, vectors });
  }
  function run(action, params, transfer = []) {
    if (closed || current) return Promise.reject(Error('busy'));
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      current = { id, action, revision: 0, resolve, reject, timeout: setTimeout(unavailable, 60000) };
      try {
        worker.postMessage({ id, action, ...params }, transfer);
        // Optional preparation never waits in the worker's request queue.
        if (import.meta.env?.DEV && action === 'open') void prepare(id, params).catch(() => {});
      }
      catch { unavailable(); }
    });
  }
  return {
    open: () => run('open', { title: lesson.content.name, rows: lessonEvidence(lesson) }),
    warmSpeech() {
      if (!closed && !current) {
        try { worker.postMessage({ action: 'warm' }); }
        catch { unavailable(); }
      }
    },
    hear: samples => run('hear', { samples, captions: !lesson.teacher }, [samples.buffer]),
    ask: (text, step, previous, spoken = false) =>
      run('ask', { text, step, previous, teacher: lesson.teacher, ...(spoken && { spoken: true }) }),
    async coach(signal) {
      if (!import.meta.env?.DEV || closed || !preparation) return null;
      const request = AbortSignal.any([signal, preparation.signal, AbortSignal.timeout(12500)]);
      const { prepareCoach } = await import('./lessonPreparation.js');
      const result = await prepareCoach(lesson.model, lesson.teacher,
        { title: lesson.content.name, rows: lessonEvidence(lesson) }, request);
      return closed || request.aborted ? null : result;
    },
    dispose,
  };
}

// Test the actual speech path without taking permission to use the device.
// Use the exact approved example question, never user text or remote audio.
export async function loadLessonSample(environment, question, signal) {
  signal.throwIfAborted();
  const options = { credentials: 'omit', redirect: 'error', signal };
  const path = '/lesson-audio.local/en/';
  const id = await lessonClipId(environment, question, signal);
  signal.throwIfAborted();
  const file = await environment.fetch(path + id + '.wav', options);
  if (!file.ok) throw Error('sample');
  const buffer = await file.arrayBuffer();
  signal.throwIfAborted();
  if (buffer.byteLength > 1500000) throw Error('sample');
  const ctx = new environment.OfflineAudioContext(1, 1, 16000);
  const audio = await ctx.decodeAudioData(buffer);
  signal.throwIfAborted();
  if (audio.numberOfChannels !== 1 || audio.duration > 15) throw Error('sample');
  return { question, audio };
}

export async function lessonAudioSample(environment, question, signal, capture = recordedLessonTurn, prepared) {
  const clip = await prepared ?? await loadLessonSample(environment, question, signal);
  signal.throwIfAborted();
  if (clip.question !== question) throw Error('sample');
  // Run capture, pause detection and recognition anew on every click.
  return capture(environment, clip.audio, signal);
}

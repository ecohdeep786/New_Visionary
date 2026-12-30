import { followUpQuery, rankEvidence, verifySpokenText } from './lessonIntelligence.js';

// Private dev inference lives entirely in a dedicated browser worker. The
// worker is terminated when the lesson ends. No remote model fallback.
const base = self.location.origin + '/lesson-ai.local/';
const settings = { device: 'wasm', dtype: 'q8', local_files_only: true };
let runtime, embedder, listener, generator, evidence, vectors, topic;
let chain = Promise.resolve();
const progress = (id, state) => self.postMessage({ id, state });

async function library() {
  if (!import.meta.env.DEV || !['student.localhost', 'teacher.localhost'].includes(self.location.hostname))
    throw Error('Local examples only');
  const { env, pipeline } = await import(/* @vite-ignore */ '/lesson-ai.local/runtime/transformers.min.js');
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.useBrowserCache = false;
  env.localModelPath = base + 'models/';
  const wasm = env.backends.onnx.wasm;
  wasm.wasmPaths = base + 'runtime/';
  wasm.numThreads = 1;
  wasm.proxy = false;
  return pipeline;
}

async function embed(texts) {
  const output = await embedder(texts, { pooling: 'mean', normalize: true });
  const values = output.tolist();
  output.dispose?.();
  return values;
}

async function open({ title, rows, id }) {
  progress(id, 'model');
  runtime ??= await library();
  embedder ??= await runtime('feature-extraction', 'Xenova/all-MiniLM-L6-v2', settings);
  topic = title;
  evidence = rows;
  vectors = await embed(rows.map(row => [topic, row.match, row.text].filter(Boolean).join('. ')));
  return { ready: true };
}

async function speechModel() {
  // Begin loading when the microphone is actually available. A question
  // arriving during startup awaits the same promise, including on retry.
  listener ??= runtime('automatic-speech-recognition', 'onnx-community/whisper-tiny.en', settings);
  try { return await listener; }
  catch (error) { listener = null; throw error; }
}

async function hear({ id, samples }) {
  if (!(samples instanceof Float32Array) || samples.length < 1600 || samples.length > 16000 * 15) throw Error('Audio length');
  if (!listener) progress(id, 'speech-model');
  const recognize = await speechModel();
  progress(id, 'transcribing');
  // Keep a little space before the first consonant, even when the speaker
  // starts immediately after granting microphone permission.
  const input = new Float32Array(samples.length + 2400);
  input.set(samples, 2400);
  const result = await recognize(input, { max_new_tokens: 85, do_sample: false });
  return { transcript: verifySpokenText(result.text) };
}

// Constrain generated choices to near-matching lesson passages. Ambiguous
// rankings use one short instruction-model turn. Never render raw generation.
async function plan(id, text, candidates, teacher) {
  if (!generator) {
    progress(id, 'language-model');
    generator = await runtime('text-generation', 'HuggingFaceTB/SmolLM2-135M-Instruct', settings);
  }
  const choices = candidates.map(({ index }, pos) =>
    String.fromCharCode(65 + pos) + '. ' + evidence[index].text).join('\n');
  const prompt = 'Choose the best ' + (teacher ? 'classroom teaching cue' : 'explanation') +
    ' about ' + topic + '. Reply with the letter only.\nQuestion: ' + text + '\n' + choices + '\nAnswer:';
  progress(id, 'thinking');
  const [result] = await generator(prompt, { max_new_tokens: 3, do_sample: false, return_full_text: false });
  const answer = result.generated_text?.trim().match(/^\(?([ABC])\b/i);
  return answer ? candidates[answer[1].toUpperCase().charCodeAt(0) - 65]?.index : null;
}

async function ask({ id, text, step, previous, teacher }) {
  const question = verifySpokenText(text);
  if (!question || !vectors) return { index: null };
  progress(id, 'thinking');
  const follow = followUpQuery(question, previous, evidence, step);
  const [input] = await embed([follow ? follow.text : question]);
  const scores = vectors.map(v => v.reduce((sum, item, j) => sum + item * input[j], 0));
  const candidates = rankEvidence(scores, step, previous, evidence, question, follow);
  if (!candidates.length) return { index: null };
  if (candidates.length > 1) {
    try {
      const prompt = follow ? follow.text + '\nFollow up: ' + question : question;
      const index = await plan(id, prompt, candidates, teacher);
      if (index != null) return { index, method: 'language' };
    } catch {
      // A verified local semantic match is usable without the second model.
      generator = null;
    }
  }
  return { index: candidates[0].index, method: 'semantic' };
}

async function run(request) {
  const { id, action } = request;
  try {
    let result;
    if (action === 'warm') {
      // Optional preflight, never listen or emit a result. A failed load is
      // retried and reported through the regular speech request.
      void speechModel().catch(() => {});
      return;
    }
    if (action === 'open') result = await open(request);
    else if (action === 'hear') result = await hear(request);
    else if (action === 'ask') result = await ask(request);
    else throw Error();
    self.postMessage({ id, result });
  } catch {
    self.postMessage({ id, error: action });
  }
}

self.onmessage = event => { chain = chain.then(() => run(event.data)); };

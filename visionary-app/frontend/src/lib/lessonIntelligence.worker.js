import { followUpQuery, rankEvidence, relatedMove, verifySpokenText } from './lessonIntelligence.js';

// Only public lesson embeddings and verified row orders come from dev.
// Speech, question embeddings and follow-ups stay in this browser worker.
const base = self.location.origin + '/lesson-ai.local/';
const settings = { device: 'wasm', dtype: 'q8', local_files_only: true };
let runtime, TextStreamer, embedder, listener, generator, evidence, indexSource, topic;
let listeningReady = false;
let chain = Promise.resolve();
const progress = (id, state) => self.postMessage({ id, state });

async function library() {
  if (!import.meta.env.DEV || !['student.localhost', 'teacher.localhost'].includes(self.location.hostname))
    throw Error('Local examples only');
  const library = await import(/* @vite-ignore */ '/lesson-ai.local/runtime/transformers.min.js');
  const { env, pipeline } = library;
  TextStreamer = library.TextStreamer;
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
  indexSource = { id, hosted: false };
  progress(id, 'model');
  runtime ??= await library();
  // Fetch both local models on explicit entry to live mode. Starting ASR
  // after indexing the lesson serializes two large reads on the first turn.
  const loading = embedder ?? runtime('feature-extraction', 'Xenova/all-MiniLM-L6-v2', settings);
  void speechModel().catch(() => {});
  embedder = await loading;
  topic = title;
  evidence = rows;
  if (!indexSource.vectors) {
    const local = await embed(rows.map(row => [topic, row.match, row.text].filter(Boolean).join('. ')));
    indexSource.vectors ??= local;
  }
  return { ready: true };
}

async function speechModel() {
  // Share the load across warmup and the first utterance. This encoder
  // scales with the length of a question instead of padding it to 30 s.
  // A workspace conversation needs only speech, without lesson indexing.
  runtime ??= await library();
  listener ??= runtime('automatic-speech-recognition', 'onnx-community/moonshine-tiny-ONNX', settings);
  const pending = listener;
  try {
    const recognize = await pending;
    listeningReady = true;
    return recognize;
  } catch (error) {
    if (pending === listener) listener = null;
    throw error;
  }
}

async function hear({ id, samples, captions }) {
  if (!(samples instanceof Float32Array) || samples.length < 1600 || samples.length > 16000 * 15) throw Error('Audio length');
  if (!listeningReady) progress(id, 'speech-model');
  const recognize = await speechModel();
  progress(id, 'transcribing');
  // Keep a little space before the first consonant, even when the speaker
  // starts immediately after granting microphone permission.
  const input = new Float32Array(samples.length + 2400);
  input.set(samples, 2400);
  const tokenizer = recognize.tokenizer ?? recognize.processor.tokenizer;
  let words = '', revision = 0;
  const streamer = captions && tokenizer ? new TextStreamer(tokenizer, {
    skip_prompt: true, skip_special_tokens: true,
    callback_function(piece) {
      words += piece;
      const partial = verifySpokenText(words);
      if (partial) self.postMessage({ id, partial, revision: ++revision });
    },
  }) : undefined;
  const limit = Math.min(85, Math.ceil(input.length * 7 / 16000) + 8);
  const result = await recognize(input, { max_new_tokens: limit, do_sample: false, streamer });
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

async function ask({ id, text, step, previous, teacher, spoken }) {
  const question = verifySpokenText(text);
  if (!question || !indexSource?.vectors) return { index: null };
  progress(id, 'thinking');
  const follow = followUpQuery(question, previous, evidence, step);
  const order = indexSource.order;
  const recent = indexSource.lastMove;
  indexSource.lastMove = undefined;
  if (follow && order) {
    const index = relatedMove(follow.index, order, indexSource.vectors,
      recent?.to === previous ? recent.from : undefined, teacher ? evidence : undefined);
    if (index !== null) {
      indexSource.lastMove = { from: follow.index, to: index };
      return { index, method: 'dialogue', hosted: true };
    }
  }
  const [input] = await embed([follow ? follow.text : question]);
  // Pin the origin at scoring time, even if preparation finishes while
  // the on-device language model is choosing between close matches.
  const { vectors, hosted } = indexSource;
  const scores = vectors.map(v => v.reduce((sum, item, j) => sum + item * input[j], 0));
  const candidates = rankEvidence(scores, step, previous, evidence, question, follow);
  if (!candidates.length) return { index: null };
  if (candidates.length > 1) {
    // Avoid cold-loading a second 137 MB model when a validated teaching
    // sequence can break a near tie. Never override a measurement filter.
    if (order) {
      const index = order.find(i => candidates.some(candidate => candidate.index === i));
      if (index !== undefined) return { index, method: 'dialogue', hosted: true };
      return { index: candidates[0].index, method: 'semantic', hosted };
    }
    // A spoken turn already has a local semantic match. If the cloud
    // response is late, keep talking without a 137 MB cold model load.
    if (spoken && !generator) return { index: candidates[0].index, method: 'semantic', hosted };
    try {
      const prompt = follow ? follow.text + '\nFollow up: ' + question : question;
      const index = await plan(id, prompt, candidates, teacher);
      if (index != null) return { index, method: 'language', hosted };
    } catch {
      // A verified local semantic match is usable without the second model.
      generator = null;
    }
  }
  return { index: candidates[0].index, method: 'semantic', hosted };
}

async function run(request) {
  const { id, action } = request;
  try {
    let result;
    if (action === 'warm') {
      // Preflight never opens the microphone or produces a transcript.
      if (!listeningReady) self.postMessage({ voice: 'preparing' });
      void speechModel().then(() => self.postMessage({ voice: 'ready' }),
        () => self.postMessage({ voice: 'unavailable' }));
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

self.onmessage = ({ data }) => {
  if (data.action === 'dialogue') {
    if (indexSource?.id === data.id) indexSource.order = data.order;
    return;
  }
  if (data.action === 'prepared') {
    if (indexSource?.id === data.id) indexSource = { ...indexSource, vectors: data.vectors, hosted: true };
    return;
  }
  chain = chain.then(() => run(data));
};

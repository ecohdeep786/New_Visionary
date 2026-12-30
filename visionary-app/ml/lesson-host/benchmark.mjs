// KAN-83. Run from visionary-app with the existing signed-in dev CLI:
// node --import ./scripts/test-without-listeners.mjs ml/lesson-host/benchmark.mjs --dev
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { lessonContent, lessonFrames } from '../../frontend/src/lib/visualLesson.js';
import { groundedTurn, lessonEvidence, rankEvidence } from '../../frontend/src/lib/lessonIntelligence.js';
import { catalog } from './stage.mjs';
import { adapterVersion, hashLesson, validRequest } from './contract.mjs';

const endpoint = 'https://visionary-dev-lesson-model-911732943361.asia-south1.run.app/v1/prepare';
const limit = 128 * 1024;
const roles = ['student', 'teacher'];
// Authored independently of the document strings. These queries stay local.
// Numbers identify explanation steps, never a position in a provider reply.
const probes = {
  frog: [
    ['How does the bent leg straighten at the knee and ankle during a jump?', 2],
    ['Where are the lungs in relation to the heart of an adult frog?', 3],
  ],
  matter: [
    ['Why can a solid retain its form even though its particles jiggle?', 1],
    ['How do neighbouring particles slide around when liquid flows?', 2],
  ],
  current: [
    ['How many amperes flow through this resistor with a nine volt supply?', 3],
    ['Could I apply this principle to an electric car seat warmer?', 'example'],
  ],
};
const unrelated = 'Which platform does my overnight train depart from?';
const round = n => Number(n.toFixed(3));
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
function verify(condition, message) {
  if (!condition) throw Error(message);
}

export async function identity() {
  const windows = process.platform === 'win32';
  const { stdout } = await promisify(execFile)(windows ? process.env.ComSpec : 'gcloud',
    windows ? ['/d', '/s', '/c', 'gcloud.cmd auth print-identity-token --quiet --project=visionary-product-dev-174851'] : ['auth', 'print-identity-token', '--quiet', '--project=visionary-product-dev-174851'],
    { timeout: windows ? 60000 : 15000, maxBuffer: 32768, windowsHide: true,
      env: { ...process.env, CLOUDSDK_CORE_DISABLE_FILE_LOGGING: 'true' } });
  const token = stdout.trim();
  verify(/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token), 'Invalid identity');
  return token;
}

// No URL or raw caller-supplied body, even in the offline transport tests.
export function devClient(token, transport) {
  return async input => {
    // The conversation diagnostic also compares the two plate spacings.
    verify(validRequest(input) && (Object.hasOwn(probes, input.model) || input.model === 'plates'), 'Unexpected case');
    const signal = AbortSignal.timeout(12000);
    const response = await transport(endpoint, {
      method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store', signal,
      headers: { 'content-type': 'application/json', 'x-serverless-authorization': 'Bearer ' + token },
      body: JSON.stringify({ version: 1, model: input.model, role: input.role }),
    });
    if (response.status !== 200 || !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? '') ||
        !/\bno-store\b/i.test(response.headers.get('cache-control') ?? '') ||
        Number(response.headers.get('content-length')) > limit) {
      await response.body?.cancel();
      throw Error('Invalid preparation response');
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      signal.throwIfAborted();
      size += chunk.byteLength;
      verify(size <= limit, 'Oversized response');
      chunks.push(chunk);
    }
    return JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(Buffer.concat(chunks)));
  };
}

function unitRows(rows, count) {
  verify(Array.isArray(rows) && rows.length === count && count > 0 && rows.every(row =>
    Array.isArray(row) && row.length === 384 && row.every(x => Number.isFinite(x) && Math.abs(x) <= 1) &&
    Math.abs(dot(row, row) - 1) < .001), 'Invalid embeddings');
  return rows;
}

async function nativeEncoder() {
  const root = new URL('../../frontend/lesson-ai.local/models/', import.meta.url);
  const name = 'Xenova/all-MiniLM-L6-v2';
  // Same immutable inference inputs as stage.mjs, without staging or downloading.
  for (const [file, expected] of Object.entries({
    'config.json': '7135149f7cffa1a573466c6e4d8423ed73b62fd2332c575bf738a0d033f70df7',
    'tokenizer_config.json': '9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3',
    'tokenizer.json': 'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0',
    'onnx/model_quantized.onnx': 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
  })) {
    const bytes = await readFile(new URL(name + '/' + file, root));
    verify(createHash('sha256').update(bytes).digest('hex') === expected, 'Model drift');
  }
  const { env, pipeline } = await import('@huggingface/transformers');
  env.allowRemoteModels = env.useFSCache = env.useBrowserCache = false;
  env.allowLocalModels = true;
  env.localModelPath = fileURLToPath(root);
  const model = await pipeline('feature-extraction', name, {
    device: 'cpu', dtype: 'q8', local_files_only: true,
    session_options: { intraOpNumThreads: 1, interOpNumThreads: 1 },
  });
  return {
    async embed(texts) {
      const tensor = await model(texts, { pooling: 'mean', normalize: true });
      try { return tensor.tolist(); } finally { tensor.dispose?.(); }
    },
    dispose: () => model.dispose(),
  };
}

function verifyReply(reply, input, source, reference, documents) {
  verify(reply?.version === 1 && reply.role === input.role && reply.model === input.model &&
    reply.adapterVersion === adapterVersion && reply.digest === source.digest && Object.keys(reply).length === 6,
  'Mismatched catalog or adapter');
  const rows = unitRows(reply.vectors, source.documents.length);
  return Math.min(...rows.map((row, i) => {
    // Include the withheld reason among local references. A reordered vector
    // or a teacher row matching that reason must fail even with a valid digest.
    const scores = reference.map(doc => dot(row, doc));
    const best = Math.max(...scores);
    verify(documents[scores.indexOf(best)] === source.documents[i], 'Evidence alignment failed');
    return best;
  }));
}

export async function benchmark(embed, prepare, now = () => performance.now()) {
  const catalogs = { student: catalog('student'), teacher: catalog('teacher') };
  const cases = [];
  for (const [model, questions] of Object.entries(probes)) {
    const content = lessonContent(model, 'en');
    const frames = lessonFrames(model, content, 'en');
    const documents = catalogs.student[model].documents;
    const reference = unitRows(await embed(documents), documents.length);
    const texts = [...questions.map(([text]) => text), unrelated];
    const inputs = unitRows(await embed(texts), texts.length);
    for (const role of roles) {
      const source = catalogs[role][model];
      const lesson = { model, content, frames, teacher: role === 'teacher' };
      const rows = lessonEvidence(lesson);
      verify(hashLesson(content.name, rows) === source.digest && rows.some(row => row.kind === 'reason') === !lesson.teacher &&
        (!lesson.teacher || rows.every(row => row.text !== content.why)), 'Unexpected lesson evidence');
      const request = { version: 1, model, role };
      const times = [];
      let vectors, alignment = 1;
      for (let i = 0; i < 2; i++) {
        const start = now();
        const result = await prepare(request);
        times.push(round(now() - start));
        alignment = Math.min(alignment, verifyReply(result, request, source, reference, documents));
        vectors = result.vectors;
      }
      const matched = texts.map((text, n) => {
        const scores = vectors.map(row => dot(row, inputs[n]));
        const [best] = rankEvidence(scores, 0, undefined, rows, text);
        if (!best) return null;
        const answer = groundedTurn(lesson, best);
        verify(answer && answer.lines[0] === rows[best.index].text && !(lesson.teacher && answer.kind === 'reason'),
          'Ungrounded match');
        return answer.step ?? answer.kind;
      });
      const hits = questions.filter(([, expected], i) => expected === matched[i]).length;
      cases.push({ model, role, digest: source.digest, rows: rows.length, minReferenceCosine: round(alignment),
        firstMs: times[0], repeatMs: times[1], top1Hits: hits, questions: questions.length,
        selected: matched.slice(0, -1), unrelatedAbstained: matched.at(-1) === null });
    }
  }
  const sum = field => cases.reduce((total, item) => total + Number(item[field]), 0);
  const top1Hits = sum('top1Hits'), roleQuestions = sum('questions'), unrelatedAbstentions = sum('unrelatedAbstained');
  const passed = roleQuestions > 0 && top1Hits === roleQuestions && unrelatedAbstentions === cases.length;
  return {
    version: 1, adapterVersion, requests: cases.length * 2, cases,
    dataset: 'synthetic-english-development-v1', status: passed ? 'pass' : 'fail',
    firstMeanMs: round(sum('firstMs') / cases.length), repeatMeanMs: round(sum('repeatMs') / cases.length),
    top1Hits, roleQuestions, unrelatedAbstentions,
    limits: [
      'First observed and immediate repeat include HTTP and response decoding. Instance starts and cache hits are unknown. The service prewarms current.',
      'Six English paraphrases and one unrelated query reused across roles. First-ranked evidence only, before any language-model tie break.',
      'Synthetic preparation diagnostic only. No learner outcomes, voice, cost or release acceptance measured.',
    ],
  };
}

// Keep the full diagnostic available to the caller even on a scoring failure.
export function printReport(report, log = console.log) {
  log(JSON.stringify(report, null, 2));
  return report.status === 'pass' ? 0 : 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const deadline = setTimeout(() => process.exit(1), 240000).unref();
  let stage = 'expected only --dev';
  try {
    verify(process.argv.length === 3 && process.argv[2] === '--dev', 'Arguments');
    stage = 'local model setup';
    const encoder = await nativeEncoder();
    try {
      stage = 'development identity';
      const prepare = devClient(await identity(), fetch);
      stage = 'preparation or evidence check';
      process.exitCode = printReport(await benchmark(encoder.embed, prepare));
    } finally { await encoder.dispose(); }
  } catch {
    // Never log the CLI output, request, headers, provider body or raw error.
    console.error('Lesson benchmark stopped at ' + stage + '.');
    process.exitCode = 1;
  } finally { clearTimeout(deadline); }
}

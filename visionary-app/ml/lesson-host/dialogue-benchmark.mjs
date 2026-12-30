// From visionary-app, using an already authorized development identity:
// node --import ./scripts/test-without-listeners.mjs ml/lesson-host/dialogue-benchmark.mjs --dev
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { identity } from './benchmark.mjs';
import { hashLesson } from './contract.mjs';
import { adapterVersion, audience, validReply, validRun } from './dialogue.mjs';
import { catalog } from './stage.mjs';

const endpoint = 'https://visionary-dev-lesson-model-911732943361.asia-south1.run.app/v1/dialogue';
const limit = 2048;
const round = value => Number(value.toFixed(2));
let lessons;

function run(model, role, age = 0) {
  return { version: 1, model, role, runId: randomUUID(), issuedAt: Date.now() - age, audience };
}

async function exchange(input, expected, token, transport) {
  const start = performance.now();
  const signal = AbortSignal.timeout(12000);
  const response = await transport(endpoint, {
    method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store', signal,
    headers: { 'content-type': 'application/json', 'x-serverless-authorization': 'Bearer ' + token },
    body: JSON.stringify(input),
  });
  if (response.status !== expected || !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? '') ||
      !/\bno-store\b/i.test(response.headers.get('cache-control') ?? '') ||
      Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw Error('Unexpected dialogue response');
  }
  const chunks = [];
  let bytes = 0;
  for await (const part of response.body) {
    signal.throwIfAborted();
    bytes += part.byteLength;
    if (bytes > limit) throw Error('Oversized dialogue response');
    chunks.push(part);
  }
  const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  return { data, ms: round(performance.now() - start), status: response.status };
}

function plan(reply, input, source) {
  if (!validReply(reply, input) || reply.digest !== source.digest ||
      source.digest !== hashLesson(source.title, source.rows)) throw Error('Unbound dialogue result');
  const scenes = [], cues = [];
  source.rows.forEach(({ kind }, i) => {
    if (kind === 'explain') scenes.push(i);
    if (kind === 'hint' || kind === 'idea') cues.push(i);
  });
  const [first, second] = reply.order;
  const teacher = input.role === 'teacher';
  // Only the two opening moves are selected. The remaining eligible
  // passages follow in scene order, then cue order, without repetitions.
  const order = [...new Set([first, second, ...scenes, ...cues])];
  if (!(teacher ? cues : scenes).includes(first) ||
      !(teacher ? scenes : [...cues, ...scenes]).includes(second) ||
      order.length !== reply.order.length || order.some((id, n) => reply.order[n] !== id)) {
    throw Error('Invalid lesson move order');
  }
  return order.map(index => ({ index, kind: source.rows[index].kind }));
}

export async function dialogueBenchmark(token, transport) {
  lessons ??= { student: catalog('student'), teacher: catalog('teacher') };
  const cases = [], refusals = [];
  async function refused(name, input, expected) {
    const { data, ms, status } = await exchange(input, expected, token, transport);
    if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).length ||
        validRun(input) !== (name === 'duplicate')) throw Error('Unconfirmed refusal');
    refusals.push({ name, status, ms });
  }
  for (const model of ['current', 'plates', 'frog']) {
    for (const role of ['student', 'teacher']) {
      const input = run(model, role);
      if (!validRun(input)) throw Error('Invalid diagnostic run');
      const { data, ms } = await exchange(input, 200, token, transport);
      const moves = plan(data, input, lessons[role][model]);
      cases.push({ model, role, ms, digest: data.digest, moves });
      // Replay immediately, while the exact successful request is still valid.
      if (cases.length === 2) await refused('duplicate', input, 409);
    }
  }
  await refused('expired', run('frog', 'student', 60000), 400);
  return {
    version: 1, adapterVersion, requests: cases.length + refusals.length,
    meanSuccessMs: round(cases.reduce((sum, c) => sum + c.ms, 0) / cases.length),
    cases, refusals,
    limits: [
      'Six authored English cases. Elapsed time includes transport and response decoding. Cached plans may be reused.',
      'Refusals reflect HTTP responses only. This does not measure worker dispatch counts, teaching quality, voice or cost.',
    ],
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const deadline = setTimeout(() => process.exit(1), 180000).unref();
  let stage = 'expected only --dev';
  try {
    if (process.argv.length !== 3 || process.argv[2] !== '--dev') throw Error('Unexpected argument');
    stage = 'development identity';
    const token = await identity();
    stage = 'dialogue, refusal or catalog check';
    console.log(JSON.stringify(await dialogueBenchmark(token, fetch), null, 2));
  } catch {
    // Never include a token, invocation, response body or exception in output.
    console.error('Dialogue benchmark stopped at ' + stage + '.');
    process.exitCode = 1;
  } finally { clearTimeout(deadline); }
}

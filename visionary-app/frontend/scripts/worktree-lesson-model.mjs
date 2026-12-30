// Private development only. The account check and model call have disjoint
// headers. No session, user-provided question or transcript goes to inference.
import { randomUUID } from 'node:crypto';
import { exampleModels } from '../src/lib/chapterExamples.js';

const models = new Set(exampleModels);
const roles = new Map([['student.localhost:5197', 'student'], ['teacher.localhost:5198', 'teacher']]);
const route = '/__visionary/lesson/prepare';
const dialogueRoute = '/__visionary/lesson/dialogue';
const modelOrigin = 'https://visionary-dev-lesson-model-911732943361.asia-south1.run.app';
const runLifetime = 12000;
const jsonType = /^application\/json(?:\s*;\s*charset=utf-8)?$/i;
const responseHeaders = { 'content-type': 'application/json', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
let pending = 0;

function reply(res, status, value) {
  if (res.destroyed || res.headersSent) return;
  res.writeHead(status, responseHeaders);
  res.end(JSON.stringify(value ?? { code: status === 503 ? 'lesson_model_unavailable' : 'lesson_request_denied' }));
}

function sessionCookies(headers) {
  const pairs = headers.cookie?.split(/;\s*/) || [];
  const result = [];
  for (const name of ['session', 'device']) {
    const prefix = '__Host-visionary-' + name + '=';
    const matches = pairs.filter(value => value.startsWith(prefix));
    if (matches.length !== 1 || !matches[0].slice(prefix.length).trim()) return null;
    result.push(matches[0]);
  }
  return result.join('; ');
}

async function readJson(stream, limit, signal) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of stream) {
    signal.throwIfAborted();
    bytes += Buffer.byteLength(chunk);
    if (bytes > limit) throw Error('Oversized lesson data.');
    chunks.push(Buffer.from(chunk));
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
}

async function checkedJson(response, limit, signal) {
  if (response.status !== 200 || !jsonType.test(response.headers.get('content-type'))
      || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw Error('Lesson service unavailable.');
  }
  return readJson(response.body, limit, signal);
}

function unitVector(vector) {
  return Array.isArray(vector) && vector.length === 384
    && vector.every(x => Number.isFinite(x) && Math.abs(x) <= 1)
    && Math.abs(vector.reduce((sum, x) => sum + x * x, 0) - 1) < 0.001;
}

function validOutput(value, input) {
  return value?.version === 1 && value.role === input.role && value.model === input.model
    && Object.keys(value).length === 6 && value.adapterVersion === 'minilm-l6-q8-v1'
    && typeof value.digest === 'string' && /^[a-f0-9]{64}$/.test(value.digest)
    && Array.isArray(value.vectors) && value.vectors.length >= 1 && value.vectors.length <= 10
    && value.vectors.every(unitVector);
}

function fresh(issuedAt) {
  const age = Date.now() - issuedAt;
  return age >= 0 && age < runLifetime;
}

function validDialogue(value, request) {
  return value?.version === 1 && value.role === request.role && value.model === request.model
    && value.runId === request.runId && value.audience === request.audience && value.issuedAt === request.issuedAt
    && fresh(request.issuedAt) && Object.keys(value).length === 9 && value.adapterVersion === 'smollm2-135m-q8-dialogue-v1'
    && typeof value.digest === 'string' && /^[a-f0-9]{64}$/.test(value.digest)
    && Array.isArray(value.order) && value.order.length >= 2 && value.order.length <= 10
    && new Set(value.order).size === value.order.length
    && value.order.every(index => Number.isInteger(index) && index >= 0 && index < 10);
}

export function worktreeLessonModel({ host, productHeaders, revision, invoker, fetch = globalThis.fetch, timeoutMs = runLifetime }) {
  const role = roles.get(host);
  if (!role || !/^https:\/\/[a-z0-9-]{1,40}---visionary-staging-x37rmldtdq-el\.a\.run\.app$/.test(revision)) {
    throw Error('Use a paired local host and a private development revision.');
  }

  async function prepare(req, cookie, signal, dialogue) {
    const started = Date.now();
    let input;
    try {
      // Leave the HTTP socket open for a controlled error on oversized input.
      input = await readJson(req.iterator({ destroyOnReturn: false }), 512, signal);
    } catch {
      req.resume();
      return [400];
    }
    if (input?.version !== 1 || !models.has(input.model) || Object.keys(input).length !== 3) return [400];
    if (input.role !== role) return [403];
    signal.throwIfAborted();
    const token = await invoker();
    signal.throwIfAborted();
    const options = { cache: 'no-store', credentials: 'omit', redirect: 'error', signal };
    const agent = req.headers['user-agent'];
    async function account() {
      signal.throwIfAborted();
      const check = await fetch(revision + '/api/auth/me?passive=1', {
        ...options, method: 'GET', headers: { accept: 'application/json', cookie, 'x-serverless-authorization': token,
          ...(agent && { 'user-agent': agent }) },
      });
      if (check.status === 401 || check.status === 403) {
        await check.body?.cancel();
        return { denied: check.status };
      }
      const profile = await checkedJson(check, 65536, signal);
      if (typeof profile?.id !== 'string' || !profile.id || profile.onboarding_complete !== true
          || profile.identity !== role) return { denied: 403 };
      return { id: profile.id };
    }
    const before = await account();
    if (before.denied) return [before.denied];
    signal.throwIfAborted();
    if (dialogue && !fresh(started)) return [503];
    const lesson = { version: 1, model: input.model, role };
    // The browser cannot choose or reuse a run. Keep the account identifier
    // inside the relay and send only the lesson and a fresh run binding.
    const request = dialogue ? { ...lesson, runId: randomUUID(), issuedAt: Date.now(), audience: 'visionary-dev-tutor' } : lesson;
    const response = await fetch(modelOrigin + (dialogue ? '/v1/dialogue' : '/v1/prepare'), {
      ...options, method: 'POST', headers: { 'content-type': 'application/json', 'x-serverless-authorization': token },
      body: JSON.stringify(request),
    });
    const output = await checkedJson(response, dialogue ? 4096 : 128 * 1024, signal);
    if (!dialogue) return validOutput(output, input) ? [200, output] : [503];
    if (!validDialogue(output, request) || !fresh(started)) return [503];
    const after = await account();
    if (after.denied) return [after.denied];
    if (before.id !== after.id) return [403];
    signal.throwIfAborted();
    if (!fresh(started) || !fresh(request.issuedAt)) return [503];
    const { digest, adapterVersion, order } = output;
    return [200, { ...lesson, digest, adapterVersion, order }];
  }

  return async function prepareLesson(req, res, next) {
    const path = req.url.split('?', 1)[0];
    const dialogue = path === dialogueRoute;
    if (!dialogue && path !== route) return next();
    if (req.url !== path) return reply(res, 400);
    if (req.method !== 'POST') return reply(res, 405);
    const headers = productHeaders(req, host);
    if (!headers || req.headers.origin !== 'http://' + host) return reply(res, 403);
    const cookie = sessionCookies(headers);
    if (!cookie) return reply(res, 401);
    if (!jsonType.test(headers['content-type']) || req.headers['content-encoding']) return reply(res, 415);
    if (Number(headers['content-length']) > 512) return reply(res, 413);
    if (pending >= 4) return reply(res, 503);
    pending++;
    const controller = new AbortController();
    const stop = () => controller.abort();
    const timeout = setTimeout(stop, dialogue ? Math.min(timeoutMs, runLifetime) : timeoutMs);
    req.once('aborted', stop);
    res.once('close', stop);
    try {
      const { signal } = controller;
      // The shared invoker may still be starting. Do not let it hold a browser
      // request past the deadline, or begin an upstream call after cancellation.
      const stopped = new Promise(resolve => signal.addEventListener('abort', () => resolve([503]), { once: true }));
      const result = await Promise.race([prepare(req, cookie, signal, dialogue), stopped]);
      reply(res, ...result);
    } catch {
      reply(res, 503);
    } finally {
      clearTimeout(timeout);
      req.off('aborted', stop);
      res.off('close', stop);
      pending--;
    }
  };
}

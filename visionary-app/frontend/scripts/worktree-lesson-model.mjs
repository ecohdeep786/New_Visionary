// Private development only. The account check and model call have disjoint
// headers. Lesson preparation accepts only public example IDs. A separate
// student Live turn accepts a bounded, validated conversation payload.
import { randomUUID } from 'node:crypto';
import { exampleModels } from '../src/lib/chapterExamples.js';
import { coachKey, kimiPlan } from './worktree-coach.mjs';
import { reserveReply, tierFor } from './worktree-ai-budget.mjs';

const models = new Set(exampleModels);
const roles = new Map([['student.localhost:5197', 'student'], ['teacher.localhost:5198', 'teacher']]);
const route = '/__visionary/lesson/prepare';
const dialogueRoute = '/__visionary/lesson/dialogue';
const coachRoute = '/__visionary/lesson/coach';
const agentRoute = '/__visionary/agent/turn';
const liveRoute = '/__visionary/live/turn';
const liveLifetime = 32000;
const liveBytes = 24 * 1024;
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
    if (bytes > limit) throw RangeError('Oversized lesson data.');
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

function fresh(issuedAt, lifetime = runLifetime) {
  const age = Date.now() - issuedAt;
  return age >= 0 && age < lifetime;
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

export function worktreeLessonModel({ host, productHeaders, revision, invoker, fetch = globalThis.fetch, timeoutMs,
  keyForCoach = coachKey, reserve = reserveReply, plan = kimiPlan, livePlan, localPlan, providerFetch = globalThis.fetch, serverEnv = process.env }) {
  const role = roles.get(host);
  if (!role || !/^https:\/\/[a-z0-9-]{1,40}---visionary-staging-x37rmldtdq-el\.a\.run\.app$/.test(revision)) {
    throw Error('Use a paired local host and a private development revision.');
  }

  async function prepare(req, cookie, signal, { dialogue, coach, live, maxBytes, lifetime, conversation, emit }) {
    const started = Date.now();
    const inTime = () => fresh(started, lifetime);
    let input, respond;
    try {
      // Leave the HTTP socket open for a controlled error on oversized input.
      input = await readJson(req.iterator({ destroyOnReturn: false }), maxBytes, signal);
    } catch (error) {
      req.resume();
      return [live && error instanceof RangeError ? 413 : 400];
    }
    if (conversation) {
      const { validAgentInput, runStudentAgent, agentProvider, buildOutputTokens } = await import(
        new URL('../../backend/upstream/backend/src/guide/student-agent.ts',import.meta.url).href);
      if (!validAgentInput(input)) return [400];
      const provider = agentProvider(serverEnv.VISIONARY_LIVE_ENDPOINT, serverEnv.VISIONARY_LIVE_MODEL);
      respond = async (request, budget, key, signal) => {
        const maxTokens = request.mode === 'build' ? buildOutputTokens : budget.maxTokens;
        await runStudentAgent(request, {role,maxTokens,key,provider,signal,transport:providerFetch,emit});
        return {done:true};
      };
    } else if (live) {
      const { validLiveInput, planLiveTurn, liveProvider } = await import('./worktree-live-model.mjs');
      if (!validLiveInput(input)) return [400];
      respond = livePlan ?? ((message, budget, key, signal) =>
        planLiveTurn(message, budget, key, signal, providerFetch, liveProvider(serverEnv)));
    } else {
      if (input?.version !== 1 || !models.has(input.model) || Object.keys(input).length !== 3) return [400];
      if (input.role !== role) return [403];
    }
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
    if (live && req.headers['x-visionary-account'] !== before.id) return [403];
    signal.throwIfAborted();
    if (!inTime()) return [503];
    const lesson = { version: 1, model: input.model, role };
    if (coach || live) {
      // Even partial overrides must never route the default coach credential
      // to another service. Fail before a paid reservation on missing config.
      const custom = live && (serverEnv.VISIONARY_LIVE_ENDPOINT !== undefined || serverEnv.VISIONARY_LIVE_MODEL !== undefined);
      if (custom && (!serverEnv.VISIONARY_LIVE_ENDPOINT?.trim() || !serverEnv.VISIONARY_LIVE_MODEL?.trim())) return [503];
      const key = custom ? serverEnv.VISIONARY_LIVE_API_KEY?.trim() : await keyForCoach();
      signal.throwIfAborted();
      if (!inTime()) return [503];
      // The signed-in development pair can serve local inference while the
      // hosted credential is not provisioned. This never retries a metered
      // turn, a denied request, or an explicitly configured custom model.
      if (live && !conversation && !custom && !key && localPlan) {
        const result = await localPlan(input,signal);
        signal.throwIfAborted();
        if (!inTime()) return [503];
        const after = await account();
        if (after.denied) return [after.denied];
        if (before.id !== after.id) return [403];
        signal.throwIfAborted();
        return inTime() ? [200, result] : [503];
      }
      if (!key) return conversation ? [503, {code:'model_unconfigured'}] : [503];
      const billing = await fetch(revision + '/api/billing/account', {
        ...options, method: 'GET', headers: { accept: 'application/json', cookie, 'x-serverless-authorization': token,
          'x-visionary-account': before.id, ...(agent && { 'user-agent': agent }) },
      });
      if ([401, 403, 409].includes(billing.status)) {
        await billing.body?.cancel();
        return [billing.status];
      }
      let tier = 'free';
      if (billing.ok) {
        const accountData = await checkedJson(billing, 131072, signal);
        if (accountData?.uid !== before.id) return [403];
        tier = tierFor(before.id, accountData);
      } else await billing.body?.cancel();
      signal.throwIfAborted();
      if (!inTime()) return [503];
      const budget = await reserve(before.id, tier, randomUUID());
      if (!budget.allowed) return [429, { code: 'coach_limit', period: budget.remaining === 0 ? 'daily' : 'minute' }];
      signal.throwIfAborted();
      if (!inTime()) return [503];
      const result = live ? await respond(input, budget, key, signal) : await plan(lesson, budget, key, signal);
      if (live && !inTime()) return [503];
      const after = await account();
      if (after.denied) return [after.denied];
      if (before.id !== after.id) return [403];
      signal.throwIfAborted();
      return inTime() ? [200, result] : [503];
    }
    // The browser cannot choose or reuse a run. Keep the account identifier
    // inside the relay and send only the lesson and a fresh run binding.
    const request = dialogue ? { ...lesson, runId: randomUUID(), issuedAt: Date.now(), audience: 'visionary-dev-tutor' } : lesson;
    const response = await fetch(modelOrigin + (dialogue ? '/v1/dialogue' : '/v1/prepare'), {
      ...options, method: 'POST', headers: { 'content-type': 'application/json', 'x-serverless-authorization': token },
      body: JSON.stringify(request),
    });
    const output = await checkedJson(response, dialogue ? 4096 : 128 * 1024, signal);
    const valid = dialogue ? validDialogue(output, request) : validOutput(output, input);
    if (!valid || !fresh(started)) return [503];
    const after = await account();
    if (after.denied) return [after.denied];
    if (before.id !== after.id) return [403];
    signal.throwIfAborted();
    if (!fresh(started) || (dialogue && !fresh(request.issuedAt))) return [503];
    if (!dialogue) return [200, output];
    const { digest, adapterVersion, order } = output;
    return [200, { ...lesson, digest, adapterVersion, order }];
  }

  return async function prepareLesson(req, res, next) {
    const path = req.url.split('?', 1)[0];
    const dialogue = path === dialogueRoute;
    const coach = path === coachRoute;
    const conversation = path === agentRoute;
    const live = path === liveRoute || conversation;
    if (!live && !coach && !dialogue && path !== route) return next();
    if (live && ((!conversation && role !== 'student') || !req.headers['x-visionary-account'])) return reply(res, 403);
    if (req.url !== path) return reply(res, 400);
    if (req.method !== 'POST') return reply(res, 405);
    const headers = productHeaders(req, host);
    if (!headers || req.headers.origin !== 'http://' + host) return reply(res, 403);
    const cookie = sessionCookies(headers);
    if (!cookie) return reply(res, 401);
    if (!jsonType.test(headers['content-type']) || req.headers['content-encoding']) return reply(res, 415);
    const maxBytes = conversation ? 256 * 1024 : live ? liveBytes : 512;
    const lifetime = conversation ? 90000 : live ? liveLifetime : runLifetime;
    if (Number(headers['content-length']) > maxBytes) return reply(res, 413);
    if (pending >= 4) return reply(res, 503);
    pending++;
    const controller = new AbortController();
    const stop = () => controller.abort();
    const timeout = setTimeout(stop, Math.min(timeoutMs ?? lifetime, lifetime));
    req.once('aborted', stop);
    res.once('close', stop);
    try {
      const { signal } = controller;
      // The shared invoker may still be starting. Do not let it hold a browser
      // request past the deadline, or begin an upstream call after cancellation.
      const stopped = new Promise(resolve => signal.addEventListener('abort', () => resolve([503]), { once: true }));
      const emit = event => {
        signal.throwIfAborted();
        if (!res.headersSent) res.writeHead(200, {...responseHeaders,'content-type':'application/x-ndjson'});
        res.write(JSON.stringify(event)+'\n');
      };
      const result = await Promise.race([prepare(req, cookie, signal, { dialogue, coach, live, maxBytes, lifetime, conversation, emit }), stopped]);
      if (conversation && res.headersSent) {
        if (!res.destroyed) res.end(JSON.stringify(result[0] === 200 ? result[1] : {error:true})+'\n');
      } else reply(res, ...result);
    } catch {
      if (conversation && res.headersSent && !res.destroyed) res.end('{"error":true}\n');
      else reply(res, 503);
    } finally {
      clearTimeout(timeout);
      req.off('aborted', stop);
      res.off('close', stop);
      pending--;
    }
  };
}

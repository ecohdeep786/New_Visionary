import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';
import { needsReadingSupport } from '../src/services/personalCurriculum.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const requestId = '804605f0-4eb9-4940-8ab4-065d2d1391e1';
const code = 'curriculum_place_unconfirmed';
const progress = '/account/learning/curriculum/progress';

// Capture the real document middleware without Vite, listeners or a cloud CLI.
// Stub the CLI import only for this module, before it captures the invoker.
async function rendererPlugin() {
  const target = new URL('../scripts/worktree-rendering.mjs?offline-reading', import.meta.url);
  const offline = [
    "import { promisify } from 'node:util';",
    "export function execFile() { throw Error('Unexpected child process'); }",
    "execFile[promisify.custom] = async () => ({ stdout: ['fixture',",
    "  Buffer.from(JSON.stringify({ exp: Date.now() / 1000 + 3600 })).toString('base64url'), 'fixture'].join('.') });",
  ].join('\n');
  let isolated = false;
  const guard = registerHooks({
    resolve(name, context, next) {
      if (context.parentURL === target.href && name === 'node:child_process') {
        isolated = true;
        return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(offline) };
      }
      return next(name, context);
    },
  });
  try {
    const { worktreeRendering } = await import(target.href);
    assert.ok(isolated, 'Refuse to exercise the paired renderer without process isolation');
    return worktreeRendering;
  } finally { guard.deregister(); }
}

test('the paired document renderer preserves only the verified Learn progress failure and a safe reference', async t => {
  let response, reads = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url.pathname + url.search, '/api' + response.path);
    reads++;
    return response.value;
  });
  const worktreeRendering = await rendererPlugin();
  const handlers = [];
  const project = 'visionary-product-dev-174851';
  const plugin = worktreeRendering(undefined, undefined, {
    VITE_FIREBASE_PROJECT_ID: project, VITE_FIREBASE_AUTH_DOMAIN: project + '.firebaseapp.com',
  });
  let result;
  plugin.configureServer({
    config: { server: { port: 5197, host: '127.0.0.1', strictPort: true }, build: { outDir: 'dist' }, root },
    middlewares: { use(fn) { handlers.push(fn); } },
    transformIndexHtml: async (_, page) => page,
    async ssrLoadModule(name) {
      assert.equal(name, '/src/entry-server.jsx');
      return { async renderPage(_page, _url, read) {
        try { result = await read(response.path); } catch (error) { result = error; }
        return { status: 200, html: '' };
      } };
    },
  });
  async function read(path, value) {
    response = { path, value };
    const before = reads;
    const req = { method: 'GET', url: '/dashboard/learn', socket: { remoteAddress: '127.0.0.1' },
      headers: { host: 'student.localhost:5197', cookie: '__Host-visionary-session=fixture', accept: 'text/html' } };
    const res = { setHeader() {}, end() {} };
    await handlers.at(-1)(req, res, error => { throw error ?? Error('Missing renderer'); });
    assert.equal(res.statusCode, 200);
    assert.equal(reads, before + 1);
    return result;
  }
  const failure = (status, supplied = code, id = requestId) => Response.json(
    { code: supplied, uid: 'sensitive owner', message: 'sensitive body', requestId: 'sensitive reference' },
    { status, headers: { 'X-Request-Id': id } },
  );
  for (const query of ['?workspaceId=personal', '?workspaceId=personal&view=recent']) {
    const error = await read(progress + query, failure(503));
    assert.equal(needsReadingSupport(error), true);
    assert.deepEqual({ ...error }, { status: 503, requestId, code });
    assert.doesNotMatch(error.message, /sensitive/);
  }
  for (const [path, status, supplied] of [
    [progress, 403, code], [progress, 429, code], [progress, 503, 'service_unavailable'],
    [progress + '/more', 503, code], ['/account/learning/curriculum/node', 503, code],
    ['/auth/me?passive=1', 503, code],
  ]) {
    const error = await read(path, failure(status, supplied));
    assert.deepEqual({ ...error }, { status, requestId });
    assert.equal(needsReadingSupport(error), false);
  }
  const invalid = await read(progress, new Response('sensitive invalid JSON', { status: 503,
    headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'not a request reference' } }));
  assert.deepEqual({ ...invalid }, { status: 503, requestId: null });
  assert.doesNotMatch(invalid.message, /sensitive/);
  const plain = await read(progress, new Response(JSON.stringify({ code }), { status: 503 }));
  assert.equal(needsReadingSupport(plain), false);
  const untrusted = await read(progress, failure(503, code, 'untrusted reference'));
  assert.deepEqual({ ...untrusted }, { status: 503, requestId: null, code });
  assert.deepEqual(await read(progress, Response.json({ progress: null })), { progress: null });
});

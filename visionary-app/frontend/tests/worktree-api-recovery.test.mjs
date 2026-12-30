import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';
import { Readable, Writable } from 'node:stream';
import { once } from 'node:events';
import { createAuthTransport } from '../src/api/firebase/authTransport.js';
import { readFailure } from '../src/lib/readRecovery.js';
import { sessionMessage } from '../src/lib/sessionRecovery.js';

// Exercise the real paired middleware with deterministic CLI and HTTPS boundaries.
// No network listener, command, cloud identity or saved session is needed.
async function pairedApi(t) {
  const target = new URL('../scripts/worktree-rendering.mjs?' + encodeURIComponent(t.name), import.meta.url);
  const sources = {
    'node:child_process': [
      "import { promisify } from 'node:util';",
      "export function execFile() { throw Error('Unexpected process'); }",
      "execFile[promisify.custom] = () => globalThis.testBridge.signIn();",
    ].join('\n'),
    'node:https': 'export const request = (...args) => globalThis.testBridge.request(...args);',
  };
  const captured = new Set();
  const hook = registerHooks({
    resolve(name, context, next) {
      if (context.parentURL !== target.href || !Object.hasOwn(sources, name)) return next(name, context);
      captured.add(name);
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(sources[name]) };
    },
  });
  let plugin;
  try { plugin = await import(target.href); } finally { hook.deregister(); }
  assert.deepEqual(captured, new Set(Object.keys(sources)));
  const project = 'visionary-product-dev-174851';
  const state = {
    logins: 0, calls: 0, failure: null, status: 200, type: 'application/json', body: '{"ok":true}',
    async signIn() {
      this.logins++;
      if (this.failure) throw this.failure;
      const data = Buffer.from(JSON.stringify({ exp: Date.now() / 1000 + 3600 })).toString('base64url');
      return { stdout: 'fixture.' + data + '.fixture' };
    },
    request(_target, options, callback) {
      assert.match(options.headers['x-serverless-authorization'], /^Bearer fixture\./);
      this.calls++;
      const stream = new Writable({ write(_data, _encoding, done) { done(); } });
      stream.on('finish', () => callback(Object.assign(Readable.from([this.body]), {
        statusCode: this.status, headers: { 'content-type': this.type, 'cache-control': 'public' },
      })));
      return stream;
    },
  };
  globalThis.testBridge = state;
  t.after(() => { delete globalThis.testBridge; });
  function portal(port) {
    const handlers = [];
    const host = plugin.productPorts.get(port);
    plugin.worktreeRendering(undefined, undefined, {
      VITE_FIREBASE_PROJECT_ID: project, VITE_FIREBASE_AUTH_DOMAIN: project + '.firebaseapp.com',
    }).configureServer({
      config: { root: '.', build: { outDir: 'dist' }, server: { port, host: '127.0.0.1', strictPort: true } },
      middlewares: { use: fn => handlers.push(fn) },
    });
    return async (url, method = 'GET', headers = {}) => {
      const req = Object.assign(Readable.from([]), { url, method, socket: { remoteAddress: '127.0.0.1' },
        headers: { host, origin: 'http://' + host, ...headers } });
      let data = '', status, fields;
      const res = new Writable({ write(chunk, _encoding, done) { data += chunk; done(); } });
      res.writeHead = (code, values) => { status = code; fields = values; };
      const finished = once(res, 'finish');
      await handlers[0](req, res, () => assert.fail('API fell through to Vite'));
      await finished;
      return new Response(data, { status, headers: fields });
    };
  }
  return { state, portal };
}

function privateResponse(response, status) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
}

test('a development sign-in failure stops automatic retries and recovers without a restart', async t => {
  const { state, portal } = await pairedApi(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  state.failure = Object.assign(Error('private value'), { stderr: 'Reauthentication failed. gcloud auth login private value' });
  const requests = [];
  const api = createAuthTransport({ pause: async () => {}, fetchImpl: async path => {
    const result = await portal(5197)(path);
    requests.push(result);
    return result;
  } });
  let failed;
  try { await api('/me'); } catch (error) { failed = error; }
  assert.equal(requests.length, 1);
  privateResponse(requests[0], 503);
  assert.equal(failed.code, 'development_sign_in_required');
  assert.doesNotMatch(failed.message, /private value|gcloud/);
  const failure = readFailure(failed);
  assert.deepEqual(failure, { status: 503, developmentSignIn: true });
  for (const locale of ['en', 'hi', 'bn']) {
    const page = { pathname: '/dashboard/home' };
    const message = options => sessionMessage(locale, page, failure, options).detail;
    assert.match(message({ development: true }), /Google Cloud/);
    assert.doesNotMatch(message({ development: false }), /Google Cloud/);
    assert.doesNotMatch(message({ development: true, offline: true }), /Google Cloud/);
  }
  state.failure = null;
  privateResponse(await portal(5198)('/api/auth/me'), 503);
  assert.deepEqual([state.logins, state.calls], [1, 0]);
  t.mock.timers.tick(5000);
  assert.deepEqual(await api('/me'), { ok: true });
  privateResponse(await portal(5198)('/api/auth/me'), 200);
  assert.deepEqual([state.logins, state.calls], [2, 2]);
});

test('normal cloud outages remain retryable and do not claim an expired login', async t => {
  const { state, portal } = await pairedApi(t);
  const get = portal(5198);
  state.failure = Object.assign(Error('private value'), { stderr: 'network timeout' });
  const failure = await get('/api/auth/me');
  privateResponse(failure, 503);
  assert.doesNotMatch(await failure.text(), /private value|sign_in_required|timeout/);
  state.failure = null;
  privateResponse(await get('/api/auth/me'), 200);
});

test('both portals keep API errors private and refuse HTML fallbacks and redirects', async t => {
  const { state, portal } = await pairedApi(t);
  for (const port of [5197, 5198]) {
    const get = portal(port);
    privateResponse(await get('/api'), 400);
    privateResponse(await get('/api/auth/me', 'GET', { origin: 'https://other.invalid' }), 403);
    privateResponse(await get('/api/workspaces/mine/files', 'POST'), 409);
    for (const [status, type] of [[302, 'text/plain'], [200, 'Text/HTML ; charset=utf-8'], [404, 'application/xhtml+xml']]) {
      Object.assign(state, { status, type, body: '<html>private upstream page</html>' });
      const response = await get('/api/auth/me');
      privateResponse(response, 503);
      assert.match(response.headers.get('content-type'), /application\/json/);
      assert.doesNotMatch(await response.text(), /upstream page/);
    }
    Object.assign(state, { status: 404, type: 'application/json', body: '{"code":"missing"}' });
    const missing = await get('/api/unknown');
    privateResponse(missing, 404);
    assert.deepEqual(await missing.json(), { code: 'missing' });
    Object.assign(state, { status: 206, type: 'application/octet-stream', body: 'file' });
    const file = await get('/api/workspaces/mine/files/file');
    privateResponse(file, 206);
    assert.equal(await file.text(), 'file');
  }
});

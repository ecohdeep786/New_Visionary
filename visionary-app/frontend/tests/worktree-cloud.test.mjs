import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { worktreeRendering, workspaceShellOnTimeout, defaultWorktreeRevisionTag, developmentGoogleSignIn, productHeaders, productHost, publicWebSettings } from '../scripts/worktree-rendering.mjs';

const project = 'visionary-product-dev-174851';
const firebase = { VITE_FIREBASE_PROJECT_ID: project, VITE_FIREBASE_AUTH_DOMAIN: project + '.firebaseapp.com' };
const config = { port: 5197, host: '127.0.0.1', strictPort: true };
const host = 'student.localhost:5197';

test('the worktree launcher defaults to the ready private staging revision', () => {
  assert.equal(defaultWorktreeRevisionTag, 'worktree-v82');
});

test('the development Google option requires both role hosts and an enabled Firebase provider', () => {
  const provider = { name: 'projects/dev/defaultSupportedIdpConfigs/google.com', enabled: true };
  const domains = ['student.localhost', 'teacher.localhost'];
  assert.equal(developmentGoogleSignIn([provider], domains), true);
  assert.equal(developmentGoogleSignIn([provider], domains.slice(1)), false);
  assert.equal(developmentGoogleSignIn([{ ...provider, enabled: false }], domains), false);
  assert.equal(developmentGoogleSignIn([{ ...provider, name: 'projects/dev/defaultSupportedIdpConfigs/github.com' }], domains), false);
  assert.equal(developmentGoogleSignIn([], domains), false);
  assert.equal(developmentGoogleSignIn(), false);
});

test('the worktree launcher accepts only verified development web settings and never exposes credentials', () => {
  const config = { appId: 'web', apiKey: 'public', projectId: project, authDomain: firebase.VITE_FIREBASE_AUTH_DOMAIN,
    storageBucket: 'bucket', messagingSenderId: 'sender', privateKey: 'excluded', accessToken: 'excluded' };
  const web = publicWebSettings(config, {});
  assert.deepEqual(web, { ...firebase, VITE_FIREBASE_API_KEY: 'public', VITE_FIREBASE_APP_ID: 'web',
    VITE_FIREBASE_STORAGE_BUCKET: 'bucket', VITE_FIREBASE_MESSAGING_SENDER_ID: 'sender' });
  assert.deepEqual(publicWebSettings(config, web), web);
  for (const invalid of [{ projectId: 'other' }, { authDomain: 'other' }, { apiKey: '' }, { appId: '' }]) {
    assert.throws(() => publicWebSettings({ ...config, ...invalid }, {}), { name: 'WorktreeConfigError' });
  }
  for (const invalid of [{ VITE_FIREBASE_APP_ID: 'stale' }, { VITE_FIREBASE_PROJECT_ID: 'demo-test' },
    { VITE_FIREBASE_AUTH_EMULATOR_URL: 'http://127.0.0.1:9098' }, { VITE_FIREBASE_EMULATOR_TEST_ENABLED: 'true' }]) {
    assert.throws(() => publicWebSettings(config, invalid), { name: 'WorktreeConfigError' });
  }
});

test('paired worktree ports pin the development project and loopback listener', () => {
  assert.equal(productHost(config, firebase), host);
  assert.equal(productHost({ ...config, port: 5198 }, firebase), 'teacher.localhost:5198');
  for (const invalid of [{ host: '0.0.0.0' }, { strictPort: false }, { port: 5173 }]) {
    assert.throws(() => productHost({ ...config, ...invalid }, firebase));
  }
  for (const invalid of [{}, { ...firebase, VITE_FIREBASE_PROJECT_ID: 'visionary-research' },
    { ...firebase, VITE_FIREBASE_AUTH_EMULATOR_URL: 'http://127.0.0.1:9098' }]) {
    assert.throws(() => productHost(config, invalid));
  }
  const demo = { VITE_FIREBASE_PROJECT_ID: 'demo-qa', VITE_FIREBASE_EMULATOR_TEST_ENABLED: 'true',
    VITE_FIREBASE_AUTH_EMULATOR_URL: 'http://127.0.0.1:9098' };
  assert.equal(productHost(config, demo), null);
  assert.throws(() => productHost(config, { ...demo, VITE_FIREBASE_EMULATOR_TEST_ENABLED: 'false' }));
});

const req = { method: 'POST', url: '/api/auth/session', socket: { remoteAddress: '127.0.0.1' },
  headers: { host, origin: 'http://' + host, 'sec-fetch-site': 'same-origin' } };

test('a role host only accepts its own browser requests and requires an origin for writes', () => {
  for (const invalid of [{ host: 'teacher.localhost:5198' }, { origin: undefined }, { origin: 'null' },
    { origin: 'http://teacher.localhost:5198' }, { 'sec-fetch-site': 'cross-site' }]) {
    assert.equal(productHeaders({ ...req, headers: { ...req.headers, ...invalid } }, host), null);
  }
  const navigation = { method: 'GET', socket: req.socket, headers: { host,
    'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-site': 'cross-site' } };
  assert.deepEqual(productHeaders({ ...navigation, url: '/dashboard/home' }, host), {});
  assert.equal(productHeaders({ ...navigation, url: '/api/auth/me' }, host), null);
  assert.equal(productHeaders({ ...req, socket: { remoteAddress: '192.0.2.4' } }, host), null);
  for (const url of ['//example.org/api', 'https://example.org/api', '/\\example.org']) {
    assert.equal(productHeaders({ ...req, url }, host), null);
  }
  assert.deepEqual(productHeaders({ ...req, method: 'GET', headers: { host } }, host), {});
});

test('forward only application cookies and headers, never client identity overrides or demo sessions', () => {
  const result = productHeaders({ ...req, headers: { ...req.headers,
    cookie: 'visionary-session=demo; __Host-visionary-session=s; __Host-visionary-device=d; other=a; __Host-visionary-csrf=c',
    authorization: 'ignore', 'x-serverless-authorization': 'ignore', 'x-forwarded-host': 'example.org',
    'x-csrf-token': 'c', 'x-visionary-account': 'u', 'content-type': 'application/json' } }, host);
  assert.deepEqual(result, { cookie: '__Host-visionary-session=s; __Host-visionary-device=d; __Host-visionary-csrf=c',
    origin: 'https://visionary-staging-911732943361.asia-south1.run.app',
    'x-csrf-token': 'c', 'x-visionary-account': 'u', 'content-type': 'application/json' });
});

test('cold development shells recover only on workspace timeouts', () => {
  const timeout = Error('The render was aborted by the server without a reason.');
  const host = 'teacher.localhost:5198';
  assert.equal(workspaceShellOnTimeout(host, false, '/dashboard/slides', timeout), true);
  const classroom = '/dashboard/class/9bba00ad-9adc-4023-b563-ca2b10ee6e28';
  for (const path of ['/dashboard/classes', classroom]) {
    assert.equal(workspaceShellOnTimeout(host, false, path, timeout), true);
    assert.equal(workspaceShellOnTimeout(host, true, path, timeout), false);
    assert.equal(workspaceShellOnTimeout(host, false, path, Error('Access denied')), false);
  }
  assert.equal(workspaceShellOnTimeout(host, false, classroom + '/private', timeout), false);
  assert.equal(workspaceShellOnTimeout('student.localhost:5197', false, '/dashboard/files', Error('Page rendering timed out.')), true);
  assert.equal(workspaceShellOnTimeout(host, true, '/dashboard/slides', timeout), false);
  assert.equal(workspaceShellOnTimeout(host, false, '/dashboard/slides', Error('Access denied')), false);
  assert.equal(workspaceShellOnTimeout(host, false, '/login', timeout), false);
  assert.equal(workspaceShellOnTimeout('example.org', false, '/dashboard/slides', timeout), false);
});

const viteTimeout = Error('transport invoke timed out after 60000ms (data: ' + JSON.stringify({
  type: 'custom', event: 'vite:invoke',
  data: { name: 'fetchModule', id: 'send:test', data: ['/src/entry-server.jsx', null, { cached: false, startOffset: 2 }] },
}) + ')');

async function coldPage(port, url, ssrLoadModule) {
  const middleware = [];
  const root = fileURLToPath(new URL('../', import.meta.url));
  worktreeRendering(undefined, undefined, firebase).configureServer({
    config: { root, server: { ...config, port }, build: { outDir: 'dist' } },
    middlewares: { use(fn) { middleware.push(fn); } },
    transformIndexHtml: async () => '<div id="root"></div>',
    ssrLoadModule,
  });
  const request = { method: 'GET', url, socket: req.socket,
    headers: { host: port === 5197 ? host : 'teacher.localhost:5198', accept: 'text/html' } };
  const headers = {};
  const res = { setHeader(name, value) { headers[name] = value; }, end(html) { this.html = html; } };
  let forwarded;
  await middleware.at(-1)(request, res, error => { forwarded = error; });
  return { status: res.statusCode, html: res.html, cache: headers['Cache-Control'], forwarded };
}

const emptyShell = { status: 200, html: '<div id="root"></div>', cache: 'private, no-store', forwarded: undefined };

test('core learning routes recover from cold renderer deadlines on either local portal only', async () => {
  const aborted = Error('The render was aborted by the server without a reason.');
  const render = error => async () => ({ async renderPage() { throw error; } });
  const denied = Object.assign(Error(aborted.message), { statusCode: 403 });
  for (const port of [5197, 5198]) {
    for (const route of ['learn', 'practice', 'progress', 'career']) {
      const path = '/dashboard/' + route;
      assert.deepEqual(await coldPage(port, path + '?source=private', render(aborted)), emptyShell);
      assert.deepEqual(await coldPage(port, path, async () => { throw viteTimeout; }), emptyShell);
      assert.equal((await coldPage(port, path, render(denied))).forwarded, denied);
      assert.equal((await coldPage(port, path + '/private', render(aborted))).forwarded, aborted);
      assert.equal(workspaceShellOnTimeout(host, true, path, aborted), false);
      assert.equal(workspaceShellOnTimeout('example.org', false, path, aborted), false);
    }
  }
});

test('reloading a private draft after a render deadline returns only the sign-in shell', async () => {
  for (const port of [5197, 5198]) {
    const page = await coldPage(port, '/dashboard/ask?conversation=private', async () => ({
      async renderPage() { throw Error('The render was aborted by the server without a reason.'); },
    }));
    assert.deepEqual(page, emptyShell);
  }
});

test('a cold Vite renderer module timeout on Home or Ask falls back without exposing module paths', async () => {
  for (const path of ['/dashboard/home', '/dashboard/ask?history=1']) {
    assert.deepEqual(await coldPage(5197, path, async () => { throw viteTimeout; }), emptyShell);
  }
});

test('renderer recovery never masks access errors, unrelated Vite failures or other routes', async () => {
  for (const error of [
    Error('Access denied'),
    Object.assign(Error(viteTimeout.message), { status: 403 }),
    Error(viteTimeout.message.replace('fetchModule', 'resolveId')),
    Error(viteTimeout.message.replace('vite:invoke', 'another:invoke')),
    Error(viteTimeout.message.replace('}]', '')),
  ]) {
    assert.equal((await coldPage(5197, '/dashboard/ask', async () => { throw error; })).forwarded, error);
  }
  for (const path of ['/login', '/dashboard/ask/private', '/dashboard/unknown']) {
    assert.equal((await coldPage(5198, path, async () => { throw viteTimeout; })).forwarded, viteTimeout);
  }
  assert.equal(workspaceShellOnTimeout(host, true, '/dashboard/ask', viteTimeout), false);
  assert.equal(workspaceShellOnTimeout('example.org', false, '/dashboard/ask', viteTimeout), false);
});

for (const [port, path] of [[5197, '/dashboard/build?artifact=private'], [5198, '/dashboard/build']]) {
  test('the paired Build deadline recovers only on the exact page on ' + port, async () => {
    const deadline = Error('The render was aborted by the server without a reason.');
    const renderer = async () => ({ async renderPage() { throw deadline; } });
    assert.equal((await coldPage(port, '/dashboard/build/private', renderer)).forwarded, deadline);
    assert.deepEqual(await coldPage(port, path, renderer), emptyShell);
  });
}

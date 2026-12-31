import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { runInNewContext } from 'node:vm';
import { worktreeRendering, workspaceShellOnTimeout, defaultWorktreeRevisionTag, developmentGoogleSignIn, productHeaders, productHost, publicWebSettings } from '../scripts/worktree-rendering.mjs';

const project = 'visionary-product-dev-174851';
const firebase = { VITE_FIREBASE_PROJECT_ID: project, VITE_FIREBASE_AUTH_DOMAIN: project + '.firebaseapp.com' };
const config = { port: 5197, host: '127.0.0.1', strictPort: true };
const host = 'student.localhost:5197';

test('the launcher waits for both development service checks without serializing them', async () => {
  const { verifiedDevelopment } = await import('../scripts/worktree-rendering.mjs');
  const started = [];
  const settings = { project: 'verified' };
  let finish;
  const gate = new Promise(resolve => { finish = resolve; });
  let ready = false;
  const pending = verifiedDevelopment(async () => {
    started.push('settings');
    return settings;
  }, async () => {
    started.push('readiness');
    await gate;
  }).then(result => { ready = true; return result; });
  assert.deepEqual(started, ['settings', 'readiness']);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ready, false);
  finish();
  assert.equal(await pending, settings);
  const fail = async () => { throw Error('Unavailable'); };
  await assert.rejects(verifiedDevelopment(fail, async () => {}), /Unavailable/);
  await assert.rejects(verifiedDevelopment(async () => settings, fail), /Unavailable/);
});

test('both verified role servers start together and a failed start waits for cleanup', async () => {
  const { startRoleServers } = await import('../scripts/worktree-rendering.mjs');
  const started = [], closed = [];
  let finish;
  const gate = new Promise(resolve => { finish = resolve; });
  const pending = startRoleServers(async port => {
    started.push(port);
    return {
      async listen() {
        if (port === 5197) throw Error('Unavailable port');
        await gate;
      },
      async close() { closed.push(port); },
    };
  });
  assert.deepEqual(started, [5197, 5198]);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(closed, []);
  finish();
  await assert.rejects(pending, /student\.localhost:5197/);
  assert.deepEqual(closed.sort(), [5197, 5198]);
  const servers = await startRoleServers(async port => ({ port, async listen() {} }));
  assert.deepEqual(servers.map(server => server.port), [5197, 5198]);
});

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
  const teaching=['/dashboard/prepare','/dashboard/learners','/dashboard/insights','/dashboard/library','/dashboard/growth'];
  for (const path of teaching) {
    assert.equal(workspaceShellOnTimeout('student.localhost:5197', false, path, timeout), false);
    assert.equal(workspaceShellOnTimeout(host, false, path, Object.assign(Error(timeout.message),{status:403})), false);
  }
  for (const path of ['/dashboard/classes', classroom, ...teaching]) {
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

async function coldPage(port, url, ssrLoadModule, { cookie = '__Host-visionary-session=fixture', method = 'GET', full = false, moduleGraph } = {}) {
  const middleware = [];
  const root = fileURLToPath(new URL('../', import.meta.url));
  worktreeRendering(undefined, undefined, firebase).configureServer({
    config: { root, server: { ...config, port }, build: { outDir: 'dist' } },
    environments: { ssr: { moduleGraph } },
    middlewares: { use(fn) { middleware.push(fn); } },
    transformIndexHtml: async (_, template) => full ? template : '<div id="root"></div>',
    ssrLoadModule,
  });
  const request = { method, url, socket: req.socket,
    headers: { host: port === 5197 ? host : 'teacher.localhost:5198', accept: 'text/html', cookie } };
  const headers = {};
  const res = { setHeader(name, value) { headers[name] = value; }, end(html) { this.html = html; } };
  let forwarded;
  await middleware.at(-1)(request, res, error => { forwarded = error; });
  return { status: res.statusCode, html: res.html, cache: headers['Cache-Control'], forwarded, ...(headers.Location && { location: headers.Location }) };
}

const emptyShell = { status: 200, html: '<div id="root"></div>', cache: 'private, no-store', forwarded: undefined };

test('Home starts the layout and screen requests together, without preloading unrelated screens', async () => {
  for (const port of [5197, 5198]) {
    const cold = async () => { throw Error('Page rendering timed out.'); };
    const home = await coldPage(port, '/dashboard/home?draft=secret', cold, { full: true });
    const links = [...home.html.matchAll(/rel="modulepreload" href="(\/src\/components\/dashboard\/[\w.]+)"/g)];
    assert.deepEqual(links.map(m => m[1].split('/').pop()), ['DashboardLayout.jsx', 'ConnectedWorkspaceLayout.jsx', 'AccountRoleHome.jsx']);
    assert.doesNotMatch(home.html, /draft=secret|fixture/);
    for (const path of ['/login', '/dashboard/learn', '/dashboard/files']) {
      const page = await coldPage(port, path, async () => ({
        renderPage: html => ({ html, status: 200 }),
      }), { full: true, cookie: path === '/login' ? '' : undefined });
      assert.equal(page.status, 200);
      assert.doesNotMatch(page.html, /AccountRoleHome\.jsx/);
    }
    const redirect = await coldPage(port, '/dashboard/home', cold, { full: true, cookie: '' });
    assert.equal(redirect.status, 302);
  }
});

test('the opening status survives the cloak timeout until a real route has mounted', async () => {
  const { html } = await coldPage(5197, '/dashboard/home', async () => { throw Error('Page rendering timed out.'); }, { full: true });
  const code = html.match(/<main class="dev-opening"[\s\S]*?<script>([\s\S]*?)<\/script>/)[1];
  let callback, observed, removed = false, disconnected = false, cloaked = true;
  const root = { firstElementChild: null };
  const document = {
    body: { classList: { contains: () => cloaked } },
    currentScript: { parentElement: { remove() { removed = true; } } },
    getElementById: id => id === 'root' ? root : null,
  };
  class MutationObserver {
    constructor(fn) { callback = fn; }
    observe(node, options) { observed = options; }
    disconnect() { disconnected = true; }
  }
  runInNewContext(code, { document, MutationObserver });
  cloaked = false;
  callback();
  assert.equal(removed, false);
  assert.ok(observed.subtree && observed.childList);
  assert.doesNotMatch(html, /body:not\(\.v-cloak\)>\.dev-opening\{display:none/);
  root.firstElementChild = {};
  callback();
  assert.ok(removed && disconnected);
});

test('guest pages share only the current transformed client entry, recover from failure and reload on edits', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const watcher = new EventEmitter();
  const handlers = [];
  let attempts = 0;
  const failure = Error('transform failed');
  worktreeRendering(undefined, undefined, firebase).configureServer({
    config: { root, server: config, build: { outDir: 'dist' } }, watcher,
    middlewares: { use(handler) { handlers.push(handler); } },
    async transformIndexHtml(path) {
      if (++attempts === 1) throw failure;
      return 'entry-' + attempts + '-' + path;
    },
    async ssrLoadModule() { return { renderPage: async () => ({ status: 200, html: 'signed-in result' }) }; },
  });
  async function request(path, cookie = '') {
    const res = { setHeader() {}, end(html) { this.html = html; } };
    await handlers.at(-1)({ method: 'GET', url: path, socket: req.socket,
      headers: { host, accept: 'text/html', cookie } }, res, error => { throw error; });
    return res.html;
  }
  await assert.rejects(request('/register'), failure);
  assert.deepEqual(await Promise.all([request('/register?private=1'), request('/help')]), ['entry-2-/', 'entry-2-/']);
  assert.equal(await request('/about'), 'entry-2-/');
  watcher.emit('all', 'change', root + 'index.html');
  assert.equal(await request('/help'), 'entry-3-/');
  assert.equal(await request('/register', '__Host-visionary-session=fixture'), 'signed-in result');
  assert.equal(await request('/register'), 'entry-3-/');
});

test('signed-out paired navigation needs no renderer for public pages or protected redirects', async () => {
  let imports = 0;
  const unused = async () => { imports++; throw Error('Renderer has not started'); };
  for (const port of [5197, 5198]) {
    const guest = { cookie: 'theme=light; __Host-visionary-device=fixture; __Host-visionary-csrf=fixture' };
    for (const path of ['/', '/login', '/register', '/forgot-password', '/forgot-user-id', '/teacher',
      '/student', '/parent', '/help', '/organization', '/about', '/research', '/community']) {
      assert.deepEqual(await coldPage(port, path, unused, guest), emptyShell, path);
    }
    const redirect = await coldPage(port, '/dashboard/home', unused, guest);
    assert.equal(redirect.status, 302);
    assert.equal(redirect.location, '/login');
    assert.equal(redirect.cache, 'private, no-store');
    assert.equal((await coldPage(port, '/career', unused, guest)).location, '/careers');
    assert.equal((await coldPage(port, '/signin', unused, guest)).location,
      '/login?setupRole=' + (port === 5197 ? 'student' : 'teacher'));
    const path = '/dashboard/learn?node=chapter-1';
    assert.equal((await coldPage(port, path, unused, guest)).location, '/login?returnTo=' + encodeURIComponent(path));
    assert.equal((await coldPage(port, '/register', unused, { ...guest, method: 'HEAD' })).html, undefined);
  }
  assert.equal(imports, 0);
});

test('only exact guest pages start directly and session-bearing requests keep server redirects', async () => {
  const renderer = async () => ({ renderPage: async () => ({ status: 302, location: '/onboarding' }) });
  assert.equal((await coldPage(5197, '/register', renderer)).location, '/onboarding');
  for (const path of ['/register/private', '/unknown', '/auth/action', '/reset-password']) {
    assert.equal((await coldPage(5198, path, renderer, { cookie: '' })).location, '/onboarding');
  }
});

test('startup prepares only static HTML and a workspace request never caches rendered content', async () => {
  const httpServer = new EventEmitter();
  const watcher = new EventEmitter();
  const handlers = [];
  const root = fileURLToPath(new URL('../', import.meta.url));
  let transforms = 0, renders = 0, prepared;
  const ready = new Promise(resolve => { prepared = resolve; });
  worktreeRendering(undefined, undefined, firebase).configureServer({
    config: { root, server: config, build: { outDir: 'dist' } }, httpServer, watcher,
    middlewares: { use(fn) { handlers.push(fn); } },
    transformIndexHtml: async path => {
      assert.equal(path, '/');
      prepared();
      return 'static-' + ++transforms;
    },
    ssrLoadModule: async () => ({ renderPage: template => ({ status: 200, html: template + '-render-' + ++renders }) }),
  });
  assert.equal(httpServer.listenerCount('listening'), 1);
  httpServer.emit('listening');
  await ready;
  assert.equal(renders, 0);
  async function visit() {
    const res = { setHeader() {}, end(html) { this.html = html; } };
    await handlers.at(-1)({ method: 'GET', url: '/dashboard/home?draft=private', socket: req.socket,
      headers: { host, accept: 'text/html', cookie: '__Host-visionary-session=fixture' } }, res, e => { throw e; });
    return res.html;
  }
  assert.equal(await visit(), 'static-1-render-1');
  assert.equal(await visit(), 'static-1-render-2');
  watcher.emit('all', 'change', root + 'index.html');
  assert.equal(await visit(), 'static-2-render-3');
});

test('a paired workspace never starts a second cold graph alongside the client, and a warm renderer still owns decisions', async () => {
  for (const port of [5197, 5198]) {
    let loads = 0;
    const redirect = async () => {
      loads++;
      return { renderPage: async () => ({ status: 302, location: '/onboarding' }) };
    };
    let node;
    const moduleGraph = { getModuleById(id) {
      assert.equal(id, fileURLToPath(new URL('../src/entry-server.jsx', import.meta.url)).replaceAll('\\', '/'));
      return node;
    } };
    for (node of [undefined, { ssrModule: null }, { ssrModule: null, ssrError: null }]) {
      const page = await coldPage(port, '/dashboard/ask?draft=private-detail', redirect, { moduleGraph, full: true });
      assert.match(page.html, /<h1>Question drafts<\/h1>/);
      assert.doesNotMatch(page.html, /private-detail|fixture|visionary-server-state/);
      assert.equal(page.cache, 'private, no-store');
      assert.equal(loads, 0);
    }
    assert.equal((await coldPage(port, '/login', redirect, { moduleGraph })).location, '/onboarding');
    assert.equal(loads, 1);
    node = { ssrModule: {} };
    assert.equal((await coldPage(port, '/dashboard/home', redirect, { moduleGraph })).location, '/onboarding');
    assert.equal(loads, 2);
    const denied = Object.assign(Error('Access denied'), { status: 403 });
    node = { ssrError: denied };
    const failed = await coldPage(port, '/dashboard/home', async () => { throw denied; }, { moduleGraph });
    assert.equal(failed.forwarded, denied);
  }
});

test('a stalled workspace import releases a visible private client shell before any account read', { timeout: 5000 }, async () => {
  let resume, reads = 0;
  const loading = new Promise(resolve => { resume = resolve; });
  const result = await coldPage(5197, '/dashboard/home?source=private-record', () => loading, { full: true });
  assert.equal(result.status, 200);
  assert.equal(result.cache, 'private, no-store');
  assert.match(result.html, /role="status"[^>]*>Opening Visionary/);
  assert.match(result.html, /<h1[^>]*>Home<\/h1>/);
  assert.match(result.html, /src="\/src\/main.jsx"/);
  assert.doesNotMatch(result.html, /private-record|visionary-server-state|fixture/);
  resume({ renderPage() { reads++; } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads, 0);
});

test('the paired entry names the route before JS loads with no request or session details', async () => {
  const { workspaceOpeningTitle } = await import('../src/lib/workspaceStrings.js');
  for (const port of [5197, 5198]) {
    for (const page of ['home', 'learn', 'ask', 'practice', 'build', 'progress', 'career']) {
      const path = '/dashboard/' + page;
      for (const locale of ['en', 'hi', 'bn']) {
        const renderer = async () => ({ renderPage(template) {
          if (locale === 'en') throw Error('Page rendering timed out.');
          return { status: 200, html: template.replace('<html lang="en">', '<html lang="' + locale + '">') };
        } });
        const { html, status } = await coldPage(port, path + '?draft=confidential', renderer, { full: true });
        assert.equal(status, 200);
        assert.ok(html.includes('<h1>' + workspaceOpeningTitle(locale, path) + '</h1>'), page + ':' + locale);
        assert.match(html, /<main class="dev-opening" aria-busy="true"[\s\S]+<\/main>[\s\S]+class="launch-brand"[^>]+aria-hidden="true"[\s\S]+<div id="root"><\/div>/);
        assert.doesNotMatch(html, /confidential|fixture|favicon.svg">Visionary|#e8f1ef/);
        assert.match(html, /prefers-reduced-motion:no-preference\)\{\s*@keyframes launch-spin/);
      }
    }
    for (const status of [302, 403, 503]) {
      const renderer = async () => ({ renderPage: html => ({ html, status }) });
      const page = await coldPage(port, '/dashboard/learn', renderer, { full: true });
      assert.doesNotMatch(page.html, /dev-opening/);
    }
  }
});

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

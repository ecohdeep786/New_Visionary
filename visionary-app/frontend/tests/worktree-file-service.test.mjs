import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileIdentityInput, mountComputerFiles, previewFilePolicy, verifyFileUser } from '../scripts/worktree-file-service.mjs';
import { productHeaders } from '../scripts/worktree-rendering.mjs';
import { fileRuntimeEntries } from '../../backend/scripts/computer-file-layout.mjs';
const host = 'student.localhost:5197';
const csrf = 'd'.repeat(64);
const cookie = '__Host-visionary-device=device; __Host-visionary-session=session; __Host-visionary-csrf=' + csrf;
const url = '/api/workspaces/personal/files';
const req = () => ({ url, method: 'POST', headers: { host, origin: 'http://' + host, cookie, 'x-csrf-token': csrf,
  'x-visionary-account': 'learner' }, socket: { remoteAddress: '127.0.0.1' } });
const me = { id: 'learner', identity: 'student', onboarding_complete: true, email: 'a@example.test', age_band: 'adult' };
const ws = { id: 'personal', role: 'OWNER', isPersonal: true };
const check = (profile, member) => verifyFileUser(async path => path.startsWith('/api/auth/') ? profile : { items: [member] }, 'learner', 'personal');

test('a stale installation never forwards a cold write or consults an account, even without a pin', async t => {
  const { fileInstallation } = await import('../scripts/worktree-file-service.mjs');
  const { mkdtemp, writeFile, mkdir, rm, realpath, unlink, rename } = await import('node:fs/promises');
  const { join, dirname } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const root = await realpath(await mkdtemp(join(tmpdir(), 'file-binding-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const product = join(root, 'visionary-app'), frontend = join(product, 'frontend');
  const folder = join(root, 'private'), runtime = join(folder, 'runtime.json');
  const scripts = join(product, 'backend', 'scripts'), pin = join(frontend, '.visionary-file-computer.local');
  await mkdir(folder);
  await mkdir(frontend, { recursive: true });
  await mkdir(scripts, { recursive: true });
  const config = { version: 1, product, frontendRoot: frontend, databaseUrl: 'synthetic' };
  const save = (fields = {}) => writeFile(runtime, JSON.stringify({ ...config, ...fields }));
  let lookups = 0;
  const resolveInstallation = path => fileInstallation(path, folder);
  const route = () => mountComputerFiles(frontend, host, 'https://example.invalid', () => {}, resolveInstallation,
    async () => { lookups++; return check(me, ws); });
  const invoke = async middleware => {
    const request = req();
    const res = { writeHead(code) { this.status = code; }, end() {} };
    return (await middleware(request, res, productHeaders(request, host), new URL(url, 'https://example.invalid'))) ? res.status : null;
  };
  assert.equal(await invoke(route()), null, 'an unconfigured computer retains its hosted route');
  await save({ frontendRoot: join(root, 'old') });
  assert.equal(await invoke(route()), 503);
  await save();
  await writeFile(join(scripts, 'computer-file-database.mjs'), 'export const openExistingComputerFiles = async () => ({ handle(req, res) { res.writeHead(200); res.end(); } });');
  assert.equal(await invoke(route()), 503, 'matching runtime alone cannot select a missing pin');
  await writeFile(pin, '{"storage":"other"}');
  assert.equal(await invoke(route()), 503);
  await writeFile(pin, '{"storage":"computer"}');
  assert.equal(await invoke(route()), 503, 'missing compiled service');
  assert.equal(lookups, 0);
  const objects = join(folder, 'objects'), marker = join(objects, '.visionary-file-instance');
  await mkdir(objects);
  await writeFile(marker, 'a'.repeat(64));
  const build = join(product, 'backend', 'upstream', 'backend', 'dist', 'src');
  const storage = join(build, 'workspace-files', 'workspace-files.storage.js');
  for (const file of fileRuntimeEntries) {
    const path = join(product, 'backend', file);
    if (path === storage || path === join(scripts, 'computer-file-database.mjs')) continue;
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, '');
  }
  assert.equal(await invoke(route()), 503, 'missing compiled storage adapter');
  assert.equal(lookups, 0);
  await writeFile(storage, '');
  const active = route();
  assert.equal(await invoke(active), 200);
  await writeFile(marker, 'b'.repeat(64));
  assert.equal(await invoke(active), 503, 'a changed instance must not reuse the first service');
  const replaced = route();
  assert.equal(await invoke(replaced), 200);
  await rename(objects, join(folder, 'moved'));
  assert.equal(await invoke(replaced), 503, 'a moved store cannot be recreated by a cached service');
  await mkdir(objects);
  await writeFile(marker, 'b'.repeat(64));
  assert.equal(await invoke(replaced), 503, 'a copied marker cannot authorize another directory');
  const last = route();
  assert.equal(await invoke(last), 200);
  await save({ databaseUrl: 'changed' });
  assert.equal(await invoke(last), 503, 'an open service cannot shadow a changed runtime');
  await unlink(runtime);
  assert.equal(await invoke(active), 503);
  await unlink(pin);
  assert.equal(await invoke(route()), 503, 'store still exists after both configuration files disappeared');
  assert.equal(lookups, 3);
});

test('simultaneous retries share a failed open and a later retry can recover without switching providers', async () => {
  let opens = 0;
  const configure = async () => Object.assign(async () => {
    opens++;
    if (opens === 1) throw Error('File database is not running.');
    return { handle: async (_request, response) => response.writeHead(200) };
  }, { bindingId: 'same' });
  const service = mountComputerFiles('frontend', host, 'https://example.invalid', () => {}, configure, () => check(me, ws));
  const invoke = async () => {
    const request = req();
    const res = { writeHead(code) { this.status = code; }, end() {} };
    assert.equal(await service(request, res, productHeaders(request, host), new URL(url, 'https://example.invalid')), true);
    return res.status;
  };
  assert.deepEqual(await Promise.all([invoke(), invoke()]), [503, 503]);
  assert.equal(opens, 1);
  assert.equal(await invoke(), 200);
  assert.equal(opens, 2);
});

test('an in-flight lookup cannot reuse the service after the binding changes', async () => {
  let version = 'first', writes = 0;
  const configure = async () => Object.assign(async () => ({
    handle: async () => { writes++; },
  }), { bindingId: version });
  const service = mountComputerFiles('frontend', host, 'https://example.invalid', () => {}, configure, async () => {
    version = 'second';
    return check(me, ws);
  });
  const request = req();
  const res = { writeHead(code) { this.status = code; }, end() {} };
  await service(request, res, productHeaders(request, host), new URL(url, 'https://example.invalid'));
  assert.equal(writes, 0);
  assert.equal(res.status, 503);
});
test('an opener cannot deliver a pending write after its configuration is replaced', async () => {
  let version = 'first', writes = 0;
  const configure = async () => Object.assign(async () => {
    version = 'replacement';
    return { handle: async () => { writes++; } };
  }, { bindingId: version });
  const service = mountComputerFiles('frontend', host, 'https://example.invalid', () => {}, configure, () => check(me, ws));
  const request = req();
  const res = { writeHead(code) { this.status = code; }, end() {} };
  await service(request, res, productHeaders(request, host), new URL(url, 'https://example.invalid'));
  assert.equal(writes, 0);
  assert.equal(res.status, 503);
});

test('private File writes require both host cookies, the active account, a matching origin and CSRF token', () => {
  assert.equal(fileIdentityInput(req(), host, cookie), 'learner');
  for (const c of ['', cookie.split(';')[0], cookie.replace('session=', 'missed='), cookie.replace(csrf,'a'.repeat(64)),
    cookie + '; __Host-visionary-csrf=' + csrf]) assert.throws(() => fileIdentityInput(req(), host, c));
  for (const change of [{ host: 'localhost:5197' }, { origin: 'http://teacher.localhost:5198' },
    { 'x-visionary-account': null }, { 'x-csrf-token': '' }]) {
    const request = req(); Object.assign(request.headers, change);
    assert.throws(() => fileIdentityInput(request, host, cookie));
  }
  const bad = req(); bad.socket.remoteAddress = '192.0.2.12';
  assert.throws(() => fileIdentityInput(bad, host, cookie));
});
test('only active personal owners can use local File and uncertain age is treated conservatively', async () => {
  assert.equal((await check(me, ws)).ageBand, 'adult');
  for (const age_band of ['minor', undefined]) assert.equal((await check({ ...me, age_band }, ws)).ageBand, 'minor');
  assert.equal((await check({ ...me, admission: { classification: 'minor' } }, ws)).ageBand, 'minor');
  assert.equal((await check({ ...me, email: '' }, ws)).emailVerified, false);
  for (const member of [{ ...ws, role: 'MEMBER' }, { ...ws, id: 'other' }, { ...ws, isPersonal: false }])
    await assert.rejects(check(me, member), { status: 404 });
  await assert.rejects(check({ ...me, id: 'foreign' }, ws), { status: 409 });
  await assert.rejects(check({ ...me, onboarding_complete: false }, ws), { status: 404 });
});
test('File only handles an explicitly bound checkout and never forwards a failed local operation to cloud', async () => {
  let used = 0, closed = 0, verified = 0, close;
  const start = async () => ({ async handle(request, res, actor) { used++; assert.equal(actor.uid, me.id); res.end(); }, async close() { closed++; } });
  const route = (configure, auth) => mountComputerFiles('serverRoot', host, 'https://example.invalid', cb => { close = cb; }, configure, auth);
  const invoke = (middleware, path = url) => {
    const request = { ...req(), url: path };
    const res = { writeHead(n) { this.status = n; }, end() { this.ended = true; } };
    return middleware(request, res, productHeaders(request, host), new URL(path, 'https://example.invalid')).then(handled => ({ handled, res }));
  };
  const m = route(async () => start, async () => { verified++; return check(me, ws); });
  for (const path of ['/api/workspaces/personal/apps/notes', '/api/auth/me', '/api/workspaces/personal/files-old'])
    assert.equal((await invoke(m, path)).handled, false);
  assert.equal((await invoke(m, url + '/folders')).handled, true);
  assert.equal((await invoke(m, url + '?view=storage')).handled, true);
  assert.equal(verified, 2);
  close(); await Promise.resolve(); assert.equal(closed, 1);
  assert.equal((await invoke(route(async () => null))).handled, false);
  for (const middleware of [route(async () => { throw Error(); }), route(async () => start, () => check(me, { ...ws, role: 'MEMBER' }))]) {
    const { handled, res } = await invoke(middleware);
    assert.equal(handled, true); assert.ok(res.ended); assert.ok([503, 404].includes(res.status));
  }
  assert.equal(used, 2);
});

test('a lost binding never reroutes file bytes and an unknown age never exposes a directory address', async () => {
  const person = await check({ ...me, age_band: 'minor' }, ws);
  assert.equal(person.email, null);
  assert.equal(person.emailVerified, false);
  let configured = true;
  const middleware = mountComputerFiles('serverRoot', host, 'https://example.invalid', () => {},
    async () => configured ? async () => ({ handle: async (_request, res) => res.end() }) : null, async () => check(me, ws));
  const request = req();
  const response = { writeHead(status) { this.status = status; }, end() {} };
  const run = () => middleware(request, response, productHeaders(request, host), new URL(url, 'https://example.invalid'));
  assert.equal(await run(), true);
  configured = false;
  assert.equal(await run(), true);
  assert.equal(response.status, 503);
});

test('all valid File workspace IDs stay local and malformed segments never fall through', async () => {
  const visited = [];
  const handler = mountComputerFiles('serverRoot', host, 'https://example.invalid', () => {},
    async () => async () => ({ handle: async (_req, res, actor) => { visited.push(actor.workspaceId); res.end(); } }),
    async (_uid, workspaceId) => ({ workspaceId }));
  for (const id of ['team%3Aone~2', 'x'.repeat(160), '%', '', 'a%2Fb', 'a%20b', 'y'.repeat(161)]) {
    const request = { ...req(), url: '/api/workspaces/' + id + '/files/uploads' };
    const res = { writeHead(status) { this.status = status; }, end() {} };
    assert.equal(await handler(request, res, productHeaders(request, host), new URL(request.url, 'https://example.invalid')), true);
    if (!['team%3Aone~2', 'x'.repeat(160)].includes(id)) assert.equal(res.status, 404);
  }
  assert.deepEqual(visited, ['team:one~2', 'x'.repeat(160)]);
});

test('a compiled preview refuses hosted writes when any local installation evidence remains', async t => {
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const root = await mkdtemp(join(tmpdir(), 'file-preview-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const name of ['runtime.json', 'objects', 'postgres', 'admin.json']) {
    const directory = join(root, 'private-' + name);
    await mkdir(directory);
    const policy = frontend => previewFilePolicy(frontend, directory);
    assert.equal(await policy(root), null);
    if (name.includes('.')) await writeFile(join(directory, name), '{}');
    else await mkdir(join(directory, name));
    const route = mountComputerFiles(root, host, 'https://example.invalid', () => {}, policy);
    const request = req();
    const res = { writeHead(code) { this.status = code; }, end() {} };
    assert.equal(await route(request, res, productHeaders(request, host), new URL(url, 'https://example.invalid')), true, name);
    assert.equal(res.status, 503);
  }
});

test('a pinned checkout cannot silently switch storage on cold start', async () => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const directory = await mkdtemp(join(tmpdir(), 'file-test-checkout-'));
  try {
    assert.equal(await previewFilePolicy(directory, join(directory, 'absent')), null);
    await writeFile(join(directory, '.visionary-file-computer.local'), '{}');
    await assert.rejects(previewFilePolicy(directory), { status: 503 });
    const middleware = mountComputerFiles(directory, host, 'https://example.invalid', () => {});
    const request = req();
    const response = { writeHead(status) { this.status = status; }, end() {} };
    assert.equal(await middleware(request, response, productHeaders(request, host), new URL(url, 'https://example.invalid')), true);
    assert.equal(response.status, 503);
    const preview = mountComputerFiles(directory, host, 'https://example.invalid', () => {}, previewFilePolicy);
    response.status = null;
    assert.equal(await preview(request, response, productHeaders(request, host), new URL(url, 'https://example.invalid')), true);
    assert.equal(response.status, 503);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('selected apps and File reuse a verified service without crossing storage providers', async () => {
  const opened = [], calls = [], closed = [];
  let close;
  const service = mountComputerFiles('serverRoot', host, 'https://example.invalid', fn => { close = fn; },
    async () => async unified => {
      opened.push(unified);
      return {
        handle: async (_req, res, p) => { calls.push(['file', unified, p.uid]); res.end(); },
        handleApps: async (_req, res, p) => { calls.push(['app', unified, p.uid]); res.end(); },
        close: async () => { closed.push(unified); },
      };
    }, async () => check(me, ws));
  const invoke = async (route, path, mode, token = csrf) => {
    const request = { ...req(), url: '/api/workspaces/personal/' + path };
    request.headers['x-csrf-token'] = token;
    if (mode) request.headers['x-visionary-workspace-storage'] = mode;
    const headers = productHeaders(request, host);
    assert.equal(headers['x-visionary-workspace-storage'], undefined);
    const res = { status: 200, writeHead(n) { this.status = n; }, end() {} };
    return (await route(request, res, headers, new URL(request.url, 'https://example.invalid'))) ? res.status : null;
  };
  assert.equal(await invoke(service, 'apps/documents/items'), null);
  assert.equal(await invoke(service, 'files'), 200);
  assert.equal(await invoke(service, 'apps/documents/items', 'computer'), 200);
  assert.equal(await invoke(service, 'files', 'computer'), 200);
  assert.equal(await invoke(service, 'apps/notes/items', 'computer', 'wrong'), 403);
  assert.equal(await invoke(service, 'apps/notes/items', 'bogus'), 403);
  assert.equal(await invoke(service, 'apps-other', 'computer'), 403);
  const missing = mountComputerFiles('serverRoot', host, 'https://example.invalid', () => {}, async () => null);
  assert.equal(await invoke(missing, 'apps/documents/items', 'computer'), 503);
  assert.equal(await invoke(missing, 'files', 'computer'), 503);
  assert.deepEqual(opened, [false, true]);
  assert.deepEqual(calls, [['file', false, 'learner'], ['app', true, 'learner'], ['file', true, 'learner']]);
  close();
  await Promise.resolve();
  assert.deepEqual(closed, [false, true]);
});

test('live materials verify each current assignment and never proxy local identifiers, bodies or storage fallback', async t => {
  const assignment = 'b241b583-31fd-4f39-b441-bc92ea3daa59';
  const reference = '1812ddef-9862-4866-8602-59126e932abc';
  const path = '/api/workspaces/personal/apps/classroom-documents/' + assignment + '/' + reference;
  const visited = [];
  t.mock.method(globalThis, 'fetch', async (target, options) => {
    visited.push([target.href, options.method, options.body, options.redirect, options.cache, options.headers['x-visionary-account']]);
    return new Response('{}', { status: visited.length === 1 ? 200 : 404 });
  });
  const middleware = mountComputerFiles('testRoot', host, 'https://example.invalid', () => {}, async () => async () => ({
    async handleApps(_request, res, actor) {
      assert.throws(() => actor.readAssignment('../files'), { status: 404 });
      await actor.readAssignment(assignment);
      res.end();
    },
  }), async () => check(me, ws));
  const read = async provider => {
    const request = { ...req(), url: path, method: 'GET' };
    if (provider) request.headers['x-visionary-workspace-storage'] = provider;
    const response = { status: 200, writeHead(status) { this.status = status; }, end() {} };
    assert.equal(await middleware(request, response, productHeaders(request, host), new URL(path, 'https://example.invalid')), true);
    return response.status;
  };
  assert.equal(await read(), 403);
  assert.equal(await read('online'), 403);
  assert.equal(await read('computer'), 200);
  assert.equal(await read('computer'), 404);
  const expected = ['https://example.invalid/api/workspaces/personal/assignments/' + assignment,
    undefined, undefined, 'error', 'no-store', me.id];
  assert.deepEqual(visited, [expected, expected]);
});

test('computer collaboration binds the verified session and device and rechecks the personal owner', async () => {
  const { EventEmitter } = await import('node:events');
  const server = new EventEmitter();
  let httpBinding, lookups = 0, upgrades = 0;
  const mount = mountComputerFiles('serverRoot', host, 'https://example.invalid', () => {}, async () => async () => ({
    handleApps(_request, res, principal) { httpBinding = principal.sessionBinding; res.end(); },
    async handleCollaboration(_request, socket, _head, binding, verify) {
      upgrades++;
      const fresh = await verify(me.id, ws.id);
      socket.emit('binding', { binding, fresh });
    },
  }), async () => { lookups++; return check(me, ws); });
  mount.attachCollaboration(server, productHeaders, async () => 'synthetic');
  const upgrade = (changes = {}) => new Promise(resolve => {
    const socket = Object.assign(new EventEmitter(), { destroy() { resolve(null); } });
    socket.on('binding', resolve);
    const request = req();
    request.method = 'GET';
    request.url = '/api/workspaces/personal/apps/items/item/collab-computer';
    delete request.headers['x-visionary-account'];
    Object.assign(request.headers, changes);
    server.emit('upgrade', request, socket, Buffer.alloc(0));
  });
  assert.equal(await upgrade(), null);
  assert.equal(lookups, 0);
  const request = req();
  request.headers['x-visionary-workspace-storage'] = 'computer';
  request.url = '/api/workspaces/personal/apps/items/item/collab-ticket';
  await mount(request, { end() {} }, productHeaders(request, host), new URL(request.url, 'https://example.invalid'));
  assert.match(httpBinding, /^[a-f0-9]{64}$/);
  const accepted = await upgrade();
  assert.equal(accepted.binding, httpBinding);
  assert.equal(accepted.fresh.uid, me.id);
  assert.equal(lookups, 2);
  assert.notEqual((await upgrade({ cookie: cookie.replace('device=device', 'device=second') })).binding, httpBinding);
  assert.notEqual((await upgrade({ cookie: cookie.replace('session=session', 'session=second') })).binding, httpBinding);
  assert.equal(await upgrade({ cookie: '' }), null);
  assert.equal(await upgrade({ origin: 'http://teacher.localhost:5198' }), null);
  assert.equal(await upgrade({ origin: undefined }), null);
  assert.equal(upgrades, 3);
});

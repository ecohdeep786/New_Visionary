import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileIdentityInput, mountComputerFiles, previewFilePolicy, verifyFileUser } from '../scripts/worktree-file-service.mjs';
import { productHeaders } from '../scripts/worktree-rendering.mjs';
const host = 'student.localhost:5197';
const csrf = 'd'.repeat(64);
const cookie = '__Host-visionary-device=device; __Host-visionary-session=session; __Host-visionary-csrf=' + csrf;
const url = '/api/workspaces/personal/files';
const req = () => ({ url, method: 'POST', headers: { host, origin: 'http://' + host, cookie, 'x-csrf-token': csrf,
  'x-visionary-account': 'learner' }, socket: { remoteAddress: '127.0.0.1' } });
const me = { id: 'learner', identity: 'student', onboarding_complete: true, email: 'a@example.test', age_band: 'adult' };
const ws = { id: 'personal', role: 'OWNER', isPersonal: true };
const check = (profile, member) => verifyFileUser(async path => path.startsWith('/api/auth/') ? profile : { items: [member] }, 'learner', 'personal');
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

test('a pinned checkout cannot silently switch storage on cold start', async () => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const directory = await mkdtemp(join(tmpdir(), 'file-test-checkout-'));
  try {
    assert.equal(await previewFilePolicy(directory), null);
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

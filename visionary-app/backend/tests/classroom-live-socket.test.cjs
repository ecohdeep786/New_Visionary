const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } = require('node:fs');
const { createRequire } = require('node:module');
const { tmpdir } = require('node:os');
const { resolve } = require('node:path');
const req = createRequire(resolve(__dirname, '../upstream/backend/package.json'));
req('reflect-metadata');
const { WebSocket } = req('ws');
const { ClassroomLiveSocket, classroomLivePath } = req('./dist/src/classroom/classroom-live.socket.js');
const { classroomLiveProtocol } = req('./dist/src/classroom/classroom-live.hub.js');
const { configureProductionHttp } = req('./dist/src/platform/production-http.js');
const origin = 'https://classroom.example.test';
const id = '3955c53c-1e47-4260-a2eb-a4b15d64f575';

// Exercise the actual HTTP upgrade, cookie parser, classroom guards and relay.
// Only account records and the database rows read by scopedClassroom are fixtures.
async function fixture(t) {
  const state = { enabled: true, enrolled: true, archive: false, validDevice: true, openings: [] };
  const owner = { uid: 'teacher', id: 'space:teacher' };
  const learner = { uid: 'student', id: 'space:student' };
  const accounts = {
    async authenticate(uid, device, touch, access) {
      assert.equal(touch, false);
      assert.equal(access, 'workspace');
      if (!state.validDevice || device !== 'device-' + uid) throw Error('Expired device');
      return { uid, sessionId: device };
    },
    async rateLimit(op, uid) { state.openings.push([op, uid]); },
    async me(uid) {
      return { onboarding_complete: true, age_band: uid === 'pending' ? 'minor' : 'adult',
        identity: ['teacher', 'other'].includes(uid) ? 'teacher' : 'student' };
    },
  };
  const config = { get: key => ({
    AUTH_PUBLIC_ORIGIN: origin, NODE_ENV: 'production', DATA_CLASSROOM_ENABLED: String(state.enabled),
  })[key] };
  const classes = { transaction: perform => perform({
    async $queryRaw(parts, ...values) {
      const sql = parts.join('?').trim().replace(/\s+/g, ' ');
      if (sql.includes('FROM classrooms WHERE id=')) return values[1] === id ?
        [{ id, workspace_id: owner.id, teacher_uid: owner.uid, archived: state.archive }] : [];
      if (sql.includes(' AS allowed')) return [{ allowed: true }];
      if (sql.startsWith('SELECT p.uid FROM persons')) return [owner, learner];
      if (sql.startsWith('SELECT uid FROM workspaces')) return [owner];
      if (sql.startsWith('SELECT w.id,w.uid FROM workspaces')) return [owner, learner];
      if (sql.includes('FROM workspace_memberships')) return [];
      if (sql.includes('FROM classroom_enrollments')) {
        assert.match(sql, /status='active' AND revoked_at IS NULL/);
        return state.enrolled && values[1] === learner.uid && values[2] === learner.id ? [{ id: 'active' }] : [];
      }
      throw Error('Unexpected classroom query');
    },
  }) };
  const adapter = new ClassroomLiveSocket(accounts, config, classes);
  const server = createServer();
  adapter.attach(server);
  server.on('upgrade', (request, socket) => { if (!classroomLivePath.test(request.url)) socket.destroy(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const clients = new Set();
  t.after(async () => {
    for (const client of clients) client.terminate();
    adapter.onModuleDestroy();
    await new Promise(done => server.close(done));
  });
  state.connect = (uid, options = {}) => {
    const space = encodeURIComponent('space:' + uid);
    const url = 'ws://127.0.0.1:' + server.address().port + '/api/workspaces/' +
      (options.space ?? space) + '/classes/' + (options.id ?? id) + '/live-3d';
    const client = new WebSocket(url, options.protocol ?? classroomLiveProtocol, {
      origin: options.origin ?? origin, handshakeTimeout: 2000,
      headers: { Cookie: options.cookie ?? '__Host-visionary-session=' + uid + '; __Host-visionary-device=device-' + uid },
    });
    clients.add(client);
    client.once('open', () => client.send(JSON.stringify({ type: 'hello', accountId: options.claim ?? uid })));
    return client;
  };
  return state;
}

test('classroom upgrade refuses an untrusted origin, invalid target, absent cookies or inactive Classroom before opening', { timeout: 5000 }, async t => {
  const f = await fixture(t);
  for (const options of [{ origin: 'https://elsewhere.example.test' }, { protocol: 'other' }, { cookie: '' },
    { space: 'a%2Fb' }, { space: '%ZZ' }, { id: 'invalid' }]) {
    await assert.rejects(once(f.connect('teacher', options), 'open'));
  }
  f.enabled = false;
  await assert.rejects(once(f.connect('teacher'), 'open'));
  assert.deepEqual(f.openings, []);
});

test('session, account, classroom ownership, admission, enrollment and archive checks precede live content', { timeout: 5000 }, async t => {
  const f = await fixture(t);
  async function denied(uid, options) {
    const client = f.connect(uid, options);
    const messages = [];
    client.on('message', bytes => messages.push(String(bytes)));
    const [code] = await once(client, 'close');
    assert.equal(code, 1008);
    assert.deepEqual(messages, []);
  }
  await denied('student', { claim: 'teacher' });
  await denied('other', { space: 'space%3Ateacher' });
  await denied('teacher', { space: 'space%3Astudent' });
  await denied('pending');
  f.enrolled = false;
  await denied('student');
  f.archive = true;
  await denied('teacher');
  f.archive = false;
  f.validDevice = false;
  await denied('teacher');
});

test('an enrolled student receives the teacher scene and loses access on the next authorization check', { timeout: 6000 }, async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const message = async ws => JSON.parse(String((await once(ws, 'message'))[0]));
  const teacher = f.connect('teacher');
  assert.equal((await message(teacher)).scene, null);
  const student = f.connect('student');
  assert.equal((await message(student)).scene, null);
  const scene = { model: 'flower', frame: 2, yaw: .4, pitch: .2, zoom: 1.2 };
  const updates = Promise.all([message(teacher), message(student)]);
  teacher.send(JSON.stringify({ type: 'start', scene }));
  const [sent, received] = await updates;
  assert.equal(sent.controlling, true);
  assert.deepEqual(received, { ...sent, controlling: false });
  assert.deepEqual(received.scene, scene);
  f.enrolled = false;
  const removed = once(student, 'close');
  t.mock.timers.tick(12001);
  assert.equal((await removed)[0], 1008);
  assert.equal(teacher.readyState, WebSocket.OPEN);
  assert.deepEqual(f.openings, [['classroom-live-open', 'teacher'], ['classroom-live-open', 'student']]);
});

test('classroom websocket CSP permits only this workspace endpoint without enabling voice on public pages', async t => {
  const root = mkdtempSync(resolve(tmpdir(), 'classroom-http-'));
  const index = resolve(root, 'index.html');
  writeFileSync(index, '<!doctype html><title>Classroom</title>');
  t.after(() => { unlinkSync(index); rmdirSync(root); });
  const app = req('express')();
  configureProductionHttp({
    getHttpAdapter: () => ({ getInstance: () => app }), use: app.use.bind(app), setGlobalPrefix() {},
  }, {
    publicRoot: root, origin, trustedProxyHops: 1, firebaseAuthDomain: 'auth.example.test',
    releaseCommit: '1'.repeat(40), classroomLive: true, readiness: async () => true,
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(done => server.close(done)));
  const headers = async path => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + path);
    await response.text();
    return response.headers;
  };
  const classroom = await headers('/dashboard/classes');
  const policy = classroom.get('content-security-policy').split('; ').find(row => row.startsWith('connect-src '));
  assert.deepEqual(policy.split(' ').filter(source => source.startsWith('wss:')), ['wss://classroom.example.test/api/workspaces/']);
  const login = await headers('/login');
  assert.doesNotMatch(login.get('content-security-policy'), /wss:/);
  assert.match(login.get('permissions-policy'), /microphone=\(\)/);
});

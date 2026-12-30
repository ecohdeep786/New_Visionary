const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { on, once } = require('node:events');
const { createServer } = require('node:http');
const { createRequire } = require('node:module');
const { test } = require('node:test');

const req = createRequire(require.resolve('../upstream/backend/package.json'));
const { WebSocket } = req('ws');
const { ClassroomLiveHub, classroomLiveProtocol } = req('./dist/src/classroom/classroom-live.hub.js');
const scene = { model: 'frog', frame: 0, yaw: -.5, pitch: .2, zoom: 1 };
const idle = { type: 'room', sessionId: null, revision: 0, scene: null, controlling: false };

// Two real WebSocket listeners represent the separate student and teacher
// portals. The replaceable authority is the only synthetic transport boundary.
async function fixture(t) {
  const hub = new ClassroomLiveHub();
  const room = randomUUID(), otherRoom = randomUUID();
  const roles = { host: 'teacher', alternate: 'teacher', student: 'learner', visitor: 'learner' };
  const clients = new Set(), servers = [], connections = [];
  t.after(async () => {
    hub.stop();
    // An HTTP server can finish before upgraded sockets close. Drain both ends
    // before the following test installs a new clock for authorization timers.
    await Promise.all([...clients].map(async client => {
      if (client.readyState === WebSocket.CLOSED) return;
      const closed = once(client, 'close');
      client.terminate();
      await closed;
    }));
    await Promise.all(connections);
    await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
  });
  for (let i = 0; i < 2; ++i) {
    const server = createServer();
    servers.push(server);
    server.on('upgrade', (req, socket, head) => {
      connections.push(new Promise(resolve => socket.once('close', resolve)));
      const classId = req.url.slice(1);
      hub.accept(req, socket, head, classId, async accountId => {
        if (accountId !== req.headers['x-test-actor'] || !Object.hasOwn(roles, accountId)
          || (accountId === 'visitor' ? otherRoom : room) !== classId) throw Error('No access');
        const role = roles[accountId];
        if (typeof role === 'function') return role();
        return role;
      });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
  }
  async function open(actor, classId = room, protocol = classroomLiveProtocol) {
    const server = servers[actor === 'host' ? 0 : 1];
    const ws = new WebSocket('ws://127.0.0.1:' + server.address().port + '/' + classId, protocol, {
      headers: { 'x-test-actor': actor },
    });
    clients.add(ws);
    await once(ws, 'open');
    const queue = on(ws, 'message', { close: ['close'] });
    return {
      ws,
      send: payload => ws.send(JSON.stringify(payload)),
      hello: (accountId = actor) => ws.send(JSON.stringify({ type: 'hello', accountId })),
      next: async () => {
        const { done, value } = await queue.next();
        assert.equal(done, false, 'Expected a room snapshot before close');
        return JSON.parse(String(value[0]));
      },
      closed: new Promise(resolve => ws.once('close', resolve)),
    };
  }
  async function join(...args) {
    const client = await open(...args);
    client.hello();
    client.initial = await client.next();
    return client;
  }
  return { join, open, room, otherRoom, hub, roles };
}

test('two portals share the exact scene, late arrivals catch up, and other classes stay isolated', { timeout: 5000 }, async t => {
  const { join, otherRoom } = await fixture(t);
  const teacher = await join('host'), student = await join('student');
  assert.deepEqual(teacher.initial, idle);
  assert.deepEqual(student.initial, idle);
  teacher.send({ type: 'start', scene });
  const first = await teacher.next();
  assert.match(first.sessionId, /^[a-f0-9-]{36}$/);
  const sessionId = first.sessionId;
  assert.deepEqual(first, { type: 'room', sessionId, revision: 1, scene, controlling: true });
  assert.deepEqual(await student.next(), { ...first, controlling: false });
  const changed = { ...scene, frame: 5, zoom: 2.2, pitch: -1.42, yaw: Math.PI };
  teacher.send({ type: 'move', sessionId, scene: changed });
  const next = { ...first, controlling: false, revision: 2, scene: changed };
  assert.deepEqual(await student.next(), next);
  assert.deepEqual(await teacher.next(), { ...next, controlling: true });
  const late = await join('student');
  assert.deepEqual(late.initial, next);
  assert.deepEqual((await join('visitor', otherRoom)).initial, idle);
  teacher.send({ type: 'end', sessionId });
  for (const user of [teacher, student, late]) assert.deepEqual(await user.next(), { ...idle, revision: 3 });
  teacher.send({ type: 'start', scene: { ...scene, model: 'current' } });
  const second = await teacher.next();
  assert.notEqual(second.sessionId, sessionId);
  teacher.send({ type: 'end', sessionId });
  assert.deepEqual(await teacher.next(), second, 'A delayed end cannot erase a new session');
});

test('only one teacher connection controls a session and the original teacher can resume after a drop', { timeout: 5000 }, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { join } = await fixture(t);
  const host = await join('host');
  host.send({ type: 'start', scene });
  const { sessionId } = await host.next();
  const second = await join('host'), other = await join('alternate'), viewer = await join('student');
  second.send({ type: 'start', scene });
  second.send({ type: 'resume', sessionId });
  second.send({ type: 'move', sessionId, scene: { ...scene, pitch: 1 } });
  for (let i = 0; i < 3; ++i) assert.deepEqual(await second.next(), viewer.initial);
  host.ws.terminate();
  const paused = { ...viewer.initial, revision: 2 };
  for (const peer of [viewer, other, second]) assert.deepEqual(await peer.next(), paused);
  other.send({ type: 'resume', sessionId });
  other.send({ type: 'end', sessionId });
  assert.deepEqual(await other.next(), paused);
  assert.deepEqual(await other.next(), paused);
  second.send({ type: 'resume', sessionId });
  assert.deepEqual(await second.next(), { ...paused, revision: 3, controlling: true });
  assert.deepEqual(await viewer.next(), { ...paused, revision: 3 });
  second.ws.terminate();
  assert.deepEqual(await viewer.next(), { ...paused, revision: 4 });
  t.mock.timers.tick(12_000);
  assert.deepEqual(await viewer.next(), { ...idle, revision: 5 });
});

test('admission binds account and classroom, denies client-supplied roles and forbids student commands', { timeout: 5000 }, async t => {
  const { open, join, room, otherRoom } = await fixture(t);
  await assert.rejects(open('host', room, 'other-protocol'));
  const falseHost = await open('student');
  falseHost.hello('host');
  assert.equal(await falseHost.closed, 1008);
  const wrongRoom = await open('student', otherRoom);
  wrongRoom.hello();
  assert.equal(await wrongRoom.closed, 1008);
  const role = await open('student');
  role.send({ type: 'hello', accountId: 'student', role: 'teacher' });
  assert.equal(await role.closed, 1008);
  const host = await join('host');
  host.send({ type: 'start', scene });
  const { sessionId } = await host.next();
  for (const payload of [{ type: 'start', scene }, { type: 'move', sessionId, scene }, { type: 'end', sessionId }, { type: 'resume', sessionId }]) {
    const client = await join('student');
    client.send(payload);
    assert.equal(await client.closed, 1008);
  }
  assert.equal((await join('student')).initial.sessionId, sessionId);
});

test('the wire format rejects arbitrary text, invalid model or frame, and out-of-range camera values', { timeout: 5000 }, async t => {
  const { join } = await fixture(t);
  for (const invalid of [
    { model: 'reading' }, { model: '__proto__' }, { model: 'constructor' }, { model: 'unknown' },
    { model: 'field', frame: 5 }, { frame: -1 }, { frame: 1.25 }, { frame: '2' },
    { pitch: 1.5 }, { yaw: -4 }, { zoom: null }, { zoom: 2.3 }, { zoom: .6 }, { note: 'private' },
  ]) {
    const host = await join('host');
    host.send({ type: 'start', scene: { ...scene, ...invalid } });
    assert.equal(await host.closed, 1008);
  }
  const viewer = await join('student');
  assert.deepEqual(viewer.initial, idle);
  const host = await join('host');
  host.send({ type: 'start', scene });
  const { sessionId } = await viewer.next();
  host.send({ type: 'move', sessionId, scene: { ...scene, yaw: 1, text: 'private' } });
  assert.equal(await host.closed, 1008);
  assert.deepEqual(await viewer.next(), { ...idle, revision: 2 });
});

test('limit repeated tabs and bound incoming data while other classroom connections keep working', { timeout: 5000 }, async t => {
  const { open, join } = await fixture(t);
  const students = [];
  for (let i = 0; i < 6; ++i) students.push(await join('student'));
  const excess = await open('student');
  excess.hello();
  assert.equal(await excess.closed, 1013);
  const binary = await open('host');
  binary.ws.send(Buffer.from(JSON.stringify({ type: 'hello', accountId: 'host' })));
  assert.equal(await binary.closed, 1008);
  const oversized = await open('host');
  oversized.ws.send(' '.repeat(1024) + JSON.stringify({ type: 'hello', accountId: 'host' }));
  assert.ok([1006, 1009].includes(await oversized.closed));
  const host = await join('host');
  host.send({ type: 'start', scene });
  const { sessionId } = await host.next();
  for (const student of students) assert.equal((await student.next()).sessionId, sessionId);
  for (let i = 0; i < 60; ++i) {
    host.send({ type: 'move', sessionId, scene: { ...scene, yaw: .01 * i } });
  }
  assert.equal(await host.closed, 1008, 'Only a bounded burst is accepted');
});

test('idle permission renewal removes viewers and immediately ends a revoked teacher session', { timeout: 5000 }, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { join, roles } = await fixture(t);
  const teacher = await join('host'), viewer = await join('student');
  teacher.send({ type: 'start', scene });
  const first = await teacher.next();
  await viewer.next();
  delete roles.student;
  t.mock.timers.tick(12_000);
  assert.equal(await viewer.closed, 1008);
  assert.deepEqual(await teacher.next(), first);
  roles.student = 'learner';
  const late = await join('student');
  roles.host = 'learner';
  t.mock.timers.tick(12_000);
  assert.equal(await teacher.closed, 1008);
  assert.deepEqual(await late.next(), { ...idle, revision: 2 });
});

test('a slow admission cannot publish or join after timeout, and hub shutdown closes admitted sockets', { timeout: 5000 }, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { open, roles, join, hub } = await fixture(t);
  const pending = Promise.withResolvers(), started = Promise.withResolvers();
  roles.host = () => { started.resolve(); return pending.promise; };
  const host = await open('host');
  host.hello();
  await started.promise;
  t.mock.timers.tick(8_000);
  assert.equal(await host.closed, 1013);
  pending.resolve('teacher');
  const student = await join('student');
  assert.deepEqual(student.initial, idle);
  hub.stop();
  assert.equal(await student.closed, 1001);
});

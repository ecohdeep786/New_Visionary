import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { attachClassroom } from '../scripts/worktree-classroom.mjs';

const id = '11111111-1111-4111-8111-111111111111';
const path = '/api/workspaces/work%3A1/classes/' + id;
const host = 'teacher.localhost:5198';
const cookie = '__Host-visionary-session=test; __Host-visionary-device=synthetic';

function request(site = host) {
  return {
    method: 'GET', url: path + '/live-3d', socket: { remoteAddress: '127.0.0.1' },
    headers: { host: site, origin: 'http://' + site, cookie: cookie + '; unrelated=omit',
      'sec-websocket-protocol': 'visionary-classroom-3d-v1' },
  };
}

function upgrade(req, read, site = host) {
  const server = new EventEmitter();
  let authorize, destroyed = false;
  const hub = { accept(r, _socket, _head, key, check) {
    assert.equal(r, req);
    assert.equal(key, id);
    authorize = check;
  } };
  attachClassroom(server, site, hub, read);
  server.emit('upgrade', req, { destroy() { destroyed = true; } }, Buffer.alloc(0));
  server.emit('close');
  assert.equal(server.listenerCount('upgrade'), 0);
  return { authorize, destroyed };
}

test('both worktree origins re-read authorized membership on every renewal', async () => {
  for (const [site, role] of [[host, 'teacher'], ['student.localhost:5197', 'learner']]) {
    const view = { version: 1, uid: 'user', role, workspaceId: 'work:1', classroom: { classId: id, archived: false } };
    let result = view, calls = 0;
    const { authorize, destroyed } = upgrade(request(site), async (route, uid, headers) => {
      assert.equal(route, path);
      assert.equal(uid, view.uid);
      assert.equal(headers.cookie, cookie);
      calls++;
      return result;
    }, site);
    assert.equal(destroyed, false);
    assert.equal(await authorize(view.uid), role);
    assert.equal(await authorize(view.uid), role);
    assert.equal(calls, 2);
    for (const change of [{ version: 0 }, { uid: 'other' }, { workspaceId: 'another' }, { role: 'admin' },
      { classroom: { classId: id, archived: true } }, { classroom: { classId: 'different' } }]) {
      result = { ...view, ...change };
      await assert.rejects(authorize(view.uid), /Classroom unavailable/);
    }
  }
});

test('the live classroom upgrade rejects foreign origins and malformed or unauthenticated requests', () => {
  const req = request();
  for (const headers of [{ origin: 'http://student.localhost:5197' }, { host: 'localhost:5198' },
    { origin: undefined }, { 'sec-websocket-protocol': 'other' }, { cookie: 'unrelated=test' }]) {
    assert.deepEqual(upgrade({ ...req, headers: { ...req.headers, ...headers } }), { authorize: undefined, destroyed: true });
  }
  for (const change of [{ method: 'POST' }, { socket: { remoteAddress: '192.0.2.1' } },
    { url: req.url.replace('%3A', ':') }, { url: req.url.replace('%3A', '%') },
    { url: req.url.replace(id, '0'.repeat(36)) }]) {
    assert.deepEqual(upgrade({ ...req, ...change }), { authorize: undefined, destroyed: true });
  }
  assert.deepEqual(upgrade({ ...req, url: '/vite' }), { authorize: undefined, destroyed: false });
  assert.throws(() => upgrade(req, null, 'localhost:5199'), /Unexpected classroom host/);
});

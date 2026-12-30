import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Duplex } from 'node:stream';
import { attachWorktreeVoice } from '../scripts/worktree-voice.mjs';
import { productHeaders, productPorts } from '../scripts/worktree-rendering.mjs';

const flush = () => new Promise(resolve => setImmediate(resolve));
const session = '00000000-0000-4000-8000-000000000001';
const prefix = '/api/workspaces/personal%3Atest/voice/sessions/';
const voice = 'visionary.voice.v1';
const origin = 'https://visionary-staging-911732943361.asia-south1.run.app';
const handshake = {
  statusCode: 101, headers: { upgrade: 'websocket', 'sec-websocket-protocol': voice,
    'sec-websocket-accept': 'A'.repeat(27) + '=', 'set-cookie': 'irrelevant', 'x-test': 'internal' },
};

class Wire extends Duplex {
  writes = [];
  _read() {}
  _write(data, _, done) { this.writes.push(data); done(); }
  setNoDelay(flag) { this.delayDisabled = flag; }
}

function setup(t, host = productPorts.get(5197), kind = 'lesson', open) {
  const path = prefix + kind + '-' + session;
  const headers = { host, origin: 'http://' + host, upgrade: 'websocket', connection: 'Upgrade',
    'sec-websocket-version': '13', 'sec-websocket-key': 'A'.repeat(22) + '==',
    'sec-websocket-protocol': voice + ', ticket.' + 'a'.repeat(43),
    cookie: '__Host-visionary-session=synthetic; other=unused; __Host-visionary-device=fixture',
    'x-visionary-account': 'test', 'user-agent': 'browser' };
  const approved = productHeaders({ url: path, method: 'GET', headers, socket: { remoteAddress: '127.0.0.1' } }, host);
  const server = new EventEmitter(), outbound = new EventEmitter(), calls = [];
  outbound.destroy = () => { outbound.closed = true; };
  outbound.end = () => { outbound.sent = true; };
  const bridge = attachWorktreeVoice(server, host, productHeaders, async (url, options) => {
    calls.push({ url, options });
    return open ? open(outbound) : outbound;
  });
  t.after(() => bridge.detach());
  function connect(status = 201, type = 'application/json; charset=utf-8') {
    bridge.remember({ method: 'POST', url: path + '/connect' }, { statusCode: status, headers: { 'content-type': type } }, approved.cookie);
  }
  function upgrade({ url = path, overrides = {}, method = 'GET', address = '127.0.0.1', head = Buffer.alloc(0) } = {}) {
    const socket = new Wire();
    server.emit('upgrade', { url, method, socket: { remoteAddress: address }, headers: { ...headers, ...overrides } }, socket, head);
    return socket;
  }
  return { connect, upgrade, server, path, outbound, calls, approved };
}

for (const host of productPorts.values()) for (const kind of ['guide', 'lesson']) {
  test(host + ' carries an approved ' + kind + ' stream with ordered frames and no unrelated headers', async t => {
    const f = setup(t, host, kind);
    f.connect();
    const local = f.upgrade();
    await flush();
    assert.ok(f.outbound.sent);
    const [{ url, options }] = f.calls;
    assert.equal(url, f.path);
    assert.equal(options.origin, origin);
    assert.equal(options.cookie, f.approved.cookie);
    assert.equal(options['user-agent'], 'browser');
    assert.equal(options['x-visionary-account'], undefined);
    assert.equal(options['sec-websocket-extensions'], undefined);
    assert.equal(options['sec-websocket-protocol'], voice + ', ticket.' + 'a'.repeat(43));
    const remote = new Wire();
    f.outbound.emit('upgrade', handshake, remote, Buffer.from([1, 2]));
    remote.push(Buffer.from([3, 4]));
    local.push(Buffer.alloc(640, 5));
    await flush();
    const reply = local.writes[0].toString();
    assert.match(reply, /^HTTP\/1.1 101/);
    assert.match(reply, /Sec-WebSocket-Protocol: visionary.voice.v1\r\n/);
    assert.doesNotMatch(reply, /ticket|cookie|internal/i);
    assert.ok(local.delayDisabled && remote.delayDisabled);
    assert.deepEqual(Buffer.concat(local.writes.slice(1)), Buffer.from([1, 2, 3, 4]));
    assert.deepEqual(Buffer.concat(remote.writes), Buffer.alloc(640, 5));
    assert.equal(f.upgrade().destroyed, true);
    remote.destroy();
    await flush();
    assert.ok(local.destroyed);
    assert.equal(f.calls.length, 1);
  });
}

test('only a fresh successful connect for the same private session can start an upgrade', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const f = setup(t);
  for (const [status, type] of [[403], [503], [302], [200, 'text/html']]) {
    f.connect(status, type);
    assert.equal(f.upgrade().destroyed, true);
  }
  f.connect();
  for (const candidate of [
    { overrides: { origin: undefined } }, { overrides: { host: productPorts.get(5198) } },
    { overrides: { cookie: '__Host-visionary-session=other' } }, { method: 'POST' },
    { overrides: { 'sec-websocket-protocol': voice } }, { overrides: { 'sec-websocket-version': '12' } },
    { url: f.path + '?extra=1' }, { url: f.path.replace('lesson-', 'guide-') }, { head: Buffer.alloc(1) },
    { url: f.path.replace('personal%3Atest', 'elsewhere') }, { address: '192.0.2.1' },
  ]) assert.equal(f.upgrade(candidate).destroyed, true);
  t.mock.timers.tick(30001);
  assert.equal(f.upgrade().destroyed, true);
  assert.equal(f.calls.length, 0);
});

test('the paired voice listener leaves classroom and tooling requests alone', t => {
  const f = setup(t);
  for (const url of ['/', '/api/workspaces/personal/classes/' + session + '/live-3d']) {
    const local = f.upgrade({ url });
    assert.equal(local.destroyed, false);
    local.destroy();
  }
  f.server.emit('close');
  assert.equal(f.server.listenerCount('upgrade'), 0);
});

test('an unavailable service, unexpected protocol or interrupted opening cannot leave a call running', async t => {
  for (const fail of ['refused', 'mismatch', 'error', 'closed']) {
    const f = setup(t);
    f.connect();
    const local = f.upgrade();
    await flush();
    const remote = new Wire();
    if (fail === 'refused') f.outbound.emit('response', remote);
    if (fail === 'mismatch') f.outbound.emit('upgrade', { ...handshake,
      headers: { ...handshake.headers, 'sec-websocket-protocol': 'other' } }, remote, Buffer.alloc(0));
    if (fail === 'error') f.outbound.emit('error', Error('temporary failure'));
    if (fail === 'closed') f.server.emit('close');
    assert.equal(local.destroyed, true);
    assert.equal(local.writes.length, 0);
    assert.equal(f.outbound.closed, true);
  }
});

test('a late connection after timeout or local cancellation sends no handshake', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const cancel of [false, true]) {
    const deferred = Promise.withResolvers();
    const f = setup(t, undefined, 'lesson', async request => { await deferred.promise; return request; });
    f.connect();
    const local = f.upgrade();
    if (cancel) local.destroy();
    else t.mock.timers.tick(9501);
    deferred.resolve();
    await flush();
    assert.ok(local.destroyed && f.outbound.closed);
    assert.equal(f.outbound.sent, undefined);
  }
});

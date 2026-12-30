import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { constants } from 'node:os';
import { resolve } from 'node:path';
import { beginPairedStartup, watchPairedRequests } from '../scripts/worktree-startup.mjs';

const { PRIORITY_NORMAL: normal, PRIORITY_ABOVE_NORMAL: foreground } = constants.priority;

function fixture() {
  const levels = new Map([[0, normal]]);
  const compiler = resolve('node_modules/@esbuild/win32-x64/esbuild.exe');
  const channel = new EventEmitter();
  const timers = new Map();
  const settings = {
    platform: 'win32', cores: 2, compiler,
    children: { subscribe: fn => channel.on('child', fn), unsubscribe: fn => channel.off('child', fn) },
    getPriority: id => levels.get(id),
    setPriority: (id, value) => levels.set(id, value),
    schedule(fn, delay) { timers.set(delay, fn); return { unref() {} }; },
  };
  function spawn(pid, file = compiler, args = ['--service=0.25.12', '--ping']) {
    const child = new EventEmitter();
    levels.set(pid, normal);
    channel.emit('child', { process: child });
    Object.assign(child, { pid, spawnfile: file, spawnargs: [file, ...args], exitCode: null, signalCode: null });
    child.emit('spawn');
    return child;
  }
  return { levels, settings, spawn, timers, channel };
}

test('interactive requests after idle share a fixed Node-only window across both roles', () => {
  const { levels, settings, spawn, timers } = fixture();
  let time = 0;
  const student = new EventEmitter(), teacher = new EventEmitter();
  const watch = watchPairedRequests({ ...settings, now: () => time });
  const host = 'student.localhost:5197', other = 'teacher.localhost:5198';
  const stopStudent = watch(student, host), stopTeacher = watch(teacher, other);
  const request = { method: 'GET', headers: { host }, url: '/src/components/dashboard/FilePdf.jsx' };
  for (const wrong of [{ method: 'POST' }, { url: '/api/auth/me' }, { headers: { host: other } },
    { headers: { host, 'sec-fetch-site': 'cross-site' } }, { url: '/@vite/client' }]) {
    student.emit('request', { ...request, ...wrong });
  }
  assert.equal(timers.size, 0);
  student.emit('request', request);
  const restore = timers.get(10000);
  assert.equal(levels.get(0), foreground);
  spawn(4);
  assert.equal(levels.get(4), normal);
  time = 9500;
  const page = { ...request, url: '/dashboard/home', headers: { host: other, accept: 'text/html' } };
  teacher.emit('request', page);
  assert.equal(timers.get(10000), restore);
  time = 10000;
  restore();
  assert.equal(levels.get(0), normal);
  student.emit('request', request);
  assert.equal(levels.get(0), normal);
  time += 16000;
  teacher.emit('request', page);
  assert.equal(levels.get(0), foreground);
  assert.equal(typeof timers.get(30000), 'function');
  stopStudent();
  stopTeacher();
  assert.equal(levels.get(0), normal);
  assert.equal(teacher.listenerCount('request'), 0);
  assert.equal(student.listenerCount('request'), 0);
});

test('the interactive window never overrides an explicit priority or an unsupported host', () => {
  for (const overrides of [{ cores: 4 }, { platform: 'linux' }, { getPriority: () => foreground },
    { setPriority() { throw Error('denied'); } }]) {
    const { settings, timers } = fixture();
    const server = new EventEmitter(), host = 'student.localhost:5197';
    const stop = watchPairedRequests({ ...settings, ...overrides })(server, host);
    server.emit('request', { method: 'GET', headers: { host }, url: '/src/main.jsx' });
    stop();
    assert.equal(timers.size, 0);
  }
});

test('Windows startup has a fixed deadline and affects only this process and its packaged compiler service', () => {
  const { levels, settings, spawn, timers, channel } = fixture();
  const finish = beginPairedStartup(settings);
  spawn(1, resolve('unrelated/esbuild.exe'));
  spawn(2, undefined, ['--version']);
  spawn(3);
  assert.deepEqual([...levels.values()], [foreground, normal, normal, foreground]);
  timers.get(30000)();
  assert.deepEqual([...levels.values()], [normal, normal, normal, normal]);
  assert.equal(channel.listenerCount('child'), 0);
  spawn(4);
  assert.equal(levels.get(4), normal);
  finish();
});

test('early shutdown respects exited children and manual priority changes', () => {
  const { levels, settings, spawn } = fixture();
  const finish = beginPairedStartup(settings);
  const child = spawn(1);
  child.exitCode = 0;
  levels.delete(1);
  levels.set(0, 10);
  finish();
  assert.deepEqual([...levels], [[0, 10]]);
});

test('ordinary hosts, explicit priority and denied scheduling leave development available', () => {
  for (const extra of [{ cores: 4 }, { platform: 'linux' }, { getPriority: () => 10 },
    { setPriority() { throw Error('denied'); } }]) {
    const { settings, channel, timers } = fixture();
    beginPairedStartup({ ...settings, ...extra })();
    assert.equal(channel.listenerCount('child'), 0);
    assert.equal(timers.size, 0);
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { classroomLive3d } from '../src/services/classroomLive3d.js';
import { exampleContent, exampleModels } from '../src/lib/chapterExamples.js';
import { lessonFrames } from '../src/lib/visualLesson.js';
import { liveFrameCounts } from '../../backend/upstream/backend/src/classroom/classroom-live.models.ts';

const classId = '51bd120f-ad7f-4c93-9c54-e3fb31777b38';
const sessionId = '927ec3fb-1336-42e9-9aab-8c6126d32de7';
const another = 'a4845d84-a509-4fb0-8ab7-63ef3f6be398';
const pose = { model: 'flower', frame: 2, yaw: .4, pitch: -.23, zoom: 1.2 };
const idle = { type: 'room', revision: 0, sessionId: null, scene: null, controlling: false };
const active = { ...idle, revision: 1, sessionId, scene: pose };
const owned = { ...active, controlling: true };
const unavailable = { status: 'unavailable', room: null };
const retrying = { status: 'retrying', room: null };

test('the server allowlist matches every authored lesson, its frames and one private question', () => {
  for (const language of ['en', 'hi', 'bn']) {
    const counts = Object.fromEntries(exampleModels.map(model => {
      const frames = lessonFrames(model, exampleContent(model, language), language);
      return [model, frames.length + 1];
    }));
    assert.deepEqual(liveFrameCounts, counts, language);
  }
});

function setup(t, role = 'teacher', overrides = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const scope = { personId: 'uid_1', workspaceId: 'personal:123', role };
  const profile = { id: scope.personId, identity: role };
  const sockets = [];
  function createSocket(url, protocol) {
    const ws = {
      url, protocol, readyState: 0, bufferedAmount: 0, writes: [],
      open() { this.readyState = 1; this.onopen(); },
      send(raw) { this.writes.push(JSON.parse(raw)); },
      close() { this.readyState = 3; },
      lose(code = 1006) { this.close(); this.onclose({ code }); },
      receive(snapshot) { this.onmessage({ data: JSON.stringify(snapshot) }); },
    };
    sockets.push(ws);
    return ws;
  }
  const client = classroomLive3d({
    scope, classId, getProfile: () => profile, origin: 'https://teacher.example',
    createSocket, now: () => Date.now(), ...overrides,
  });
  assert.equal(sockets.length, 0);
  const updates = [];
  const unsubscribe = client.subscribe(() => updates.push(client.snapshot()));
  t.after(unsubscribe);
  const join = snapshot => {
    const ws = sockets.at(-1);
    ws.open();
    ws.receive(snapshot);
    return ws;
  };
  return { ...client, sockets, profile, join, unsubscribe, updates, tick: ms => t.mock.timers.tick(ms) };
}

test('same-origin socket authenticates and waits for confirmation before showing any lesson', t => {
  const c = setup(t);
  const [ws] = c.sockets;
  assert.equal(ws.url, 'wss://teacher.example/api/workspaces/personal%3A123/classes/' + classId + '/live-3d');
  assert.equal(ws.protocol, 'visionary-classroom-3d-v1');
  assert.equal(c.start(pose), false);
  ws.open();
  assert.deepEqual(ws.writes, [{ type: 'hello', accountId: 'uid_1' }]);
  assert.equal(c.start(pose), false);
  ws.receive(idle);
  assert.equal(c.start(pose), true);
  assert.equal(c.start(pose), false);
  assert.equal(c.snapshot().room.scene, null);
  assert.deepEqual(ws.writes[1], { type: 'start', scene: pose });
  ws.receive(owned);
  assert.equal(c.snapshot().status, 'online');
  assert.deepEqual(c.snapshot().room.scene, pose);
  assert.equal(c.start(pose), false);
});

test('ending a lesson retains the latest public pose, including when the class ends on a private question', async t => {
  const data = new Map();
  const storage = { getItem: key => data.get(key), setItem: (key, raw) => data.set(key, raw), removeItem: key => data.delete(key) };
  const c = setup(t, 'student', { storage });
  const ws = c.join(active);
  const final = { ...pose, frame: 3, yaw: .7, zoom: 1.35 };
  ws.receive({ ...active, revision: 2, scene: final });
  ws.receive({ ...active, revision: 3, scene: { ...final, frame: liveFrameCounts[pose.model] - 1 } });
  ws.receive({ ...idle, revision: 4 });
  assert.deepEqual(c.reviewScene(sessionId), final);
  assert.equal(c.reviewScene(another), null);
  assert.equal(data.size, 0);
  assert.deepEqual(await c.savedLesson('save', sessionId), final);
  const [[key, raw]] = data;
  assert.equal(key.includes('uid_1') || key.includes(classId), false);
  assert.deepEqual(JSON.parse(raw), final);
  assert.deepEqual(await c.savedLesson(), final);
  data.set(key, JSON.stringify({ ...final, answer: 'private' }));
  assert.equal(await c.savedLesson(), null);
  data.set(key, JSON.stringify({ ...final, frame: 99 }));
  assert.equal(await c.savedLesson(), null);
  data.set(key, raw);
  await c.savedLesson('remove');
  assert.equal(data.size, 0);
  c.profile.id = 'other';
  assert.equal(c.reviewScene(sessionId), null);
  await assert.rejects(c.savedLesson('save', sessionId));
  assert.equal(data.size, 0);
});

test('class bookmarks are isolated and require live authorization, including after reloading', async t => {
  const data = new Map();
  const storage = { getItem: key => data.get(key), setItem: (key, raw) => data.set(key, raw) };
  const c = setup(t, 'student', { storage });
  c.join(active).receive({ ...idle, revision: 2 });
  await c.savedLesson('save', sessionId);
  t.mock.timers.reset();
  const other = setup(t, 'student', { storage, classId: another });
  other.join(idle);
  assert.equal(await other.savedLesson(), null);
  t.mock.timers.reset();
  const next = setup(t, 'student', { storage });
  await assert.rejects(next.savedLesson());
  const ws = next.join(idle);
  assert.deepEqual(await next.savedLesson(), pose);
  ws.lose(1008);
  await assert.rejects(next.savedLesson());
});

test('students join mid-step and follow all authored frames plus the final private practice step', t => {
  const c = setup(t, 'student', { origin: 'http://student.localhost:5197' });
  const ws = c.join(active);
  assert.ok(ws.url.startsWith('ws://student.localhost:5197/'));
  assert.deepEqual(c.snapshot().room.scene, pose);
  let revision = 1;
  for (const model of exampleModels) {
    const last = lessonFrames(model, exampleContent(model, 'en'), 'en').length;
    for (let frame = 0; frame <= last; frame++) {
      const scene = { ...pose, frame, model };
      ws.receive({ ...active, revision: ++revision, scene });
      assert.deepEqual(c.snapshot().room.scene, scene);
    }
  }
  assert.equal(c.start(pose), false);
  assert.equal(c.move(pose), false);
  assert.equal(c.end(), false);
  assert.equal(ws.writes.length, 1);
  ws.receive({ ...idle, revision: ++revision });
  ws.receive(active);
  assert.equal(c.snapshot().room.scene, null);
});

test('drag samples coalesce at 20 Hz, trailing step is sent and end cancels scheduled motion', t => {
  const c = setup(t);
  const ws = c.join(owned);
  assert.equal(c.move({ ...pose, model: 'frog' }), false);
  c.move({ ...pose, yaw: 4 * Math.PI + .3 });
  for (let i = 0; i < 40; i++) {
    c.tick(1);
    assert.equal(c.move({ ...pose, frame: 3, yaw: i / 100 }), true);
  }
  assert.equal(ws.writes.length, 2);
  assert.ok(Math.abs(ws.writes[1].scene.yaw - .3) < 1e-9);
  c.tick(10);
  const last = { ...pose, yaw: .39, frame: 3 };
  assert.deepEqual(ws.writes[2], { type: 'move', sessionId, scene: last });
  c.move(last);
  c.tick(50);
  assert.equal(ws.writes.length, 3);
  c.move({ ...pose, frame: 5 });
  assert.equal(ws.writes[3].scene.frame, 5);
  c.move({ ...pose, frame: 1 });
  assert.equal(c.end(), true);
  assert.equal(c.end(), false);
  assert.equal(c.move(pose), false);
  c.tick(75);
  assert.deepEqual(ws.writes.at(-1), { type: 'end', sessionId });
  ws.receive({ ...idle, revision: 4 });
  assert.equal(c.start(pose), true);
});

test('malformed models, private answers and invalid ranges cannot cross the channel', t => {
  const c = setup(t);
  const ws = c.join(idle);
  for (const patch of [
    { model: 'reading' }, { model: '__proto__' }, { frame: 6 }, { model: 'field', frame: 5 },
    { frame: -1 }, { frame: 1.2 }, { pitch: 1.43 }, { yaw: Infinity }, { zoom: .68 },
    { zoom: 2.21 }, { zoom: '1' }, { question: 'private' }, { frame: 5, answer: 1 },
  ]) assert.equal(c.start({ ...pose, ...patch }), false);
  assert.equal(ws.writes.length, 1);
  assert.equal(c.start({ model: 'ac', frame: 6, yaw: Math.PI, pitch: -1.42, zoom: .69 }), true);
  ws.receive({ ...owned, scene: { ...pose, text: 'private' } });
  assert.deepEqual(c.snapshot(), unavailable);
  assert.equal(ws.readyState, 3);
});

test('malformed snapshots, wrong roles and wrong protocols fail closed', t => {
  const c = setup(t, 'student');
  for (const invalid of [
    owned, { ...active, sessionId: null }, { ...active, revision: -1 },
    { ...active, scene: { ...pose, yaw: 7 } }, { ...active, source: 'unknown' },
    { ...active, scene: null }, { ...active, sessionId: 'bad' },
  ]) {
    c.join(invalid);
    assert.deepEqual(c.snapshot(), unavailable);
    c.retry();
  }
  const ws = c.sockets.at(-1);
  ws.protocol = '';
  ws.open();
  assert.equal(c.snapshot().status, 'unavailable');
  assert.deepEqual(ws.writes, []);
});

for (const [name, overrides] of Object.entries({
  'malformed class': { classId: '../private' },
  'wrong workspace': { scope: { personId: 'uid_1', workspaceId: '../other', role: 'teacher' } },
  'wrong account': { getProfile: () => ({ id: 'different', identity: 'teacher' }) },
  'role mismatch': { getProfile: () => ({ id: 'uid_1', identity: 'student' }) },
  'signed-out account': { getProfile: () => null },
})) test(name + ' cannot open a live channel', t => {
  const c = setup(t, 'teacher', overrides);
  assert.equal(c.sockets.length, 0);
  assert.equal(c.snapshot().status, 'unavailable');
});

test('a student clears the model on disconnect, ignores late events and rejoins at the current step', t => {
  const c = setup(t, 'student');
  const old = c.join(active);
  old.lose();
  assert.deepEqual(c.snapshot(), retrying);
  c.tick(300);
  const ws = c.join({ ...active, scene: { ...pose, frame: 4 }, revision: 5 });
  old.receive({ ...idle, revision: 40 });
  old.lose(1008);
  assert.equal(c.snapshot().room.scene.frame, 4);
  assert.equal(ws.writes.length, 1);
  ws.lose(1008);
  c.tick(45000);
  assert.equal(c.sockets.length, 2);
  assert.deepEqual(c.snapshot(), unavailable);
});

test('paused lessons use reauthorization snapshots to detect a stalled connection', t => {
  const c = setup(t, 'student');
  const ws = c.join(active);
  c.tick(20000);
  ws.receive(active);
  c.tick(25000);
  assert.equal(c.updates.length, 1);
  c.tick(7000);
  assert.deepEqual(c.snapshot(), retrying);
  assert.equal(ws.readyState, 3);
});

test('controller resumes only its own session with the latest position after delayed disconnect', t => {
  const c = setup(t);
  const ws = c.join(owned);
  ws.lose();
  assert.equal(c.snapshot().status, 'retrying');
  assert.equal(c.snapshot().room.sessionId, sessionId);
  const latest = { ...pose, frame: 4, pitch: .5 };
  c.move(latest);
  c.tick(300);
  const next = c.join(active);
  assert.deepEqual(next.writes.at(-1), { type: 'resume', sessionId });
  next.receive(active);
  assert.equal(next.writes.length, 2);
  next.receive({ ...active, revision: 2 });
  assert.deepEqual(next.writes[2], { type: 'resume', sessionId });
  next.receive({ ...owned, revision: 3 });
  assert.deepEqual(next.writes[3], { type: 'move', sessionId, scene: latest });
  assert.equal(c.snapshot().status, 'online');
  next.lose();
  c.retry();
  const replacement = c.join({ ...active, sessionId: another });
  assert.equal(replacement.writes.length, 1);
  assert.equal(c.move(latest), false);
  assert.equal(c.snapshot().room.sessionId, another);
});

test('an explicit end while reconnecting never restarts the lesson', t => {
  const c = setup(t);
  c.join(owned).lose();
  assert.equal(c.end(), true);
  assert.deepEqual(c.snapshot(), retrying);
  c.tick(300);
  const ws = c.join(active);
  assert.deepEqual(ws.writes[1], { type: 'end', sessionId });
  ws.receive({ ...idle, revision: 5 });
  assert.equal(c.snapshot().status, 'online');
  assert.equal(c.snapshot().room.scene, null);
});

test('a second tab cannot displace a controller or silently resume after the lease', t => {
  const c = setup(t);
  c.join(owned).lose();
  c.tick(300);
  const ws = c.join(active);
  c.tick(12000);
  assert.equal(c.snapshot().room.controlling, false);
  assert.equal(c.move(pose), false);
  ws.receive({ ...active, revision: 4 });
  assert.equal(ws.writes.length, 2);
  assert.equal(c.end(), true);
  assert.deepEqual(ws.writes.at(-1), { type: 'end', sessionId });
});

test('account changes cancel trailing camera updates and clear the room', t => {
  const c = setup(t);
  const ws = c.join(owned);
  c.move({ ...pose, yaw: .2 });
  c.move({ ...pose, yaw: .3 });
  c.profile.id = 'someone-else';
  c.tick(100);
  assert.equal(ws.writes.length, 2);
  assert.deepEqual(c.snapshot(), unavailable);
  assert.equal(ws.readyState, 3);
});

test('the last subscriber leaving ends the lesson, cancels timers and cannot update a later mount', t => {
  const c = setup(t);
  const ws = c.join(owned);
  const unsubscribe = c.subscribe(() => {});
  c.unsubscribe();
  assert.equal(ws.readyState, 1);
  unsubscribe();
  assert.deepEqual(ws.writes.at(-1), { type: 'end', sessionId });
  c.tick(60000);
  assert.equal(c.sockets.length, 1);
  const remove = c.subscribe(() => {});
  c.join(idle);
  ws.receive({ ...owned, revision: 8 });
  assert.equal(c.snapshot().room.scene, null);
  remove();
});

test('bounded automatic retries allow a fresh manual connection after an outage', t => {
  const c = setup(t);
  for (const delay of [300, 750, 1500, 3000, 6000, 10000]) {
    c.sockets.at(-1).lose(1013);
    c.tick(delay);
  }
  c.sockets.at(-1).lose(1013);
  c.tick(45000);
  assert.equal(c.sockets.length, 7);
  assert.equal(c.snapshot().status, 'unavailable');
  c.retry();
  c.join(idle);
  assert.equal(c.snapshot().status, 'online');
});

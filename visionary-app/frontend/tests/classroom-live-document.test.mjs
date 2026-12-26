import assert from 'node:assert/strict';
import test from 'node:test';
import { validMaterials } from '../src/services/assignmentMaterials.js';
import { classroomLiveDocument, liveDocumentReference, liveTabAvailable } from '../src/services/classroomLiveDocument.js';
import { watchClassroomDocument } from '../src/components/dashboard/classroomUpdates.js';
import { documentCopyText } from '../src/lib/classroomDocumentCopyText.js';

const assignmentId = '4b9987d2-3568-4636-971e-d4b123325b28';
const reference = 'b21ad9fe-6427-48c8-a21c-d90708c6033d';
const content = 'Visionary live document · ' + reference;
const documentId = '222aa258-64ec-4a42-a631-a6f5b266d1dc';
const teacher = { personId: 'teacher', workspaceId: 'school-owner', role: 'teacher' };
const student = { personId: 'student', workspaceId: 'student-workspace', role: 'student' };
const profile = scope => ({ id: scope.personId, identity: scope.role, onboarding_complete: true,
  age_band: 'adult', email: scope.personId + '@example.test' });
const client = (scope, request, options = {}) => classroomLiveDocument({ scope, assignmentId, request,
  getProfile: () => profile(scope), getComputerMode: () => true, ...options });
const item = { id: documentId, revision: 3, name: 'Confidential planning', kind: 'document', app: 'documents',
  workspaceId: teacher.workspaceId, createdBy: teacher.personId, ownerUid: teacher.personId, capability: 'owner',
  shared: false, trashedAt: null, originKind: null, originId: null };
const review = { item, tabs: [{ id: 'a', text: 'Private notes' }, { id: 'b', text: 'Observed rainfall' }] };
const signal = new AbortController().signal;
const result = { text: 'Updated observation', revision: 4, omitted: false };

test('only the label and opaque reference enter Classroom, and an assigned student gets just the live text', async () => {
  let revoked = false;
  const owner = client(teacher, async (path, options) => {
    options.beforeSend();
    const base = '/workspaces/school-owner/apps/classroom-documents/' + assignmentId;
    assert.equal(options.accountId, teacher.personId);
    if (options.method === 'POST') {
      assert.equal(path, base);
      assert.deepEqual(options.body, { documentId, revision: 3, tabIndex: 1 });
      return { reference };
    }
    assert.equal(path, base + '/' + reference);
    assert.equal(options.method, 'DELETE');
    assert.deepEqual(options.body, {});
    revoked = true;
    return { revoked };
  });
  const material = await owner.attach(review, 1, '  Observation  ', signal);
  assert.deepEqual(material, { title: 'Observation', kind: 'note', content });
  assert.ok(validMaterials([material]));
  assert.equal(liveDocumentReference(material), reference);
  const learner = client(student, async (path, options) => {
    assert.equal(path, '/workspaces/student-workspace/apps/classroom-documents/' + assignmentId + '/' + reference);
    assert.equal(options.accountId, student.personId);
    assert.equal(options.method, 'GET');
    assert.equal(options.body, undefined);
    if (revoked) throw Object.assign(Error('Unavailable'), { status: 404 });
    return { ...result, name: item.name, documentId };
  });
  assert.deepEqual(await learner.read(reference, signal), result);
  await owner.stop(reference, signal);
  await assert.rejects(learner.read(reference, signal), { status: 404 });
});

test('only exact markers from the correct account and provider can trigger an authorized read', async () => {
  for (const value of [null, content.toUpperCase(), ' ' + content, content + ' ', content + '\n', content + '?x', content + '/']) {
    assert.equal(liveDocumentReference({ kind: 'note', content: value }), null);
  }
  assert.equal(liveDocumentReference({ kind: 'file', content }), null);
  let requests = 0;
  const request = () => { requests++; return result; };
  for (const changes of [{ assignmentId: 'wrong' }, { getComputerMode: () => false }, { getProfile: () => profile(teacher) },
    { getProfile: () => ({ ...profile(student), age_band: 'minor' }) },
    { getProfile: () => ({ ...profile(student), admission: { classification: 'minor' } }) }]) {
    await assert.rejects(client(student, request, changes).read(reference, signal));
  }
  await assert.rejects(client(student, request).read(reference + '/extra', signal));
  await assert.rejects(client(student, request).stop(reference, signal));
  await assert.rejects(client(student, request).attach(review, 1, 'Text', signal));
  assert.equal(requests, 0);
  let current = profile(student);
  const switched = client(student, () => { current = profile(teacher); return result; }, { getProfile: () => current });
  await assert.rejects(switched.read(reference, signal));
  const abort = new AbortController();
  await assert.rejects(client(student, () => { abort.abort(); return result; }).read(reference, abort.signal));
});

test('an explicit selection needs stable tab identity, an owned source, a safe label and a positive revision', async () => {
  let calls = 0;
  const owner = client(teacher, () => { calls++; return { reference }; });
  for (const tabs of [[], [{ text: 'No id' }], [review.tabs[0], review.tabs[0]], [{ id: ' ', text: 'Empty id' }]]) {
    assert.equal(liveTabAvailable(tabs, 0), false);
    await assert.rejects(owner.attach({ item, tabs }, 0, 'Label', signal));
  }
  for (const change of [{ revision: 0 }, { ownerUid: 'other' }, { createdBy: 'other' }, { shared: true },
    { workspaceId: 'other' }, { app: 'sheets' }, { originKind: 'shortcut' }, { trashedAt: new Date().toISOString() }]) {
    await assert.rejects(owner.attach({ ...review, item: { ...item, ...change } }, 0, 'Label', signal));
  }
  for (const label of ['', documentId, 'https://example.test', 'private@example.test', 'a'.repeat(101)]) {
    await assert.rejects(owner.attach(review, 0, label, signal));
  }
  assert.equal(calls, 0);
  await assert.rejects(client(teacher, () => ({ reference: documentId })).attach(review, 1, 'Study', signal));
  await assert.rejects(client(teacher, () => ({ revoked: false })).stop(reference, signal));
});

test('malformed or cross-provider responses never display private text or an unconfirmed revision', async () => {
  for (const change of [{ text: '' }, { text: 'teacher@example.test' }, { text: documentId }, { revision: -1 }, { omitted: null },
    { storageLocation: 'hosted' }, { workspaceApps: false }]) {
    await assert.rejects(client(student, () => ({ ...result, ...change })).read(reference, signal));
  }
});

function browser() {
  const timers = new Map();
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const host = Object.assign(new EventTarget(), {
    navigator: { onLine: true },
    setTimeout(fn, ms) { timers.set(fn, ms); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
  });
  const tick = () => {
    assert.equal(timers.size, 1);
    const [fn] = timers.keys();
    timers.delete(fn);
    return fn();
  };
  return { page, host, tick, timers };
}

test('each poll waits for its predecessor, then new edits appear and denial clears the view without another read', async () => {
  const env = browser();
  const values = [];
  let count = 0;
  const stop = watchClassroomDocument(async () => {
    if (++count === 3) throw Object.assign(Error('Stopped'), { status: 404 });
    return { ...result, revision: count };
  }, value => values.push(value), env);
  assert.equal(env.timers.size, 0);
  await Promise.resolve();
  assert.deepEqual([...env.timers.values()], [8_000]);
  assert.equal(values.at(-1).value.revision, 1);
  await env.tick();
  assert.equal(values.at(-1).value.revision, 2);
  await env.tick();
  assert.deepEqual(values.at(-1), { state: 'unavailable' });
  env.host.dispatchEvent(new Event('online'));
  assert.equal(count, 3);
  assert.equal(env.timers.size, 0);
  stop();
});

test('hiding or disconnecting discards live text, and a delayed response cannot restore it after reconnect or close', async () => {
  const env = browser();
  const reads = [], values = [];
  const stop = watchClassroomDocument(signal => new Promise(resolve => reads.push({ signal, resolve })), v => values.push(v), env);
  reads[0].resolve(result);
  await Promise.resolve();
  assert.deepEqual(values.at(-1), { state: 'ready', value: result });
  env.page.visibilityState = 'hidden';
  env.page.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(values.at(-1), { state: 'loading' });
  assert.equal(env.timers.size, 0);
  env.page.visibilityState = 'visible';
  env.page.dispatchEvent(new Event('visibilitychange'));
  env.host.navigator.onLine = false;
  env.host.dispatchEvent(new Event('offline'));
  assert.ok(reads[1].signal.aborted);
  assert.deepEqual(values.at(-1), { state: 'offline' });
  env.host.navigator.onLine = true;
  env.host.dispatchEvent(new Event('online'));
  reads[1].resolve(result);
  await Promise.resolve();
  assert.equal(values.at(-1).state, 'loading');
  stop();
  assert.ok(reads[2].signal.aborted);
  reads[2].resolve(result);
  await Promise.resolve();
  assert.equal(values.at(-1).state, 'loading');
  assert.equal(env.timers.size, 0);
});

test('temporary failures back off promptly and reset only after an authorized read', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const env = browser();
  const values = [];
  let attempts = 0;
  const stop = watchClassroomDocument(async () => {
    if (++attempts === 3) return result;
    throw Object.assign(Error(), { status: 503 });
  }, value => values.push(value), env);
  await Promise.resolve();
  for (const delay of [2000, 4000, 8000]) {
    assert.deepEqual([...env.timers.values()], [delay]);
    assert.equal(values.at(-1).state, delay === 8000 ? 'ready' : 'retrying');
    t.mock.timers.tick(delay);
    await env.tick();
  }
  assert.deepEqual(values.at(-1), { state: 'retrying' });
  assert.deepEqual([...env.timers.values()], [2000]);
  stop();
});

test('throttling hides the last result and tab changes respect the service retry deadline', async () => {
  const env = browser();
  const values = [];
  let count = 0;
  const stop = watchClassroomDocument(async () => {
    if (++count === 1) return result;
    throw Object.assign(Error('Throttled'), { status: 429, retryAt: Date.now() + 70_000 });
  }, value => values.push(value), env);
  await Promise.resolve();
  await env.tick();
  assert.deepEqual(values.at(-1), { state: 'retrying' });
  env.page.dispatchEvent(new Event('visibilitychange'));
  assert.equal(count, 2);
  assert.ok([...env.timers.values()][0] > 65_000);
  stop();
});

test('the live sharing, revocation and offline states use classroom translations', () => {
  for (const key of ['Share this tab and future edits', 'Stop sharing now', 'Attach live document',
    'Reconnect to read the live document.', 'This live document is unavailable.', 'Live document · Read only']) {
    assert.equal(documentCopyText('en', value => value)(key), key);
    assert.match(documentCopyText('hi', value => value)(key), /\p{Script=Devanagari}/u);
    assert.match(documentCopyText('bn', value => value)(key), /\p{Script=Bengali}/u);
  }
});

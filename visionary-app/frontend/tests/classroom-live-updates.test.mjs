import test from 'node:test';
import assert from 'node:assert/strict';
import { classroomClient } from '../src/services/classroomClient.js';
import { classroomCopy } from '../src/lib/classroomCopy.js';
import { approveClassRequests, joinRequestOptions, pendingStudents, refreshJoinRequests } from '../src/components/dashboard/classJoinRequests.js';
import { cancelDeniedRead, classroomBackoff, classroomRefreshDelay, scheduleClassroomRefresh, watchClassroomAccess } from '../src/components/dashboard/classroomUpdates.js';

import { joinList, reviewSelection } from '../src/components/dashboard/joinSelection.js';

const scope = { personId: 'teacher', workspaceId: 'school', role: 'teacher' };
const classId = '643e9d69-aa8c-44d2-a230-720fbd59eabc';
const commandId = '662e9d69-aa8c-44d2-a230-720fbd59eabc';
const enrollmentId = '14c4451f-ab57-4c8c-9b9e-34dc24252be4';
const person = { enrollmentId, name: 'Asha', device: 'tablet', requestedAt: '2026-12-12T12:30:00.000Z' };
const envelope = { version: 1, uid: scope.personId, workspaceId: scope.workspaceId, role: scope.role };
const pending = { ...envelope, classId, approvalMode: 'reviewed_ids', items: [person], nextAfter: null };
const response = { ...envelope, id: classId, commandId, state: 'joined', approved: 1 };
const valid = { isSuccess: true, data: { pages: [pending], pageParams: [null] } };
const review = reviewSelection(joinList(scope, classId, valid), [enrollmentId]);

test('teacher sees pending joins, approves by receipt, then refreshes roster and Home in that workspace', async t => {
  const before = globalThis.window;
  const host = new EventTarget();
  globalThis.window = host;
  t.after(() => { if (before === undefined) delete globalThis.window; else globalThis.window = before; });
  let refreshes = 0;
  host.addEventListener('visionary:classroom-changed', () => refreshes++);
  let approved = false;
  const client = classroomClient(scope, () => true, () => scope.personId, async (path, options) => {
    const root = '/workspaces/school/classes/' + classId;
    if (path.endsWith('/roster')) {
      assert.equal(path, root + '/roster');
      return { ...envelope, classId, items: approved ? [{ ...person, joinedAt: person.requestedAt }] : [], nextAfter: null };
    }
    assert.equal(path, root + '/join-requests');
    if (options.method !== 'POST') return approved ? { ...pending, items: [] } : pending;
    assert.deepEqual(options.body, { version: 1, commandId, enrollmentIds: [enrollmentId] });
    approved = true;
    return response;
  });
  const config = joinRequestOptions(scope, client, classId);
  assert.equal(config.enabled, true);
  assert.equal(config.refetchInterval({ state: {} }), 8_000);
  assert.equal(config.refetchInterval({ state: { error: new Error() } }), false);
  assert.equal(config.refetchInterval({ state: { error: { status: 503 } } }), 8_000);
  assert.equal(config.refetchInterval({ state: { error: { status: 429 } } }), 60_000);
  assert.equal(config.refetchInterval({ state: { error: { status: 403 } } }), false);
  assert.deepEqual(pendingStudents(scope, classId, { ...valid, isError: true }), []);
  assert.equal(joinRequestOptions({ ...scope, role: 'student' }, client, classId).enabled, false);
  assert.equal(joinRequestOptions(scope, client, undefined).enabled, false);
  assert.deepEqual((await client.roster(classId)).items, []);
  const read = async () => config.queryFn({ signal: new AbortController().signal, pageParam: null });
  const requests = { isSuccess: true, data: { pages: [await read()], pageParams: [null] } };
  assert.deepEqual(pendingStudents(scope, classId, requests), [person]);
  const refreshed = [];
  const queries = { invalidateQueries: ({ queryKey }) => refreshed.push(queryKey) };
  await approveClassRequests({ scope, client, classId, requests, queries, commandId, review });
  assert.equal(refreshes, 1);
  assert.ok(refreshed.some(key => key[2] === 'class-join-requests' && key[4] === classId));
  assert.ok(refreshed.some(key => key[2] === 'classroom-home'));
  assert.ok(refreshed.every(key => key[1] === scope.personId && key[3] === scope.workspaceId));
  assert.deepEqual((await read()).items, []);
  assert.equal((await client.roster(classId)).items[0].enrollmentId, enrollmentId);
});

test('a stale, incomplete, inaccessible or other-class page cannot approve anyone', async () => {
  let writes = 0;
  const client = { approveJoinRequests: async () => { writes++; return response; } };
  for (const flags of [{ isPaused: true }, { isFetching: true }, { isError: true }, { isSuccess: false },
    { hasNextPage: true }, { data: { pages: [] } }, { data: { pages: [{ ...pending, classId: enrollmentId }] } },
    { data: { pages: [{ ...pending, workspaceId: 'other' }] } }, { data: { pages: [{ ...pending, uid: 'other' }] } },
    { data: { pages: [{ ...pending, nextAfter: enrollmentId }] } }, { data: { pages: [pending, pending] } }]) {
    await assert.rejects(approveClassRequests({ scope, client, classId, commandId, review, requests: { ...valid, ...flags } }));
  }
  assert.equal(writes, 0);
  for (const receipt of [{ ...response, commandId: enrollmentId }, { ...response, state: 'pending' }, { ...response, approved: -1 },
    { ...response, approved: 0 }, { ...response, approved: 2 }]) {
    await assert.rejects(approveClassRequests({ scope, classId, commandId, requests: valid, review,
      client: classroomClient(scope, () => true, () => scope.personId, async () => receipt) }), { status: 503 });
  }
  for (const page of [{ ...pending, classId: enrollmentId }, { ...pending, nextAfter: commandId },
    { ...pending, items: [person, person] }]) {
    const config = joinRequestOptions(scope, { joinRequests: async () => page }, classId);
    await assert.rejects(config.queryFn({ pageParam: null }), /Invalid join requests/);
  }
});

test('a poll replacing a reviewed request cannot change the command, even at the same count', async () => {
  const sent = [];
  const client = classroomClient(scope, () => true, () => scope.personId, async (_, options) => {
    sent.push(options.body);
    throw Object.assign(Error('Lost receipt'), { status: 503 });
  });
  const first = { ...pending, nextAfter: enrollmentId };
  const second = { ...pending, items: [{ ...person, enrollmentId: classId }] };
  const reviewed = reviewSelection(joinList(scope, classId, {
    ...valid, data: { pages: [first, second], pageParams: [null, enrollmentId] },
  }), [enrollmentId, classId]);
  assert.ok(Object.isFrozen(reviewed));
  const submit = page => approveClassRequests({ scope, client, classId, commandId, review: reviewed,
    requests: { ...valid, data: { pages: [first, page], pageParams: [null, enrollmentId] } } });
  await assert.rejects(submit(second), { status: 503 });
  await assert.rejects(submit({ ...second, items: [{ ...person, enrollmentId: commandId }] }), /Join requests changed/);
  await assert.rejects(submit(second), { status: 503 });
  assert.deepEqual(sent, Array(2).fill({ version: 1, commandId, enrollmentIds: [enrollmentId, classId] }));
});

test('large queues stop at a complete batch and resume with the next review', async () => {
  const ids = Array.from({ length: 501 }, (_, index) =>
    index.toString(16).padStart(8, '0') + '-ab57-4c8c-9b9e-34dc24252be4');
  const pages = Array.from({ length: 25 }, (_, i) => ({
    ...pending, items: ids.slice(20 * i, 20 * i + 20).map(enrollmentId => ({ ...person, enrollmentId })),
    nextAfter: ids[20 * i + 19],
  }));
  const batch = rows => joinList(scope, classId, { ...valid, hasNextPage: Boolean(rows.at(-1).nextAfter),
    data: { pages: rows, pageParams: rows.map((_, i) => rows[i - 1]?.nextAfter ?? null) } });
  const partial = batch(pages.slice(0, -1));
  assert.deepEqual(reviewSelection(partial, [ids[0]]).ids, [ids[0]]);
  assert.equal(reviewSelection(partial, [ids[480]]), null);
  assert.deepEqual(reviewSelection(batch(pages), ids.slice(0, 500)).ids, ids.slice(0, 500));
  const next = batch([{ ...pending, items: [{ ...person, enrollmentId: ids[500] }] }]);
  assert.deepEqual(reviewSelection(next, [ids[500]]).ids, [ids[500]]);
});

test('a conflicting approval in another tab reloads the roster and requests instead of reporting success', async t => {
  const before = globalThis.window;
  globalThis.window = new EventTarget();
  t.after(() => { if (before === undefined) delete globalThis.window; else globalThis.window = before; });
  const refreshed = [];
  const queries = { invalidateQueries: ({ queryKey }) => refreshed.push(queryKey) };
  const client = classroomClient(scope, () => true, () => scope.personId, async () => {
    throw Object.assign(Error('Stale review'), { status: 409, code: 'join_requests_changed' });
  });
  await assert.rejects(approveClassRequests({ scope, classId, commandId, review, requests: valid, queries, client }), { status: 409 });
  assert.ok(refreshed.some(key => key[2] === 'class-join-requests' && key[4] === classId));
  assert.ok(refreshed.some(key => key[2] === 'class-roster-preview' && key[4] === classId));
});

test('only a teacher can send a reviewed batch of unique enrollment IDs and confirm its exact count', async () => {
  const sent = [];
  const clientFor = role => classroomClient({ ...scope, role }, () => true, () => scope.personId, async (_, options) => {
    sent.push(options.body);
    return response;
  });
  const client = clientFor('teacher');
  for (const enrollmentIds of [null, undefined, [], [enrollmentId, enrollmentId], ['invalid'],
    Array.from({ length: 501 }, () => crypto.randomUUID())]) {
    await assert.rejects(client.approveJoinRequests(classId, { commandId, enrollmentIds }));
  }
  await assert.rejects(clientFor('student').approveJoinRequests(classId, { commandId, enrollmentIds: [enrollmentId] }));
  assert.deepEqual(sent, []);
  await assert.rejects(client.approveJoinRequests(classId, { commandId, enrollmentIds: [enrollmentId, classId] }), { status: 503 });
});

test('manual refresh only rechecks the current teacher’s active request list and respects backoff', () => {
  const calls = [];
  const queries = { refetchQueries: (...args) => calls.push(args) };
  refreshJoinRequests(queries, { ...scope, role: 'student' }, classId);
  refreshJoinRequests(queries, scope, undefined);
  assert.equal(calls.length, 0);
  refreshJoinRequests(queries, scope, classId);
  assert.equal(calls.length, 1);
  const [[filter, options]] = calls;
  assert.deepEqual(filter.queryKey, joinRequestOptions(scope, {}, classId).queryKey);
  assert.equal(filter.type, 'active');
  assert.equal(filter.exact, true);
  assert.equal(filter.predicate({ state: { error: { status: 429 } } }), false);
  assert.equal(filter.predicate({ state: { error: { status: 403 } } }), true);
  assert.equal(options.cancelRefetch, false);
});

test('approval and class copy guidance is available in each classroom language', () => {
  for (const key of ['Review requests', 'Approve {number} requests', 'Approve 1 request',
    'We couldn’t approve the request. Review the list or contact support.',
    'Join requests changed. Review the list again.',
    'Live documents stay in the original class. Attach them again before publishing.']) {
    const values = { number: 25 };
    assert.equal(classroomCopy('en')(key, values), key.replace('{number}', '25'));
    assert.match(classroomCopy('hi')(key, values), /\p{Script=Devanagari}/u);
    assert.match(classroomCopy('bn')(key, values), /\p{Script=Bengali}/u);
  }
});

test('external class changes refresh only pending memberships, assignment lists, submitted work and review queues', () => {
  const base = { classId, role: 'student', tab: 'assignments', online: true, view: { data: { detail: {} } } };
  const student = { role: 'learner', submission: { state: 'submitted' } };
  assert.equal(classroomRefreshDelay(base), 8_000);
  for (const role of ['student', 'professional']) {
    assert.equal(classroomRefreshDelay({ ...base, role, view: { data: { submission: student } } }), 8_000);
    for (const change of [{ draft: {} }, { reviewDraft: {} }, { submission: { state: 'returned' } }]) {
      assert.equal(classroomRefreshDelay({ ...base, role, view: { data: { submission: { ...student, ...change } } } }), false);
    }
  }
  assert.equal(classroomRefreshDelay({ ...base, role: 'teacher', tab: 'review', view: { data: { queue: {} } } }), 8_000);
  assert.equal(classroomRefreshDelay({ ...base, classId: null, view: { data: { list: { pending: [person] } } } }), 8_000);
  for (const options of [{ prepare: true }, { online: false }, { tab: 'library' }, { role: 'teacher' }, { view: null },
    { view: { retry: true, data: {} } }, { view: { data: { assignment: {} } } }, { view: { data: { study: {} } } },
    { view: { data: { submission: { ...student, draft: {} } } } },
    { view: { data: { submission: { ...student, submission: { state: 'returned' } } } } },
    { role: 'teacher', tab: 'review', view: { data: { queue: {}, submission: { reviewDraft: {} } } } }]) {
    assert.equal(classroomRefreshDelay({ ...base, ...options }), false);
  }
});

test('a visible page schedules a single read, pauses while hidden and stops on cleanup', () => {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const timers = new Map();
  const host = Object.assign(new EventTarget(), {
    setTimeout(fn, ms) { timers.set(fn, ms); return fn; },
    clearTimeout(key) { timers.delete(key); },
  });
  let calls = 0;
  const stop = scheduleClassroomRefresh(8_000, () => calls++, { page, host });
  assert.deepEqual([...timers.values()], [8_000]);
  page.visibilityState = 'hidden';
  page.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.size, 0);
  page.visibilityState = 'visible';
  page.dispatchEvent(new Event('visibilitychange'));
  host.dispatchEvent(new Event('focus'));
  assert.deepEqual([...timers.values()], [250]);
  [...timers.keys()][0]();
  host.dispatchEvent(new Event('focus'));
  assert.equal(timers.size, 0);
  assert.equal(calls, 1);
  stop();
  const cleanup = scheduleClassroomRefresh(8_000, () => calls++, { page, host });
  cleanup();
  host.dispatchEvent(new Event('focus'));
  assert.equal(timers.size, 0);
});

test('student editors keep their own draft until an authoritative denial, then stop checking', async () => {
  const timers = [];
  const errors = [];
  const client = { detail: async (room, after, signal) => {
    assert.equal(signal.aborted, false);
    assert.equal(room, classId);
    assert.equal(after, null);
    if (errors.length) throw errors.shift();
    return { assignments: [{ title: 'Server content must never replace an open draft' }] };
  } };
  const schedule = (ms, read) => {
    timers.push({ ms, read });
    return () => { timers.length = 0; };
  };
  const denials = [];
  const stop = watchClassroomAccess(client, classId, error => denials.push(error.status), schedule);
  assert.equal(timers[0].ms, 8_000);
  await timers.shift().read();
  assert.equal(timers[0].ms, 8_000);
  for (const [status, delay] of [[503, 30_000], [429, 60_000]]) {
    errors.push({ status });
    await timers.shift().read();
    assert.equal(timers[0].ms, delay);
  }
  assert.deepEqual(denials, []);
  errors.push({ status: 404 });
  await timers.shift().read();
  assert.deepEqual(denials, [404]);
  assert.equal(timers.length, 0);
  stop();
});

test('a late denial from a previous room cannot affect a new classroom', async () => {
  let run;
  let finish;
  let denied = false;
  const client = { detail: () => new Promise((resolve, reject) => { finish = reject; }) };
  const stop = watchClassroomAccess(client, classId, () => { denied = true; }, (_, callback) => {
    run = callback;
    return () => {};
  });
  const pendingRead = run();
  stop();
  finish({ status: 403 });
  await pendingRead;
  assert.equal(denied, false);
});

test('teacher removal sends a scoped command and the learner client respects the next denial', async () => {
  let removed = false;
  const teacher = classroomClient(scope, () => true, () => scope.personId, async (path, options) => {
    assert.equal(path, '/workspaces/school/classes/' + classId + '/roster/' + enrollmentId + '/revoke');
    assert.equal(options.method, 'POST');
    assert.deepEqual(options.body, { commandId, version: 1 });
    removed = true;
    return { ...envelope, commandId, id: enrollmentId, state: 'revoked' };
  });
  const student = classroomClient({ personId: 'student', role: 'student', workspaceId: 'pupil' }, () => true, () => 'student',
    async path => {
      assert.equal(path, '/workspaces/pupil/classes/' + classId);
      if (removed) throw Object.assign(Error('Unavailable'), { status: 404 });
      throw Error('Unexpected read before removing');
    });
  const receipt = await teacher.revoke(classId, enrollmentId, { commandId });
  assert.equal(receipt.state, 'revoked');
  await assert.rejects(student.detail(classId), { status: 404 });
});

test('a denial cancels a same-room read before it can restore data, without touching another room', () => {
  const controller = new AbortController();
  const reading = { current: { key: 'room-a', controller } };
  cancelDeniedRead(reading, 'room-b');
  assert.equal(controller.signal.aborted, false);
  cancelDeniedRead(reading, 'room-a');
  assert.equal(controller.signal.aborted, true);
  assert.equal(reading.current, null);
  cancelDeniedRead(reading, 'room-a');
});

test('temporary failures back off before reloading a read-only view and tab focus respects that deadline', () => {
  const base = { classId, role: 'student', tab: 'assignments', online: true };
  const view = { retry: true, failure: { status: 503 }, data: { detail: {} } };
  assert.equal(classroomRefreshDelay({ ...base, view }), 30_000);
  assert.equal(classroomRefreshDelay({ ...base, view: { ...view, data: { assignment: {} } } }), false);
  assert.equal(classroomBackoff({ status: 429, retryAt: 100_000 }, 10_000), 90_000);
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const timers = new Map();
  const host = Object.assign(new EventTarget(), {
    setTimeout(fn, ms) { timers.set(fn, ms); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
  });
  const stop = scheduleClassroomRefresh(60_000, () => assert.fail('early refresh'), { page, host, backoff: true });
  host.dispatchEvent(new Event('focus'));
  assert.equal(timers.size, 1);
  assert.ok([...timers.values()][0] > 55_000);
  stop();
  assert.equal(timers.size, 0);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement } from 'react';
import { classroomClient } from '../src/services/classroomClient.js';
import { InfiniteQueryObserver, QueryClient } from '@tanstack/react-query';
import { joinRequestOptions, refreshJoinRequests, useJoinApproval } from '../src/components/dashboard/classJoinRequests.js';
import { screenRoot, screenServer } from './helpers/reactScreen.mjs';

const scope = { personId: 'teacher', workspaceId: 'school', role: 'teacher' };
const classId = crypto.randomUUID();
const [a, b] = [crypto.randomUUID(), crypto.randomUUID()].sort();
const envelope = { version: 1, uid: scope.personId, workspaceId: scope.workspaceId, role: scope.role };
const row = enrollmentId => ({ enrollmentId, name: 'Sam', device: 'phone', requestedAt: '2026-12-24T10:00:00Z' });
const page = ids => ({ ...envelope, classId, approvalMode: 'reviewed_ids', nextAfter: null, items: ids.map(row) });
const failure = status => Object.assign(Error('Service failure'), { status });

async function mount(t, sharedQueries) {
  const server = await screenServer({});
  t.after(() => server.close());
  const { useClassroomCommand } = await server.ssrLoadModule('/src/hooks/useClassroomCommand.js');
  const root = screenRoot(t);
  const state = { sent: [], reads: [], pending: [a], active: [], completed: 0, refreshed: [], removed: [], resets: 0 };
  const queries = sharedQueries ?? {
    invalidateQueries({ queryKey }) { state.refreshed.push(queryKey); },
    resetQueries() { state.resets++; },
    removeQueries({ queryKey }) { state.removed.push(queryKey); },
  };
  const client = classroomClient(scope, () => true, () => scope.personId, async (path, { body, signal }) => {
    if (body) {
      state.sent.push(body);
      if (state.post) return state.post(body);
      state.active = body.enrollmentIds;
      state.pending = state.pending.filter(id => !state.active.includes(id));
      return { ...envelope, commandId: body.commandId, id: classId, state: 'joined', approved: state.active.length };
    }
    state.reads.push(signal);
    if (state.readError) throw state.readError;
    if (path.endsWith('/roster')) return { ...page(state.active),
      items: state.active.map(id => ({ ...row(id), joinedAt: row(id).requestedAt })) };
    return page(state.pending);
  });
  function Harness({ requests, id }) {
    const action = useClassroomCommand();
    state.approval = useJoinApproval({ scope, classId: id, client, action, queries, requests, onApproved: () => state.completed++ });
    return null;
  }
  let revision = 0;
  state.show = (ids, change = {}, flags = {}) => act(async () => {
    state.pending = ids;
    const requests = { isSuccess: true, dataUpdatedAt: ++revision, data: {
      pageParams: [null], pages: [{ ...page(ids), ...change }],
    }, ...flags };
    root.render(createElement(Harness, { requests, id: change.classId ?? classId }));
  });
  state.go = (name, ...args) => act(async () => { await state.approval[name](...args); });
  state.review = async () => { await state.go('toggle', a); await state.go('submit'); };
  await state.show([a]);
  return state;
}

test('explicit review freezes one selected student through a poll and a double click', async t => {
  const m = await mount(t);
  assert.deepEqual(m.approval.checkedIds, []);
  assert.equal(m.approval.canSubmit, false);
  await m.go('submit');
  await m.review();
  await m.go('back');
  assert.deepEqual(m.approval.checkedIds, [a]);
  await m.go('cancel');
  assert.deepEqual(m.approval.checkedIds, []);
  await m.review();
  await m.show([a, b]);
  assert.deepEqual(m.approval.review.ids, [a]);
  assert.deepEqual(m.sent, []);
  await act(async () => { await Promise.all([m.approval.submit(), m.approval.submit()]); });
  assert.equal(m.sent.length, 1);
  assert.deepEqual(m.sent[0].enrollmentIds, [a]);
  assert.deepEqual(m.pending, [b]);
  assert.equal(m.completed, 1);
  assert.equal(m.resets, 1);
  assert.ok(m.refreshed.some(key => key[2] === 'classroom-home'));
});

test('select shown is a snapshot, stale choices cannot be revived and legacy lists never write', async t => {
  const m = await mount(t);
  await m.go('toggleShown');
  await m.show([a, b]);
  assert.deepEqual(m.approval.checkedIds, [a]);
  await m.go('toggleShown');
  assert.deepEqual(m.approval.checkedIds, [a, b]);
  await m.go('toggleShown');
  assert.deepEqual(m.approval.checkedIds, []);
  await m.review();
  await m.show([b]);
  await m.show([a]);
  assert.equal(m.approval.review, null);
  assert.deepEqual(m.approval.checkedIds, []);
  await m.review();
  await m.show([a], { approvalMode: undefined });
  await m.go('submit');
  assert.equal(m.approval.canSubmit, false);
  assert.equal(m.sent.length, 0);
});

test('lost receipt needs a read before an identical explicit retry and conflict needs a fresh list', async t => {
  const m = await mount(t);
  m.post = () => { throw failure(503); };
  await m.review();
  await m.go('submit');
  assert.equal(m.approval.phase, 'unconfirmed');
  await m.go('submit');
  assert.equal(m.sent.length, 1);
  m.readError = failure(503);
  await m.go('check');
  assert.equal(m.approval.phase, 'unconfirmed');
  m.readError = null;
  await m.go('check');
  assert.equal(m.approval.phase, 'retry');
  assert.equal(m.sent.length, 1);
  m.post = () => { throw failure(409); };
  await m.go('submit');
  assert.deepEqual(m.sent[1], m.sent[0]);
  assert.equal(m.approval.review, null);
  assert.equal(m.approval.notice, 'Join requests changed. Review the list again.');
  await m.review();
  assert.equal(m.approval.canSubmit, false);
  await m.show([a]);
  m.post = () => { throw failure(400); };
  await m.review();
  await m.go('submit');
  assert.notEqual(m.sent[2].commandId, m.sent[0].commandId);
  assert.equal(m.approval.notice, 'We couldn’t approve the request. Review the list or contact support.');
  await m.go('submit');
  assert.equal(m.sent.length, 3);
  assert.equal(m.completed, 0);
});

test('a lost response after admission is reconciled without a second command', async t => {
  const m = await mount(t);
  m.post = () => { throw failure(503); };
  await m.review();
  await m.go('submit');
  await m.show([]);
  m.active = [a];
  await m.go('check');
  assert.equal(m.completed, 1);
  assert.equal(m.sent.length, 1);
  assert.equal(m.approval.phase, 'select');
});

test('a valid receipt followed by a failed read never offers another write', async t => {
  const m = await mount(t);
  m.readError = failure(503);
  await m.review();
  await m.go('submit');
  assert.equal(m.completed, 0);
  assert.equal(m.approval.phase, 'unconfirmed');
  m.readError = null;
  m.active = [];
  m.pending = [a];
  await m.go('check');
  assert.equal(m.approval.phase, 'select');
  assert.equal(m.completed, 0);
  assert.equal(m.sent.length, 1);
});



test('a denied command clears names and scoped cache immediately', async t => {
  const m = await mount(t);
  m.post = () => { throw failure(403); };
  await m.review();
  await m.go('submit');
  assert.deepEqual(m.approval.list.rows, []);
  assert.deepEqual(m.approval.checkedIds, []);
  assert.equal(m.removed[0][1], scope.personId);
  assert.equal(m.removed[0][4], classId);
});

test('a different class cannot inherit a late receipt or selected names', async t => {
  const m = await mount(t);
  const deferred = Promise.withResolvers();
  m.post = () => deferred.promise;
  await m.review();
  let pending;
  await act(async () => { pending = m.approval.submit(); });
  await m.show([a], { classId: crypto.randomUUID() });
  assert.deepEqual(m.approval.checkedIds, []);
  await act(async () => {
    deferred.resolve({ ...envelope, commandId: m.sent[0].commandId, id: classId, state: 'joined', approved: 1 });
    await pending;
  });
  assert.equal(m.completed, 0);
  assert.equal(m.reads.length, 0);
});

test('a denial in one view clears both current observers and ignores a late list read', async t => {
  const queries = new QueryClient();
  const deferred = Promise.withResolvers();
  const options = joinRequestOptions(scope, { joinRequests: () => deferred.promise }, classId);
  queries.setQueryData(options.queryKey, { pageParams: [null], pages: [page([a])] });
  const views = [new InfiniteQueryObserver(queries, options), new InfiniteQueryObserver(queries, options)];
  for (const view of views) {
    t.after(view.subscribe(() => {}));
    assert.equal(view.getCurrentResult().data.pages[0].items.length, 1);
  }
  const m = await mount(t, queries);
  m.post = () => { throw failure(403); };
  await m.review();
  await m.go('submit');
  deferred.resolve(page([a]));
  await deferred.promise;
  await new Promise(resolve => setImmediate(resolve));
  for (const view of views) assert.deepEqual(view.getCurrentResult().data?.pages ?? [], []);
});

test('an uncertain decision on a downgraded server leaves current requests readable', async t => {
  const m = await mount(t);
  m.post = () => { throw failure(503); };
  await m.review();
  await m.go('submit');
  await m.show([a, b], { approvalMode: undefined });
  assert.equal(m.approval.phase, 'select');
  assert.equal(m.approval.list.mode, 'readOnly');
  assert.equal(m.approval.list.rows.length, 2);
  assert.equal(m.approval.review, null);
  assert.equal(m.approval.canSubmit, false);
  await m.go('submit');
  assert.equal(m.sent.length, 1);
});

test('a wrong count is unconfirmed and retry delays block manual status checks', async t => {
  const m = await mount(t);
  m.post = body => ({ ...envelope, commandId: body.commandId, id: classId, state: 'joined', approved: 2 });
  await m.review();
  await m.go('submit');
  assert.equal(m.completed, 0);
  m.readError = Object.assign(failure(429), { retryAt: Date.now() + 5000 });
  await m.go('check');
  const before = m.reads.length;
  await m.go('check');
  await m.go('submit');
  assert.equal(m.reads.length, before);
  assert.equal(m.sent.length, 1);
  let reads = 0;
  const options = joinRequestOptions(scope, { joinRequests: async () => { reads++; return page([a]); } }, classId);
  const query = { state: {} };
  assert.equal(options.refetchOnWindowFocus(query), false);
  assert.equal(options.refetchOnReconnect(query), false);
  assert.equal(options.refetchOnMount(query), false);
  assert.ok(options.refetchInterval(query) <= 5000);
  refreshJoinRequests({ refetchQueries: () => reads++ }, scope, classId);
  await assert.rejects(options.queryFn({ signal: new AbortController().signal, pageParam: null }), { status: 429 });
  assert.equal(reads, 0);
  assert.equal(joinRequestOptions(scope, {}, crypto.randomUUID()).refetchOnWindowFocus(query), 'always');
});

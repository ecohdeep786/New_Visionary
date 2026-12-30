import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screenServer } from './helpers/reactScreen.mjs';
import { listPracticeQueue, listPracticeTracks, listRecentLearning, watchPracticeReview } from '../src/services/connectedLearning.js';

function watch(t, pages) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100000 });
  globalThis.document = { visibilityState: 'visible' };
  t.after(() => { delete globalThis.document; });
  const requests = [];
  const cancel = watchPracticeReview(pages, () => requests.push(Date.now()));
  return { requests, cancel };
}
const track = (ms, state = 'completed') => ({ dueAt: new Date(ms).toISOString(), state });

test('KAN-70 a scheduled refresh cannot return learning records after an account change', async () => {
  for (const load of [listPracticeQueue, listPracticeTracks, listRecentLearning]) {
    let uid = 'original';
    const request = async (_, { beforeSend }) => {
      beforeSend();
      uid = 'changed';
      assert.throws(beforeSend, { status: 401 });
      return {};
    };
    await assert.rejects(load(uid, { workspaceId: 'private', currentAccount: () => uid, request }), { status: 401 });
  }
});

test('KAN-70 a future review refreshes once at the earliest completed track across pages', t => {
  const { requests } = watch(t, [{ tracks: [track(300000), track(95000, 'needs_review')] },
    { tracks: [track(150000), { state: 'in_progress' }] }]);
  t.mock.timers.tick(49999);
  assert.deepEqual(requests, []);
  t.mock.timers.tick(1);
  assert.deepEqual(requests, [150000]);
  t.mock.timers.tick(400000);
  assert.equal(requests.length, 1);
});

test('KAN-70 a hidden page leaves the due check to its existing focus refetch', t => {
  const { requests } = watch(t, [{ tracks: [track(130000)] }]);
  document.visibilityState = 'hidden';
  t.mock.timers.tick(60000);
  assert.deepEqual(requests, []);
});

test('KAN-70 replacing a workspace cancels the old scheduled request', t => {
  const { requests, cancel } = watch(t, [{ tracks: [track(120000)] }]);
  cancel();
  t.mock.timers.tick(60000);
  assert.deepEqual(requests, []);
});

test('KAN-70 a clock ahead of the server never triggers a tight refetch loop', t => {
  const { requests } = watch(t, [{ tracks: [track(99000)] }]);
  t.mock.timers.tick(29999);
  assert.deepEqual(requests, []);
  t.mock.timers.tick(1);
  assert.equal(requests.length, 1);
});

test('KAN-70 no schedule is invented for already due, unfinished or empty records', t => {
  const { requests } = watch(t, [{ tracks: [] }, { tracks: [track(160000, 'needs_review'), { state: 'not_started' }] }]);
  t.mock.timers.tick(600000);
  assert.deepEqual(requests, []);
});

test('KAN-70 Practice tracks label confirmed review dates in each interface language', async t => {
  const server = await screenServer({
    'lib/AuthContext.jsx': 'export const useAuth=()=>({account:{id:"student"}});',
    'hooks/ConnectedWorkspaceProvider.jsx': 'export const useConnectedWorkspace=()=>({active:{id:"personal",isPersonal:true,role:"OWNER"},status:"ready"});',
    'api/firebase/authAdapter.js': 'export const firebaseAuth={currentProfile:()=>({id:"student"})};',
  });
  t.after(() => server.close());
  const { default: Tracks } = await server.ssrLoadModule('/src/components/dashboard/ConnectedPracticeTracks.jsx');
  const cache = new QueryClient();
  t.after(() => cache.clear());
  const dueAt = '2026-12-30T23:45:00.000Z';
  const topic = { title: 'Algebra', topicId: 'algebra', subjectId: 'math', subject: 'Math',
    state: 'needs_review', sessionId: 'session', round: 1, total: 1, evidence: [], dueAt };
  cache.setQueryData(['account', 'student', 'practice-tracks', 'personal'], {
    pages: [{ tracks: [topic], nextCursor: null }], pageParams: [null],
  });
  for (const [locale, expected] of [['en', 'Review due'], ['hi', 'समीक्षा की तारीख'], ['bn', 'পর্যালোচনার তারিখ']]) {
    const html = renderToStaticMarkup(h(QueryClientProvider, { client: cache }, h(MemoryRouter, null, h(Tracks, { locale }))));
    assert.ok(html.includes(expected) && html.includes(dueAt), locale);
    assert.ok(!html.includes('{date}'));
  }
});

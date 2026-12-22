import assert from 'node:assert/strict';
import test from 'node:test';
import { checkedUsage, checkedWork, collectActivityPages, nextActivityPage, homeScope, loadActivity, matchesHome, recentWork, rememberApp, visitsKey, workPath } from '../src/lib/homeActivity.js';
import { homeActivityCopy } from '../src/lib/homeActivityCopy.js';

const id = 'bdf124f0-7785-4c2c-b6de-93c35173f1af';
const listId = '53abed64-355e-4b92-b436-bb9aa9ac4076';
const at = '2026-09-24T12:09:00.000Z';
const row = { app: 'notes', kind: 'note', name: 'Class journal', id, at, action: 'updated' };
const apps = [{ key: 'notes', available: true, to: '/dashboard/notes', label: 'Notes' }];

test('Home constructs routes for all Connect apps and never copies API URLs, tokens, previews or recipients', () => {
  for (const [app, kind] of Object.entries({
    documents: 'document', slides: 'slide', sheets: 'sheet', files: 'file', notes: 'note', canvas: 'canvas',
    projects: 'project', forms: 'form', calendar: 'event', tasks: 'task', messages: 'conversation', meetings: 'meeting',
  })) {
    const [item] = checkedWork([{ ...row, app, kind, listId, startsAt: at, to: 'https://example.test', secret: true }]);
    assert.ok(item.to.startsWith('/dashboard/' + app + '?'));
    assert.ok(item.to.includes(id));
    assert.equal(item.secret, undefined);
  }
  assert.deepEqual(checkedWork([null, { ...row, id: id + '&key=secret' }, { ...row, app: 'files' }, { ...row, at: 'bad' }]), []);
  assert.equal(workPath({ app: 'tasks', kind: 'task', id, listId }), '/dashboard/tasks?list=' + listId + '&task=' + id);
  assert.equal(workPath({ app: 'files', kind: 'folder', id }), '/dashboard/files?view=my&folder=' + id);
  assert.equal(workPath({ app: 'files', kind: 'folder', id, shared: true }), '/dashboard/files?view=shared&folder=' + id);
  assert.equal(workPath({ app: 'calendar', kind: 'event', id }), null);
});

test('Session app visits are distinct across accounts, workspaces and roles and collapse redundant launches', () => {
  const scope = homeScope('a', 'b', 'teacher');
  for (const other of [['a', 'b', 'student'], ['a', 'c', 'teacher'], ['b', 'b', 'teacher']])
    assert.notDeepEqual(visitsKey(scope), visitsKey(homeScope(...other)));
  const visited = rememberApp(rememberApp([], 'notes', at), 'notes', at);
  assert.equal(rememberApp(visited, 'unknown', at), visited);
  assert.deepEqual(visited, [{ app: 'notes', at }]);
  assert.equal(recentWork([], visited, apps)[0].to, apps[0].to);
  assert.deepEqual(recentWork([row], visited, apps), [row]);
  assert.equal(recentWork([], visited, []).length, 0);
});

test('Storage only reports a verified quota and handles overages without negative space', () => {
  assert.equal(checkedUsage({ limitBytes: -9, usedBytes: 2 }), null);
  assert.equal(checkedUsage({ limitBytes: 0, usedBytes: 0 }), null);
  assert.deepEqual(checkedUsage({ limitBytes: 10, usedBytes: 11 }), {
    limitBytes: 10, usedBytes: 11, remaining: 0, percent: 100, breakdown: null,
  });
  assert.equal(checkedUsage({ limitBytes: 12, usedBytes: 11, currentBytes: 7, historyBytes: 3, trashBytes: 1 }).breakdown.historyBytes, 3);
});

test('Search matches words across fields, punctuation, localized text and normalized Unicode', () => {
  assert.ok(matchesHome('lab   physics', 'Physics', 'First lab'));
  assert.ok(matchesHome('Å', 'Ångström'));
  assert.equal(matchesHome('class history', 'Class 9 Mathematics'), false);
  for (const language of ['hi', 'bn']) assert.notEqual(homeActivityCopy(language)('search'), homeActivityCopy('en')('search'));
});

test('A missing legacy endpoint permits a limited editor read. Access failures and cancelled requests never do', async () => {
  let reads = 0;
  const legacy = {
    activity: () => { throw { status: 404 }; },
    appList: async app => { reads++; return { app, items: app === 'notes' ? [{ ...row, updatedAt: at }] : [] }; },
  };
  const signal = new AbortController().signal;
  const result = await loadActivity(legacy, {}, signal);
  assert.equal(result.items[0].name, row.name);
  assert.equal(result.legacy, true);
  assert.equal(reads, 7);
  for (const status of [401, 403, 409, 429, 500])
    await assert.rejects(loadActivity({ ...legacy, activity: () => { throw { status }; } }, {}, signal), e => e.status === status);
  await assert.rejects(loadActivity(legacy, { q: 'private' }, signal));
  await assert.rejects(loadActivity(legacy, {}, AbortSignal.abort()));
  assert.equal(reads, 7);
});

test('Activity pages continue after a stable timestamp and never duplicate a record changed between requests', () => {
  const [item] = checkedWork([row]);
  const [other] = checkedWork([{ ...row, id: listId }]);
  const first = { items: [item], hasMore: true };
  const next = { items: [item, other], hasMore: false };
  assert.equal(nextActivityPage(first), [Date.parse(at), 'notes', id].join('~'));
  assert.equal(nextActivityPage(next), undefined);
  assert.deepEqual(collectActivityPages({ pages: [first, next] }), { items: [item, other], hasMore: false });
});

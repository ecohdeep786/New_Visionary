import assert from 'node:assert/strict';
import test from 'node:test';
import { canReadAppWork } from '../src/lib/recentAppWork.js';
import { workspaceFilesCopy } from '../src/lib/workspaceFilesCopy.js';
import { readingContext } from '../src/lib/learningSessionPresentation.js';
import { isHomePath, activitySources, editorReturnKey, checkedUsage, checkedWork, collectActivityPages, nextActivityPage, homeScope, loadActivity, matchesHome, recentUpdates, workPath } from '../src/lib/homeActivity.js';
import { homeActivityCopy } from '../src/lib/homeActivityCopy.js';

const id = 'bdf124f0-7785-4c2c-b6de-93c35173f1af';
const listId = '53abed64-355e-4b92-b436-bb9aa9ac4076';
const at = '2026-09-24T12:09:00.000Z';
const row = { app: 'notes', kind: 'note', name: 'Class journal', id, at, action: 'updated' };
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

test('Update cards keep only the newest return point per app, without changing search results', () => {
  const other = [
    { ...row, id: listId, name: 'More recent', at: '2026-09-24T12:10:00Z' },
    { ...row, app: 'files', kind: 'file', action: 'opened' },
    { ...row, app: 'slides', kind: 'slide', action: 'created' },
    { ...row, app: 'sheets', kind: 'sheet', action: 'commented' },
    { ...row, app: 'projects', kind: 'project', action: 'completed' },
  ];
  const items = checkedWork([row, ...other], false);
  const before = structuredClone(items);
  const cards = recentUpdates(items);
  assert.equal(cards[0].to, '/dashboard/notes?item=' + listId);
  assert.deepEqual(cards.map(item => item.app), ['notes', 'files', 'slides', 'sheets']);
  assert.deepEqual(items, before);
  assert.deepEqual(recentUpdates(['available', 'visited', 'unknown', null].map(action => ({ ...row, action }))), []);
  assert.deepEqual(recentUpdates([]), []);
  const scope = homeScope('a', 'b', 'teacher');
  for (const other of [['a', 'b', 'student'], ['a', 'c', 'teacher'], ['b', 'b', 'teacher']])
    assert.notEqual(scope, homeScope(...other));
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

test('A library change never replaces or outranks the viewer’s work', async () => {
  const result = await loadActivity({
    activity: () => { throw { status: 404 }; },
    appList: async app => ({ app, items: app === 'notes' ? [
      { ...row, shared: true, updatedAt: at, updatedBy: 'other', ownerUid: 'teacher' },
      { ...row, id: listId, shared: false, updatedAt: at, updatedBy: 'editor' },
    ] : [] }),
  }, {}, new AbortController().signal);
  assert.deepEqual(result.items.map(entry => entry.action), ['libraryUpdate', 'libraryUpdate']);
  assert.equal(result.items.find(entry => entry.id === id).shared, true);
  assert.ok(result.items.every(entry => !('updatedBy' in entry) && !('ownerUid' in entry)));
  const file = { ...row, app: 'files', kind: 'file', action: 'opened', at: '2026-09-23T11:00:00Z' };
  const rows = [...result.items, file, { ...row, action: 'available' }];
  assert.deepEqual(recentUpdates(rows).map(item => item.action), ['opened', 'libraryUpdate']);
  const mine = { ...row, at: '2026-09-23T10:00:00Z' };
  assert.deepEqual(recentUpdates([...rows, mine]), [file, mine]);
});

test('A legacy editor return needs current authorization and cannot override a newer change', () => {
  const scope = { personId: 'p', workspaceId: 'w', role: 'teacher' };
  for (const key of Object.keys(scope)) assert.notDeepEqual(editorReturnKey(scope), editorReturnKey({ ...scope, [key]: 'another' }));
  const editor = { id, at: '2026-09-24T12:10:00Z', name: 'Never use this title' };
  const item = { ...row, action: 'libraryUpdate' };
  const history = { isSuccess: true, data: { legacy: true, items: [item] } };
  assert.deepEqual(activitySources({ history, editor }), [{ ...item, action: 'opened', at: editor.at }]);
  assert.deepEqual(activitySources({ history, editor: { ...editor, id: listId } }), [item]);
  assert.deepEqual(activitySources({ history, editor: { id, at } }), [item]);
  assert.deepEqual(activitySources({ history, editor, blocked: true }), []);
  assert.deepEqual(activitySources({ history: { ...history, isError: true }, editor }), []);
  assert.deepEqual(activitySources({ history: { ...history, data: { items: [row] } }, editor }), [row]);
  assert.deepEqual(activitySources({ history: { ...history, data: { legacy: true, items: [] } }, editor }), []);
});

test('Account and storage scopes keep unverified files out of Home during failures and transitions', () => {
  const remote = { ...row, app: 'files', kind: 'file', name: 'Hosted' };
  const local = { ...remote, name: 'On this computer' };
  const ready = data => ({ isSuccess: true, data });
  const history = ready({ items: [remote, row] });
  const localHistory = ready({ items: [local] });
  const inputs = { history, localHistory, storage: ready({ computer: true }) };
  assert.deepEqual(activitySources(inputs), [row, local]);
  const unified = { ...inputs, computerMode: true, storage: ready({ computer: true, workspaceApps: true }) };
  assert.deepEqual(activitySources(unified), [remote, row]);
  assert.deepEqual(activitySources({ ...unified, computerMode: false }), [row]);
  assert.deepEqual(activitySources({ ...unified, storage: {} }), []);
  assert.deepEqual(activitySources({ ...inputs, computerMode: true }), []);
  assert.deepEqual(activitySources({ ...inputs, storage: {} }), [row]);
  assert.deepEqual(activitySources({ ...inputs, storage: ready({}) }), [remote, row]);
  assert.deepEqual(activitySources({ ...inputs, history: { isError: true } }), [local]);
  assert.deepEqual(activitySources({ ...inputs, blocked: true }), []);
  const error = { status: 404, code: 'files_unavailable' };
  for (const view of ['home', 'my', 'recent', 'trash', 'shared']) {
    assert.equal(canReadAppWork(error, { online: true, view }), ['home', 'my', 'recent'].includes(view));
  }
});

test('Home cards and the File finder have distinct, localized labels', () => {
  const drafts = { en: 'Question drafts', hi: 'प्रश्न के मसौदे', bn: 'প্রশ্নের খসড়া' };
  for (const lang of ['en', 'hi', 'bn']) {
    const home = homeActivityCopy(lang);
    const file = workspaceFilesCopy(lang);
    assert.ok(home('updates') && home('libraryUpdate'));
    assert.notEqual(home('updates'), file('Find in apps'));
    if (lang !== 'en') {
      assert.notEqual(home('updates'), 'Recent updates');
      assert.notEqual(file('Find in apps'), 'Find in apps');
    }
    assert.ok(home('openedIn', { app: 'File' }).includes('File'));
    assert.equal(home('askVisionary'), drafts[lang]);
  }
  assert.equal(homeActivityCopy('en')('updates'), 'Recent updates');
  assert.equal(homeActivityCopy('en')('storage'), 'Your Storage');
});

test('Every role Home address keeps the same search host and storage entry', () => {
  for (const path of ['/dashboard', '/dashboard/', '/dashboard/home', '/dashboard/home/']) assert.ok(isHomePath(path));
  for (const path of ['/dashboard/files', '/dashboard/home/file', '/dashboard/classes/', '/dashboards']) assert.equal(isHomePath(path), false);
});

test('A reading keeps the subject and chapter, without hiding unfamiliar source details', () => {
  assert.equal(readingContext({ title: 'The cell', subtitle: 'Science › Book › Biology › The cell' }), 'Science › Biology');
  assert.equal(readingContext({ title: 'Biology', subtitle: 'Science › Book › Biology' }), 'Science');
  assert.equal(readingContext({ title: 'The cell', subtitle: 'Science › Book › Biology' }), 'Science › Book › Biology');
  assert.equal(readingContext({ title: 'The cell' }), '');
});

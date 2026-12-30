import assert from 'node:assert/strict';
import test from 'node:test';
import {
  readOfflineDocument, readOfflineDocumentIndex, cacheOfflineDocument, setOfflineDocumentEnabled,
  readFormDraft, cacheFormDraft, clearFormDraft, readNoteLabels, cacheNoteLabels,
  readNoteFiredReminders, cacheNoteFiredReminders, cacheChatDrafts, readChatDrafts, readChatPreference,
} from '../src/services/continuityCache.ts';

const scope = { accountId: 'teacher', workspaceId: 'room', computer: true };
const otherScopes = [
  { ...scope, accountId: 'student' },
  { ...scope, workspaceId: 'different' },
  { ...scope, computer: false },
];
const id = 'sample-document';
const doc = { item: { id }, content: { title: 'Private lesson' } };
function device(t, initial = []) {
  const previous = globalThis.window;
  const values = new Map(initial);
  globalThis.window = { localStorage: {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  } };
  t.after(() => { if (previous === undefined) delete globalThis.window; else globalThis.window = previous; });
  return values;
}

test('a document copy needs an explicit choice, matching item, owner, workspace and provider', t => {
  device(t);
  assert.equal(cacheOfflineDocument(scope, id, doc), false);
  assert.equal(setOfflineDocumentEnabled(scope, id, true), true);
  assert.equal(cacheOfflineDocument(scope, id, { ...doc, item: { id: 'different' } }), false);
  assert.equal(cacheOfflineDocument(scope, id, doc), true);
  for (const other of otherScopes) {
    assert.equal(readOfflineDocument(other, id), null);
    assert.deepEqual(readOfflineDocumentIndex(other), []);
    assert.equal(setOfflineDocumentEnabled(other, id, false), true);
  }
  assert.deepEqual(readOfflineDocument(scope, id).content, doc.content);
  assert.deepEqual(readOfflineDocumentIndex(scope), [id]);
  assert.equal(setOfflineDocumentEnabled(scope, id, false), true);
  assert.equal(readOfflineDocument(scope, id), null);
  assert.equal(cacheOfflineDocument(scope, id, doc), false);
});

test('form responses, message drafts, labels and reminders cannot cross workspaces, providers or accounts', t => {
  device(t);
  assert.equal(cacheFormDraft(id, scope, { answers: { q: 'private' } }), true);
  assert.equal(cacheChatDrafts(scope, 'private message'), true);
  assert.equal(cacheNoteLabels(scope, ['Private label']), true);
  assert.equal(cacheNoteFiredReminders(scope, ['Reminder']), true);
  for (const other of otherScopes) {
    assert.deepEqual(readFormDraft(id, other).answers, {});
    assert.equal(clearFormDraft(id, other), true);
    assert.equal(readChatDrafts(other), '');
    assert.deepEqual(readNoteLabels(other), []);
    assert.deepEqual(readNoteFiredReminders(other), []);
  }
  assert.deepEqual(readFormDraft(id, scope).answers, { q: 'private' });
  assert.equal(readChatDrafts(scope), 'private message');
  assert.deepEqual(readNoteLabels(scope), ['Private label']);
  assert.deepEqual(readNoteFiredReminders(scope), ['Reminder']);
});

test('legacy entries stay intact and never attach to the current signed-in workspace', t => {
  const legacy = [
    ['visionary.docs.offline.index', JSON.stringify([id])],
    ['visionary.docs.offline.' + id, JSON.stringify(doc)],
    ['visionary-forms-draft:' + id + ':teacher', JSON.stringify({ answers: { q: 'private' } })],
    ['visionary-chat-drafts', '{"id":"private"}'],
    ['visionary:notes-labels', '["private"]'],
    ['visionary:notes-reminders-fired', '["private"]'],
  ];
  const values = device(t, legacy);
  for (const owner of [scope, ...otherScopes]) {
    assert.deepEqual(readOfflineDocumentIndex(owner), []);
    assert.equal(readOfflineDocument(owner, id), null);
    assert.deepEqual(readFormDraft(id, owner).answers, {});
    assert.equal(readChatDrafts(owner), '');
    assert.equal(readChatPreference('visionary-chat-drafts'), '');
    assert.deepEqual(readNoteLabels(owner), []);
    assert.deepEqual(readNoteFiredReminders(owner), []);
  }
  for (const bad of [undefined, {}, { ...scope, accountId: '' }, { ...scope, workspaceId: '' }, { ...scope, computer: 'true' }]) {
    assert.equal(setOfflineDocumentEnabled(bad, id, true), false);
    assert.equal(cacheFormDraft(id, bad, { answers: {} }), false);
    assert.equal(cacheChatDrafts(bad, 'message'), false);
    assert.equal(cacheNoteLabels(bad, ['private']), false);
  }
  assert.deepEqual([...values], legacy);
});

test('scope identifiers cannot collide when they include separators', t => {
  device(t);
  const one = { ...scope, accountId: 'room:student' };
  const two = { ...scope, accountId: 'room', workspaceId: 'student:room' };
  cacheChatDrafts(one, 'message');
  assert.equal(readChatDrafts(two), '');
});

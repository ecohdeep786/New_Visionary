import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classroomDocumentNote, classroomDocuments, classworkAnswer, liveClassroomTab, localDocumentAccount, reviewClassroomDocument } from '../src/services/classroomDocumentCopy.js';
import { documentCopyText } from '../src/lib/classroomDocumentCopyText.js';

const scope = { personId: 'teacher', workspaceId: 'personal', role: 'teacher' };
const profile = { id: scope.personId, identity: 'teacher', onboarding_complete: true, age_band: 'adult', email: 'teacher@example.test' };
const item = {
  id: '912ce3a9-f3e0-4796-a484-4cba489a26ae', name: 'Private planning',
  workspaceId: scope.workspaceId, ownerUid: scope.personId, createdBy: scope.personId, kind: 'document', app: 'documents',
  revision: 4, updatedAt: '2026-12-26T17:00:00.000Z', originKind: null, originId: null,
  trashedAt: null, shared: false, capability: 'owner',
};
const page = { app: 'documents', storageLocation: 'computer', workspaceApps: true, canShareLocally: true, items: [item] };
const block = text => ({ type: 'paragraph', runs: [{ text }] });
const detail = { app: 'documents', item, revision: 4, content: { blocks: [block('A paragraph')] }, capabilities: { share: true, manage: true } };
const read = (data, source = item) => reviewClassroomDocument({ detail: async () => data }, scope, source,
  new AbortController().signal, () => true);

test('only a confirmed local adult teacher or student with the matching profile can select a document', () => {
  assert.ok(localDocumentAccount(scope, profile, true));
  assert.ok(localDocumentAccount({ ...scope, role: 'student' }, { ...profile, identity: 'student' }, true));
  assert.ok(!localDocumentAccount(scope, profile, false));
  for (const change of [{ identity: 'student' }, { id: 'other' }, { email: null }, { age_band: 'minor' }, { age_band: undefined },
    { onboarding_complete: false }, { admission: { classification: 'minor' } }]) {
    assert.ok(!localDocumentAccount(scope, { ...profile, ...change }, true));
  }
  for (const change of [{ role: 'professional' }, { personId: '' }, { workspaceId: null }]) {
    assert.ok(!localDocumentAccount({ ...scope, ...change }, profile, true));
  }
  assert.deepEqual(classroomDocuments(page, scope), [item]);
  for (const change of [{ storageLocation: 'hosted' }, { storageLocation: undefined }, { workspaceApps: false },
    { canShareLocally: false }, { canShareLocally: undefined }, { app: 'notes' }, { items: null }, { pages: [page] }]) {
    assert.throws(() => classroomDocuments({ ...page, ...change }, scope));
  }
});

test('shared, stale, originated, trashed and ineligible documents are never copied', async () => {
  for (const change of [{ ownerUid: 'other' }, { createdBy: 'other' }, { workspaceId: 'other' }, { capability: 'editor' },
    { originKind: 'shortcut' }, { shared: true }, { trashedAt: item.updatedAt }, { kind: 'note' }, { id: 'invalid' }]) {
    const source = { ...item, ...change };
    assert.deepEqual(classroomDocuments({ ...page, items: [source] }, scope), []);
    await assert.rejects(read({ ...detail, item: source }, source));
  }
  for (const change of [{ name: 'Renamed' }, { revision: 5 }, { updatedAt: '2026-12-26T17:01:00.000Z' },
    { id: '912ce3a9-f3e0-4796-a484-4cba489a26ab' }]) {
    await assert.rejects(read({ ...detail, item: { ...item, ...change } }));
  }
  for (const change of [{ revision: 6 }, { app: 'forms' }, { capabilities: { share: false, manage: true } }]) {
    await assert.rejects(read({ ...detail, ...change }));
  }
});

test('only authored prose in the selected tab is eligible for a fixed classroom copy', async () => {
  const content = {
    title: 'Private title', header: 'Private header', blocks: [block('Outdated text')],
    inlineSuggestions: [{ blockId: 'pending', proposedRuns: [{ text: 'Proposal' }] }],
    tabs: [{ title: 'First', blocks: [
      { type: 'heading2', runs: [{ text: 'Study ' }, { text: 'guide', bold: true }] },
      { type: 'bullets', items: ['Read', { text: 'Discuss' }] },
      { ...block('Excluded'), id: 'pending' }, { ...block('Private'), hidden: true },
      { type: 'signature', signer: 'Sensitive' }, { type: 'code', code: 'Credentials' },
      { type: 'table', rows: [['Hidden merged cell']] }, { type: 'bookmark', url: 'https://example.test' },
      { type: 'paragraph', runs: [{ text: 'Secret', footnoteText: 'Not for class' }] },
      { type: 'paragraph', runs: [{ text: 'Private link', href: 'https://example.test' }] },
      { type: 'paragraph', runs: [{ text: 'https:' }, { text: '//example.test/private' }] },
      block('teacher@example.test'), block(item.id), block('/dashboard/files?link=secret'),
    ] }, { title: 'Other tab', blocks: [block('Different text')] }, { title: 'Hidden', hidden: true, blocks: [block('Private')] }],
  };
  const { tabs } = await read({ ...detail, content });
  assert.equal(tabs.length, 2);
  assert.equal(tabs[0].omitted, true);
  const expected = 'Study guide\nRead\nDiscuss';
  assert.equal(tabs[0].text, expected);
  assert.deepEqual(classroomDocumentNote(' Public label ', tabs[0].text), { kind: 'note', title: 'Public label', content: expected });
  assert.equal(classworkAnswer('Already saved', tabs[0].text), 'Already saved\n\n' + expected);
  assert.equal(tabs[1].text, 'Different text');
});

test('no background transfer, truncation, unsupported identifiers, links, or accidental replacement', async () => {
  const saved = await read(detail);
  assert.equal(saved.tabs[0].text, 'A paragraph');
  assert.equal(classworkAnswer('', 'New answer'), 'New answer');
  assert.equal(classworkAnswer('a '.repeat(1499), 'x'), null);
  assert.equal(classroomDocumentNote('Title', '日 '.repeat(3001)), null);
  assert.equal(classroomDocumentNote('Title', '日 '.repeat(3000)).content.length, 6000);
  for (const text of ['', ' ', item.id, 'https://example.test/', 'example.test', 'www.example.com/path',
    'test@example.invalid', 'file:///private', '/api/workspaces/private', '?ticket=secret', 'blob:local']) {
    assert.equal(classroomDocumentNote('Title', text), null);
    assert.equal(classroomDocumentNote(text, 'Body'), null);
    assert.equal(classworkAnswer('Original', text), null);
  }
  const controller = new AbortController();
  let active = true;
  await assert.rejects(reviewClassroomDocument({ detail: async () => { active = false; return detail; } },
    scope, item, controller.signal, () => active));
  await assert.rejects(reviewClassroomDocument({ detail: async () => { controller.abort(); return detail; } },
    scope, item, controller.signal, () => true));
});

test('a live selection cannot switch to a different tab, duplicate identity, private content or stale revision', () => {
  const chosen = { id: 'rain', title: 'Private planning', blocks: [block('Rain'), block('author@example.test')] };
  const other = { id: 'private', title: 'Notes', blocks: [block('Teacher only')] };
  const select = { documentId: item.id, revision: 4, tabIndex: 0 };
  const bound = { documentId: item.id, tabId: 'rain' };
  const view = (tabs, request = bound) => liveClassroomTab({ ...detail, content: { tabs } }, scope, request);
  const expected = { text: 'Rain', omitted: true, revision: 4, tabId: 'rain' };
  assert.deepEqual(view([{ ...other, hidden: true }, chosen], select), expected);
  assert.deepEqual(view([other, chosen]), expected);
  assert.equal(view([chosen], { ...select, revision: 3 }), null);
  assert.equal(view([chosen], { ...bound, documentId: 'other' }), null);
  for (const tabs of [[other], [chosen, { ...other, id: chosen.id }], [{ ...chosen, hidden: true }],
    [{ ...chosen, blocks: [block('mail@example.test')] }], [{ ...chosen, blocks: [block('x '.repeat(6500))] }]]) {
    assert.equal(view(tabs), null);
  }
});

test('document import labels use the selected classroom language', () => {
  const key = 'Add from Documents';
  assert.equal(documentCopyText('en', s => s)(key), key);
  assert.match(documentCopyText('hi', s => s)(key), /दस्तावेज़/);
  assert.match(documentCopyText('bn', s => s)(key), /ডকুমেন্ট/);
});

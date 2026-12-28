import assert from 'node:assert/strict';
import test from 'node:test';
import { suggestedMove } from '../src/lib/fileMoveSuggestion.js';
import { folderChoices } from '../src/lib/fileMoveReview.js';
import { workspaceFilesCopy } from '../src/lib/workspaceFilesCopy.js';

const scope = { accountId: 'me', workspaceId: 'my-space', parentId: 'lesson-plans' };
const file = Object.freeze({
  id: 'notes', name: 'Class 9B — Lab notes.pdf', kind: 'file', updatedAt: '2026-12-22T09:00:00Z',
  workspaceId: scope.workspaceId, ownerUid: scope.accountId, parentId: scope.parentId,
  capability: 'owner', shared: false, trashedAt: null,
});
const folder = Object.freeze({ ...file, name: 'Class 9B', kind: 'folder', id: 'destination' });

test('a proposal comes only from current siblings, for uploads and native schoolwork', () => {
  for (const kind of ['file', 'document', 'note', 'sheet', 'slide', 'canvas', 'form']) {
    const source = { ...file, kind };
    assert.deepEqual(suggestedMove([folder, source], scope), {
      item: source, folder, recent: false, key: JSON.stringify([source.id, folder.id]),
    });
  }
  assert.equal(suggestedMove([folder, file], { ...scope, parentId: null }), null);
  assert.ok(suggestedMove([{ ...folder, parentId: null }, { ...file, parentId: null }], { ...scope, parentId: null }));
  for (const kind of ['folder', 'shortcut', 'unknown', 'tasklist']) {
    assert.equal(suggestedMove([folder, { ...file, kind }], scope), null);
  }
});

test('never propose an inaccessible, expired, inherited, foreign or changed-scope pair', () => {
  const recent = [folder.id];
  const options = { ...scope, recent };
  for (const patch of [
    { workspaceId: 'other' }, { parentId: 'elsewhere' }, { ownerUid: 'another' },
    { shared: true }, { shared: undefined }, { capability: 'viewer' }, { capability: 'editor' },
    { trashedAt: file.updatedAt }, { trashedAt: undefined }, { id: '' },
  ]) {
    assert.equal(suggestedMove([{ ...file, ...patch }, folder], options), null);
    assert.equal(suggestedMove([file, { ...folder, ...patch }], options), null);
  }
  assert.equal(suggestedMove([file], options), null);
  assert.equal(suggestedMove([folder, file], { ...options, accountId: 'other' }), null);
  assert.equal(suggestedMove([folder, file], { ...options, workspaceId: 'other' }), null);
  assert.equal(suggestedMove([folder, { ...file, updatedAt: null }], options), null);
});

test('require an explicit whole-name prefix, including Hindi and Bengali', () => {
  for (const [destination, title] of [
    ['Class 9B', 'class_9B_week_1.md'], ['Physics', 'Physics.pdf'],
    ['गणित', 'गणित — अभ्यास.pdf'], ['গণিত', 'গণিত_অনুশীলন.pdf'],
    ['Café des sciences', 'Cafe\u0301 des sciences - notes.txt'],
  ]) assert.ok(suggestedMove([{ ...file, name: title }, { ...folder, name: destination }], scope));
  for (const [destination, title] of [
    ['Class 1', 'Class 10 lab.pdf'], ['Class 9', file.name], ['Chemistry', file.name],
    ['Class 9B', 'Homework Class 9B.pdf'], ['A', 'A task.txt'], ['2026', '2026 lab.txt'],
    ['Notes', 'Notes - taxes.txt'], ['New folder', 'New folder example.txt'],
    ['নতুন ফোল্ডার', 'নতুন ফোল্ডার_example.pdf'], ['नया फ़ोल्डर', 'नया फ़ोल्डर - गणित.pdf'],
    ['Physics', 'Physics\u202e - image.txt'],
  ]) assert.equal(suggestedMove([{ ...file, name: title }, { ...folder, name: destination }], scope), null);
});

test('recent destinations help rank candidates, never resolve duplicate or overlapping names', () => {
  const second = { ...folder, id: 'recent', name: 'Optics' };
  const more = { ...file, id: 'other-note', name: 'Optics review.pdf', updatedAt: '2026-12-21T09:00:00Z' };
  const recent = { ...scope, recent: [second.id, folder.id] };
  const items = Object.freeze([file, folder, second, more]);
  assert.equal(suggestedMove(items, scope).item, file);
  assert.equal(suggestedMove(items, recent).folder, second);
  assert.equal(suggestedMove(items, recent).recent, true);
  assert.equal(suggestedMove([file, folder, { ...second, name: 'CLASS-9B' }], recent), null);
  assert.equal(suggestedMove([file, folder, { ...second, name: 'Class 9B Lab' }], recent), null);
  assert.equal(suggestedMove([file, folder, { ...more, name: file.name }], recent), null);
});

test('a proposed nested folder is visible in Suggested without fabricating recency or bypassing other tabs', () => {
  const root = { id: scope.parentId, name: 'Unit plans', parentId: null };
  const folders = [root, folder];
  const options = {
    folders, byId: new Map(folders.map(row => [row.id, row])), blocked: new Set(),
    query: '', tab: 'suggested', recent: [], destination: folder.id,
  };
  const [choice] = folderChoices(options);
  assert.equal(choice.id, folder.id);
  assert.equal(choice.path, 'Unit plans / Class 9B');
  assert.equal(choice.recent, false);
  assert.equal(folderChoices({ ...options, tab: 'starred' }).length, 0);
  assert.equal(folderChoices({ ...options, query: 'astronomy' }).length, 0);
  assert.equal(folderChoices({ ...options, folders: [root] }).length, 1);
  assert.equal(folderChoices({ ...options, blocked: new Set([folder.id]) })[0].blocked, true);
});

test('all supported languages name both places and provide translated review, rejection and reasons', () => {
  for (const language of ['hi-IN', 'bn-IN']) {
    const t = workspaceFilesCopy(language);
    const label = t('Move “{name}” to “{folder}”?', { name: file.name, folder: folder.name });
    assert.ok(label.includes(file.name) && label.includes(folder.name) && !label.includes('{'));
    for (const key of ['Suggested move', 'Keep here', 'Review move', 'The file name starts with this folder’s name.',
      'The name matches a folder you used recently.', 'Suggestion dismissed', 'Undo']) assert.notEqual(t(key), key);
  }
});

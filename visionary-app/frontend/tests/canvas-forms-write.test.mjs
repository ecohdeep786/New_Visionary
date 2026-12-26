import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { editedFileName, flushWrites } from '../src/lib/editorWrites.js';

const source = app => readFileSync(new URL('../src/pages/dashboard/Workspace' + app + '.jsx', import.meta.url), 'utf8');

test('Canvas and Forms use acknowledged saves for back, keyboard shortcuts and explicit actions', () => {
  const canvas = source('Canvas');
  const forms = source('Forms');
  for (const editor of [canvas, forms]) {
    assert.match(editor, /flushWrites\(saving, dirty, commit/);
    assert.match(editor, /await saveNow\(\) && mounted\.current && !dirty\(\)/);
    assert.match(editor, /addEventListener\('beforeunload', protect\)/);
    assert.match(editor, /removeEventListener\('beforeunload', protect\)/);
    assert.match(editor, /event\.key\.toLowerCase\(\) [!=]== 's'/);
    assert.doesNotMatch(editor, /void saveNow\(\); setParams/);
  }
  assert.match(canvas, /onBack=\{backToBoards\}/);
  assert.match(canvas, /boardRef\.current = renamed\(boardRef\.current\)/);
  assert.match(forms, /aria-label=\{t\('Back to forms'\)\}[^>]+onClick=\{backToForms\}/);
  assert.match(forms, /if \(!await saveNow\(\) \|\| dirty\(\) \|\| !mounted\.current\) return;\s+await client\.trashItem/);
  assert.match(forms, /if \(!await saveNow\(\) \|\| !mounted\.current \|\| dirty\(\)\).*win\?\.close/);
});

test('a second edit during save keeps Back on the editor if that second write fails', async () => {
  const saving = { current: null };
  let draft = 'original', confirmed = '', attempts = 0, left = false;
  const dirty = () => draft !== confirmed;
  const save = () => flushWrites(saving, dirty, async () => {
    const snapshot = draft;
    await Promise.resolve();
    if (++attempts === 2) return false;
    confirmed = snapshot;
    return true;
  });
  const back = async () => { if (await save() && !dirty()) left = true; };
  const pending = save();
  draft = 'changed while saving';
  await back();
  assert.equal(await pending, false);
  assert.equal(confirmed, 'original');
  assert.equal(left, false);
  await back();
  assert.equal(confirmed, draft);
  assert.equal(left, true);
});

test('a title edit opts into atomic rename only for an acknowledged capable file', () => {
  const saved = { name: 'Event Feedback', title: 'Feedback' };
  const capabilities = { saveWithName: true };
  assert.equal(editedFileName(capabilities, saved, 'Feedback'), false);
  assert.equal(editedFileName(capabilities, saved, '  '), false);
  assert.equal(editedFileName(capabilities, saved, 'Event Feedback '), false);
  assert.equal(editedFileName({}, saved, 'Trip feedback'), false);
  assert.equal(editedFileName(capabilities, saved, 'Trip feedback'), true);
});

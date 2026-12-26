import test from 'node:test';
import assert from 'node:assert/strict';
import { flushAuthoring } from '../src/lib/sheetSlideWrite.js';

function fixture() {
  const ref = current => ({ current });
  const editor = {
    saving: ref(null), pendingTitle: ref(null), writable: ref(true), blocked: ref(false),
    current: ref({ title: 'Original', value: 1 }),
    committed: ref(JSON.stringify({ title: 'Original', value: 1 })),
  };
  const writes = [];
  editor.persist = async snapshot => {
    writes.push(snapshot);
    editor.committed.current = JSON.stringify(snapshot);
    return true;
  };
  editor.rename = async name => {
    editor.current.current = { ...editor.current.current, title: name };
    return true;
  };
  return { editor, writes };
}

test('Back joins autosave and waits for typing that arrived after the first request', async () => {
  const { editor, writes } = fixture();
  const save = editor.persist;
  const gate = Promise.withResolvers();
  editor.persist = async next => { await gate.promise; return save(next); };
  editor.current.current = { ...editor.current.current, value: 2 };
  const first = flushAuthoring(editor);
  editor.current.current = { ...editor.current.current, value: 3 };
  const back = flushAuthoring(editor);
  assert.equal(first, back);
  gate.resolve();
  assert.equal(await back, true);
  assert.deepEqual(writes.map(entry => entry.value), [2, 3]);
  assert.equal(editor.saving.current, null);
});

test('a blur rename cannot overwrite a later title or body change', async () => {
  const { editor, writes } = fixture();
  const gate = Promise.withResolvers();
  const rename = editor.rename;
  editor.rename = async name => { await gate.promise; return rename(name); };
  editor.pendingTitle.current = { name: 'First' };
  const pending = flushAuthoring(editor);
  editor.pendingTitle.current = { name: 'Second' };
  editor.current.current = { ...editor.current.current, value: 7 };
  const back = flushAuthoring(editor);
  assert.equal(pending, back);
  gate.resolve();
  assert.equal(await back, true);
  assert.deepEqual(writes.at(-1), { title: 'Second', value: 7 });
  assert.equal(editor.pendingTitle.current, null);
});

test('read-only exits never write, and dirty or conflicted edits cannot be discarded', async () => {
  const { editor, writes } = fixture();
  editor.writable.current = false;
  assert.equal(await flushAuthoring(editor), true);
  editor.current.current = { ...editor.current.current, value: 5 };
  assert.equal(await flushAuthoring(editor), false);
  editor.writable.current = true;
  editor.blocked.current = true;
  assert.equal(await flushAuthoring(editor), false);
  assert.equal(writes.length, 0);
  editor.blocked.current = false;
  editor.persist = async () => false;
  assert.equal(await flushAuthoring(editor), false);
});

test('failed rename holds navigation while other edits are persisted', async () => {
  const { editor, writes } = fixture();
  editor.pendingTitle.current = { name: 'Retry later' };
  editor.rename = async () => false;
  editor.current.current = { ...editor.current.current, value: 2 };
  assert.equal(await flushAuthoring(editor), false);
  assert.equal(writes[0].value, 2);
  assert.equal(editor.pendingTitle.current.name, 'Retry later');
});

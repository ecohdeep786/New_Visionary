import assert from 'node:assert/strict';
import test from 'node:test';
import { lessonCopyTitle, lessonExchange, lessonNotebook } from '../src/lib/privateLessonNotes.js';
import { guideClient } from '../src/services/guideClient.js';

const title = lessonCopyTitle('Cube volume', false);
const completed = { ready: true, method: 'guided', heard: 'What is volume?', lines: ['Space inside.', 'Use cubic units.'] };
const first = lessonExchange(completed);
const next = lessonExchange({ ...completed, heard: 'What about a cube?', lines: ['Multiply its three sides.'] });
const conflict = { status: 409 };

// Exercise the real Guide receipt checks. The transport can lose a response
// after a write has landed, independently of losing access before the next call.
function fixture() {
  const account = { version: 1, uid: 'owner', workspaceId: 'personal' };
  const base = '/personal/guide/conversations';
  const timestamp = '2026-12-01T00:00:00Z';
  const copies = new Map(), receipts = new Map(), calls = [];
  const control = { uid: account.uid, allowed: true, controller: new AbortController() };
  const client = guideClient(account.uid, account.workspaceId, () => control.uid, async (path, options) => {
    const result = respond(path, options);
    control.afterResponse?.(calls.length, result);
    return result;
  });
  function respond(path, options) {
    const { accountId, signal, body } = options;
    assert.equal(accountId, account.uid);
    assert.equal(signal, control.controller.signal);
    assert.equal(signal.aborted, false);
    assert.ok(path === base || path.startsWith(base + '/'));
    const [id, suffix] = path === base ? [body.conversationId, 'create'] : path.slice(base.length + 1).split('/');
    const op = suffix ?? 'detail';
    calls.push({ op, id, body });
    const row = copies.get(id);
    if (op === 'detail') {
      assert.equal(body, undefined);
      return { ...account, ...structuredClone(row) };
    }
    assert.equal(options.method, 'POST');
    const { commandId, expectedRevision, text } = body;
    const prior = receipts.get(commandId);
    if (prior) {
      assert.deepEqual({ path, body }, prior.request);
      return { ...prior.receipt, replayed: true };
    }
    let kind;
    if (op === 'create') {
      assert.equal(row, undefined);
      assert.deepEqual(body, { version: 1, commandId, conversationId: id, context: null });
      copies.set(id, { conversation: { id, archivedAt: null, hasContext: false, createdAt: timestamp, updatedAt: timestamp },
        draft: null, turns: [], context: null, run: null, before: null });
      kind = 'guide.conversation.created';
    } else if (op === 'draft') {
      if (expectedRevision !== (row.draft?.revision ?? 0)) throw Object.assign(Error('Concurrent edit'), conflict);
      assert.deepEqual(body, { version: 1, commandId, expectedRevision, text, selectionStart: 0, selectionEnd: 0, scrollTop: 0 });
      assert.ok(text.length <= 4000);
      row.draft = { ...body, revision: expectedRevision + 1, updatedAt: timestamp };
      kind = 'guide.draft.saved';
    } else {
      assert.equal(op, 'title', 'Only private copy writes are allowed');
      assert.equal(row.conversation.title, undefined);
      assert.deepEqual(body, { version: 1, commandId, expectedRevision: 0, title });
      row.conversation.title = body.title;
      kind = 'guide.conversation.renamed';
    }
    const receipt = { ...account, commandId, conversationId: id, kind, revision: (expectedRevision ?? 0) + 1, replayed: false };
    receipts.set(commandId, { request: { path, body }, receipt });
    return { ...receipt };
  }
  const notebook = lessonNotebook(title);
  const save = (text = first, book = notebook) => book(client, text, () => control.allowed, control.controller.signal);
  return { client, save, calls, copies, control, steps: () => calls.map(call => call.op) };
}

test('only a finished question and visible reply are eligible for an explicit private copy', async () => {
  const { save, steps, copies } = fixture();
  assert.equal(title, 'Learn · Cube volume');
  assert.equal(lessonCopyTitle('Cube volume', true), 'Teach · Cube volume');
  assert.equal(first, 'Question: What is volume?\nReply: Space inside.\nUse cubic units.');
  assert.equal(lessonExchange({ ...completed, audio: 'raw audio', sampleTime: { total: 50 }, choices: ['private'] }), first);
  for (const changed of [{ ready: false }, { busy: true }, { confirming: true }, { error: 'access' }, { method: '' },
    { heard: '  ' }, { heard: 23 }, { heard: 'one\ntwo' }, { lines: 'bad' }, { lines: [] }, { lines: [''] },
    { lines: ['\ud800'] }, { lines: [null] }]) {
    assert.equal(lessonExchange({ ...completed, ...changed }), '');
  }
  assert.deepEqual(steps(), []);
  const id = await save();
  assert.deepEqual(steps(), ['create', 'draft', 'title', 'detail']);
  assert.equal(copies.get(id).draft.text, first);
  const separate = await save(next, lessonNotebook(title));
  assert.notEqual(separate, id);
  assert.equal(copies.get(separate).draft.text, next);
  assert.equal(copies.get(id).draft.text, first);
});

test('only the verified draft receives follow-ups, with a fresh copy after the 4000 character limit', async () => {
  const { save, steps, copies } = fixture();
  for (const invalid of ['', 'x'.repeat(4001)]) await assert.rejects(save(invalid), conflict);
  for (const invalid of ['', 'x'.repeat(181)]) await assert.rejects(save(first, lessonNotebook(invalid)), conflict);
  assert.deepEqual(steps(), []);
  const id = await save();
  const exact = next.padEnd(4000 - first.length - 2, 'x');
  assert.equal(await save(exact), id);
  const full = structuredClone(copies.get(id).draft);
  assert.equal(full.text, first + '\n\n' + exact);
  assert.equal(full.revision, 2);
  const second = await save(next);
  assert.notEqual(second, id);
  assert.equal(copies.get(second).draft.revision, 1);
  assert.equal(copies.get(second).draft.text, next);
  assert.equal(await save(first), second);
  assert.equal(copies.get(second).draft.text, next + '\n\n' + first);
  assert.deepEqual(copies.get(id).draft, full);
});

for (const [step, missing] of [['create', 'commandId'], ['draft', 'revision'], ['title', 'conversationId'], ['detail', 'uid']]) {
  test('incomplete ' + step + ' confirmation retries only unfinished steps with the same command', async () => {
    const { control, save, calls, copies } = fixture();
    control.afterResponse = (_count, result) => {
      if (calls.at(-1).op === step) delete result[missing];
    };
    await assert.rejects(save(), { status: 503 });
    control.afterResponse = null;
    const attempted = calls.at(-1);
    const count = calls.length;
    await assert.rejects(save(next), conflict);
    assert.equal(calls.length, count);
    const id = await save();
    assert.deepEqual(calls[count], attempted);
    assert.equal(calls.length, 5);
    assert.equal(copies.size, 1);
    assert.equal(copies.get(id).draft.revision, 1);
    assert.equal(copies.get(id).draft.text, first);
  });
}

test('a lost append receipt replays the same command only while the expected copy is intact', async () => {
  for (const edited of [false, true]) {
    const { save, calls, copies, control } = fixture();
    const id = await save();
    control.afterResponse = () => {
      if (calls.at(-1).op === 'draft') throw Object.assign(Error('Connection lost'), { status: 503 });
    };
    await assert.rejects(save(next), { status: 503 });
    const attempt = calls.at(-1);
    const row = copies.get(id);
    assert.equal(row.draft.text, first + '\n\n' + next);
    control.afterResponse = null;
    if (edited) {
      row.conversation.title = 'A separate project';
      await assert.rejects(save(next), conflict);
      assert.equal(calls.at(-1).op, 'detail');
    } else {
      assert.equal(await save(next), id);
      assert.deepEqual(calls.at(-2), attempt);
    }
    assert.equal(row.draft.revision, 2);
    assert.equal(copies.size, 1);
  }
});

test('append checks for unrelated title, message or run changes before sending the new text', async () => {
  for (const change of [
    row => { row.conversation.title = 'Edited elsewhere'; },
    row => { row.conversation.archivedAt = '2026-12-01'; },
    row => { row.context = { state: 'unavailable' }; },
    row => { row.turns = [{ role: 'user', sequence: 1, text: 'New voice message' }]; },
    row => { row.run = { id: crypto.randomUUID(), status: 'running', adapterVersion: 'v1', updatedAt: '2026-12-01' }; },
    row => { row.draft = { ...row.draft, text: first + '\n\n' + next, revision: 2 }; },
  ]) {
    const { save, steps, copies } = fixture();
    const id = await save();
    change(copies.get(id));
    const snapshot = structuredClone(copies);
    await assert.rejects(save(next), conflict);
    assert.deepEqual(steps().slice(4), ['detail']);
    assert.deepEqual(copies, snapshot);
  }
});

test('a second save cannot race a pending command or silently rebase over an owner edit', async () => {
  const { save, copies, steps, control } = fixture();
  const pending = save();
  await assert.rejects(save(next), conflict);
  const id = await pending;
  assert.deepEqual(steps(), ['create', 'draft', 'title', 'detail']);
  const row = copies.get(id);
  // The other device saves after our fresh read but before the conditional write.
  control.afterResponse = () => {
    row.draft = { ...row.draft, revision: 2, text: 'Edited on another device' };
  };
  await assert.rejects(save(next), conflict);
  assert.deepEqual(steps().slice(4), ['detail', 'draft']);
  assert.equal(row.draft.text, 'Edited on another device');
  assert.equal(copies.size, 1);
});

test('read-back must confirm the exact unlinked, unarchived copy before reporting success', async () => {
  for (const changed of [{ conversation: { id: 'other', title } }, { conversation: { title: 'Other' } },
    { conversation: { archivedAt: '2026-12-01' } }, { draft: null }, { draft: { text: 'Edited', revision: 1 } },
    { draft: { text: first, revision: 2 } }, { context: { kind: 'lesson' } }, { turns: [{}] }, { run: {} }]) {
    const { client, save } = fixture();
    const detail = client.detail;
    client.detail = async (...args) => {
      const read = await detail(...args);
      return { ...read, ...changed, conversation: { ...read.conversation, ...changed.conversation } };
    };
    await assert.rejects(save(), conflict);
  }
});

test('denial, cancellation and an account switch stop at each asynchronous boundary', async () => {
  for (const [interrupt, expected] of [
    [control => { control.allowed = false; }, { status: 403 }],
    [control => { control.controller.abort(); }, { name: 'AbortError' }],
    [control => { control.uid = 'someone-else'; }, { status: 401 }],
  ]) {
    for (let count = 0; count <= 4; count++) {
      const { control, save, calls } = fixture();
      if (!count) interrupt(control);
      else control.afterResponse = number => { if (number === count) interrupt(control); };
      await assert.rejects(save(), expected);
      assert.equal(calls.length, count);
    }
  }
});

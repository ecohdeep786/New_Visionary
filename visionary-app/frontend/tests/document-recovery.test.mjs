import { nativeLoadIssue } from '../src/lib/nativeItemRead.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// Exercise the actual editor closures with deterministic network and cache
// boundaries. No browser session, user document or live provider is involved.
const source = readFileSync(new URL('../src/pages/dashboard/WorkspaceDocuments.jsx', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const panel = readFileSync(new URL('../src/components/dashboard/WorkspaceAppsShared.jsx', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const panelActions = panel.slice(panel.indexOf('  async function restore(revision)'), panel.indexOf('  async function makeCopy(revision)'));
function section(start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, start);
  return source.slice(from, to);
}
const actions = [
  section('function pendingDocumentEdit(', 'function DocumentEditor('),
  section('  function queueWrite(operation)', '  useEffect(() => {'),
  section('  async function pullRemote(', '  pullRemoteRef.current = pullRemote;'),
  section('  async function resolveConflict(', '  function hubUrl()'),
  section('  async function toggleStar()', '  function sourceSaved()'),
  section('  function sourceSaved()', '  function printVersion('),
  section('  async function createDocument(', '  function newDocument()'),
  section('  function queueOfflineEdit()', '  function toggleOffline()'),
  'const socket = {}, disposed = false;',
  section('        socket.onmessage = event => {', '        socket.onclose = event => {'),
  '({pendingDocumentEdit,ownerSnapshot,suspendOfflineCopy,saveNow,pullRemote,resolveConflict,queuedHere,createDocument,makeVersionCopy,restored,nameVersion,canRestoreNow: head => canRestoreNow(head),receive: socket.onmessage})',
].join('\n');

function editor({ writable = true, enabled = true } = {}) {
  const data = {
    app: 'documents', item: {
      id: 'doc', app: 'documents', kind: 'document', name: 'Original', parentId: 'shared',
      ownerUid: 'learner', workspaceId: 'ws', capability: 'owner', trashedAt: null, shared: false,
    }, capabilities: { edit: true }, revision: 3, content: { text: 'original' },
  };
  const remote = { ...data, revision: 4, content: { text: 'their edit' } };
  const state = { copies: [], writes: [] };
  const ref = current => ({ current });
  const scope = {
    itemId: 'doc', t: value => value, canEdit: true, nativeLoadIssue, onDenied() { state.denied = true; }, setModeState(value) { state.mode = value; },
    client: {
      detail: async () => remote,
      appCreate: async (...args) => {
        state.copies.push(args);
        return { item: { id: 'new' } };
      },
      save: async (id, content, revision) => {
        state.writes.push({ id, content, revision });
        return { ...data, revision: revision + 1, content };
      },
    },
    savingRef: ref(false), recoveryRef: ref(false), blockedRef: ref(false), writesRef: ref(Promise.resolve()),
    syncRef: ref({}), reconnectRef: ref(false), pullRemoteRef: ref(null), verified: data, crypto, AbortController,
    loadedRef: ref(true), revisionRef: ref(3), lastSavedRef: ref(JSON.stringify({ text: 'original' })),
    contentRef: ref({ text: 'my edit' }), offlineAvailableRef: ref(enabled), pendingSnapshotRef: ref(false),
    offlineScope: { accountId: 'learner', workspaceId: 'ws', computer: true },
    offlineSnapshot: null, queryItem: data.item, query: { data }, titleDraft: '', starred: false,
    location: { state: null }, navigate: path => { state.path = path; },
    itemName: 'Source', templates: [{ id: 'blank' }], copyName: name => 'Copy of ' + name,
    queryClient: { setQueryData(key, detail) { state.verified = detail; } }, queryRoot: [], rememberDocument() {},
    cloneForCopy: (doc, title) => ({ ...doc, title }), sanitizeFilename: name => name, normalizeDocumentContent: value => value,
    navigator: { onLine: false }, editSessionRef: ref(null),
    readOfflineDocument() { return state.cached; },
    setOfflineDocumentEnabled(owner, id, enabled) { if (!enabled) state.cached = undefined; },
    setCollabState(value) { state.collab = value; },
    cacheOfflineDocument(owner, id, entry) {
      assert.equal(owner, scope.offlineScope);
      assert.equal(id, 'doc');
      if (writable) state.cached = structuredClone(entry);
      return writable;
    },
  };
  for (const key of ['Content', 'Revision', 'LastSavedJson', 'SaveState', 'SaveMessage', 'LastSavedAt',
    'RecoveryBusy', 'RecoveryError', 'ConfirmReload', 'TitleDraft', 'UndoStack', 'RedoStack', 'ResetToken', 'OfflineSnapshot', 'OfflineAvailable', 'Starred', 'Panel']) {
    scope['set' + key] = value => { state[key] = typeof value === 'function' ? value(state[key]) : value; };
  }
  state.TitleDraft = data.item.name;
  const callbacks = runInNewContext(actions, scope);
  scope.pullRemoteRef.current = callbacks.pullRemote;
  return { scope, state, remote, ...callbacks };
}

function openHistory(editor, nameDirty = false) {
  const { state, scope, restored, canRestoreNow } = editor;
  const props = {
    itemId: 'doc', client: scope.client, t: scope.t, busy: false, canRestore: true, restoreDisabled: false,
    head: 3, currentRevision: 3, canRestoreNow, onRestored: restored, onHistoryChanged: null, nameDirty,
    setBusy() {}, setNotice(text) { state.notice = text; }, setError(text) { state.error = text; },
    setSelectedRevision(revision) { state.selection = revision; },
    query: { refetch: async () => { state.refetched = true; } },
  };
  return runInNewContext(panelActions + '\nrestore', props);
}

test('restore checks current editor state at click time, even when history opened on a clean revision', async () => {
  for (const reason of ['typing', 'saving', 'queued', 'conflict', 'offline', 'newer', 'name', 'clean']) {
    const e = editor();
    const { scope, remote } = e;
    scope.contentRef.current = scope.verified.content;
    scope.navigator.onLine = true;
    const sent = [];
    scope.client.restoreRevision = async (...args) => { sent.push(args); return remote; };
    const restore = openHistory(e, reason === 'name');
    if (reason === 'typing') scope.contentRef.current = { text: 'late edit' };
    if (reason === 'saving') scope.savingRef.current = true;
    if (reason === 'queued') void e.saveNow();
    if (reason === 'conflict') scope.blockedRef.current = true;
    if (reason === 'offline') scope.navigator.onLine = false;
    if (reason === 'newer') scope.revisionRef.current = 4;
    await restore(1);
    assert.deepEqual(sent, reason === 'clean' ? [['doc', 1, 3]] : [], reason);
    if (reason === 'typing') assert.equal(scope.contentRef.current.text, 'late edit');
  }
});

test('a stale document review reloads history and selects the latest version before another attempt', async () => {
  const e = editor();
  e.scope.contentRef.current = e.scope.verified.content;
  e.scope.navigator.onLine = true;
  e.scope.client.restoreRevision = async () => { throw { code: 'revision_conflict', status: 409 }; };
  await openHistory(e)(1);
  assert.equal(e.state.refetched, true);
  assert.equal(e.state.selection, null);
  assert.equal(e.scope.contentRef.current.text, 'original');
});

test('making a copy from history uses the older version selected in the panel', async () => {
  const e = editor();
  e.scope.contentRef.current = e.scope.verified.content;
  e.scope.navigator.onLine = true;
  const version = { revision: 1, content: { text: 'Reviewed draft' } };
  const actions = panel.slice(panel.indexOf('  async function makeCopy(revision)'), panel.indexOf('  async function saveName('));
  const copy = runInNewContext(actions + '\nmakeCopy', {
    busy: false, onMakeCopy: e.makeVersionCopy, versions: [version], t: key => key,
    setBusy() {}, setError() {}, setNotice() {},
  });
  await copy(1);
  assert.equal(e.state.copies[0]?.[2]?.text, 'Reviewed draft');
  assert.match(e.state.copies[0][1], /version 1/);
});

test('a late restore response cannot erase edits, a pending save, an offline draft, or a conflict', async () => {
  for (const reason of ['typing', 'saving', 'conflict', 'offline', 'closed', 'newer', 'other document']) {
    const { state, scope, remote, restored, saveNow } = editor();
    if (reason === 'offline') await saveNow();
    scope.navigator.onLine = true;
    scope.blockedRef.current = reason === 'conflict';
    scope.savingRef.current = reason === 'saving';
    scope.syncRef.current.closed = reason === 'closed';
    if (reason === 'newer') scope.revisionRef.current = 5;
    if (reason === 'other document') remote.item = { ...remote.item, id: 'other' };
    if (!['typing', 'conflict', 'offline'].includes(reason)) scope.contentRef.current = scope.verified.content;
    const before = scope.contentRef.current;
    state.UndoStack = ['last edit'];
    restored(remote, 3);
    assert.equal(scope.contentRef.current, before, reason);
    assert.equal(scope.revisionRef.current, reason === 'newer' ? 5 : 3, reason);
    assert.deepEqual(state.UndoStack, ['last edit'], reason);
    if (reason === 'conflict') assert.equal(scope.blockedRef.current, true);
    if (reason === 'offline') assert.equal(state.cached.content.text, 'my edit');
    if (reason === 'typing') {
      assert.equal(state.SaveState, 'conflict');
      assert.equal(state.cached.content.text, 'my edit');
      assert.equal(state.cached.pending, true);
    }
  }
});

test('a push that applies the confirmed restore before the POST returns succeeds without a second reset', async () => {
  for (const outcome of ['same', 'typing', 'different']) {
    const e = editor();
    const { scope, remote, state } = e;
    scope.navigator.onLine = true;
    scope.contentRef.current = scope.verified.content;
    scope.client.restoreRevision = async () => {
      await e.pullRemote(true);
      assert.equal(scope.revisionRef.current, 4);
      if (outcome === 'typing') scope.contentRef.current = { text: 'new edit' };
      state.UndoStack = ['after notification'];
      return outcome === 'different' ? { ...remote, content: { text: 'other' } } : remote;
    };
    await openHistory(e)(1);
    assert.equal(state.notice === 'Version restored', outcome === 'same', outcome);
    assert.equal(scope.contentRef.current.text, outcome === 'typing' ? 'new edit' : remote.content.text);
    assert.deepEqual(state.UndoStack, ['after notification']);
  }
});

test('a 101st version name never poisons later edits and clearing an older name frees a slot', async () => {
  const { scope, state, nameVersion, saveNow } = editor();
  scope.navigator.onLine = true;
  scope.revisionRef.current = 101;
  const namedVersions = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [i + 1, 'Draft ' + (i + 1)]));
  const before = { text: 'Main text', namedVersions };
  scope.contentRef.current = before;
  scope.lastSavedRef.current = JSON.stringify(before);
  await assert.rejects(nameVersion(101, 'One too many'), /100/);
  assert.equal(scope.contentRef.current, before);
  assert.equal(state.writes.length, 0);
  scope.contentRef.current = { ...before, text: 'Later edit' };
  await saveNow();
  assert.equal(state.writes[0].content.text, 'Later edit');
  await nameVersion(1, '');
  assert.equal(Object.keys(scope.contentRef.current.namedVersions).length, 99);
  assert.equal(scope.contentRef.current.text, 'Later edit');
});

test('a clean restore advances the editor and its opted-in offline copy without another autosave', async () => {
  const { state, scope, remote, restored, saveNow } = editor();
  scope.navigator.onLine = true;
  scope.contentRef.current = scope.verified.content;
  remote.content = { text: 'restored', namedVersions: { 1: 'Reviewed copy' } };
  restored(remote, 3);
  assert.equal(scope.contentRef.current.text, 'restored');
  assert.equal(scope.revisionRef.current, 4);
  assert.equal(state.cached?.revision, 4);
  assert.equal(state.cached?.pending, false);
  assert.equal(state.cached?.content.text, 'restored');
  await saveNow();
  assert.equal(state.writes.length, 0);
});

test('new documents and copies cannot leave behind a blocked, failed or still-changing original', async () => {
  for (const create of [e => e.createDocument('blank'), e => e.createDocument('', { copy: true }), e => e.makeVersionCopy(e.remote)]) {
    for (const reason of ['failed', 'conflict', 'offline', 'closed', 'typing', 'saved']) {
      const e = editor({ enabled: false });
      const { scope, state } = e;
      scope.navigator.onLine = reason !== 'offline';
      scope.blockedRef.current = reason === 'conflict';
      scope.syncRef.current.closed = reason === 'closed';
      if (reason === 'failed') scope.client.save = async () => { throw Error('Unavailable'); };
      if (reason === 'typing') {
        const createItem = scope.client.appCreate;
        scope.client.appCreate = async (...args) => {
          scope.contentRef.current = { text: 'new typing' };
          return createItem(...args);
        };
        scope.queryClient.invalidateQueries = () => { state.invalidated = true; };
      }
      await create(e);
      assert.equal(state.copies.length, ['typing', 'saved'].includes(reason) ? 1 : 0, reason);
      assert.equal(state.path, reason === 'saved' ? '/dashboard/documents?item=new' : undefined, reason);
      if (reason === 'typing') assert.equal(state.invalidated, true);
      assert.equal(scope.contentRef.current.text, reason === 'typing' ? 'new typing' : 'my edit');
    }
  }
});

// Two independent editors with distinct local caches, linked only by the
// versioned provider and the same socket hints the browser receives.
test('a second device catches up on socket ready, edits, then reconnects without clobbering a newer revision', async () => {
  const first = editor(), second = editor();
  let current = structuredClone(first.scope.verified);
  for (const device of [first, second]) {
    device.scope.navigator.onLine = true;
    device.scope.contentRef.current = current.content;
    device.scope.client.detail = async () => structuredClone(current);
    device.scope.client.save = async (id, content, revision) => {
      assert.equal(revision, current.revision);
      device.state.writes.push({ revision });
      current = { ...current, content: structuredClone(content), revision: revision + 1 };
      return structuredClone(current);
    };
  }
  async function publish(device, type) {
    device.receive({ data: JSON.stringify({ type, itemId: 'doc', revision: current.revision, name: current.item.name, canEdit: true }) });
    await new Promise(resolve => setImmediate(resolve));
  }
  first.scope.contentRef.current = { text: 'laptop' };
  await first.saveNow();
  await publish(second, 'ready');
  assert.equal(second.scope.contentRef.current.text, 'laptop');
  assert.equal(second.scope.revisionRef.current, 4);
  second.scope.contentRef.current = { text: 'phone' };
  await second.saveNow();
  await publish(first, 'document-changed');
  assert.equal(first.scope.contentRef.current.text, 'phone');
  second.scope.navigator.onLine = false;
  second.scope.contentRef.current = { text: 'phone draft' };
  await second.saveNow();
  assert.equal(second.queuedHere(), true);
  first.scope.contentRef.current = { text: 'laptop final' };
  await first.saveNow();
  await publish(second, 'document-changed');
  assert.equal(second.state.SaveState, 'offline_queued');
  second.scope.navigator.onLine = true;
  await publish(second, 'ready');
  assert.equal(second.state.SaveState, 'conflict');
  assert.equal(second.state.cached.content.text, 'phone draft');
  assert.equal(second.state.cached.revision, 5);
  assert.equal(current.content.text, 'laptop final');
  assert.equal(second.state.writes.length, 1);
  await second.resolveConflict(true);
  assert.equal(second.state.copies[0][2].text, 'phone draft');
  assert.equal(second.scope.contentRef.current.text, 'laptop final');
  assert.equal(second.state.cached.pending, false);
});

test('a notification during save waits for the acknowledgement and reads the subsequent revision', async () => {
  const { scope, state, saveNow, remote, receive } = editor();
  scope.navigator.onLine = true;
  const gate = Promise.withResolvers();
  const save = scope.client.save;
  scope.client.save = async (...args) => { await gate.promise; return save(...args); };
  remote.revision = 5;
  const writing = saveNow();
  await Promise.resolve();
  assert.equal(scope.savingRef.current, true);
  receive({ data: JSON.stringify({ type: 'document-changed', revision: 5 }) });
  gate.resolve();
  await writing;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.writes.length, 1);
  assert.equal(state.Revision, 5);
  assert.equal(state.cached.content.text, 'their edit');
  assert.equal(state.SaveState, 'saved');
});

test('slow reads coalesce incoming notifications and ignore a late result once the editor closes', async () => {
  const { scope, state, remote, pullRemote } = editor();
  scope.navigator.onLine = true;
  scope.contentRef.current = scope.verified.content;
  const reads = [];
  scope.client.detail = () => {
    const next = Promise.withResolvers();
    reads.push(next);
    return next.promise;
  };
  const stale = pullRemote(true);
  for (let i = 0; i < 10; i++) await pullRemote(true);
  assert.equal(reads.length, 1);
  reads[0].resolve(remote);
  await stale;
  assert.equal(reads.length, 2);
  scope.syncRef.current.closed = true;
  reads[1].resolve({ ...remote, revision: 5, content: { text: 'ignore this' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.Revision, 4);
  assert.equal(state.cached.content.text, 'their edit');
});

test('renames and stars sync without a revision bump or loss of an in-progress title', async () => {
  for (const typing of [false, true]) {
    const { scope, state, remote, pullRemote } = editor();
    scope.navigator.onLine = true;
    scope.contentRef.current = scope.verified.content;
    remote.revision = 3;
    remote.item = { ...remote.item, name: 'From File', starred: true };
    remote.content = { ...scope.verified.content, title: remote.item.name };
    if (typing) state.TitleDraft = 'Mine';
    await pullRemote(true, { type: 'document-changed', renamed: true, revision: 3 });
    assert.equal(state.TitleDraft, typing ? 'Mine' : 'From File');
    assert.equal(state.Starred, true);
    assert.equal(state.cached.name, 'From File');
    assert.equal(state.writes.length, 0);
  }
});

test('offline reopening needs an owned document, matching identity and a valid snapshot', async () => {
  const { state, scope, ownerSnapshot, saveNow } = editor();
  await saveNow();
  const valid = state.cached;
  const read = () => ownerSnapshot(scope.offlineScope, 'doc');
  assert.equal(read().content.text, 'my edit');
  for (const change of [
    { ownerUid: 'other' }, { workspaceId: 'other' }, { shared: true }, { capability: 'editor' },
    { trashedAt: 'yesterday' }, { id: 'other' }, { kind: 'form' }, { app: 'forms' },
  ]) {
    state.cached = { ...valid, item: { ...valid.item, ...change } };
    assert.equal(read(), null);
  }
  for (const change of [{ revision: -1 }, { capabilities: { edit: false } }, { content: null }]) {
    state.cached = { ...valid, ...change };
    assert.equal(read(), null);
  }
});

test('explicit denial locks the pending device copy until the owner can prove edit access again', async () => {
  const { state, scope, ownerSnapshot, suspendOfflineCopy, saveNow } = editor();
  await saveNow();
  suspendOfflineCopy(scope.offlineScope, 'doc');
  assert.equal(state.cached.requiresVerification, true);
  assert.equal(ownerSnapshot(scope.offlineScope, 'doc'), null);
  assert.equal(ownerSnapshot(scope.offlineScope, 'doc', { ...scope.verified, capabilities: { edit: false } }), null);
  assert.equal(ownerSnapshot(scope.offlineScope, 'doc', scope.verified).content.text, 'my edit');
});

test('a File rename on a separate device survives replay of an unsynced paragraph', async () => {
  const { state, scope, remote, saveNow, pullRemote } = editor();
  await saveNow();
  remote.revision = 3;
  remote.item = { ...remote.item, name: 'Latest name' };
  remote.content = { ...scope.verified.content, title: remote.item.name };
  scope.navigator.onLine = true;
  await pullRemote(true);
  assert.equal(state.writes[0].content.text, 'my edit');
  assert.equal(state.writes[0].content.title, 'Latest name');
  assert.equal(state.SaveState, 'saved');
});

test('a fresh denial or downgrade on reconnect prevents a stale edit from being replayed', async () => {
  for (const status of [401, 403, 404, 410, 503, 'read-only']) {
    const { state, scope, saveNow, pullRemote } = editor();
    await saveNow();
    scope.navigator.onLine = true;
    scope.client.detail = async () => {
      if (status === 'read-only') return { ...scope.verified, capabilities: { edit: false } };
      throw { status };
    };
    await pullRemote(true);
    await saveNow();
    assert.equal(state.writes.length, 0);
    assert.equal(state.cached.content.text, 'my edit');
    assert.equal(Boolean(state.denied), ![503, 'read-only'].includes(status));
    if (status === 'read-only') assert.equal(state.mode, 'viewing');
  }
});

test('a clean remote update cannot erase a different offline draft left by another tab', async () => {
  const { scope, state, saveNow, pullRemote, queuedHere } = editor();
  await saveNow();
  state.cached = { ...state.cached, content: { text: 'new in another tab' }, draftId: 'another-tab' };
  assert.equal(queuedHere(), false);
  scope.navigator.onLine = true;
  scope.contentRef.current = scope.verified.content;
  await pullRemote(true);
  assert.equal(scope.contentRef.current.text, 'their edit');
  assert.equal(state.cached.content.text, 'new in another tab');
});

test('offline edits retain their exact base revision and require matching current access', async () => {
  const { state, saveNow, pendingDocumentEdit, remote, scope } = editor();
  await saveNow();
  assert.equal(state.SaveState, 'offline_queued');
  assert.equal(state.cached.pending, true);
  assert.equal(state.cached.revision, 3);
  assert.equal(state.writes.length, 0);
  const restore = (latest, cached = state.cached) => pendingDocumentEdit(cached, 'doc', latest);
  assert.equal(restore().content.text, 'my edit');
  assert.equal(restore(scope.query.data).conflict, false);
  assert.equal(restore(remote).conflict, true);
  assert.equal(restore({ ...remote, capabilities: { edit: false } }), null);
  assert.equal(restore({ ...remote, item: { id: 'other' } }), null);
  assert.equal(restore({ ...remote, item: { id: 'doc', trashedAt: 'yesterday' } }), null);
  assert.equal(restore(remote, { ...state.cached, revision: null }), null);
  assert.equal(restore(remote, { ...state.cached, pending: false }), null);
  remote.revision = 3;
  scope.navigator.onLine = true;
  await saveNow();
  assert.equal(state.writes[0].revision, 3);
  assert.equal(state.cached.pending, false);
  assert.equal(state.cached.revision, 4);
});

test('offline storage failure or missing opt-in never shows a false save', async () => {
  for (const config of [{ enabled: false }, { writable: false }]) {
    const { state, saveNow, scope } = editor(config);
    await saveNow();
    assert.equal(state.SaveState, 'error');
    assert.match(state.SaveMessage, /remain in this tab/);
    assert.equal(state.cached, undefined);
    assert.equal(scope.contentRef.current.text, 'my edit');
  }
});

test('409 and concurrent editor updates preserve the local draft and block retry', async () => {
  for (const fromRemote of [true, false]) {
    const { state, saveNow, scope, pullRemote } = editor();
    scope.navigator.onLine = true;
    let attempts = 0;
    scope.client.save = async () => { attempts++; throw { status: 409, code: 'revision_conflict' }; };
    if (fromRemote) await pullRemote(true);
    else await saveNow();
    await saveNow();
    assert.equal(attempts, fromRemote ? 0 : 1);
    assert.equal(state.SaveState, 'conflict');
    assert.equal(state.cached.conflict, true);
    assert.equal(state.cached.pending, true);
    assert.equal(state.cached.content.text, 'my edit');
    assert.equal(state.cached.revision, 3);
    assert.equal(scope.contentRef.current.text, 'my edit');
  }
});

test('typing while the network saves keeps the newer edit pending on the new revision', async () => {
  const { state, saveNow, scope } = editor();
  scope.navigator.onLine = true;
  const save = scope.client.save;
  scope.client.save = (...args) => {
    scope.contentRef.current = { text: 'more typing' };
    return save(...args);
  };
  await saveNow();
  assert.equal(state.cached.content.text, 'more typing');
  assert.equal(state.cached.revision, 4);
  assert.equal(state.cached.pending, true);
  scope.client.save = save;
  await saveNow();
  assert.equal(state.writes[1].revision, 4);
  assert.equal(state.cached.pending, false);
});

test('recovery copy uses a fresh permission check and does not inherit a shared parent', async () => {
  const { state, resolveConflict, scope, remote } = editor();
  scope.blockedRef.current = true;
  remote.capabilities = { edit: false };
  await resolveConflict(true);
  assert.ok(state.RecoveryError);
  assert.equal(state.copies.length, 0);
  assert.equal(scope.blockedRef.current, true);
  remote.capabilities = { edit: true };
  await resolveConflict(true);
  assert.equal(state.copies.length, 1);
  assert.equal(state.copies[0].length, 3);
  assert.equal(state.copies[0][2].text, 'my edit');
  assert.equal(state.path, '/dashboard/documents?item=new');
  assert.equal(state.SaveState, 'saved');
  assert.equal(scope.blockedRef.current, false);
  assert.equal(scope.contentRef.current.text, 'their edit');
  assert.equal(scope.lastSavedRef.current, JSON.stringify(scope.contentRef.current));
  assert.equal(state.cached.content.text, 'their edit');
  assert.equal(state.writes.length, 0);
});

test('recovery never navigates over edits made during the request or a new session', async () => {
  for (const leftEditor of [true, false]) {
    const { state, resolveConflict, scope } = editor();
    scope.blockedRef.current = true;
    scope.client.appCreate = async () => {
      if (leftEditor) scope.recoveryRef.current = false;
      else scope.contentRef.current = { text: 'keep this' };
      return { item: { id: 'new' } };
    };
    await resolveConflict(true);
    assert.equal(state.path, undefined);
    assert.equal(state.cached, undefined);
    assert.equal(scope.blockedRef.current, true);
    if (!leftEditor) assert.equal(scope.contentRef.current.text, 'keep this');
  }
});

test('only the explicit discard confirmation can replace conflicting edits', async () => {
  assert.equal(source.match(/setConfirmReload\(true\)/g)?.length, 2);
  assert.equal(source.match(/resolveConflict\(false\)/g)?.length, 1);
  assert.match(section('<Dialog open={confirmReload}', '</Dialog>'), /Keep editing[\s\S]*resolveConflict\(false\)/);
  const { state, scope, resolveConflict } = editor();
  scope.blockedRef.current = true;
  await resolveConflict(false);
  assert.equal(state.SaveState, 'saved');
  assert.equal(scope.contentRef.current.text, 'their edit');
  assert.equal(scope.revisionRef.current, 4);
  assert.equal(scope.blockedRef.current, false);
  assert.equal(state.writes.length, 0);
});

// Keep DOM and editor state separate so the regression (recording a focused
// paragraph as current without actually updating it) is observable.
const blocks = readFileSync(new URL('../src/components/dashboard/DocumentBlocks.jsx', import.meta.url), 'utf8');
const syncRichBlock = runInNewContext(
  blocks.slice(blocks.indexOf('function syncRichBlock('), blocks.indexOf('export function RichBlock(')) + '\nsyncRichBlock',
  { NodeFilter: { SHOW_TEXT: 4 }, serializeEditable: el => el.textContent, runsToHtml: value => value },
);

function focusedParagraph(text, anchorOffset, focusOffset = anchorOffset) {
  const selection = {
    rangeCount: 1, anchorOffset, focusOffset,
    setBaseAndExtent(anchor, start, focus, end) {
      this.anchorNode = anchor; this.anchorOffset = start;
      this.focusNode = focus; this.focusOffset = end;
    },
  };
  const el = {
    ownerDocument: {
      getSelection: () => selection,
      createRange: () => ({
        selectNodeContents() {},
        setEnd(node, offset) { this.value = node.data.slice(0, offset); },
        toString() { return this.value; },
      }),
      createTreeWalker(node) {
        let index = 0;
        return { nextNode: () => node.childNodes[index++] };
      },
    },
    contains(node) { return this.childNodes.includes(node); },
    get innerHTML() { return this.textContent; },
    set innerHTML(value) {
      this.textContent = value;
      this.childNodes = value ? [{ data: value, length: value.length }] : [];
    },
  };
  el.innerHTML = text;
  el.ownerDocument.activeElement = el;
  selection.anchorNode = selection.focusNode = el.childNodes[0];
  return { el, selection, lastHtml: { current: text } };
}

test('a focused paragraph applies a remote sentence before the next keystroke', () => {
  const { el, selection, lastHtml } = focusedParagraph('Student.', 8);
  const originalNode = selection.anchorNode;
  syncRichBlock(el, 'Student.', lastHtml, false);
  assert.equal(selection.anchorNode, originalNode, 'local typing must not replace the contenteditable DOM');
  syncRichBlock(el, 'Student. Teacher.', lastHtml, false);
  assert.equal(el.textContent, 'Student. Teacher.');
  assert.equal(lastHtml.current, el.textContent);
  assert.equal(selection.anchorOffset, 8);
  assert.equal(selection.anchorNode, el.childNodes[0]);
  assert.equal(el.ownerDocument.activeElement, el);
});

test('remote insertion before a backwards selection shifts both endpoints and emptying the block stays safe', () => {
  const { el, selection, lastHtml } = focusedParagraph('Old text', 8, 4);
  syncRichBlock(el, 'New Old text', lastHtml, false);
  assert.equal(selection.anchorOffset, 12);
  assert.equal(selection.focusOffset, 8);
  syncRichBlock(el, '', lastHtml, false);
  assert.equal(selection.anchorNode, el);
  assert.equal(selection.anchorOffset, 0);
});

test('a suggestion in progress is not replaced or marked as applied by a remote update', () => {
  const { el, lastHtml } = focusedParagraph('Original', 2);
  el.innerHTML = 'Suggestion in progress';
  syncRichBlock(el, 'Remote', lastHtml, true);
  assert.equal(lastHtml.current, 'Original');
  assert.equal(el.textContent, 'Suggestion in progress');
});

test('a revoked shared document closes even in conflict, transient errors do not', async () => {
  for (const status of [403, 404, 410, 429, 503]) {
    const { state, scope, pullRemote } = editor();
    scope.navigator.onLine = true;
    scope.blockedRef.current = true;
    scope.queryItem.shared = true;
    scope.client.detail = async () => { throw { status }; };
    await pullRemote(true);
    assert.equal(Boolean(state.denied), [403, 404, 410].includes(status));
  }
});

test('a shared editor respects a read-only downgrade even with unchanged revision', async () => {
  const { state, scope, remote, pullRemote } = editor();
  scope.navigator.onLine = true;
  scope.queryItem.shared = true;
  remote.revision = 3;
  remote.capabilities = { edit: false, comment: false };
  await pullRemote(true);
  assert.equal(state.mode, 'viewing');
});

test('a clean incoming revision clears undo snapshots from the old version', async () => {
  const { state, scope, pullRemote } = editor();
  scope.navigator.onLine = true;
  scope.lastSavedRef.current = JSON.stringify(scope.contentRef.current);
  await pullRemote(true);
  assert.equal(state.UndoStack.length, 0);
  assert.equal(state.RedoStack.length, 0);
  assert.equal(scope.contentRef.current.text, 'their edit');
});

test('another tab saving the identical pending draft is acknowledged without an extra write', async () => {
  for (const via of ['open', 'poll', 'write']) {
    const { state, scope, remote, saveNow, pullRemote, pendingDocumentEdit } = editor();
    scope.contentRef.current = { text: 'same', style: { font: 'serif', size: 11 } };
    remote.content = { style: { size: 11, font: 'serif' }, text: 'same' };
    await saveNow();
    scope.navigator.onLine = true;
    if (via === 'open') {
      assert.equal(pendingDocumentEdit(state.cached, 'doc', remote), null);
      continue;
    }
    if (via === 'poll') await pullRemote(true);
    else {
      let writes = 0;
      // The write race begins after the initial reconnect check.
      scope.reconnectRef.current = false;
      scope.client.save = async () => { writes++; throw { code: 'revision_conflict' }; };
      await saveNow();
      assert.equal(writes, 1);
    }
    assert.equal(scope.blockedRef.current, false);
    assert.equal(state.SaveState, 'saved');
    assert.equal(state.cached.pending, false);
    assert.equal(state.cached.revision, 4);
  }
});

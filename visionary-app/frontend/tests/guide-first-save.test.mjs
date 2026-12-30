import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { guideConversationKey, guideHistoryKey, guideSelection } from '../src/services/guideClient.js';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, GuideConversations;
before(async () => {
  server = await screenServer({
    'api/firebase/authAdapter.js': "export const firebaseAuth = { currentProfile: () => ({ id: 'reader' }) };",
  });
  ({ default: GuideConversations } = await server.ssrLoadModule('/src/components/dashboard/GuideConversations.jsx'));
});
after(() => server.close());

test('new drafts distinguish text, live voice and a blocked context in every locale', async t => {
  const root = screenRoot(t);
  const cache = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  globalThis.document = { getElementById: () => null };
  t.after(() => { cache.clear(); delete globalThis.document; });
  const key = guideHistoryKey('reader', 'personal', guideSelection(new URLSearchParams('history=1')));
  let landing;
  function Harness({ locale, contextBlocked }) {
    const tree = GuideConversations({ uid: 'reader', workspaceId: 'personal', locale, contextBlocked, renderContext: () => null });
    landing = findElement(tree, node => node.props?.onStart)?.props;
    return null;
  }
  const notices = new Set();
  for (const locale of ['en', 'hi', 'bn']) {
    for (const [ask, voice, contextBlocked] of [[false, false], [false, true], [true, false], [true, true], [false, false, true]]) {
      const capabilities = Object.entries({ ask, voice }).map(([capability, enabled]) => ({
        capability, state: enabled ? 'ready' : 'awaiting_model_runtime', adapterVersion: enabled ? 'v1' : null,
      }));
      await act(async () => {
        cache.setQueryData(key, { items: [], nextCursor: null, capabilities });
        root.render(createElement(QueryClientProvider, { client: cache },
          createElement(MemoryRouter, { initialEntries: ['/dashboard/ask?history=1'] }, createElement(Harness, { locale, contextBlocked }))));
      });
      assert.equal(landing.canSend, ask);
      assert.equal(landing.canStartVoice, Boolean(ask && voice && !contextBlocked));
      assert.equal(Boolean(landing.availability), ask && !voice);
      assert.equal(Boolean(landing.draftNotice), !ask && !contextBlocked);
      if (landing.draftNotice) {
        notices.add(landing.draftNotice);
        assert.match(landing.draftNotice, /live voice|लाइव आवाज़|লাইভ ভয়েস/);
      }
    }
  }
  assert.equal(notices.size, 3);
});

async function firstSave(t, initialRead, voice = false) {
  const root = screenRoot(t);
  const cache = new QueryClient();
  globalThis.document = { getElementById: () => null };
  t.after(() => { cache.clear(); delete globalThis.document; });
  const account = { version: 1, uid: 'reader', workspaceId: 'personal' };
  const capabilities = ['ask', 'voice', 'tutor', 'practice', 'build'].map(capability =>
    voice && ['ask', 'voice'].includes(capability)
      ? { capability, state: 'ready', adapterVersion: 'v1' }
      : { capability, state: 'awaiting_model_runtime', adapterVersion: null });
  const history = { items: [], nextCursor: null, capabilities };
  cache.setQueryData(guideHistoryKey('reader', 'personal', guideSelection(new URLSearchParams('history=1'))), history);
  const base = '/api/workspaces/personal/guide/conversations';
  const writes = [];
  const updatedAt = '2026-11-01T12:00:00Z';
  const text = 'How many cells?';
  let id, draft = null, tree, search, returnKey;
  const confirmed = [];
  const saved = { text, revision: 1, selectionStart: text.length, selectionEnd: text.length, scrollTop: 0, updatedAt };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === '/api/auth/csrf') return Response.json({ token: 'csrf' });
    if (options.method === 'POST') {
      const command = JSON.parse(options.body);
      writes.push(url);
      if (url === base) id = command.conversationId;
      else if (url === base + '/' + id + '/draft') {
        draft = initialRead(saved);
      } else assert.fail('Unexpected write to ' + url);
      return Response.json({ ...account, conversationId: id, commandId: command.commandId, revision: 1, replayed: false,
        kind: url === base ? 'guide.conversation.created' : 'guide.draft.saved' });
    }
    if (url === base) return Response.json({ ...account, ...history, intelligence: { version: 1, capabilities } });
    assert.equal(url, base + '/' + id);
    return Response.json({ ...account, draft, context: null, turns: [], before: null, run: null,
      conversation: { id, hasContext: false, createdAt: updatedAt, updatedAt, archivedAt: null } });
  });
  function Harness() {
    const location = useLocation();
    search = location.search;
    returnKey = location.state?.visitKey;
    tree = GuideConversations({ ...account, locale: 'en', renderContext: () => null,
      returnState: (conversation, context) => {
        confirmed.push([conversation, context]);
        return { visitKey: 'opaque' };
      } });
    return null;
  }
  await act(async () => root.render(createElement(QueryClientProvider, { client: cache },
    createElement(MemoryRouter, { initialEntries: ['/dashboard/ask?history=1'] }, createElement(Harness)))));
  const landing = () => findElement(tree, node => node.props?.onStart)?.props;
  if (voice) {
    assert.equal(landing().canStartVoice, true);
    await act(async () => landing().onStart('', false));
    assert.deepEqual(writes, [base]);
    assert.deepEqual(confirmed, [[id, null]]);
    assert.equal(search, '?conversation=' + id);
    const controls = findElement(tree, node => node.props?.sessionId);
    assert.equal(controls.props.sessionId, 'guide-' + id);
    assert.equal(controls.props.enabled, true);
    return;
  }
  await act(async () => landing().setText(text));
  assert.equal(landing().canSend, false);
  assert.equal(landing().draftNotice, 'AI replies and live voice are unavailable. You can save a private draft.');
  assert.ok(!landing().availability, 'Do not repeat the inline notice under the composer');
  await act(async () => landing().onStart(text, false));
  assert.equal(search, '?history=1');
  assert.equal(landing().text, text);
  assert.equal(landing().startFailed.text, text);
  assert.deepEqual(confirmed, []);
  return {
    async retry(latest) {
      draft = latest(saved);
      await act(async () => landing().onStart(text, false));
      assert.deepEqual(writes, [base, base + '/' + id + '/draft']);
      return { search, landing: landing(), id, returnKey, confirmed };
    },
  };
}

test('voice creates and reads back an owned empty conversation before consent without a draft, turn or mic request',
  async t => firstSave(t, assert.fail, true));

test('retrying a missing private draft confirms the original save without creating or writing again', async t => {
  const screen = await firstSave(t, () => null);
  const { search, id, returnKey, confirmed } = await screen.retry(saved => saved);
  assert.equal(search, '?conversation=' + id);
  assert.equal(returnKey, 'opaque');
  assert.deepEqual(confirmed, [[id, null]]);
});

test('a matching question at a newer revision stays unconfirmed and retry preserves a subsequent deletion', async t => {
  const screen = await firstSave(t, saved => ({ ...saved, revision: 2 }));
  const { search, landing, confirmed } = await screen.retry(saved => ({ ...saved, text: '', selectionStart: 0, selectionEnd: 0, revision: 3 }));
  assert.deepEqual(confirmed, []);
  assert.equal(search, '?history=1');
  assert.equal(landing.text, 'How many cells?');
});

async function conversationReadback(t) {
  const root = screenRoot(t);
  const cache = new QueryClient();
  globalThis.document = { getElementById: () => null };
  t.after(() => { cache.clear(); delete globalThis.document; });
  const account = { version: 1, uid: 'reader', workspaceId: 'personal' };
  const id = '12345678-1234-4321-9876-123456789abc';
  const base = '/api/workspaces/personal/guide/conversations';
  const key = guideConversationKey('reader', 'personal', id);
  const earlier = guideConversationKey('reader', 'personal', id, 10);
  const unrelated = [guideConversationKey('other', 'personal', id), guideConversationKey('reader', 'work', id),
    guideConversationKey('reader', 'personal', 'other')];
  const capabilities = ['ask', 'voice', 'tutor', 'practice', 'build'].map(capability =>
    ({ capability, state: 'awaiting_model_runtime', adapterVersion: null }));
  const updatedAt = '2026-11-01T12:00:00Z';
  const conversation = { id, hasContext: false, createdAt: updatedAt, updatedAt, archivedAt: null };
  const before = { ...account, conversation, draft: null, context: null, run: null, before: null,
    turns: [{ sequence: 1, role: 'user', text: 'Before' }] };
  for (const k of [key, earlier, ...unrelated]) cache.setQueryData(k, before);
  let tree, status = 200, next;
  t.mock.method(globalThis, 'fetch', async url => {
    if (url === base) return Response.json({ ...account, items: [conversation], nextCursor: null, intelligence: { version: 1, capabilities } });
    assert.equal(url, base + '/' + id);
    const reply = next;
    next = undefined;
    return Response.json(reply ? await reply : status === 200 ? before : {}, { status });
  });
  function Harness() {
    tree = GuideConversations({ ...account, locale: 'en', renderContext: () => null });
    return null;
  }
  await act(async () => root.render(createElement(QueryClientProvider, { client: cache },
    createElement(MemoryRouter, { initialEntries: ['/dashboard/ask?conversation=' + id] }, createElement(Harness)))));
  const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  await flush();
  const composer = () => findElement(tree, node => node.props?.detail && node.props?.onRead)?.props;
  const shows = text => Boolean(findElement(tree, node => node.props?.children === text));
  const { client, onRead, titleControl } = composer();
  assert.equal(client, titleControl.props.client);
  const readBack = () => client.detail(id, new AbortController().signal).then(onRead);
  return { cache, key, earlier, unrelated, before, composer, shows, flush, readBack, onRead,
    controls: () => findElement(tree, node => node.props?.sessionId === 'guide-' + id),
    respond(code, data) { status = code; next = data; } };
}

test('Guide keeps the same keyed clip owner through Ask and voice outages', async t => {
  const { cache, key, before, flush, controls } = await conversationReadback(t);
  const clips = { state: 'ready', adapterVersion: 'review', clip: null };
  await act(async () => { cache.setQueryData(key, { ...before, voiceClips: clips }); });
  let first;
  for (const [ask, voice] of [[true, true], [false, true], [true, false], [false, false], [true, true]]) {
    const capabilities = Object.entries({ ask, voice }).map(([capability, up]) => ({
      capability, state: up ? 'ready' : 'degraded', adapterVersion: up ? 'test' : null,
    }));
    await act(async () => { cache.setQueriesData({ queryKey: ['account', 'reader', 'guide-history', 'personal'] },
      data => ({ ...data, capabilities })); });
    await flush();
    const current = controls();
    assert.ok(current);
    first ??= current;
    assert.equal(current.key, first.key);
    assert.equal(current.type, first.type);
    assert.equal(current.props.available, ask && voice);
    assert.equal(current.props.clipProps.ready, true);
  }
});

for (const pending of [false, true]) test('a late action cannot restore a transcript across a ' +
    (pending ? 'pending' : 'completed') + ' conversation refresh', async t => {
  const { cache, key, earlier, unrelated, before, composer, flush, readBack, respond } = await conversationReadback(t);
  const { id, createdAt, updatedAt } = before.conversation;
  const withClip = { ...before, voiceClips: { state: 'ready', adapterVersion: 'review',
    clip: { id, status: 'ready', createdAt, updatedAt, transcript: 'Temporary transcript' } } };
  respond(200, withClip);
  await act(async () => { await readBack(); });
  await flush();
  assert.equal(composer().detail.voiceClips.clip.transcript, 'Temporary transcript');
  const delayed = Promise.withResolvers();
  respond(200, delayed.promise);
  const old = readBack();
  const refresh = Promise.withResolvers();
  const latest = cache.fetchQuery({ queryKey: key, queryFn: () => refresh.promise, staleTime: 0 });
  if (!pending) {
    refresh.resolve(before);
    await act(async () => { await latest; });
  }
  delayed.resolve(withClip);
  await act(async () => { await assert.rejects(old); });
  if (pending) {
    assert.equal(cache.getQueryState(key).fetchStatus, 'fetching');
    refresh.resolve(before);
    await act(async () => { await latest; });
  }
  await flush();
  assert.equal(composer().detail.voiceClips, undefined);
  assert.equal(cache.getQueryData(key).voiceClips, undefined);
  for (const other of [earlier, ...unrelated]) assert.equal(cache.getQueryData(other).turns[0].text, 'Before');
});

for (const olderFirst of [true, false]) test('a newer Guide action supersedes an overlapping confirmation when the ' +
    (olderFirst ? 'earlier' : 'later') + ' response arrives first', async t => {
  const { cache, key, before, composer, flush, readBack, respond } = await conversationReadback(t);
  const { id, createdAt, updatedAt } = before.conversation;
  const older = Promise.withResolvers();
  const newer = Promise.withResolvers();
  respond(200, older.promise);
  const titleRead = readBack();
  respond(200, newer.promise);
  const discardRead = readBack();
  const closeTitleRead = async () => {
    older.resolve({ ...before, voiceClips: { state: 'ready', adapterVersion: 'review',
      clip: { id, status: 'ready', createdAt, updatedAt, transcript: 'Old transcript' } } });
    await assert.rejects(titleRead);
  };
  await act(async () => {
    if (olderFirst) await closeTitleRead();
    newer.resolve({ ...before, turns: [] });
    await discardRead;
    if (!olderFirst) await closeTitleRead();
  });
  await flush();
  assert.equal(composer().detail.voiceClips, undefined);
  assert.deepEqual(cache.getQueryData(key).turns, []);
});

for (const code of [401, 403, 404]) test('a denied Guide action readback clears only this conversation and rejects late reads: ' + code, async t => {
  const { cache, key, earlier, unrelated, before, composer, shows, flush, readBack, onRead, respond } = await conversationReadback(t);
  respond(503);
  await assert.rejects(readBack(), { status: 503 });
  assert.equal(composer().detail.turns[0].text, 'Before');
  const late = Promise.withResolvers();
  const inFlight = cache.fetchQuery({ queryKey: earlier, queryFn: () => late.promise }).catch(() => null);
  respond(code);
  await act(async () => { await assert.rejects(readBack(), { status: code }); });
  late.resolve(before);
  await inFlight;
  await flush();
  assert.equal(Boolean(composer()), false);
  assert.ok(shows('This conversation is unavailable.'));
  assert.ok(shows('Open recent conversations'));
  for (const k of [key, earlier]) assert.equal(cache.getQueryData(k), null);
  for (const k of unrelated) assert.equal(cache.getQueryData(k).turns[0].text, 'Before');
  await assert.rejects(onRead(before));
  respond(503);
  await act(async () => { await cache.refetchQueries({ queryKey: key, exact: true }); });
  await flush();
  assert.equal(Boolean(composer()), false);
  assert.ok(shows('The conversation could not be opened. Try again to confirm it.'));
  assert.equal(cache.getQueryData(key), null);
  respond(200);
  await act(async () => { await cache.refetchQueries({ queryKey: key, exact: true }); });
  await flush();
  assert.equal(composer().ready, true);
});

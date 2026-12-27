import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { guideHistoryKey, guideSelection } from '../src/services/guideClient.js';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, GuideConversations;
before(async () => {
  server = await screenServer({
    'api/firebase/authAdapter.js': "export const firebaseAuth = { currentProfile: () => ({ id: 'reader' }) };",
  });
  ({ default: GuideConversations } = await server.ssrLoadModule('/src/components/dashboard/GuideConversations.jsx'));
});
after(() => server.close());

async function firstSave(t, initialRead) {
  const root = screenRoot(t);
  const cache = new QueryClient();
  globalThis.document = { getElementById: () => null };
  t.after(() => { cache.clear(); delete globalThis.document; });
  const account = { version: 1, uid: 'reader', workspaceId: 'personal' };
  const capabilities = ['ask', 'voice', 'tutor', 'practice', 'build'].map(capability =>
    ({ capability, state: 'awaiting_model_runtime', adapterVersion: null }));
  const history = { items: [], nextCursor: null, capabilities };
  cache.setQueryData(guideHistoryKey('reader', 'personal', guideSelection(new URLSearchParams('history=1'))), history);
  const base = '/api/workspaces/personal/guide/conversations';
  const writes = [];
  const updatedAt = '2026-11-01T12:00:00Z';
  const text = 'How many cells?';
  let id, draft = null, tree, search;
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
    search = useLocation().search;
    tree = GuideConversations({ ...account, locale: 'en', renderContext: () => null });
    return null;
  }
  await act(async () => root.render(createElement(QueryClientProvider, { client: cache },
    createElement(MemoryRouter, { initialEntries: ['/dashboard/ask?history=1'] }, createElement(Harness)))));
  const landing = () => findElement(tree, node => node.props?.onStart)?.props;
  await act(async () => landing().setText(text));
  assert.equal(landing().canSend, false);
  await act(async () => landing().onStart(text, false));
  assert.equal(search, '?history=1');
  assert.equal(landing().text, text);
  assert.equal(landing().startFailed.text, text);
  return {
    async retry(latest) {
      draft = latest(saved);
      await act(async () => landing().onStart(text, false));
      assert.deepEqual(writes, [base, base + '/' + id + '/draft']);
      return { search, landing: landing(), id };
    },
  };
}

test('retrying a missing private draft confirms the original save without creating or writing again', async t => {
  const screen = await firstSave(t, () => null);
  const { search, id } = await screen.retry(saved => saved);
  assert.equal(search, '?conversation=' + id);
});

test('a matching question at a newer revision stays unconfirmed and retry preserves a subsequent deletion', async t => {
  const screen = await firstSave(t, saved => ({ ...saved, revision: 2 }));
  const { search, landing } = await screen.retry(saved => ({ ...saved, text: '', selectionStart: 0, selectionEnd: 0, revision: 3 }));
  assert.equal(search, '?history=1');
  assert.equal(landing.text, 'How many cells?');
});

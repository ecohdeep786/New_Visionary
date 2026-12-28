import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement as h } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { privacyRequestsKey } from '../src/services/privacyRequestsClient.js';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, PrivacyRequests;
before(async () => {
  server = await screenServer({
    'api/firebase/authAdapter.js': 'export const firebaseAuth = { currentProfile: () => ({ id: window.privacy.owner }) };',
    'api/firebase/authTransport.js': 'export const createAuthTransport = () => (...args) => window.privacy.send(...args);',
  });
  ({ default: PrivacyRequests } = await server.ssrLoadModule('/src/components/dashboard/PrivacyRequests.jsx'));
});
after(() => server?.close());

const uid = 'owner';
const key = privacyRequestsKey(uid);
const empty = { deletionJob: null, exportJob: null };
const date = '2026-12-02T01:00:00.000Z';
const job = { id: 'a'.repeat(64), kind: 'deletion', state: 'awaiting_review', requestedAt: date, updatedAt: date, downloadUntil: null };

async function setup(t) {
  const root = screenRoot(t);
  const cache = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  t.after(() => cache.clear());
  cache.setQueryData(key, empty);
  const writes = [];
  window.privacy = { owner: uid, send: async (path, options) => {
    options.beforeSend();
    if (options.method !== 'POST') return { uid, version: 1, ...empty };
    assert.equal(path, '/account/privacy/deletions');
    writes.push(options.body);
    return { uid, version: 1, job };
  } };
  let tree;
  const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; } };
  const element = type => findElement(tree, child => child.type === type);
  const button = label => findElement(tree, child => child.props?.children === label);
  function Capture() {
    tree = PrivacyRequests({ uid, features: { privacy_deletions: true }, locale: 'en' });
    return null;
  }
  const render = () => act(async () => root.render(h(QueryClientProvider, { client: cache }, h(Capture))));
  await render();
  element('dialog').ref.current = dialog;
  const enter = async () => {
    await act(async () => button('Request account deletion').props.onClick());
    assert.equal(dialog.open, true);
    await act(async () => element('input').props.onChange({ target: { value: 'DELETE' } }));
  };
  await enter();
  return { writes, cache, dialog, render, enter, element, button,
    submit: () => act(async () => element('form').props.onSubmit({ preventDefault() {} })),
  };
}

test('a fresh review submits one deletion request and shows the accepted request', async t => {
  const v = await setup(t);
  await v.submit();
  await v.render();
  assert.equal(v.writes.length, 1);
  assert.equal(v.writes[0].confirmation, 'DELETE');
  assert.equal(v.dialog.open, false);
  assert.equal(v.cache.getQueryData(key).deletionJob.state, 'awaiting_review');
});

test('cancelling and reopening cannot submit the confirmation from the previous dialog', async t => {
  const v = await setup(t);
  const old = v.element('form').props.onSubmit;
  await act(async () => v.button('Cancel').props.onClick());
  await act(async () => v.button('Request account deletion').props.onClick());
  assert.equal(v.element('input').props.value, '');
  await act(async () => old({ preventDefault() {} }));
  assert.deepEqual(v.writes, []);
});

test('a request from another session arriving before the screen updates blocks submission', async t => {
  const v = await setup(t);
  const old = v.element('form').props.onSubmit;
  await act(async () => {
    v.cache.setQueryData(key, { ...empty, deletionJob: job });
    old({ preventDefault() {} });
  });
  assert.deepEqual(v.writes, []);
});

test('the wrong account cannot submit a confirmation even before unmounting', async t => {
  const v = await setup(t);
  window.privacy.owner = 'someone-else';
  await v.submit();
  assert.deepEqual(v.writes, []);
});

for (const state of ['already requested', 'read failed']) {
  test('a status refresh cancels the open deletion review when ' + state, async t => {
    const v = await setup(t);
    const old = v.element('form').props.onSubmit;
    await act(async () => {
      if (state === 'already requested') v.cache.setQueryData(key, { ...empty, deletionJob: job });
      else {
        window.privacy.send = async () => { throw Error('Read unavailable'); };
        await v.cache.invalidateQueries({ queryKey: key });
      }
    });
    await v.render();
    assert.equal(v.dialog.open, false);
    assert.equal(v.element('input').props.value, '');
    await act(async () => old({ preventDefault() {} }));
    assert.deepEqual(v.writes, []);
  });
}

test('a deletion cannot be submitted during a refresh, but an unchanged result preserves the review', async t => {
  const v = await setup(t);
  const pending = Promise.withResolvers();
  const send = window.privacy.send;
  window.privacy.send = (path, options) => options.method === 'POST' ? send(path, options) : pending.promise;
  let refresh;
  await act(async () => { refresh = v.cache.invalidateQueries({ queryKey: key }); });
  await v.render();
  await v.submit();
  assert.deepEqual(v.writes, []);
  assert.equal(v.button('Submit request').props.disabled, true);
  await act(async () => { pending.resolve({ uid, version: 1, ...empty }); await refresh; });
  await v.render();
  assert.equal(v.dialog.open, true);
  await v.submit();
  assert.equal(v.writes.length, 1);
});

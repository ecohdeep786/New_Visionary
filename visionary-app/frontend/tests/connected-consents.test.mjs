import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { onlineManager, QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { consentsKey } from '../src/services/consentClient.js';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, Consents;
before(async () => {
  server = await screenServer({
    'hooks/ConnectedWorkspaceProvider.jsx': 'export const useConnectedWorkspace = () => ({ data: { preferences: { interfaceLocale: window.consents.locale } } });',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = { currentProfile: () => ({ id: window.consents.account }) };',
    'api/firebase/authTransport.js': 'export const createAuthTransport = () => (...args) => window.consents.request(...args);',
  });
  ({ default: Consents } = await server.ssrLoadModule('/src/components/dashboard/ConnectedConsents.jsx'));
});
after(() => server?.close());

const uid = 'owner';
const active = { id: 'first', purpose: 'document_sharing', resourceId: null, consentVersion: 'policy-1',
  state: 'active', grantedAt: '2026-01-09T12:30:00.000Z', expiresAt: null, revokedAt: null };
const scheduled = { ...active, id: 'second', state: 'pending', resourceId: 'private-file-82D934',
  consentVersion: 'policy-2', grantedAt: '2030-04-02T12:30:00.000Z', expiresAt: '2031-03-02T12:30:00.000Z' };
const revokedAt = '2026-05-03T14:30:00.000Z';
const page = grants => ({ version: 1, uid, available: true, grants, nextCursor: null });

async function setup(t, locale = 'en') {
  const root = screenRoot(t);
  const client = new QueryClient();
  t.after(() => client.clear());
  const key = consentsKey(uid);
  const initial = [active, scheduled, { ...active, id: 'third', state: 'revoked', revokedAt },
    { ...active, id: 'fourth', state: 'expired', expiresAt: '2026-02-01T12:30:00.000Z' }];
  client.setQueryData(key, page(initial));
  let tree, data = initial;
  const writes = [];
  window.consents = { locale, account: uid, async request(path, options) {
    options.beforeSend();
    if (path === '') return page(data);
    assert.equal(path, '/revoke');
    writes.push(options.body);
    const id = options.body.grantId;
    data = data.map(row => row.id === id ? { ...row, state: 'revoked', revokedAt } : row);
    return { version: 1, uid, id, revokedAt };
  } };
  function Capture() {
    tree = Consents({ accountId: uid });
    return null;
  }
  const render = () => act(async () => root.render(h(QueryClientProvider, { client }, h(Capture))));
  await render();
  const row = index => findElement(tree, child => child.type === 'ul').props.children[index];
  const button = (index, label) => findElement(row(index), child => child.type === 'button' && child.props.children === label);
  return {
    client, render,
    writes, button, html: () => renderToStaticMarkup(tree), row: index => renderToStaticMarkup(row(index)),
    async change(grant) {
      data = [grant, scheduled];
      await act(async () => { client.setQueryData(key, page(data)); });
      await render();
    },
    async click(index, label) {
      const control = button(index, label);
      assert.ok(control && !control.props.disabled, 'Expected available ' + label);
      await act(async () => { await control.props.onClick(); });
      await render();
    },
  };
}

test('same purpose shows scope, policy, start, expiry and withdrawal without exposing full item IDs', async t => {
  const view = await setup(t);
  assert.match(view.row(0), /Document sharing.*Active.*Whole account.*Policy version policy-1.*2026.*No expiry/);
  assert.match(view.row(1), /Document sharing.*Scheduled.*One item.*82D934.*Policy version policy-2.*2030.*2031/);
  assert.ok(view.row(1).includes(scheduled.grantedAt) && view.row(1).includes(scheduled.expiresAt));
  assert.ok(view.row(2).includes(revokedAt));
  assert.doesNotMatch(view.html(), /private-file|document_sharing/);
  for (const index of [2, 3]) assert.doesNotMatch(view.row(index), /<button/);
});

for (const [index, id] of [[0, 'first'], [1, 'second']]) {
  test('withdraw only the reviewed ' + (index ? 'scheduled' : 'active') + ' permission, then confirm the server state', async t => {
    const view = await setup(t);
    await view.click(index, 'Withdraw consent');
    assert.match(view.row(index), /Confirm withdrawal/);
    await view.click(index, 'Keep consent');
    assert.deepEqual(view.writes, []);
    await view.click(index, 'Withdraw consent');
    await view.click(index, 'Confirm withdrawal');
    assert.deepEqual(view.writes, [{ grantId: id }]);
    assert.match(view.row(index), /Revoked/);
    assert.match(view.html(), /Consent revoked\./);
    assert.ok(view.button(1 - index, 'Withdraw consent'));
  });
}

for (const [index, id] of [[0, 'first'], [1, 'second']]) {
  test('keeping ' + id + ' consent invalidates its confirmation even after a new review', async t => {
    const view = await setup(t);
    await view.click(index, 'Withdraw consent');
    const oldConfirm = view.button(index, 'Confirm withdrawal').props.onClick;
    await view.click(index, 'Keep consent');
    await view.click(index, 'Withdraw consent');
    await act(async () => { await oldConfirm(); });
    assert.deepEqual(view.writes, []);
    await view.click(index, 'Confirm withdrawal');
    assert.deepEqual(view.writes, [{ grantId: id }]);
  });
}

test('switching to a scheduled permission cancels the first confirmation', async t => {
  const view = await setup(t);
  await view.click(0, 'Withdraw consent');
  const previous = view.button(0, 'Confirm withdrawal').props.onClick;
  await view.click(1, 'Withdraw consent');
  await act(async () => { await previous(); });
  assert.deepEqual(view.writes, []);
  await view.click(1, 'Confirm withdrawal');
  assert.deepEqual(view.writes, [{ grantId: 'second' }]);
});

test('a completed refresh cannot reuse a review even when the row is identical', async t => {
  const view = await setup(t);
  await view.click(0, 'Withdraw consent');
  const previous = view.button(0, 'Confirm withdrawal').props.onClick;
  await act(async () => { await view.client.invalidateQueries({ queryKey: consentsKey(uid) }); });
  await view.render();
  await act(async () => { await previous(); });
  assert.deepEqual(view.writes, []);
  assert.doesNotMatch(view.html(), /Confirm withdrawal/);
  await view.click(0, 'Withdraw consent');
  await view.click(0, 'Confirm withdrawal');
  assert.deepEqual(view.writes, [{ grantId: 'first' }]);
});

test('an offline refresh hides old permissions and requires a new review on reconnect', async t => {
  const view = await setup(t);
  await view.click(1, 'Withdraw consent');
  const oldConfirm = view.button(1, 'Confirm withdrawal');
  const online = onlineManager.isOnline();
  let refresh;
  try {
    await act(async () => {
      onlineManager.setOnline(false);
      refresh = view.client.invalidateQueries({ queryKey: consentsKey(uid) });
    });
    await view.render();
    assert.match(view.html(), /Reconnect to review permissions/);
    assert.doesNotMatch(view.html(), /Confirm withdrawal|policy-2|Withdraw consent/);
    await act(async () => { await oldConfirm.props.onClick(); });
    assert.deepEqual(view.writes, []);
  } finally {
    await act(async () => { onlineManager.setOnline(true); await refresh; onlineManager.setOnline(online); });
  }
  await view.render();
  assert.match(view.row(1), /Withdraw consent/);
  assert.doesNotMatch(view.html(), /Confirm withdrawal|Reconnect/);
  await act(async () => { await oldConfirm.props.onClick(); });
  assert.deepEqual(view.writes, []);
});

for (const status of [403, 503]) {
  test('a ' + status + ' refresh requires a new review even when the same permission returns', async t => {
    const view = await setup(t);
    await view.click(1, 'Withdraw consent');
    assert.ok(view.button(1, 'Confirm withdrawal'));
    const request = window.consents.request;
    const refresh = async () => {
      await act(async () => { await view.client.invalidateQueries({ queryKey: consentsKey(uid) }); });
      await view.render();
    };
    window.consents.request = async (path, options) => {
      if (path === '') throw Object.assign(Error('Read interrupted'), { status });
      return request(path, options);
    };
    await refresh();
    assert.match(view.html(), /Consent controls are unavailable/);
    assert.doesNotMatch(view.html(), /Confirm withdrawal|policy-2/);
    window.consents.request = request;
    await refresh();
    assert.ok(view.button(1, 'Withdraw consent'));
    assert.doesNotMatch(view.html(), /Confirm withdrawal/);
    assert.deepEqual(view.writes, []);
  });
}

for (const [index, target] of [[0, active], [1, scheduled]]) {
  test('a later verified read reconciles only the ' + target.state + ' withdrawal without another write', async t => {
    const view = await setup(t);
    const send = window.consents.request;
    window.consents.request = async (...args) => {
      if (args[0] === '/revoke') await send(...args);
      throw Error('Connection interrupted');
    };
    await view.click(index, 'Withdraw consent');
    await view.click(index, 'Confirm withdrawal');
    assert.match(view.html(), /Could not confirm/);
    const refresh = async () => {
      await act(async () => { await view.client.invalidateQueries({ queryKey: consentsKey(uid) }); });
      await view.render();
    };
    const other = index ? active : scheduled;
    window.consents.request = async () => page([{ ...other, state: 'revoked', revokedAt }]);
    await refresh();
    assert.doesNotMatch(view.html(), /Consent revoked\./);
    assert.match(view.html(), /Could not confirm/);
    window.consents.request = send;
    await refresh();
    assert.match(view.row(index), /Revoked/);
    assert.doesNotMatch(view.html(), /Could not confirm/);
    assert.match(view.html(), /Consent revoked\./);
    assert.deepEqual(view.writes, [{ grantId: target.id }]);
  });
}

test('a visible shared view cannot fall back to initial data while rechecking a withdrawal', async t => {
  const view = await setup(t);
  const queryKey = ['account', uid, 'workspace-files', 'workspace'];
  const observer = new QueryObserver(view.client, {
    queryKey, initialData: 'Before', staleTime: Infinity, retry: false,
    queryFn: async () => { throw Error('Service unavailable'); },
  });
  const stop = observer.subscribe(() => {});
  t.after(stop);
  assert.equal(observer.getCurrentResult().data, 'Before');
  await view.click(0, 'Withdraw consent');
  await view.click(0, 'Confirm withdrawal');
  assert.equal(observer.getCurrentResult().data, undefined);
  assert.equal(observer.getCurrentResult().error?.message, 'Service unavailable');
  assert.match(view.row(0), /Revoked/);
});

test('a lost withdrawal receipt uses the verified readback without repeating the request', async t => {
  const view = await setup(t);
  const send = window.consents.request;
  window.consents.request = async (...args) => {
    const result = await send(...args);
    if (args[0] === '/revoke') throw Error('Receipt interrupted');
    return result;
  };
  await view.click(1, 'Withdraw consent');
  await view.click(1, 'Confirm withdrawal');
  assert.deepEqual(view.writes, [{ grantId: 'second' }]);
  assert.match(view.row(1), /Revoked/);
  assert.match(view.html(), /Consent revoked\./);
  assert.doesNotMatch(view.html(), /Could not confirm/);
});

for (const [purpose, scope] of [['document_sharing','portfolio'], ['downloads','workspace-files'],
  ['model_context','guide-conversation'], ['learning_sessions','saved-learning']]) {
  test(purpose + ' withdrawal discards cached and in-flight views even when receipt and refresh are lost', async t => {
    const view = await setup(t);
    await view.change({ ...active, purpose });
    const key = ['account', uid, scope, 'workspace'];
    const other = ['account', 'other', scope, 'workspace'];
    const untouched = ['account', uid, 'workspace-preferences', 'workspace'];
    const previous = consentsKey(uid, 'other-page');
    for (const k of [key, other, untouched, previous]) view.client.setQueryData(k, 'Before');
    const wait = Promise.withResolvers();
    const pending = view.client.fetchQuery({ queryKey: key, queryFn: () => wait.promise }).catch(() => null);
    const send = window.consents.request;
    window.consents.request = async (...args) => {
      if (args[0] === '/revoke') await send(...args);
      throw Error('Connection interrupted');
    };
    await view.click(0, 'Withdraw consent');
    await view.click(0, 'Confirm withdrawal');
    wait.resolve('Late result');
    await pending;
    assert.equal(view.client.getQueryData(key), undefined);
    assert.equal(view.client.getQueryData(previous), undefined);
    assert.equal(view.client.getQueryData(other), 'Before');
    assert.equal(view.client.getQueryData(untouched), 'Before');
    assert.deepEqual(view.writes, [{ grantId: active.id }]);
    assert.match(view.html(), /Could not confirm/);
  });
}

test('updated terms or a changed account cannot reuse the previous confirmation', async t => {
  const view = await setup(t);
  await view.click(0, 'Withdraw consent');
  await view.change({ ...active, consentVersion: 'revised', resourceId: 'different-resource' });
  assert.doesNotMatch(view.html(), /Confirm withdrawal/);
  await view.click(0, 'Withdraw consent');
  window.consents.account = 'other';
  await view.click(0, 'Confirm withdrawal');
  assert.deepEqual(view.writes, []);
  assert.doesNotMatch(view.html(), /Consent revoked\./);
});

for (const locale of ['hi', 'bn']) {
  test('scheduled consent details use the selected language in ' + locale, async t => {
    const view = await setup(t, locale);
    assert.doesNotMatch(view.html(), /Whole account|One item|Policy version|Scheduled|document_sharing|No expiry|Withdraw consent|Starts|Expires/);
    assert.match(view.row(1), locale === 'hi' ? /निर्धारित/ : /নির্ধারিত/);
  });
}

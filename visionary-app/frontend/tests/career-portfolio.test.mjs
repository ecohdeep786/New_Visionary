import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { careerClient, portfolioURL } from '../src/services/careerClient.js';
import { careerCopy } from '../src/lib/careerCopy.js';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, Portfolio;
before(async () => {
  server = await screenServer({});
  ({ default: Portfolio } = await server.ssrLoadModule('/src/components/dashboard/CareerPortfolio.jsx'));
});
after(() => server.close());

const goalId = crypto.randomUUID();
const envelope = { version: 1, uid: 'owner', workspaceId: 'home' };
const first = { id: '124644be-aa00-4ad8-8e93-011a8393cde9', projectId: 'prj_' + crypto.randomUUID(), title: 'Field guide',
  revision: 4, createdAt: '2026-12-26T08:09:10.000Z', revokedAt: null };
const second = { ...first, id: '124644be-dd00-4ad8-8e93-011a8393cde9' };
const render = node => renderToStaticMarkup(createElement(StaticRouter, { location: '/' }, node));
const visibleText = node => render(node).replace(/<[^>]+>/g, ' ');

async function openPortfolio(t, items, locale = 'en') {
  const base = '/workspaces/home/career/portfolio/shares';
  const client = careerClient('owner', 'home', () => 'owner', async (path, options) => {
    if (options.method !== 'POST') {
      assert.equal(path, base + '?goal=' + goalId);
      return { ...envelope, goalId, items, next: null };
    }
    const selected = items.find(item => path === base + '/' + item.id + '/revoke');
    assert.ok(selected);
    items = items.map(item => item === selected ? { ...item, revokedAt: '2026-12-26T09:00:00.000Z', recipientName: null } : item);
    return { ...envelope, id: selected.id, commandId: options.body.commandId };
  });
  const panel = { shares: await client.shares(goalId, null), sources: { projects: [], nextProject: null } };
  const draft = { value: { recipient: 'unsent@example.test', portfolio: null }, readOnly: false };
  const copy = careerCopy(locale);
  let output;
  function Scene() {
    output = Portfolio({ t: copy, locale, scope: ['account','owner','career','home'], id: goalId, client, draft, panel, ready: true,
      reload: async () => { panel.shares = await client.shares(goalId, null); } });
    return null;
  }
  const root = screenRoot(t);
  const queries = new QueryClient();
  await act(async () => root.render(createElement(QueryClientProvider, { client: queries }, createElement(Scene))));
  const row = id => findElement(output, child => child.type === 'li' &&
    findElement(child, node => node.props?.to === portfolioURL(id)));
  const dialog = () => findElement(output, child => child.props?.onAccept);
  return {
    row, dialog,
    review: id => act(async () => {
      findElement(row(id), node => node.props?.children === copy('Revoke access')).props.onClick();
    }),
    list: () => visibleText(findElement(output, child => child.type === 'ul')),
  };
}

test('the current portfolio identifies both recipients, confirms the chosen link and only revokes that link', async t => {
  const view = await openPortfolio(t, [{ ...first, recipientName: 'Asha Roy' }, { ...second, recipientName: 'Anil Sen' }]);
  for (const [item, name] of [[first, 'Asha Roy'], [second, 'Anil Sen']]) {
    const label = visibleText(view.row(item.id));
    assert.ok(label.includes(name), label);
    assert.ok(label.includes(item.id), label);
    assert.match(label, /2026.*8:09/);
  }
  await view.review(first.id);
  assert.match(visibleText(view.dialog()), /Asha Roy/);
  await act(async () => view.dialog().props.onClose());
  assert.doesNotMatch(view.list(), /Revoked/);
  await view.review(second.id);
  const confirmation = visibleText(view.dialog());
  assert.match(confirmation, /Field guide/);
  assert.match(confirmation, /Revision 4/);
  assert.match(confirmation, /Anil Sen/);
  assert.match(confirmation, /2026.*8:09/);
  assert.ok(confirmation.includes(second.id));
  assert.ok(!confirmation.includes(first.id));
  assert.doesNotMatch(confirmation, /Asha Roy|@example.test/);
  await act(view.dialog().props.onAccept);
  assert.match(view.list(), /Revoked/);
  assert.match(visibleText(view.row(first.id)), /Asha Roy/);
  assert.equal(view.row(second.id), undefined);
});

for (const locale of ['hi', 'bn']) {
  test('identical timestamps and older replies without names still identify the selected link in ' + locale, async t => {
    const view = await openPortfolio(t, [first, { ...second, recipientName: null }], locale);
    assert.ok(visibleText(view.row(first.id)).includes(first.id));
    await view.review(first.id);
    const text = visibleText(view.dialog());
    assert.ok(text.includes(first.id));
    assert.ok(!text.includes(second.id));
    assert.doesNotMatch(text, /The recipient|Recipient|Shared|Link ID|@example.test/);
  });
}

test('unusable optional recipient names cannot disclose account details or prevent managing the links', async () => {
  for (const value of ['private@example.test', 'a'.repeat(121), { uid: 'private' }, '  ', 'Reversed\u202e']) {
    const client = careerClient('owner', 'home', () => 'owner', async () => ({
      ...envelope, goalId, items: [{ ...first, recipientName: value, recipientUid: 'hidden', email: 'private@example.test' }], next: null,
    }));
    const page = await client.shares(goalId, null);
    assert.deepEqual(page.items, [{ ...first, recipientName: null }]);
  }
});

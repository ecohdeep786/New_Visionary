import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act, createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { screenRoot } from './helpers/reactScreen.mjs';
import { useCurriculumCatalog } from '../src/hooks/useCurriculumCatalog.js';
import { watchWorkspaceReturn } from '../src/lib/workspaceReturn.js';

const selection = { releaseId: 'release', topicId: 'topic', query: '', after: null };
const initial = { data: { title: 'Previously published' } };

test('KAN-64 membership and publication observers detach when leaving a workspace', t => {
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  t.after(() => { delete globalThis.document; delete globalThis.window; });
  const calls = [];
  const leave = watchWorkspaceReturn(() => calls.push('previous'));
  window.dispatchEvent(new Event('focus'));
  window.dispatchEvent(new Event('pageshow'));
  assert.deepEqual(calls, []);
  leave();
  const stop = watchWorkspaceReturn(() => calls.push('current'));
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('online'));
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  stop();
  window.dispatchEvent(new Event('online'));
  assert.deepEqual(calls, ['current', 'current', 'current']);
});

function harness(t) {
  const root = screenRoot(t);
  const calls = [], views = [];
  const client = { curriculumCatalog(value, signal) {
    const pending = Promise.withResolvers();
    calls.push({ value, signal, ...pending });
    return pending.promise;
  } };
  // The test renderer uses a minimal document. Exercise the real lifecycle events.
  globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  t.after(() => { delete globalThis.document; });
  function Page(props) {
    const result = useCurriculumCatalog(props.client, props.selection, props.initial);
    views.push(result);
    return null;
  }
  return {
    calls, views, client,
    get view() { return views.at(-1).view; },
    server() { renderToString(createElement(Page, { client, selection, initial })); },
    async show(props) {
      await act(async () => root.render(createElement(Page, { client, selection, ...props })));
    },
    async retry() { await act(async () => views.at(-1).reload()); },
    async visibility(state) {
      document.visibilityState = state;
      await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    },
  };
}

test('KAN-64 a later visit to the same URL never reuses the original document grant', async t => {
  const page = harness(t);
  page.server();
  assert.equal(page.view.data, initial.data);
  assert.equal(page.calls.length, 0);
  page.views.length = 0;
  await page.show({ initial });
  assert.ok(page.views.every(result => !result.view?.data));
  assert.equal(page.calls.length, 1);
  await act(async () => page.calls[0].reject({ status: 403, message: 'private' }));
  assert.equal(page.view.unavailable, true);
  assert.equal(page.view.data, undefined);
  assert.deepEqual(page.view.failure, { status: 403 });
  await page.retry();
  await act(async () => page.calls[1].resolve({ title: 'Reauthorized' }));
  assert.equal(page.view.data.title, 'Reauthorized');
});

test('KAN-64 going back before the next topic resolves cannot restore a cached result', async t => {
  const page = harness(t);
  await page.show();
  await act(async () => page.calls[0].resolve(initial.data));
  await page.show({ selection: { ...selection, topicId: 'another' } });
  await page.show();
  assert.equal(page.view?.data, undefined);
  assert.equal(page.calls[1].signal.aborted, true);
  await act(async () => page.calls[1].resolve(initial.data));
  assert.equal(page.view?.data, undefined);
  await act(async () => page.calls[2].resolve({ title: 'Current' }));
  assert.equal(page.view.data.title, 'Current');
  await page.show({ client: { ...page.client } });
  assert.equal(page.view?.data, undefined);
});

test('KAN-64 returning, reconnecting and restoring a frozen page recheck publication', async t => {
  const page = harness(t);
  await page.show();
  await act(async () => page.calls[0].resolve(initial.data));
  await page.visibility('hidden');
  assert.equal(page.calls.length, 1);
  await page.visibility('visible');
  assert.equal(page.view?.data, undefined);
  assert.equal(page.calls.length, 2);
  await act(async () => window.dispatchEvent(new Event('online')));
  assert.equal(page.calls[1].signal.aborted, true);
  await act(async () => page.calls[2].reject({ status: 404 }));
  await act(async () => page.calls[1].resolve(initial.data));
  assert.equal(page.view.unavailable, true);
  assert.equal(page.view.data, undefined);
  await act(async () => window.dispatchEvent(new Event('pageshow')));
  assert.equal(page.calls.length, 3);
  await act(async () => window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })));
  assert.equal(page.calls.length, 4);
  assert.deepEqual(page.calls.at(-1).value, selection);
  await act(async () => page.calls.at(-1).reject({ status: 503 }));
  assert.equal(page.view.data, undefined);
  assert.equal(page.view.failed, true);
});

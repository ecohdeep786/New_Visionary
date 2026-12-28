import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { careerClient, careerKey } from '../src/services/careerClient.js';
import { careerCopy } from '../src/lib/careerCopy.js';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

const goal = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const root = '/workspaces/home/career/self-reviews';
const scope = { version: 1, uid: 'owner', workspaceId: 'home', goalId: goal };
const savedAt = '2026-12-27T11:00:00.000Z';
const draft = { revision: 25, body: 'First reflection', updatedAt: savedAt };
const offer = { ...scope, draft, canSaveVersions: true, latestVersionRevision: 23 };
const item = revision => ({ revision, savedAt, body: 'Private reflection ' + revision });
const page = { ...scope, items: [item(23), item(19)], next: 19 };
const receipt = { ...scope, revision: 25, savedAt };
const clientFor = (transport, teacher = false, who = () => scope.uid) =>
  careerClient(scope.uid, scope.workspaceId, who, transport, teacher);

test('only a supported personal career review exposes version controls and the latest saved revision', async () => {
  const current = await clientFor(async () => offer).review(goal);
  assert.equal(current.canSaveVersions, true);
  assert.equal(current.latestVersionRevision, 23);
  for (const canSaveVersions of [undefined, false, 'true']) {
    assert.deepEqual(await clientFor(async () => ({ ...scope, draft, canSaveVersions })).review(goal), draft);
  }
  const teaching = clientFor(async () => ({ ...offer, goalKind: 'teaching' }), true);
  assert.deepEqual(await teaching.review(goal), draft);
  for (const latestVersionRevision of [0, 26, 1.5, '23', undefined]) {
    await assert.rejects(clientFor(async () => ({ ...offer, latestVersionRevision })).review(goal), { status: 503 });
  }
});

test('Save version pins only the acknowledged revision and history uses an exclusive cursor', async () => {
  const requests = [];
  const client = clientFor(async (url, { method, body }) => {
    requests.push([url, method, body]);
    return body ? receipt : url.includes('before') ? { ...scope, items: [item(7)], next: null } : page;
  });
  assert.equal((await client.saveReviewVersion(goal, 25)).revision, 25);
  const first = await client.reviewVersions(goal);
  const older = await client.reviewVersions(goal, first.next);
  assert.deepEqual([...first.items, ...older.items].map(row => row.revision), [23, 19, 7]);
  assert.equal(older.next, null);
  assert.deepEqual(requests, [
    [root + '/versions', 'POST', { version: 1, goalId: goal, expectedRevision: 25 }],
    [root + '/versions?goal=' + goal, undefined, undefined],
    [root + '/versions?goal=' + goal + '&before=19', undefined, undefined],
  ]);
  const teaching = clientFor(async () => { throw Error('Unexpected teacher request'); }, true);
  await assert.rejects(teaching.saveReviewVersion(goal, 25), { status: 404 });
  await assert.rejects(teaching.reviewVersions(goal), { status: 404 });
  for (const bad of [0, -1, 1.5, '25', 2147483648]) {
    await assert.rejects(client.saveReviewVersion(goal, bad));
    await assert.rejects(client.reviewVersions(goal, bad));
  }
  assert.equal(requests.length, 3);
});

test('private version receipts and pages reject foreign scope, contradictory revisions and late account changes', async () => {
  for (const patch of [{ uid: 'other' }, { workspaceId: 'team' }, { goalId: other }, { goalKind: 'teaching' }]) {
    await assert.rejects(clientFor(async () => ({ ...receipt, ...patch })).saveReviewVersion(goal, 25), { status: 503 });
    await assert.rejects(clientFor(async () => ({ ...page, ...patch })).reviewVersions(goal), { status: 503 });
  }
  for (const patch of [{ revision: 26 }, { savedAt: 'yesterday' }, { revision: '25' }]) {
    await assert.rejects(clientFor(async () => ({ ...receipt, ...patch })).saveReviewVersion(goal, 25), { status: 503 });
  }
  for (const items of [[item(23)], [item(1), item(2)], [item(2), item(2)], [{ ...item(2), body: ' ' }],
    [{ ...item(2), savedAt: 'bad' }], Array.from({ length: 11 }, (_, index) => item(22 - index))]) {
    await assert.rejects(clientFor(async () => ({ ...scope, items, next: null })).reviewVersions(goal, 23), { status: 503 });
  }
  await assert.rejects(clientFor(async () => ({ ...page, next: 14 })).reviewVersions(goal), { status: 503 });
  let active = scope.uid;
  const client = clientFor(async () => { active = 'other'; return page; }, false, () => active);
  await assert.rejects(client.reviewVersions(goal), { status: 404 });
});

let server, Career;
before(async () => {
  server = await screenServer({
    'hooks/useWorkspace.js': 'export const useWorkspace = () => globalThis.careerFixture.workspace;',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {currentProfile: () => ({ id: globalThis.careerFixture.uid })};',
    'api/firebase/authTransport.js': 'export const createAuthTransport = () => (...args) => globalThis.careerFixture.send(...args);',
  });
  ({ default: Career } = await server.ssrLoadModule('/src/pages/dashboard/AccountCareer.jsx'));
});
after(() => server?.close());

async function editor(t, { teacher = false, personal = true, enabled = true, locale = 'en', transport, initial = draft } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [];
  let saved = initial;
  globalThis.careerFixture = {
    uid: scope.uid,
    workspace: { ctx: { personId: scope.uid, workspaceId: 'home', locale, role: teacher ? 'teacher' : 'professional' },
      active: { isPersonal: personal, role: 'OWNER' } },
    async send(url, options) {
      calls.push([url, options.body]);
      if (transport) return transport(url, options);
      if (url === root && options.body) {
        saved = { ...saved, body: options.body.body, revision: saved.revision + 1 };
        return { ...scope, id: goal, commandId: options.body.commandId, revision: saved.revision };
      }
      if (url === root + '?goal=' + goal) return { ...offer, draft: saved };
      if (url === root + '/versions') return { ...receipt, revision: options.body.expectedRevision };
      if (url === root + '/versions?goal=' + goal) return page;
      if (url === root + '/versions?goal=' + goal + '&before=19') return { ...scope, items: [item(7)], next: null };
      throw Error('Unexpected career request');
    },
  };
  const view = screenRoot(t);
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } });
  const key = careerKey(scope.uid, 'home', goal, 'review', null, teacher);
  const selected = { id: goal, revision: 2, data: { title: 'Reflection', step: 'review' } };
  cache.setQueryData(key, { goals: { personal, selected, items: [], next: null }, step: 'review',
    panel: { draft: enabled ? { ...initial, canSaveVersions: true, latestVersionRevision: 23 } : initial } });
  let tree;
  function Scene() {
    const page = Career({ growth: teacher });
    const content = page.type(page.props);
    const section = findElement(content, node => node.props?.goal?.id === goal);
    const detail = section.type(section.props);
    const review = findElement(detail, node => node.props?.saved?.body !== undefined);
    tree = review.type(review.props);
    return null;
  }
  const router = createMemoryRouter([{ path: '*', element: createElement(Scene) }],
    { initialEntries: ['/dashboard/career?goal=' + goal + '&step=review'] });
  t.after(() => { router.dispose(); cache.clear(); delete globalThis.careerFixture; });
  await act(async () => view.render(createElement(QueryClientProvider, { client: cache }, createElement(RouterProvider, { router }))));
  const input = () => findElement(tree, node => node.type === 'textarea').props;
  const label = value => findElement(tree, node => node.props?.children === value)?.props;
  async function flush(ms = 10) {
    await act(async () => { t.mock.timers.tick(ms); });
    await act(async () => { t.mock.timers.tick(10); });
  }
  return { calls, input, label, flush, current: () => cache.getQueryData(key).panel.draft,
    alert: () => findElement(tree, node => node.props?.role === 'alert'),
    control: () => findElement(tree, node => node.props?.draft?.save)?.props,
    edit: value => act(async () => input().onChange({ target: { value } })),
    click: async value => { await act(async () => { await label(value).onClick(); }); await flush(); },
  };
}

test('editing autosaves the current reflection only and Save version pins the verified draft once', async t => {
  const view = await editor(t);
  assert.equal(view.label('Save version')?.variant, 'quiet');
  assert.deepEqual(view.calls, []);
  await view.edit('I learned to check the sources.');
  assert.equal(view.label('Save version').disabled, true);
  await view.flush(650);
  assert.deepEqual(view.calls.map(([url]) => url), [root, root + '?goal=' + goal]);
  assert.equal(view.current().revision, 26);
  assert.equal(view.label('Save version').disabled, false);
  const save = view.label('Save version').onClick;
  await act(async () => Promise.all([save(), save()]));
  await view.flush();
  assert.deepEqual(view.calls.slice(2), [[root + '/versions', { version: 1, goalId: goal, expectedRevision: 26 }]]);
  assert.equal(view.current().latestVersionRevision, 26);
  assert.equal(view.label('Save version').disabled, true);
  await view.edit('   ');
  await view.flush(650);
  assert.equal(view.label('Save version').disabled, true);
});

test('private history opens on demand and pages older versions without replacing the reflection', async t => {
  const view = await editor(t);
  assert.equal(view.label('Saved versions')?.['aria-expanded'], false);
  assert.deepEqual(view.calls, []);
  await view.click('Saved versions');
  assert.ok(view.label('Private reflection 23'));
  assert.equal(view.label('Private reflection 7'), undefined);
  await view.click('Older versions');
  assert.ok(view.label('Private reflection 23'));
  assert.ok(view.label('Private reflection 7'));
  assert.equal(view.label('Older versions'), undefined);
  assert.equal(view.input().value, draft.body);
  assert.deepEqual(view.calls.map(([url]) => url), [root + '/versions?goal=' + goal, root + '/versions?goal=' + goal + '&before=19']);
  await view.click('Saved versions');
  assert.equal(view.label('Private reflection 23'), undefined);
});

test('a delayed version receipt preserves newer typing and a lost response can retry the same revision', async t => {
  const slow = Promise.withResolvers();
  let first = true;
  const view = await editor(t, { transport: async () => {
    if (first) { first = false; throw Object.assign(Error('offline'), { status: 503 }); }
    return slow.promise;
  } });
  assert.ok(view.label('Save version'));
  await view.click('Save version');
  assert.ok(view.alert());
  assert.equal(view.current().latestVersionRevision, 23);
  let pending;
  await act(async () => { pending = view.label('Save version').onClick(); });
  await view.edit('New text typed during the save');
  await act(async () => { slow.resolve(receipt); await pending; });
  await view.flush();
  assert.equal(view.input().value, 'New text typed during the save');
  assert.equal(view.current().latestVersionRevision, 25);
  assert.equal(view.label('Save version').disabled, true);
  assert.equal(view.calls.length, 2);
  assert.deepEqual(view.calls[0], view.calls[1]);
});

test('a stale version request follows the other device’s clean draft and never saves that revision implicitly', async t => {
  const view = await editor(t, { transport: async url => {
    if (url === root + '/versions') throw Object.assign(Error('changed'), { status: 409, code: 'revision_conflict' });
    return { ...offer, draft: { ...draft, body: 'Edited on the other device', revision: 26 } };
  } });
  await view.click('Save version');
  assert.equal(view.input().value, 'Edited on the other device');
  assert.ok(view.alert());
  assert.equal(view.label('Save version').disabled, false);
  assert.deepEqual(view.calls.map(([url]) => url), [root + '/versions', root + '?goal=' + goal]);
});

test('after a denial, only a confirmed first page may show private history again', async t => {
  let firstPageReads = 0;
  const view = await editor(t, { transport: async url => {
    if (url.endsWith('before=19')) throw Object.assign(Error('access revoked'), { status: 404 });
    if (++firstPageReads === 2) throw Object.assign(Error('offline'), { status: 503 });
    return page;
  } });
  await view.click('Saved versions');
  assert.ok(view.label('Private reflection 23'));
  await view.click('Older versions');
  assert.ok(view.alert());
  assert.equal(view.label('Private reflection 23'), undefined);
  assert.equal(view.label('Save version').disabled, true);
  await view.click('Try again');
  assert.ok(view.alert());
  assert.equal(view.label('Private reflection 23'), undefined);
  assert.equal(view.label('Save version').disabled, true);
  await view.click('Try again');
  assert.equal(firstPageReads, 3);
  assert.ok(view.label('Private reflection 23'));
  assert.equal(view.label('Save version').disabled, false);
});

for (const deniedAt of ['write', 'readback']) {
  test('a denied draft ' + deniedAt + ' hides private history and preserves unsaved text', async t => {
    const view = await editor(t, { transport: async (url, { body }) => {
      if (url.includes('/versions?')) return page;
      if (url === root && deniedAt === 'readback') return { ...scope, id: goal, commandId: body.commandId, revision: 26 };
      throw Object.assign(Error('access revoked'), { status: deniedAt === 'write' ? 403 : 404 });
    } });
    await view.click('Saved versions');
    assert.ok(view.label('Private reflection 23'));
    await view.edit('This edit is still mine.');
    await view.flush(650);
    assert.equal(view.input().value, 'This edit is still mine.');
    assert.equal(view.label('Private reflection 23'), undefined);
    assert.equal(view.label('Save version').disabled, true);
    assert.ok(view.alert());
    await view.click('Saved versions');
    assert.equal(view.label('Saved versions').disabled, true);
  });
}

for (const action of ['save version', 'write', 'readback']) {
  test('an account conflict during ' + action + ' cannot expose the prior account’s versions', async t => {
    const view = await editor(t, { transport: async (url, { body }) => {
      if (url.includes('/versions?')) return page;
      if (url === root && action === 'readback') return { ...scope, id: goal, commandId: body.commandId, revision: 26 };
      throw Object.assign(Error('account changed'), { status: 409 });
    } });
    await view.click('Saved versions');
    assert.ok(view.label('Private reflection 23'));
    if (action === 'save version') await view.click('Save version');
    else {
      await view.edit('Work in progress');
      await view.flush(650);
      assert.equal(view.input().value, 'Work in progress');
    }
    assert.equal(view.label('Private reflection 23'), undefined);
    assert.equal(view.label('Save version').disabled, true);
    assert.equal(view.calls.length, action === 'readback' ? 3 : 2);
  });
}

test('a late receipt from another account cannot mark this draft saved or leave the history open', async t => {
  const view = await editor(t, { transport: async (_url, options) => {
    if (!options.body) return page;
    globalThis.careerFixture.uid = 'other';
    return receipt;
  } });
  await view.click('Saved versions');
  await view.click('Save version');
  assert.equal(view.current().latestVersionRevision, 23);
  assert.equal(view.label('Private reflection 23'), undefined);
  assert.equal(view.label('Save version').disabled, true);
});

test('an older first page cannot claim to include a newer acknowledged version', async t => {
  const view = await editor(t, { transport: async () => ({ ...page, items: [item(19)], next: null }) });
  await view.click('Saved versions');
  assert.ok(view.alert());
  assert.equal(view.label('Private reflection 19'), undefined);
});

for (const options of [{ teacher: true }, { personal: false }, { personal: null }, { enabled: false }]) {
  test('the existing draft editor stays available without version controls ' + JSON.stringify(options), async t => {
    const view = await editor(t, options);
    assert.equal(view.label('Save version'), undefined);
    assert.equal(view.label('Saved versions'), undefined);
    assert.ok(!view.control().autoSaveOnly);
    assert.equal(view.input().value, draft.body);
    assert.deepEqual(view.calls, []);
  });
}

test('the private version actions use Hindi and Bengali copy', () => {
  for (const [locale, script] of [['hi', /\p{Script=Devanagari}/u], ['bn', /\p{Script=Bengali}/u]]) {
    for (const key of ['Save version', 'Saved versions', 'Older versions', 'Version saved.']) {
      assert.match(careerCopy(locale)(key), script);
    }
  }
});

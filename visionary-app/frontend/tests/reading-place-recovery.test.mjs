import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { act, createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { IsRestoringProvider, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, StaticRouter } from 'react-router-dom';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

const requestId = '12964e41-9cc6-439f-8a41-e8184876ff31';
const damaged = { status: 503, code: 'curriculum_place_unconfirmed', requestId, message: 'sensitive service detail' };

test('KAN-70 Practice distinguishes a missing saved chapter from a failed, paused or unverified read', async t => {
  const server = await screenServer({
    'lib/AuthContext.jsx': 'export const useAuth=()=>({account:{id:"student"}});',
    'hooks/useWorkspace.js': 'export const useWorkspace=()=>({ctx:{role:"student",workspaceId:"my"},active:{isPersonal:true,role:"OWNER"}});',
    'hooks/usePracticeQueue.js': 'export const usePracticeQueue=()=>({due:[]});',
    'hooks/useExploreChecks.js': 'export const useExploreChecks=()=>({summary:{total:0}});',
    'hooks/useCurriculumProgress.js': 'export const state={}; export const useCurriculumProgress=()=>state.current;',
    'components/dashboard/ConnectedPracticeTracks.jsx': 'export default ({emptyFallback})=>emptyFallback;',
    'components/dashboard/ExploreChecksPanel.jsx': 'export default ()=>null;',
  });
  t.after(() => server.close());
  const { state } = await server.ssrLoadModule('/src/hooks/useCurriculumProgress.js');
  const { default: Practice } = await server.ssrLoadModule('/src/components/dashboard/ConnectedPracticeQueue.jsx');
  const render = (current, locale = 'en') => {
    state.current = current;
    return renderToStaticMarkup(h(StaticRouter, { location: '/dashboard/practice' }, h(Practice, { locale })));
  };
  const error = { ...damaged, code: undefined };
  const failure = render({ isError: true, error });
  assert.match(failure, /No practice due/);
  assert.match(failure, /Try again/);
  assert.match(failure, new RegExp(requestId));
  assert.doesNotMatch(failure, /sensitive service detail|Try a question/);
  assert.match(render({ isPaused: true }), /Reconnect/);
  assert.doesNotMatch(render({ isSuccess: true, data: { progress: null } }), /Try again|Reconnect|Contact Support/);
  for (const locale of ['en', 'hi', 'bn']) {
    const help = render({ isError: true, error: damaged }, locale);
    assert.match(help, /href="\/dashboard\/support"/);
    assert.doesNotMatch(help, /Try again|sensitive service detail/);
  }
});

async function setup(t) {
  const server = await screenServer({
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
    'hooks/useCurriculumProgress.js': `
      export const view = {};
      export const useCurriculumProgress = () => ({ isError: true, error: view.error, refetch() {} });
      export const useCurriculumOutline = () => ({ isSuccess: true, data: view.outline });
    `,
    'hooks/useSubjectProgress.js': 'export const useSubjectProgress = () => ({ positions: new Map() });',
    'components/dashboard/StudyExample.jsx': 'export default () => null;',
  });
  t.after(() => server.close());
  const { view } = await server.ssrLoadModule('/src/hooks/useCurriculumProgress.js');
  const { default: Learn } = await server.ssrLoadModule('/src/components/dashboard/PersonalCurriculum.jsx');
  const client = new QueryClient();
  t.after(() => client.clear());
  const subject = { title: 'Science', kind: 'subject', id: 'science', bookCount: 1, chapterCount: 1 };
  const chapter = { title: 'Cells', kind: 'chapter', id: 'cells', childCount: 0 };
  const source = { kind: 'syllabus', medium: 'en', provider: 'School', officialUrl: 'https://example.invalid/chapter' };
  return function render(error, locale = 'en', node = true, outline) {
    view.error = error;
    view.outline = outline ?? {
      status: 'ready', selection: { kind: 'school', board: 'CBSE', classLevel: 'Class 9', medium: 'en' },
      release: { id: 'course', academicYear: '2026', revision: 1, manifestDigest: '1'.repeat(64) },
      ...(node ? { node: chapter, source, trail: [subject, chapter], children: [] } : { subjects: [{ ...subject, source }] }),
    };
    return renderToStaticMarkup(h(QueryClientProvider, { client },
      h(StaticRouter, { location: '/dashboard/learn' + (node ? '?node=cells' : '') },
        h(Learn, { accountId: 'owner', workspaceId: 'personal', locale }))));
  };
}

test('Learn distinguishes an unpublished curriculum from a saved preparation request', async t => {
  const render = await setup(t);
  for (const status of ['not_requested', 'open', 'ready']) {
    const html = render(null, 'en', false, { status: 'preparing', preparation: { status }, subjects: [] });
    assert.match(html, /Curriculum not yet available/);
    assert.equal(html.includes('Preparation request saved.'), status !== 'not_requested');
    assert.equal(html.includes('Save preparation request'), status === 'not_requested');
  }
});

test('a confirmed reading problem keeps the published chapter usable and gives one safe support path', async t => {
  const render = await setup(t);
  for (const locale of ['en', 'hi', 'bn']) {
    const html = render(damaged, locale);
    assert.equal(html.split('href="/dashboard/support"').length, 2);
    assert.equal(html.split(requestId).length, 2);
    assert.match(html, /href="https:\/\/example\.invalid\/chapter"/);
    assert.doesNotMatch(html, /sensitive service detail|Try again|Opening this document saves|Save my place|Save this reading place/);
    if (locale === 'en') assert.match(html, /history is unchanged/);
    else assert.doesNotMatch(html, /history is unchanged|Contact Support/);
  }
  const shelf = render({ ...damaged, requestId: 'untrusted-reference' }, 'en', false);
  assert.match(shelf, /Science/);
  assert.match(shelf, /href="\/dashboard\/support"/);
  assert.doesNotMatch(shelf, /untrusted-reference|Try again/);
});

test('after a failed chapter save only a fresh authenticated history check can dismiss support', async t => {
  const server = await screenServer({
    'api/firebase/authAdapter.js': "export const firebaseAuth = { id: 'owner', currentProfile() { return { id: this.id }; } };",
    'hooks/useSubjectProgress.js': 'export const useSubjectProgress = () => ({ positions: new Map() });',
    'components/dashboard/StudyExample.jsx': 'export default () => null;',
  });
  t.after(() => server.close());
  const { default: Learn } = await server.ssrLoadModule('/src/components/dashboard/PersonalCurriculum.jsx');
  const { firebaseAuth } = await server.ssrLoadModule('/src/api/firebase/authAdapter.js');
  const root = screenRoot(t);
  const client = new QueryClient();
  t.after(() => client.clear());
  const scope = { version: 1, uid: 'owner', workspaceId: 'personal' };
  const subject = { kind: 'subject', id: 'science', title: 'Science' };
  const book = { kind: 'book', id: 'biology', title: 'Biology' };
  const chapter = { kind: 'chapter', id: 'cells', title: 'Cells', childCount: 0 };
  const trail = [subject, book, chapter];
  const source = { kind: 'syllabus', provider: 'School', version: '1', medium: 'en',
    officialUrl: 'https://example.invalid/chapter', verifiedOn: '2026-12-02', sha256: 'a'.repeat(64) };
  const outline = { ...scope, status: 'ready', source, node: chapter, trail, children: [],
    selection: { kind: 'school', medium: 'en', subjectInterests: [] },
    release: { id: 'course', revision: 1, medium: 'en', academicYear: '2026', manifestDigest: '1'.repeat(64) } };
  const at = '2026-12-04T09:00:00.000Z';
  const current = { ...scope, revision: 4, progress: { kind: 'chapter', nodeId: 'cells', title: 'Cells', trail, startedAt: at, updatedAt: at } };
  const valid = { ...current, previous: [{ nodeId: 'plants', title: 'Plants', updatedAt: at }] };
  const key = ['account', 'owner', 'personal-curriculum-place', 'personal'];
  client.setQueryData(['account', 'owner', 'recent-curriculum-reading', 'personal'], valid);
  const writes = [];
  const retryRef = '71d19e1c-b7ea-45fb-b205-2efada459d80';
  let history, reads = 0, tree;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === '/api/auth/csrf') return Response.json({ token: 'csrf' });
    if (url.startsWith('/api/auth/me')) return Response.json({ id: firebaseAuth.id });
    if (url.includes('/curriculum/node?')) return Response.json(outline);
    if (url.endsWith('/curriculum/progress') && options.method === 'POST') {
      writes.push(JSON.parse(options.body));
      if (writes.length > 1) return Response.json({}, { status: 429, headers: { 'X-Request-Id': retryRef } });
      return Response.json(damaged, { status: 503, headers: { 'X-Request-Id': requestId } });
    }
    if (url.endsWith('/progress?workspaceId=personal')) return Response.json(current);
    assert.equal(url, '/api/account/learning/curriculum/progress?workspaceId=personal&view=recent');
    assert.equal(options.headers['X-Visionary-Account'], 'owner');
    reads++;
    return history();
  });
  function Harness() {
    tree = Learn({ accountId: 'owner', workspaceId: 'personal', locale: 'en' });
    return null;
  }
  const find = predicate => findElement(tree, node => node.props && predicate(node.props))?.props;
  const refresh = () => find(props => props.children === 'Refresh reading');
  const support = () => find(props => props.error?.requestId === requestId);
  async function settle(ready) {
    for (let i = 0; i < 100 && !ready(); i++) await act(async () => { await delay(5); });
    assert.ok(ready());
  }
  await act(async () => root.render(h(QueryClientProvider, { client },
    h(MemoryRouter, { initialEntries: ['/dashboard/learn?node=cells'] }, h(Harness)))));
  const open = () => find(props => props.href === source.officialUrl && props.onClick);
  await settle(() => open() && client.getQueryData(key));
  await act(async () => open().onClick());
  await settle(support);
  await act(async () => client.refetchQueries({ queryKey: key, exact: true }));
  assert.ok(support());
  assert.equal(reads, 0);
  assert.ok(refresh());
  const check = async response => {
    history = response;
    await act(async () => { await refresh().onClick(); });
  };
  for (const reply of [current, { ...valid, uid: 'other' }, { ...valid, workspaceId: 'other' },
    { ...valid, revision: 3 }, { ...valid, previous: [current.progress] },
    { ...valid, progress: null, previous: [current.progress] }]) {
    await check(() => Response.json(reply));
    assert.ok(support());
  }
  await check(() => Response.json({}, { status: 429 }));
  assert.ok(support());
  await check(() => Response.json(damaged, { status: 503 }));
  assert.ok(support());
  await check(() => { firebaseAuth.id = 'other'; return Response.json(valid); });
  assert.ok(support());
  firebaseAuth.id = 'owner';
  await check(() => {
    client.setQueryData(key, { ...current, revision: 5 });
    return Response.json(valid);
  });
  assert.ok(support());
  const confirmed = { ...valid, revision: 5 };
  await check(() => Response.json({ ...confirmed, progress: {
    ...confirmed.progress, startedAt: '2026-12-02T08:00:00.000Z', updatedAt: '2026-12-03T08:00:00.000Z',
  } }));
  assert.ok(support());
  await check(() => Response.json(confirmed));
  await settle(() => !support());
  assert.equal(refresh(), undefined);
  assert.equal(reads, 12);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].expectedRevision, 4);
  assert.equal(writes[0].replaceUnconfirmed, undefined);
  await act(async () => open().onClick());
  await settle(() => find(props => props.id === retryRef));
  assert.deepEqual(writes, [writes[0], writes[0]], 'an explicit retry keeps the unresolved command');
  const warning = find(props => props.id === 'pc-place-status');
  assert.equal(warning.role, 'alert');
  assert.equal(warning.children, 'Your saved place could not be confirmed.');
});

test('ordinary service failure or access denial cannot trigger the saved-place message', async t => {
  const render = await setup(t);
  for (const error of [{ status: 503, requestId }, { ...damaged, status: 403 }, { status: 429 }]) {
    const html = render(error);
    assert.doesNotMatch(html, /history is unchanged|href="\/dashboard\/support"/);
    if (error.status === 503) assert.match(html, /Try again/);
  }
});

test('the first rendered Learn page uses the server reference without a second request or a save promise', async t => {
  const entry = await readFile(new URL('../src/entry-server.jsx', import.meta.url), 'utf8');
  const server = await screenServer({
    'App.jsx': 'export default null; export const productRoutes = [{ path: "/" }];',
    'entry-server.jsx': entry + '\nexport { learningPage };',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
    'hooks/useSubjectProgress.js': 'export const useSubjectProgress = () => ({ positions: new Map() });',
    'components/dashboard/StudyExample.jsx': 'export default () => null;',
  });
  t.after(() => server.close());
  const { learningPage } = await server.ssrLoadModule('/src/entry-server.jsx');
  const { default: Learn } = await server.ssrLoadModule('/src/components/dashboard/PersonalCurriculum.jsx');
  const account = { id: 'owner', identity: 'student', account_features: {} };
  const workspace = { id: 'personal', role: 'OWNER', isPersonal: true };
  const source = { provider: 'School', kind: 'syllabus', version: '1', medium: 'en',
    officialUrl: 'https://example.invalid/chapter', verifiedOn: '2026-12-02', sha256: 'a'.repeat(64) };
  const subject = { title: 'Science', id: 'science', kind: 'subject', bookCount: 1, chapterCount: 1, source, preferred: false };
  const book = { title: 'Biology', id: 'biology', kind: 'book', childCount: 1 };
  const chapter = { title: 'Cells', id: 'cells', kind: 'chapter', childCount: 0 };
  const outline = { version: 1, uid: account.id, workspaceId: workspace.id, status: 'ready',
    selection: { kind: 'school', medium: 'en', subjectInterests: [] },
    release: { id: 'course', revision: 1, medium: 'en', academicYear: '2026', manifestDigest: '1'.repeat(64) } };
  for (const node of [chapter, subject, null]) {
    const client = new QueryClient();
    t.after(() => client.clear());
    const location = '/dashboard/learn' + (node ? '?node=' + node.id : '');
    const requests = [];
    const queries = await learningPage(new URL(location, 'http://student.localhost:5197'), account, workspace, async path => {
      if (path === '/auth/me?passive=1') return account;
      if (path.startsWith('/account/learning/curriculum/progress?')) {
        requests.push(path);
        throw damaged;
      }
      if (path.startsWith('/account/learning/curriculum/node?')) return { ...outline, source, node,
        trail: node === chapter ? [subject, book, chapter] : [subject], children: node === chapter ? [] : [book] };
      if (path.startsWith('/account/learning/curriculum?')) return { ...outline, subjects: [subject] };
      throw Object.assign(Error('Unrelated read'), { status: 404 });
    }, {});
    assert.equal(requests.length, 1);
    assert.equal(requests[0].includes('view=recent'), node !== chapter);
    for (const { key, data, error } of queries) {
      if (error) client.getQueryCache().build(client, { queryKey: key }).setState({
        status: 'error', error: Object.assign(Error('Read failed'), error), errorUpdatedAt: Date.now(), errorUpdateCount: 1,
      });
      else client.setQueryData(key, data);
    }
    const html = renderToStaticMarkup(h(QueryClientProvider, { client }, h(IsRestoringProvider, { value: true },
      h(StaticRouter, { location }, h(Learn, { accountId: account.id, workspaceId: workspace.id, locale: 'en' })))));
    assert.equal(html.split('href="/dashboard/support"').length, 2, location);
    assert.equal(html.split(requestId).length, 2);
    assert.doesNotMatch(html, /sensitive service detail|Save my place|Opening this document saves|Try again/);
  }
});

test('Progress withholds an unverified title and count after a failed refresh', async t => {
  const server = await screenServer({
    'hooks/useExploreChecks.js': 'export const useExploreChecks = () => ({ summary: { weekCount: 0, due: [] } });',
  });
  t.after(() => server.close());
  const { default: Progress } = await server.ssrLoadModule('/src/components/dashboard/ProgressStory.jsx');
  const client = new QueryClient();
  t.after(() => client.clear());
  const queryKey = ['account', 'owner', 'recent-curriculum-reading', 'personal'];
  const render = () => renderToStaticMarkup(h(StaticRouter, null,
    h(Progress, { locale: 'en', reading: client.getQueryState(queryKey) })));
  client.setQueryData(queryKey, { progress: { title: 'Earlier chapter' }, previous: [] });
  assert.match(render(), /Earlier chapter/);
  await assert.rejects(client.fetchQuery({ queryKey, retry: false, staleTime: 0, queryFn: async () => { throw damaged; } }));
  const html = render();
  assert.doesNotMatch(html, /Earlier chapter|No learning recorded|Reading places/);
  assert.match(html, /Explore checks/);
});

test('Progress reports a practice total only after a complete, confirmed queue read', async t => {
  const server = await screenServer({
    'hooks/useExploreChecks.js': 'export const useExploreChecks = () => ({ summary: { weekCount: 0, due: [] } });',
  });
  t.after(() => server.close());
  const { default: Progress } = await server.ssrLoadModule('/src/components/dashboard/ProgressStory.jsx');
  const render = practice => renderToStaticMarkup(h(StaticRouter, null,
    h(Progress, { locale: 'en', reading: { data: { previous: [] } }, practice })));
  const queue = { isSuccess: true, due: [{ id: 'a' }], currentPractice: { id: 'a' } };
  assert.match(render(queue), /Practice ready<\/dt><dd>1<\/dd>/);
  assert.match(render({ isSuccess: true, due: [] }), /Practice ready<\/dt><dd>0<\/dd>/);
  for (const unavailable of [{ isSuccess: false }, { isPaused: true }, { hasNextPage: true },
    { currentPracticeUnavailable: true }, { isError: true }]) {
    assert.doesNotMatch(render({ ...queue, ...unavailable }), /Practice ready|No learning recorded/);
  }
});

test('Progress scopes the empty history to chapters and lessons when practice is separate', async t => {
  const server = await screenServer({
    'hooks/ConnectedWorkspaceProvider.jsx': `
      export const useConnectedWorkspace = () => ({ active: { id: 'personal' }, status: 'ready' });
    `,
    'hooks/useExploreChecks.js': 'export const useExploreChecks = () => ({ summary: { weekCount: 0, due: [] } });',
  });
  t.after(() => server.close());
  const { default: History } = await server.ssrLoadModule('/src/components/dashboard/ConnectedLearningHistory.jsx');
  const { default: Progress } = await server.ssrLoadModule('/src/components/dashboard/ProgressStory.jsx');
  const client = new QueryClient();
  t.after(() => client.clear());
  client.setQueryData(['account', 'owner', 'saved-learning', 'personal', null], { items: [] });
  const reading = { isSuccess: true, data: { previous: [] } };
  const render = practice => renderToStaticMarkup(h(QueryClientProvider, { client },
    h(IsRestoringProvider, { value: true }, h(StaticRouter, null,
      h(Progress, { locale: 'en', reading, practice }),
      h(History, { accountId: 'owner', embedded: true, reading, practice })))));
  const ready = render({ isSuccess: true, due: [{ id: 'due' }] });
  assert.match(ready, /Practice ready<\/dt><dd>1<\/dd>/);
  assert.doesNotMatch(ready, /No saved learning yet/);
  assert.match(ready, /No saved chapters or lesson sessions yet/);
  const failed = render({ isError: true, due: [], error: { status: 503 } });
  assert.match(failed, /Practice availability could not be checked/);
  assert.doesNotMatch(failed, /No saved learning yet|Practice ready/);
  assert.match(render({ isSuccess: true, due: [] }), /Start learning/);
});

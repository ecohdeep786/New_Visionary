import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { IsRestoringProvider, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StaticRouter } from 'react-router-dom';
import { screenServer } from './helpers/reactScreen.mjs';

const requestId = '12964e41-9cc6-439f-8a41-e8184876ff31';
const damaged = { status: 503, code: 'curriculum_place_unconfirmed', requestId, message: 'sensitive service detail' };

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

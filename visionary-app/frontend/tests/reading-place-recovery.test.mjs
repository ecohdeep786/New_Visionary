import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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
  return function render(error, locale = 'en', node = true) {
    view.error = error;
    view.outline = {
      status: 'ready', selection: { kind: 'school', board: 'CBSE', classLevel: 'Class 9', medium: 'en' },
      release: { id: 'course', academicYear: '2026', revision: 1, manifestDigest: '1'.repeat(64) },
      ...(node ? { node: chapter, source, trail: [subject, chapter], children: [] } : { subjects: [{ ...subject, source }] }),
    };
    return renderToStaticMarkup(h(QueryClientProvider, { client },
      h(StaticRouter, { location: '/dashboard/learn' + (node ? '?node=cells' : '') },
        h(Learn, { accountId: 'owner', workspaceId: 'personal', locale }))));
  };
}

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

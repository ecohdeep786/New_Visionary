import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StaticRouter } from 'react-router-dom';
import { screenServer } from './helpers/reactScreen.mjs';

test('hosted Home excludes even a cached recommendation for both classroom roles', async t => {
  const server = await screenServer({
    'lib/workspaceProvider.js': 'export const hostedWorktree = true; export function workspaceRequestHeaders() { return {} }',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
  });
  t.after(() => server.close());
  const { useContinuityNext } = await server.ssrLoadModule('/src/hooks/useContinuityNext.js');
  const client = new QueryClient();
  t.after(() => client.clear());
  function Probe({ identity }) {
    const state = useContinuityNext('viewer', 'school', identity);
    return state.disabled && !state.data && !state.isPending ? 'quiet' : 'active';
  }
  for (const identity of ['teacher', 'student', 'parent']) {
    const key = ['account', 'viewer', 'continuity-next', 'school', identity];
    client.setQueryData(key, { kind: 'PRACTICE' });
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Probe, { identity })));
    assert.equal(html, identity === 'parent' ? 'active' : 'quiet');
    if (identity !== 'parent') assert.equal(client.getQueryCache().find({ queryKey: key }).options.enabled, false);
  }
});

test('released work opens the exact submission and never displays a private answer or a suggested score', async t => {
  const server = await screenServer({});
  t.after(() => server.close());
  const { default: Feedback } = await server.ssrLoadModule('/src/components/student/HomeFeedback.jsx');
  const classId = '51bd120f-ad7f-4c93-9c54-e3fb31777b38';
  const item = { assignmentId: '927ec3fb-1336-42e9-9aab-8c6126d32de7', title: 'Forces',
    submissionId: 'a4845d84-a509-4fb0-8ab7-63ef3f6be398', row: { classId, name: 'Physics' },
    state: 'graded', answer: 'Private work', points: 5 };
  const render = (items, locale = 'en') => renderToStaticMarkup(createElement(StaticRouter, { location: '/dashboard/home' },
    createElement(Feedback, { items, locale })));
  const page = render([item]);
  assert.ok(page.includes('/dashboard/class/' + classId + '?assignment=' + item.assignmentId + '&amp;submission=' + item.submissionId));
  assert.match(page, /Forces/);
  assert.match(page, /Physics/);
  assert.doesNotMatch(page, /Private work|suggested score/i);
  for (const invalid of [{ state: 'submitted' }, { row: { ...item.row, error: { status: 403 } } },
    { submissionId: null }, { workMark: 'excused' }]) assert.equal(render([{ ...item, ...invalid }]), '');
  for (const locale of ['hi', 'bn']) assert.doesNotMatch(render([item], locale), /Feedback ready/);
  assert.equal(render([]), '');
});

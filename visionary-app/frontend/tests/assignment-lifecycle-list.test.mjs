import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StaticRouter } from 'react-router-dom';
import { screenServer } from './helpers/reactScreen.mjs';

test('closed and archived assignments leave To do but keep links to previous work', async t => {
  const page = await readFile(new URL('../src/pages/dashboard/AccountClassroom.jsx', import.meta.url), 'utf8');
  const server = await screenServer({
    'pages/dashboard/AccountClassroom.jsx': page + '\nexport { AssignmentList, AssignmentRow };',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
  });
  t.after(() => server.close());
  const { AssignmentList, AssignmentRow } = await server.ssrLoadModule('/src/pages/dashboard/AccountClassroom.jsx');
  const classroom = { classId: crypto.randomUUID(), name: 'Math' };
  const scope = { personId: 'viewer', workspaceId: 'personal' };
  const client = new QueryClient();
  t.after(() => client.clear());
  const row = (title, state, status) => ({ title, state, assignmentId: crypto.randomUUID(), version: 1,
    ...(state && { submissionId: crypto.randomUUID() }), dueDate: null,
    ...(status && { lifecycle: { state: status, released: true, revision: 3 } }) });
  const closed = row('Fractions', 'draft', 'closed');
  const archived = row('Geometry', 'returned', 'archived');
  const assignments = [closed, archived, row('Algebra', null), row('Logic', 'submitted', 'open')];
  const detail = { classroom, role: 'learner', nextAfter: null, assignments };
  const props = { scope, t: text => text, locale: 'en' };
  const render = content => renderToStaticMarkup(h(QueryClientProvider, { client }, h(StaticRouter, null, content)));
  const html = render(h(AssignmentList, { ...props, detail, student: true }));
  assert.match(html, />To do<\/h2>.*Algebra.*>Submitted<\/h2>.*Logic.*>Closed<\/h2>.*Fractions.*>Archived<\/h2>.*Geometry/);
  assert.equal(html.split('Fractions').length, 2);
  assert.ok(html.includes(archived.submissionId));
  assert.match(render(h(AssignmentRow, { ...props, item: archived, classroom, publishedByMe: true })), />Archived</);
});

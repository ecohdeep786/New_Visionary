import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StaticRouter } from 'react-router-dom';
import { screenServer } from './helpers/reactScreen.mjs';

test('Due next orders timed work before the three-row cutoff and To do keeps undated work last', async t => {
  const page = await readFile(new URL('../src/pages/dashboard/AccountClassroom.jsx', import.meta.url), 'utf8');
  const server = await screenServer({
    'pages/dashboard/AccountClassroom.jsx': page + '\nexport { AssignmentList, DueClasswork };',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
  });
  t.after(() => server.close());
  const { AssignmentList, DueClasswork } = await server.ssrLoadModule('/src/pages/dashboard/AccountClassroom.jsx');
  const { default: ClassDeadlines } = await server.ssrLoadModule('/src/components/dashboard/ClassDeadlines.jsx');
  const classroom = { classId: crypto.randomUUID(), name: 'Math' };
  const scope = { personId: 'viewer', workspaceId: 'personal', role: 'student', locale: 'en' };
  const client = new QueryClient();
  t.after(() => client.clear());
  const row = (title, dueTime, dueDate = '2099-05-01') => ({ assignmentId: crypto.randomUUID(), title,
    version: 1, state: null, dueDate, dueTime });
  const assignments = [
    row('Undated', null, null), row('All day', null), row('Evening', '18:00 UTC'),
    row('Afternoon', '13:00 UTC'), row('Morning', '08:00 UTC'), row('Earliest', '10:00 Asia/Kolkata'),
  ];
  const detail = { classroom, role: 'learner', nextAfter: null, assignments };
  client.setQueryData(['account', scope.personId, 'class-deadlines', scope.workspaceId, scope.role, classroom.classId],
    { ...detail, assignments: [...assignments, { ...row('Submitted task', '01:00 UTC'), state: 'submitted' }] });
  const props = { scope, t: text => text, locale: 'en' };
  const render = content => renderToStaticMarkup(h(QueryClientProvider, { client }, h(StaticRouter, null, content)));
  const agenda = render(h(DueClasswork, { ...props, rows: [classroom] }));
  assert.match(agenda, /Earliest.*Morning.*Afternoon/);
  assert.doesNotMatch(agenda, /Evening|All day|Undated|Submitted task/);
  // The directory uses the agenda's presence to place the class links.
  // A late empty response must not move a link out from under a pointer.
  const emptyRoom = { ...classroom, classId: crypto.randomUUID() };
  const emptyAgenda = more => render(h(DueClasswork, { ...props, rows: [emptyRoom], more }));
  assert.match(emptyAgenda(false), /v-class-agenda.*Checking classwork/);
  client.setQueryData(['account', scope.personId, 'class-deadlines', scope.workspaceId, scope.role, emptyRoom.classId],
    { classroom: emptyRoom, assignments: [], nextAfter: null });
  assert.match(emptyAgenda(false), /v-class-agenda.*No upcoming deadlines/);
  assert.doesNotMatch(emptyAgenda(true), /No upcoming deadlines/);
  assert.match(emptyAgenda(true), /Open each class to check for more work/);
  assert.match(render(h(AssignmentList, { ...props, student: true, detail })), /Earliest.*Morning.*Afternoon.*Evening.*All day.*Undated/);
  assert.match(render(h(ClassDeadlines, { ...props, room: classroom, detail })), /Earliest.*Morning.*Afternoon/);
});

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

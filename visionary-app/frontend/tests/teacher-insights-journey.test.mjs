import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, StaticRouterProvider } from 'react-router-dom';
import { screenServer } from './helpers/reactScreen.mjs';

let server, Insights, connection;
before(async () => {
  server = await screenServer({
    'hooks/useClassroomClient.js': 'export const useClassroomClient = () => ({});',
    'hooks/useQueryReconnect.js': 'export const status = {}; export const useQueryReconnect = () => status;',
    'components/dashboard/ReadRecovery.jsx': 'export default function Recovery({ title }) { return title; }',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
  });
  ({ default: Insights } = await server.ssrLoadModule('/src/components/dashboard/TeacherInsights.jsx'));
  ({ status: connection } = await server.ssrLoadModule('/src/hooks/useQueryReconnect.js'));
});
after(() => server.close());

const classId = '51bd120f-ad7f-4c93-9c54-e3fb31777b38';
const otherId = '927ec3fb-1336-42e9-9aab-8c6126d32de7';
const room = { name: 'Fields', classId, subject: 'Physics', learners: 1, assignments: 1, pendingReviews: 0 };
function render(items, { locale = 'en', after = null, nextAfter = null, error, rechecking = false, offline = false, total } = {}) {
  const client = new QueryClient();
  const queryKey = ['account', 'teacher', 'teaching-insights', 'work', after];
  const totals = { classes: total ?? items.length, learners: 0, assignments: 0, pendingReviews: 0 };
  for (const item of items) for (const key of ['learners', 'assignments', 'pendingReviews']) totals[key] += item[key];
  client.setQueryData(queryKey, { totals, items, nextAfter });
  if (error) client.getQueryCache().find({ queryKey }).setState({ status: 'error', error: { status: error } });
  Object.assign(connection, { rechecking, offline });
  const scope = { personId: 'teacher', workspaceId: 'work', locale };
  const path = '/dashboard/insights' + (after ? '?after=' + after : '');
  const router = createMemoryRouter([{ path: '/dashboard/insights', element: h(Insights, { scope }) }], { initialEntries: [path] });
  try {
    return renderToStaticMarkup(h(QueryClientProvider, { client },
      h(StaticRouterProvider, { router, context: { ...router.state }, hydrate: false })));
  } finally { router.dispose(); client.clear(); }
}

test('one class with no pending work says so once and links directly to its gradebook', () => {
  const page = render([room]);
  assert.equal(page.split('No submissions are waiting for review.').length - 1, 1);
  assert.equal(page.split('/dashboard/class/' + classId + '?tab=gradebook').length - 1, 1);
  assert.match(page, /Open gradebook/);
  assert.doesNotMatch(page, /Awaiting review|Review submissions|Open preparation|view=review/);
  for (const locale of ['hi', 'bn']) assert.doesNotMatch(render([room], { locale }), /Open gradebook|No submissions are waiting/);
});

test('one pending decision and one queue shortcut even when a class appears on this page', () => {
  const page = render([{ ...room, pendingReviews: 1 }]);
  assert.equal(page.split('1 submission awaiting review').length - 1, 1);
  assert.equal(page.split('/dashboard/classes?view=review').length - 1, 1);
  assert.doesNotMatch(page, /Open preparation|Open gradebook|No submissions are waiting/);
});

test('a class with no work offers preparation and no gradebook, an empty account offers classes', () => {
  const page = render([{ ...room, assignments: 0 }]);
  assert.match(page, /Open preparation/);
  assert.doesNotMatch(page, /view=review|tab=gradebook/);
  assert.match(render([]), /Insights start with a class/);
  assert.doesNotMatch(render([]), /view=review|tab=gradebook|Open preparation/);
});

test('multiple classes keep their own destinations and an empty later page never invents a decision', () => {
  const page = render([room, { ...room, name: 'Forces', classId: otherId }]);
  for (const id of [classId, otherId]) assert.equal(page.split('/dashboard/class/' + id + '?tab=gradebook').length - 1, 1);
  assert.doesNotMatch(page, /Open preparation/);
  const later = render([], { after: classId, total: 2 });
  assert.match(later, /First page of classes/);
  assert.doesNotMatch(later, /Open preparation|tab=gradebook/);
});

test('denial, a failed refresh, offline and rechecking never leave stale grade or review actions available', () => {
  for (const state of [{ error: 403 }, { error: 503 }, { offline: true }, { rechecking: true }]) {
    const page = render([room, { ...room, name: 'Forces', classId: otherId, pendingReviews: 1 }], state);
    assert.doesNotMatch(page, /tab=gradebook|tab=review|view=review|Open preparation|awaiting review/);
  }
});

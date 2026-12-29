import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { StaticRouter } from 'react-router-dom';
import { screenServer } from './helpers/reactScreen.mjs';

test('Student Home separates unavailable practice from confirmed due lessons', async t => {
  const server = await screenServer({
    'hooks/usePracticeQueue.js': 'export const queue = {}; export const usePracticeQueue = () => queue.current;',
    'hooks/useClassroomHome.js': 'export const useClassroomHome = () => ({ classes: { isPending: true }, rows: [] });',
    'hooks/useCurriculumProgress.js': 'export const outline = {}; export const useCurriculumOutline = () => outline.current ?? { isPending: true }; export const useCurriculumProgress = () => ({ isPending: true });',
    'hooks/useConnectedLearningOverview.js': 'export const useConnectedLearningOverview = () => ({ isPending: true, items: [] });',
    'hooks/useSubjectProgress.js': 'export const useSubjectProgress = () => ({ index: new Map() });',
    'hooks/useCareerAction.js': 'export const useCareerAction = () => ({});',
    'hooks/useHomeActivity.js': 'export const useHomeActivity = () => ({});',
    'hooks/ConnectedWorkspaceProvider.jsx': 'export const useConnectedWorkspace = () => ({ workspaces: [] });',
    'hooks/useWorkspace.js': 'export const useWorkspace = () => ({});',
    'lib/AuthContext.jsx': 'export const useAuth = () => ({});',
    'components/dashboard/HomeWorkspace.jsx': 'export const HomeUpdates = () => null; export const HomeSearch = () => null;',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
  });
  t.after(() => server.close());
  const { queue } = await server.ssrLoadModule('/src/hooks/usePracticeQueue.js');
  const { outline } = await server.ssrLoadModule('/src/hooks/useCurriculumProgress.js');
  const props = { account: { id: 'reader' }, active: { id: 'personal' }, locale: 'en', recommendation: { disabled: true } };
  for (const path of ['student/StudentHome', 'dashboard/ConnectedStudentHome']) {
    const { default: Home } = await server.ssrLoadModule('/src/components/' + path + '.jsx');
    const render = (state, overrides = {}) => {
      queue.current = { data: { pages: [] }, due: [{ id: 'lesson' }], ...state };
      return renderToStaticMarkup(createElement(StaticRouter, { location: '/dashboard/home' }, createElement(Home, { ...props, ...overrides })));
    };
    await t.test(path + ' describes unpublished curriculum without claiming a request is in progress', () => {
      outline.current = { isSuccess: true, data: { status: 'preparing', preparation: { status: 'not_requested' }, subjects: [] } };
      try {
        for (const [locale, label] of [['en', 'Curriculum not yet available'], ['hi', 'पाठ्यक्रम अभी उपलब्ध नहीं है'], ['bn', 'পাঠ্যক্রম এখনো উপলভ্য নয়']]) {
          assert.ok(render({}, { locale }).includes(label), locale);
        }
      } finally { delete outline.current; }
    });
    const warning = /Your unfinished practice could not be checked/;
    const due = /1 lesson is ready for review/;
    const nextCursor = '2026-12-01T00:00:00.000Z~50188663-ad5a-4d4e-bde3-803697ac8409';
    const earlier = { due: [], hasNextPage: true, data: { pages: [{ items: [], nextCursor }] } };
    await t.test(path + ' links to earlier lessons without claiming an empty page contains due work', () => {
      for (const [locale, label] of [['en', 'Check earlier lessons'], ['hi', 'पहले के पाठ देखें'], ['bn', 'আগের পাঠগুলো দেখুন']]) {
        const html = render(earlier, { locale });
        assert.equal(html.match(/href="\/dashboard\/practice"/g)?.length ?? 0, 1, locale);
        assert.ok(html.includes(label), locale);
        assert.doesNotMatch(html, /Practice due|ready for review|अभ्यास बाकी|অনুশীলন বাকি/);
      }
      const first = render(earlier, { recommendation: { data: { kind: 'FIRST_STEP', route: '/dashboard/learn' } } });
      assert.match(first, /Check earlier lessons/);
      assert.doesNotMatch(first, /Practice due|Open Practice/);
    });
    await t.test(path + ' keeps the earlier page separate from an unfinished practice warning or a due count', () => {
      const partial = render({ ...earlier, currentPracticeUnavailable: true });
      assert.match(partial, warning);
      assert.match(partial, /Try again/);
      assert.match(partial, /Check earlier lessons/);
      const confirmed = render({ hasNextPage: true, due: [{ id: 'one' }, { id: 'two' }] });
      assert.match(confirmed, /At least 2 lessons are ready for review/);
      assert.doesNotMatch(confirmed, /Check earlier lessons/);
    });
    await t.test(path + ' hides the earlier-lessons link for exhausted, unavailable or already featured practice', () => {
      for (const state of [{ hasNextPage: false }, { data: undefined }, { isPaused: true },
        { isError: true, error: { status: 503 } }, { isError: true, error: { status: 403 }, data: undefined }]) {
        assert.doesNotMatch(render({ ...earlier, ...state }), /Check earlier lessons|href="\/dashboard\/practice"/);
      }
      const data = { kind: 'PRACTICE', route: '/dashboard/learn?session=one', title: 'Review fractions', updatedAt: '2026-12-01T00:00:00.000Z' };
      assert.doesNotMatch(render(earlier, { recommendation: { data } }), /Check earlier lessons|href="\/dashboard\/practice"/);
    });
    await t.test(path + ' handles a paused read with or without earlier data', () => {
      for (const prior of [{}, { data: undefined, due: [] }]) {
        const html = render({ ...prior, isPaused: true });
        assert.match(html, /Reconnect to the internet|Your unfinished practice could not be checked/);
        assert.doesNotMatch(html, /Try again|Practice due|ready for review|href="\/dashboard\/practice"/);
      }
    });
    await t.test(path + ' offers recovery for unfinished practice and preserves a separately confirmed due list', () => {
      for (const [items, showDue] of [[[{ id: 'lesson' }], true], [[], false]]) {
        const html = render({ due: items, currentPracticeUnavailable: true });
        assert.match(html, warning);
        assert.match(html, /Try again/);
        assert.equal(due.test(html), showDue);
        assert.equal(html.includes('href="/dashboard/practice"'), showDue);
      }
      const recovered = render({});
      assert.match(recovered, due);
      assert.doesNotMatch(recovered, warning);
    });
  }
});

test('server Home issues no recommendation request and serializes no result on either hosted portal', async t => {
  const entry = await readFile(new URL('../src/entry-server.jsx', import.meta.url), 'utf8');
  const server = await screenServer({
    'App.jsx': 'export default null; export const productRoutes = [{ path: "/" }];',
    'entry-server.jsx': entry + '\nexport { learningPage };',
  });
  t.after(() => server.close());
  const { learningPage } = await server.ssrLoadModule('/src/entry-server.jsx');
  for (const [identity, host] of [['student', 'student.localhost:5197'], ['teacher', 'teacher.localhost:5198'],
    ['teacher', 'example.invalid']]) {
    const paths = [];
    const queries = await learningPage(new URL('http://' + host + '/dashboard/home'), { id: 'viewer', identity },
      { id: 'school' }, async path => { paths.push(path); throw Object.assign(Error('No response'), { status: 404 }); }, {});
    assert.equal(paths.some(path => path.endsWith('/continuity/next')), host === 'example.invalid');
    assert.equal(queries.some(({ key }) => key.includes('continuity-next')), host === 'example.invalid');
  }
});

test('a shared SSR renderer makes the same Home decision as each browser without a build flag', async t => {
  const server = await screenServer({
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
    'App.jsx': `
      import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
      import { useContinuityNext } from './hooks/useContinuityNext';
      import { useHostedWorktree } from './lib/workspace-host-context';
      export const productRoutes = [{ path: '/dashboard/home', element: null }];
      function Probe({ role }) {
        const next = useContinuityNext('viewer', 'school', role);
        return <span data-paired={useHostedWorktree()}>{next.disabled ? 'paused' : 'available'}</span>;
      }
      export default function App({ initialSession }) {
        return <QueryClientProvider client={new QueryClient()}>
          <Probe role={initialSession.account.identity} />
        </QueryClientProvider>;
      }
    `,
  });
  t.after(() => server.close());
  const { renderPage } = await server.ssrLoadModule('/src/entry-server.jsx');
  const { recommendationsPaused } = await server.ssrLoadModule('/src/lib/workspaceProvider.js');
  const cases = [['student', 'student.localhost:5197'], ['teacher', 'teacher.localhost:5198'],
    ['student', 'app.example.invalid'], ['teacher', 'teacher.localhost:5197'],
    ['parent', 'student.localhost:5197'], ['teacher', 'app.example.invalid']];
  const pages = await Promise.all(cases.map(([identity, host]) => renderPage('<div id="root"></div>',
    new URL('http://' + host + '/dashboard/home'), async path => {
      if (path === '/auth/me?passive=1') return { id: 'viewer', identity, onboarding_complete: true };
      throw Object.assign(Error('No workspace data'), { status: 404 });
    })));
  for (const [index, { html, status }] of pages.entries()) {
    const [role, host] = cases[index];
    assert.equal(status, 200);
    const expected = recommendationsPaused(role, host) ? 'paused' : 'available';
    assert.equal(html.match(/<span [^>]*>(\w+)<\/span>/)?.[1], expected, role + ' on ' + host);
    const paired = ['student.localhost:5197', 'teacher.localhost:5198'].includes(host);
    assert.ok(html.includes('data-paired="' + paired + '"'), host);
    assert.ok(!html.includes(host), 'the request host stays out of the session payload');
  }
});

test('hosted Home excludes even a cached recommendation for both classroom roles', async t => {
  const server = await screenServer({
    'lib/workspaceProvider.js': (await readFile(new URL('../src/lib/workspaceProvider.js', import.meta.url), 'utf8'))
      .replace('import.meta.env?.VITE_HOSTED_WORKTREE', "'true'"),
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

test('Home drops denied class data through an outage and keeps the server retry delay', async t => {
  const server = await screenServer({ 'hooks/useClassroomClient.js': `
    let status, retryAt;
    export function rejectWith(code, until) { status = code; retryAt = until; }
    export function useClassroomClient() {
      const read = async () => { throw Object.assign(Error('Read failed'), { status, retryAt }); };
      return { list: read, detail: read, insights: read };
    }` });
  t.after(() => server.close());
  const { rejectWith } = await server.ssrLoadModule('/src/hooks/useClassroomClient.js');
  const { useClassroomHome } = await server.ssrLoadModule('/src/hooks/useClassroomHome.js');
  for (const kind of ['classroom-home-class', 'classroom-home-insights', 'classroom-home']) {
    await t.test(kind, async t => {
      const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      t.after(() => cache.clear());
      const list = ['account', 'owner', 'classroom-home', 'school', 'teacher'];
      const detail = ['account', 'owner', 'classroom-home-class', 'school', 'one'];
      const insights = ['account', 'owner', 'classroom-home-insights', 'school'];
      const outside = ['account', 'owner', kind, 'outside'];
      cache.setQueryData(outside, { untouched: true });
      cache.setQueryData(list, { items: [{ classId: 'one', name: 'Private class' }] });
      cache.setQueryData(detail, { assignments: [{ title: 'Private work' }], learnerCount: 5 });
      cache.setQueryData(insights, { items: [{ classId: 'one', learners: 5, pendingReviews: 4 }], totals: { pendingReviews: 4 } });
      let home;
      function Dashboard() {
        home = useClassroomHome({ personId: 'owner', workspaceId: 'school', role: 'teacher' });
        return null;
      }
      const draw = () => renderToStaticMarkup(createElement(QueryClientProvider, { client: cache }, createElement(Dashboard)));
      draw();
      const queryKey = [list, detail, insights].find(key => key[2] === kind);
      const options = cache.getQueryCache().find({ queryKey }).options;
      const fail = async status => {
        rejectWith(status);
        await assert.rejects(cache.fetchQuery({ queryKey, queryFn: options.queryFn, staleTime: 0 }), { status });
        draw();
      };
      assert.equal(home.assignments.length, 1);
      await fail(503);
      assert.equal(home.assignments.length, 1, 'temporary failures alone preserve the last authorized read');
      const retryAt = Date.now() + 120000;
      if (kind !== 'classroom-home-insights') {
        const readInsights = cache.getQueryCache().find({ queryKey: insights }).options.queryFn;
        rejectWith(429, retryAt);
        await assert.rejects(cache.fetchQuery({ queryKey: insights, queryFn: readInsights }), { status: 429 });
      }
      const late = Promise.withResolvers();
      const earlier = kind !== 'classroom-home' ? null : cache.fetchQuery({
        queryKey: detail, queryFn: () => late.promise, staleTime: 0,
      }).catch(() => null);
      await fail(403);
      late.resolve({ assignments: [{ title: 'Outdated' }] });
      await earlier;
      await fail(503);
      if (kind === 'classroom-home') {
        assert.equal(home.rows.length, 0);
        assert.equal(cache.getQueryData(detail), null);
        assert.equal(cache.getQueryData(insights), null);
      } else if (kind === 'classroom-home-class') {
        assert.equal(home.assignments.length, 0);
        assert.equal(home.rows[0].learners, null);
      } else {
        assert.equal(home.totals, null);
        assert.equal(home.rows[0].pendingReviews, null);
      }
      if (kind !== 'classroom-home-insights') {
        assert.equal(cache.getQueryData(insights), null);
        assert.equal(cache.getQueryState(insights).error?.retryAt, retryAt);
      }
      assert.equal(cache.getQueryData(outside).untouched, true);
      cache.setQueryData(list, { items: [{ classId: 'one', name: 'Rejoined class' }] });
      cache.setQueryData(detail, { assignments: [{ title: 'New work' }], learnerCount: 3 });
      draw();
      assert.deepEqual(home.assignments.map(task => task.title), ['New work']);
    });
  }
});

test('Teacher Home drops private roster previews on lost access until a new roster arrives', async t => {
  const server = await screenServer({
    'hooks/useClassroomClient.js': `
      let status;
      export function rejectWith(code) { status = code; }
      export function useClassroomClient() {
        const read = async () => { throw Object.assign(Error('Read failed'), { status }); };
        return { list: read, detail: read, roster: read, insights: read };
      }`,
    'components/dashboard/TeachingSubjects.jsx': 'export default () => null;',
    'components/dashboard/TeachingCalendar.jsx': 'export default () => null;',
    'components/dashboard/ReadRecovery.jsx': 'export default ({ title }) => title;',
    'components/dashboard/HomeWorkspace.jsx': 'export const HomeUpdates = () => null;',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
  });
  t.after(() => server.close());
  const { rejectWith } = await server.ssrLoadModule('/src/hooks/useClassroomClient.js');
  const { default: TeacherHome } = await server.ssrLoadModule('/src/components/dashboard/ConnectedTeacherHome.jsx');
  const scope = { personId: 'owner', workspaceId: 'school', role: 'teacher', locale: 'en' };
  const id = '12345678-1234-4321-9876-123456789abc';
  const list = ['account', 'owner', 'classroom-home', 'school', 'teacher'];
  const detail = ['account', 'owner', 'classroom-home-class', 'school', id];
  const roster = ['account', 'owner', 'class-roster-preview', 'school', id];
  const sibling = ['account', 'owner', 'class-roster-preview', 'school', 'other'];
  const outside = [['account', 'other', 'class-roster-preview', 'school', id],
    ['account', 'owner', 'class-roster-preview', 'elsewhere', id]];
  const preview = name => ({ items: [{ enrollmentId: 'member', name }] });
  for (const key of [roster, detail, list]) await t.test(key[2], async t => {
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    t.after(() => cache.clear());
    const showClass = () => {
      cache.setQueryData(list, { items: [{ classId: id, name: 'Class', subject: 'Reading' }] });
      cache.setQueryData(detail, { assignments: [], learnerCount: 1 });
    };
    showClass();
    for (const k of [...outside, sibling, roster]) cache.setQueryData(k, preview('Old Learner'));
    const draw = () => renderToStaticMarkup(createElement(QueryClientProvider, { client: cache },
      createElement(StaticRouter, { location: '/dashboard/home' },
        createElement(TeacherHome, { scope, work: { scope: 'teacher' }, recommendation: { disabled: true } }))));
    assert.ok(draw().includes('Old Learner'));
    const read = async (queryKey, status) => {
      rejectWith(status);
      const { queryFn } = cache.getQueryCache().find({ queryKey }).options;
      await assert.rejects(cache.fetchQuery({ queryKey, queryFn, staleTime: 0 }), { status });
    };
    await read(roster, 503);
    assert.ok(draw().includes('Old Learner'), 'temporary outage alone preserves the prior confirmed preview');
    if (key !== roster) {
      await read(key, 503);
      const partial = draw();
      assert.match(partial, /Some class information may be out of date/);
      assert.doesNotMatch(partial, /load your classes/);
      assert.match(partial, /Reading/);
    }
    const late = Promise.withResolvers();
    const pending = key === roster ? null : cache.fetchQuery({ queryKey: roster, queryFn: () => late.promise }).catch(() => null);
    await read(key, 403);
    late.resolve(preview('Late Learner'));
    await pending;
    assert.equal(draw().includes('Old Learner'), false, 'denied preview remains visible');
    showClass();
    assert.equal(/Old Learner|Late Learner/.test(draw()), false, 'old roster returned without a fresh read');
    await read(roster, 503);
    assert.equal(cache.getQueryData(roster), null);
    assert.equal(/Old Learner|Late Learner/.test(draw()), false, 'old roster returned without a fresh read');
    for (const k of outside) assert.equal(cache.getQueryData(k).items[0].name, 'Old Learner');
    if (key === list) assert.equal(cache.getQueryData(sibling), null);
    else assert.equal(cache.getQueryData(sibling).items[0].name, 'Old Learner');
    cache.setQueryData(roster, preview('Current Learner'));
    assert.ok(draw().includes('Current Learner'));
    if (key === roster) return;

    // A denied parent clears the roster. An immediate remount must still
    // respect a retry delay on a first roster read with no cached response.
    cache.removeQueries({ queryKey: roster });
    draw();
    const options = cache.getQueryCache().find({ queryKey: roster }).options;
    const limited = Object.assign(Error('Wait'), { status: 429, retryAt: Date.now() + 60_000 });
    let calls = 0;
    const request = { ...options, queryFn: async () => { calls++; throw limited; } };
    const first = new QueryObserver(cache, request);
    const stop = first.subscribe(() => {});
    await assert.rejects(cache.fetchQuery(request), { status: 429 });
    await read(key, 403);
    stop();
    showClass();
    draw();
    const remount = () => new QueryObserver(cache, {
      ...cache.getQueryCache().find({ queryKey: roster }).options, queryFn: request.queryFn,
    }).subscribe(() => {});
    const close = remount();
    assert.equal(calls, 1, 'roster remounted before the server retry deadline');
    close();
    limited.retryAt = Date.now() - 1;
    const afterDelay = remount();
    assert.equal(calls, 2, 'a fresh read is allowed once the deadline passes');
    afterDelay();
  });
});

test('returning to Home refreshes class data without repeated reads on quick switches or failed requests', async t => {
  const server = await screenServer({ 'api/firebase/authAdapter.js': 'export const firebaseAuth = {};' });
  t.after(() => server.close());
  const { useClassroomHome } = await server.ssrLoadModule('/src/hooks/useClassroomHome.js');
  const cache = new QueryClient();
  t.after(() => cache.clear());
  function Dashboard({ identity }) {
    useClassroomHome({ personId: 'test', workspaceId: 'class', role: identity });
    return null;
  }
  for (const identity of ['student', 'teacher']) {
    cache.setQueryData(['account', 'test', 'classroom-home', 'class', identity], { items: [{ classId: 'lesson' }] });
    renderToStaticMarkup(createElement(QueryClientProvider, { client: cache }, createElement(Dashboard, { identity })));
    const queries = cache.getQueryCache().getAll().filter(query => query.options.enabled !== false);
    assert.ok(queries.some(query => query.queryKey[2] === 'classroom-home-class'));
    for (const { options } of queries) {
      const onFocus = (age, error) => options.refetchOnWindowFocus({ state: { dataUpdatedAt: Date.now() - age, error } });
      assert.equal(onFocus(1000), false);
      assert.equal(onFocus(9000), 'always');
      assert.equal(onFocus(60000, { status: 403 }), false);
      assert.equal(onFocus(60000, { status: 429, retryAt: Date.now() + 10000 }), false);
      assert.equal(options.refetchInterval({ state: {} }), 30000);
    }
    cache.clear();
  }
});

test('only the waiting student checks the class list sooner and returns to normal after the last approval', async t => {
  const server = await screenServer({ 'api/firebase/authAdapter.js': 'export const firebaseAuth = {};' });
  t.after(() => server.close());
  const { useClassroomHome } = await server.ssrLoadModule('/src/hooks/useClassroomHome.js');
  const cache = new QueryClient();
  t.after(() => cache.clear());
  function Dashboard({ role }) {
    useClassroomHome({ personId: 'viewer', workspaceId: 'school', role });
    return null;
  }
  for (const role of ['student', 'teacher']) {
    const key = ['account', 'viewer', 'classroom-home', 'school', role];
    const waiting = { items: [{ classId: 'current' }], pending: [{ classId: 'requested' }] };
    cache.setQueryData(key, waiting);
    renderToStaticMarkup(createElement(QueryClientProvider, { client: cache }, createElement(Dashboard, { role })));
    const list = cache.getQueryCache().find({ queryKey: key });
    const interval = list.options.refetchInterval;
    assert.equal(interval(list), role === 'student' ? 8000 : 30000);
    assert.notEqual(list.options.refetchIntervalInBackground, true);
    for (const error of [{ status: 403 }, { status: 429, retryAt: Date.now() + 60000 }, Error('Offline')]) {
      assert.equal(interval({ state: { data: waiting, error } }), false);
    }
    for (const query of cache.getQueryCache().getAll().filter(q => q !== list)) {
      assert.equal(query.options.refetchInterval({ state: { data: waiting } }), 30000);
    }
    cache.setQueryData(key, { items: [...waiting.items, ...waiting.pending], pending: [] });
    assert.equal(interval(list), 30000);
    cache.clear();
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
  const many = render([item, ...[1, 2, 3].map(index => ({ ...item, submissionId: item.submissionId.slice(0, -1) + index }))]);
  assert.match(many, /Show more/);
  assert.doesNotMatch(page, /Private work|suggested score/i);
  for (const invalid of [{ state: 'submitted' }, { row: { ...item.row, error: { status: 403 } } },
    { submissionId: null }, { workMark: 'excused' }]) assert.equal(render([{ ...item, ...invalid }]), '');
  for (const locale of ['hi', 'bn']) assert.doesNotMatch(render([item], locale), /Feedback ready/);
  assert.equal(render([]), '');
});

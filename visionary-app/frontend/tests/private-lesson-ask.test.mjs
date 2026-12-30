import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { guideHistoryKey, guideSelection } from '../src/services/guideClient.js';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, AccountGuide, GuideConversations, PrivateLessonAsk, LessonSession;
before(async () => {
  server = await screenServer({
    'api/firebase/authAdapter.js': 'export const firebaseAuth = { currentProfile: () => window.profile };',
    'lib/AuthContext.jsx': 'export const useAuth = () => window.auth;',
    'hooks/useWorkspace.js': 'export const useWorkspace = () => window.workspace;',
    'hooks/useLearningResume.js': 'export const useLearningResume = () => ({ read: {} }), lessonAccessLost = () => false;',
    'hooks/useConnectedLearningOverview.js': 'export const useConnectedLearningOverview = () => ({});',
    'hooks/useCurriculumProgress.js': 'export const useCurriculumOutline = () => window.outline ?? {}, useCurriculumProgress = () => ({});',
    'lib/lessonEngine.js': 'export const lessonEngine = lesson => window.engine(lesson), lessonAudioSample = () => {}, loadLessonSample = () => {};',
    'lib/lessonMicrophone.js': 'export const openLessonMic = options => window.openMic(options);',
    'lib/lessonTalkAudio.js': 'export const lessonTalkAudio = () => window.audio;',
  });
  ({ default: AccountGuide } = await server.ssrLoadModule('/src/pages/dashboard/AccountGuide.jsx'));
  ({ default: GuideConversations } = await server.ssrLoadModule('/src/components/dashboard/GuideConversations.jsx'));
  ({ default: PrivateLessonAsk, LessonSession } = await server.ssrLoadModule('/src/components/dashboard/PrivateLessonAsk.jsx'));
});
after(() => server.close());

const profile = role => ({ id: 'reader', identity: role, onboarding_complete: true });
const byLabel = (tree, label) => findElement(tree, node => node.props?.['aria-label'] === label)?.props;
const button = (tree, text) => findElement(tree, node => node.props?.onClick &&
  [node.props.children].flat().some(item => typeof item === 'string' && item.trim() === text))?.props;

function setup(t, role = 'student') {
  const root = screenRoot(t);
  globalThis.document = Object.assign(new EventTarget(), { getElementById: () => null });
  t.after(() => { delete globalThis.document; });
  window.location = { origin: role === 'teacher' ? 'http://teacher.localhost:5198' : 'http://student.localhost:5197' };
  window.profile = profile(role);
  window.auth = { account: window.profile, isAuthenticated: true, authChecked: true };
  window.workspace = { active: { isPersonal: true, role: 'OWNER', id: 'personal' }, status: 'ready',
    ctx: { locale: 'en', role, workspaceId: 'personal', personId: 'reader' } };
  return root;
}

test('only a confirmed personal owner in the matching portal may open a temporary lesson', async t => {
  const root = setup(t);
  let props, panel;
  function Harness() {
    props = AccountGuide().props.children.props;
    panel = PrivateLessonAsk({ uid: props.uid, role: props.privateRole });
    return null;
  }
  const render = () => act(async () => root.render(createElement(MemoryRouter, {
    initialEntries: ['/dashboard/ask?history=1'],
  }, createElement(Harness))));
  const workspace = window.workspace;
  await render();
  assert.equal(props.privateRole, 'student');
  assert.ok(panel);
  for (const change of [{ stale: true }, { status: 'loading' }, { selectionLost: true },
    { active: { ...workspace.active, isPersonal: false } }, { active: { ...workspace.active, role: 'MEMBER' } },
    { active: { ...workspace.active, id: 'other' } }, { ctx: { ...workspace.ctx, personId: 'other' } },
    { ctx: { ...workspace.ctx, role: 'teacher' } }]) {
    window.workspace = { ...workspace, ...change };
    await render();
    assert.equal(panel, null);
  }
  window.workspace = workspace;
  const auth = window.auth;
  for (const change of [{ authChecked: false }, { authError: {} }, { isAuthenticated: false },
    { account: { ...auth.account, onboarding_complete: false } }]) {
    window.auth = { ...auth, ...change };
    await render();
    assert.equal(panel, null);
  }
  window.auth = auth;
  for (const live of [null, profile('teacher'), { ...profile('student'), id: 'other' }]) {
    window.profile = live;
    await render();
    assert.equal(panel, null);
  }
  window.profile = profile('student');
  for (const origin of ['http://teacher.localhost:5198', 'https://student.localhost:5197', 'http://student.localhost:5198']) {
    window.location.origin = origin;
    await render();
    assert.equal(panel, null);
  }
});

test('temporary Ask requires successful history, unavailable replies and a fresh unlinked view', async t => {
  const root = setup(t);
  const cache = new QueryClient();
  t.after(() => cache.clear());
  let tree;
  const writes = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (options.method === 'POST') writes.push(url);
    return new Promise(() => {});
  });
  function Harness(props) {
    tree = GuideConversations({ uid: 'reader', workspaceId: 'personal', locale: 'en',
      privateRole: 'student', renderContext: () => null, ...props });
    return null;
  }
  async function render(query, options = {}, state = 'awaiting_model_runtime') {
    const key = guideHistoryKey('reader', 'personal', guideSelection(new URLSearchParams(query)));
    await act(async () => {
      cache.setQueryData(key, { items: [], nextCursor: null, capabilities: [{ capability: 'ask', state }] });
      root.render(createElement(QueryClientProvider, { client: cache },
        createElement(MemoryRouter, { key: query, initialEntries: ['/dashboard/ask?' + query] }, createElement(Harness, options))));
    });
    return findElement(tree, node => node.props?.uid === 'reader' && node.props?.role === 'student')?.props;
  }
  assert.ok(await render('history=1'));
  const landing = () => findElement(tree, node => node.props?.onStart)?.props;
  assert.equal(landing().draftNotice, 'Saved drafts stay private and do not receive replies.');
  await act(async () => landing().setText('My separate draft'));
  assert.ok(await render('history=1', {}, 'degraded'));
  assert.equal(landing().text, 'My separate draft');
  assert.equal(landing().canSend, false);
  assert.ok(!await render('history=1', {}, 'ready'));
  for (const props of [{ privateRole: null }, { contextBlocked: true }, { contextCandidate: { id: 'lesson' } }]) {
    assert.ok(!await render('history=1', props));
  }
  const key = guideHistoryKey('reader', 'personal', guideSelection(new URLSearchParams('history=1')));
  const history = cache.getQueryCache().find({ queryKey: key });
  for (const error of [{ status: 401 }, { status: 403 }, { status: 404, code: 'guide_disabled' }, { status: 503 }]) {
    assert.ok(await render('history=1'));
    await act(async () => {
      history.setState({ status: 'error', error });
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    assert.ok(!findElement(tree, node => node.props?.uid === 'reader' && node.props?.role === 'student'));
    assert.equal(landing().text, 'My separate draft');
  }
  for (const query of ['archived=1', 'before=2', 'learning=x', 'conversation=x', 'curriculum=x', 'search=1', 'rehearsal=1', 'history=1&history=1']) {
    assert.ok(!await render(query));
  }
  assert.deepEqual(writes, []);
});

test('linked entry uses a verified public example without copying curriculum, rehearsal or draft data', async t => {
  const root = setup(t);
  const cache = new QueryClient();
  t.after(() => cache.clear());
  const { rememberExample } = await server.ssrLoadModule('/src/lib/lessonVisits.js');
  const capabilities = [{ capability: 'ask', state: 'awaiting_model_runtime' }];
  const requests = [];
  t.mock.method(globalThis, 'fetch', (url, options) => {
    if (options.method === 'POST') requests.push(url);
    return new Promise(() => {});
  });
  let tree, panel;
  function Harness() {
    const props = AccountGuide().props.children.props;
    tree = GuideConversations(props);
    const offered = findElement(tree, node => node.props?.linkedExample);
    panel = PrivateLessonAsk(offered?.props ?? {});
    return null;
  }
  let iteration = 0;
  async function visit(query, state) {
    const key = guideHistoryKey('reader', 'personal', guideSelection(new URLSearchParams(query)));
    await act(async () => {
      cache.setQueryData(key, { items: [], nextCursor: null, capabilities });
      root.render(createElement(QueryClientProvider, { client: cache },
        createElement(MemoryRouter, { key: ++iteration, initialEntries: [{ pathname: '/dashboard/ask', search: '?' + query, state }] },
          createElement(Harness))));
    });
    if (!panel) return null;
    assert.ok(!byLabel(panel, 'Choose an example'));
    assert.ok(!findElement(panel, node => node.type === LessonSession));
    await act(async () => button(panel, 'Ask about this example').onClick());
    const props = findElement(panel, node => node.type === LessonSession).props;
    assert.deepEqual(Object.keys(props).sort(), ['authorized', 'close', 'model', 'teacher']);
    return props.model;
  }
  const id = 'book:subject:biology';
  const query = 'curriculum=' + id + '&explore=1&frame=2';
  const outline = { isSuccess: true, data: { status: 'ready', node: { id, kind: 'subject', title: 'Biology' },
    source: { medium: 'en' }, trail: [{ id, title: 'Private curriculum title' }] } };
  window.outline = outline;
  assert.equal(await visit(query), 'frog');
  assert.equal(await visit(query, { lessonKey: 'private-draft' }), null);
  assert.equal(await visit(query + '&archived=1'), null);
  window.outline = { ...outline, isPaused: true };
  assert.equal(await visit(query), null);
  window.outline = { isError: true, error: { status: 403 } };
  assert.equal(await visit(query), null);
  window.outline = null;
  window.location.origin = 'http://teacher.localhost:5198';
  window.profile = window.auth.account = profile('teacher');
  window.workspace.ctx.role = 'teacher';
  const rehearsal = 'history=1&rehearsal=1';
  const held = uid => rememberExample(uid, 'personal', 'teacher', null,
    { kind: 'rehearsal', model: 'current', goal: 'mistake' }, { setting: '2', teach: 'en' });
  assert.equal(await visit(rehearsal), null);
  assert.equal(await visit(rehearsal, { visitKey: held('other') }), null);
  assert.equal(await visit(rehearsal, { visitKey: held('reader') }), 'current');
  assert.equal(await visit(rehearsal + '&search=1', { visitKey: held('reader') }), null);
  assert.deepEqual(requests, []);
});

for (const role of ['student', 'teacher']) {
  test(role + ' explicitly selects a lesson and can ask, follow up and replay without any saved turn', async t => {
    const root = setup(t, role);
    let panel, tree, opened, mic;
    const calls = [], spoken = [], disposed = [], requests = [];
    t.mock.method(globalThis, 'fetch', async url => { requests.push(url); throw Error('No remote access'); });
    window.engine = lesson => {
      opened = lesson;
      return { open: async () => {}, dispose: () => disposed.push(lesson.model),
        async ask(text, step, previous) {
          calls.push({ text, step, previous });
          return { index: previous === undefined ? 1 : 3, method: 'semantic', hosted: false };
        },
        async coach() { return calls.length === 1 ? { selections: { 1: 4 } } : { limit: 'daily' }; },
        async hear() { return { transcript: 'What about the skin?' }; },
      };
    };
    window.audio = { speak: lines => spoken.push(lines), stop() {}, dispose() {} };
    window.openMic = options => { mic = options; return { close() {}, setMuted() {} }; };
    function Session(props) {
      tree = LessonSession(props);
      return null;
    }
    function Harness() {
      panel = PrivateLessonAsk({ uid: 'reader', role });
      const selected = findElement(panel, node => node.type === LessonSession);
      return selected ? createElement(Session, { key: selected.key, ...selected.props }) : null;
    }
    await act(async () => root.render(createElement(Harness)));
    const select = value => act(async () => byLabel(panel, 'Choose an example').onChange({ target: { value } }));
    await select('unknown');
    assert.equal(opened, undefined);
    await select('frog');
    assert.equal(opened.teacher, role === 'teacher');
    assert.equal(opened.privateAsk, true);
    assert.equal(mic, undefined);
    await act(async () => byLabel(tree, 'Ask about this example').onChange({ target: { value: 'How does it breathe?' } }));
    await act(async () => findElement(tree, node => node.type === 'form').props.onSubmit({ preventDefault() {} }));
    assert.match(spoken[0][0], /moist skin/);
    assert.ok(findElement(tree, node => node.props?.children === 'How does it breathe?'));
    assert.ok(findElement(tree, node => node.props?.children === 'AI explanation'));
    assert.equal(byLabel(tree, 'Ask about this example').value, '');
    await act(async () => button(tree, 'Replay').onClick());
    assert.equal(spoken[0][0], spoken[1][0]);
    assert.match(spoken[1][1], /thin film/);
    await act(async () => button(tree, 'Another way').onClick());
    assert.equal(calls[1].previous, 1);
    assert.match(spoken[2][0], /lungs/);
    assert.ok(findElement(tree, node => node.props?.children?.[0] === 'Daily AI limit reached.'));
    assert.equal(mic, undefined);
    await act(async () => button(tree, 'Ask by voice').onClick());
    assert.equal(mic.signal.aborted, false);
    await act(async () => mic.onAudio(new Float32Array(4000)));
    assert.equal(mic.signal.aborted, role === 'teacher');
    assert.ok(findElement(tree, node => node.props?.children === 'What about the skin?'));
    await act(async () => button(tree, 'Clear').onClick());
    assert.ok(!findElement(tree, node => node.props?.children === 'What about the skin?'));
    await select('plates');
    assert.equal(mic.signal.aborted, true);
    assert.deepEqual(disposed, ['frog']);
    assert.ok(!button(tree, 'Replay'));
    await act(async () => window.dispatchEvent(new Event('pagehide')));
    assert.deepEqual(disposed, ['frog', 'plates']);
    assert.deepEqual(requests, []);
  });
}

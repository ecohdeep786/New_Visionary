import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { guideConversationKey, guideHistoryKey, guideSelection } from '../src/services/guideClient.js';
import { lessonContent, lessonFrames } from '../src/lib/visualLesson.js';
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
    'lib/lessonEngine.js': 'export const lessonEngine = lesson => window.engine(lesson), lessonAudioSample = () => window.sample, loadLessonSample = () => {};',
    'lib/lessonMicrophone.js': 'export const openLessonMic = options => window.openMic(options);',
    'lib/lessonTalkAudio.js': 'export const lessonTalkAudio = ({ onState }) => { window.playback = onState; return window.audio; };',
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

test('first private copy refresh leaves the live session and a separate unsaved draft in place', async t => {
  const root = setup(t);
  const cache = new QueryClient();
  t.after(() => cache.clear());
  t.mock.method(globalThis, 'fetch', () => new Promise(() => {}));
  const list = { items: [], nextCursor: null, capabilities: [{ capability: 'ask', state: 'degraded' }],
    view: { revision: 0, position: { q: '', filter: 'all', archived: false, after: null, conversationId: null,
      before: null, anchor: null, offset: 0, listScroll: 0 } } };
  cache.setQueryData(guideHistoryKey('reader', 'personal', guideSelection(new URLSearchParams())), list);
  let tree, search;
  function Harness() {
    search = useLocation().search;
    tree = GuideConversations({ uid: 'reader', workspaceId: 'personal', locale: 'en',
      privateRole: 'student', renderContext: () => null });
    return null;
  }
  const landing = () => findElement(tree, node => node.props?.onStart)?.props;
  const offer = () => findElement(tree, node => node.props?.copyToGuide)?.props;
  await act(async () => root.render(createElement(QueryClientProvider, { client: cache },
    createElement(MemoryRouter, { initialEntries: ['/dashboard/ask'] }, createElement(Harness)))));
  await act(async () => landing().setText('My separate draft'));
  assert.equal(offer().allowOpen, false);
  await act(async () => {
    cache.setQueriesData({ queryKey: ['account', 'reader', 'guide-history', 'personal'] }, {
      ...list, items: [{ id: crypto.randomUUID(), title: 'Learn copy', createdAt: '2026-01-01',
        updatedAt: '2026-01-01', hasContext: false, archivedAt: null }] });
    await new Promise(resolve => setTimeout(resolve, 20));
  });
  assert.equal(search, '?history=1');
  assert.equal(landing().text, 'My separate draft');
  assert.equal(offer().allowOpen, false);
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
    assert.deepEqual(Object.keys(props).sort(), ['allowOpen', 'authorized', 'close', 'copyToGuide', 'draftQuestion', 'model', 'resumeIndex', 'teacher']);
    assert.equal(props.draftQuestion, undefined);
    assert.equal(props.resumeIndex, undefined);
    assert.equal(typeof props.copyToGuide, 'function');
    return props.model;
  }
  const id = 'book:subject:biology';
  // The student lesson now opens in Ask by default. Follow the explicit
  // Question drafts link to exercise the private copy and rehearsal path.
  const query = 'curriculum=' + id + '&explore=1&frame=2&drafts=1';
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

test('an unrelated latest Student lesson cannot hide or replace a saved private example', async t => {
  const root = setup(t);
  const cache = new QueryClient();
  t.after(() => cache.clear());
  t.mock.method(globalThis, 'fetch', () => new Promise(() => {}));
  const id = crypto.randomUUID();
  const query = 'conversation=' + id;
  const history = guideHistoryKey('reader', 'personal', guideSelection(new URLSearchParams(query)));
  const detail = guideConversationKey('reader', 'personal', id);
  const content = lessonContent('current', 'en');
  const frames = lessonFrames('current', content, 'en');
  const text = 'Question: Why?\nReply: ' + frames[1].text + '\n\nQuestion: What if I use 9 V?\nReply: ' + frames[3].text;
  let panel;
  function Harness() {
    const tree = GuideConversations({ uid: 'reader', workspaceId: 'personal', locale: 'en',
      privateRole: 'student', contextCandidate: { kind: 'lesson', id: 'other' }, renderContext: () => null });
    const offered = findElement(tree, node => node.props?.savedText);
    panel = PrivateLessonAsk(offered?.props ?? {});
    return null;
  }
  const render = async (draft, changes = {}) => {
    await act(async () => {
      cache.setQueryData(history, { items: [], nextCursor: null, capabilities: [{ capability: 'ask', state: 'awaiting_model_runtime' }] });
      cache.setQueryData(detail, { conversation: { id, title: 'Learn · ' + content.name },
        draft: { revision: 1, text: draft }, context: null, turns: [], run: null, ...changes });
      root.render(createElement(QueryClientProvider, { client: cache }, createElement(MemoryRouter,
        { initialEntries: ['/dashboard/ask?' + query] }, createElement(Harness))));
    });
  };
  await render(text);
  await act(async () => button(panel, 'Continue this example').onClick());
  const active = findElement(panel, node => node.type === LessonSession).props;
  assert.equal(active.model, 'current');
  assert.equal(active.resumeIndex, 3);
  assert.equal(active.draftQuestion, undefined);
  assert.equal(JSON.stringify(active).includes('9 V'), false);
  await act(async () => byLabel(panel, 'Close and clear').onClick());
  for (const invalid of [text + ' changed', text.replace('9 V', '6 V'), text.replace(frames[3].text, 'Unknown')]) {
    await render(invalid);
    assert.equal(panel, null);
  }
  for (const change of [{ context: { kind: 'lesson', id: 'other' } }, { run: { status: 'pending' } },
    { conversation: { id, title: 'Teach · ' + content.name } }]) {
    await render(text, change);
    assert.equal(panel, null);
  }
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
    window.audio = { speak(lines) { spoken.push(lines); if (mic) window.playback('speaking'); },
      stop() { window.playback('idle'); }, dispose() {} };
    window.openMic = options => {
      mic = options;
      options.onStatus('listening');
      return { close() {}, setMuted() {} };
    };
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
    assert.ok(findElement(tree, node => node.props?.children === 'Listening'));
    await act(async () => mic.onAudio(new Float32Array(4000)));
    assert.equal(mic.signal.aborted, false);
    assert.ok(findElement(tree, node => node.props?.children === 'Speaking · Mic paused'));
    assert.ok(findElement(tree, node => node.props?.children === 'What about the skin?'));
    await act(async () => button(tree, 'Stop speaking').onClick());
    assert.ok(findElement(tree, node => node.props?.children === 'Listening'));
    assert.equal(button(tree, 'Mic off')['aria-pressed'], true);
    await act(async () => button(tree, 'Clear').onClick());
    assert.equal(mic.signal.aborted, true);
    assert.ok(!findElement(tree, node => node.props?.children === 'What about the skin?'));
    await act(async () => button(tree, 'Ask by voice').onClick());
    await act(async () => mic.onFailure('denied'));
    assert.equal(mic.signal.aborted, true);
    assert.equal(byLabel(tree, 'Ask about this example').readOnly, false);
    assert.ok(findElement(tree, node => String(node.props?.children).includes('Microphone permission is off')));
    const sample = Promise.withResolvers();
    window.sample = sample.promise;
    await act(async () => { button(tree, 'Try a voice sample').onClick(); });
    assert.ok(findElement(tree, node => node.props?.children === 'Opening a recorded question…'));
    await act(async () => { sample.reject(Error('unavailable')); });
    assert.ok(findElement(tree, node => String(node.props?.children).includes('recorded question is unavailable')));
    assert.ok(button(tree, 'Try a voice sample'));
    assert.equal(mic.signal.aborted, true);
    await act(async () => button(tree, 'Ask by voice').onClick());
    await select('plates');
    assert.equal(mic.signal.aborted, true);
    assert.deepEqual(disposed, ['frog']);
    assert.ok(!button(tree, 'Replay'));
    await act(async () => window.dispatchEvent(new Event('pagehide')));
    assert.deepEqual(disposed, ['frog', 'plates']);
    assert.deepEqual(requests, []);
  });
}

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { setTimeout as nextTask } from 'node:timers/promises';
import { act, createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { screenServer } from './helpers/reactScreen.mjs';
import { needsAssetReload, recoverRouteAssets } from '../src/lib/assetRecovery.js';

const notifications = '/dashboard/notifications';
const inbox = '/api/account/notifications';
const updatesModule = '/src/pages/dashboard/AccountWorkspaceUpdates.jsx';

// React needs a mount target to run effects, navigation and Suspense. Keep only
// the host tree, text and attributes. Nothing in this test opens a browser.
function mountTarget() {
  const document = new EventTarget();
  class Element extends EventTarget {
    constructor(tag, text = '') {
      super();
      this.nodeType = tag ? 1 : 3;
      this.tagName = tag?.toUpperCase();
      this.ownerDocument = document;
      this.attributes = {};
      this.style = {};
      this.textContent = text;
    }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    removeAttribute(name) { delete this.attributes[name]; }
    set textContent(value) { this.nodeValue = value; this.children = []; }
    get textContent() { return this.nodeValue + this.children.map(child => child.textContent).join(''); }
    appendChild(node) { node.parentNode = this; this.children.push(node); }
    removeChild(node) { node.parentNode = null; this.children.splice(this.children.indexOf(node), 1); }
    insertBefore(node, next) { node.parentNode = this; this.children.splice(this.children.indexOf(next), 0, node); }
    find(attribute, value) {
      if (this.attributes[attribute] === value) return this;
      for (const child of this.children) {
        const found = child.find(attribute, value);
        if (found) return found;
      }
    }
  }
  Object.assign(document, {
    createElement: tag => new Element(tag),
    createElementNS: (_, tag) => new Element(tag),
    createTextNode: text => new Element(null, text),
  });
  globalThis.document = document;
  globalThis.window = Object.assign(new EventTarget(), {
    document, setInterval, clearInterval, HTMLIFrameElement: class {},
  });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  return { host, root: createRoot(host) };
}

async function harness(t, stale = false) {
  const topbar = await readFile(new URL('../src/components/dashboard/DashboardTopbar.jsx', import.meta.url), 'utf8');
  const server = await screenServer({
    // Use the real app, auth provider, gates, bell and inbox. Omit unrelated
    // landing content, chrome and device communication in this in-process run.
    ...Object.fromEntries(['pages/AuthAction.jsx', 'pages/Landing.jsx', 'pages/landing/CoachingPage.jsx',
      'pages/landing/AILearningPage.jsx', 'pages/landing/StudentPage.jsx', 'components/ScrollToTop.jsx',
      'components/dashboard/AccountRoleHome.jsx'].map(path => [path, 'export default () => null;'])),
    'lib/PageMeta.jsx': 'export const MetaManager = () => null;',
    'components/ui/toaster.jsx': 'export const Toaster = () => null;',
    'api/firebase/sessionSignal.js': 'export const openSessionChannel = () => null;',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
    'components/onboarding/OnboardingLayout.jsx': 'export const setup = {}; export default props => { setup.current = props; return null; };',
    'components/dashboard/DashboardTopbar.jsx': topbar + '\nexport { NotificationsBell };',
    'components/dashboard/DashboardLayout.jsx': `
      import { Outlet } from 'react-router-dom';
      import QueryProvider from './QueryProvider';
      import { ConnectedWorkspaceProvider, useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
      import { NotificationsBell } from './DashboardTopbar';
      function Shell() {
        const { ctx } = useConnectedWorkspace();
        return ctx && <><NotificationsBell uid={ctx.personId} locale={ctx.locale} workspaceId={ctx.workspaceId}/><Outlet /></>;
      }
      export default () => <QueryProvider><ConnectedWorkspaceProvider><Shell /></ConnectedWorkspaceProvider></QueryProvider>;
    `,
    ...(stale && { [updatesModule.slice(5)]: 'throw new TypeError("Failed to fetch dynamically imported module: notifications.js");' }),
  });
  t.after(() => server.close());
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  const load = path => server.ssrLoadModule('/src/' + path);
  const { firebaseAuth } = await load('api/firebase/authAdapter.js');
  const { AuthProvider } = await load('lib/AuthContext.jsx');
  const { default: Onboarding } = await load('pages/Onboarding.jsx');
  const { setup } = await load('components/onboarding/OnboardingLayout.jsx');
  const errors = [];
  t.mock.method(console, 'error', (...args) => errors.push(args.map(String).join(' ')));
  let read;
  t.mock.method(globalThis, 'fetch', (...args) => read(...args));

  let lastPage;
  return async iteration => {
    const target = mountTarget();
    try {
      return await enter(iteration, target);
    } finally {
      await act(async () => target.root.unmount());
      const { queryClientInstance } = await load('lib/queryClientSetup.js');
      queryClientInstance?.clear();
      const route = await server.moduleGraph.getModuleByUrl(updatesModule, true);
      if (route) server.moduleGraph.invalidateModule(route);
    }
  };

  async function enter(iteration, { host, root }) {
    const role = iteration % 2 ? 'student' : 'teacher';
    const id = 'fresh-' + iteration;
    const data = { identity: role, full_name: id, age_band: 'adult',
      ...(role === 'student' ? { education_stage: 'higher_ed' } : { teacher_category: 'school' }) };
    let account = { id, onboarding_complete: false, onboarding_draft: { revision: iteration, value: { step: 'review', data } } };
    const origin = role === 'student' ? 'http://student.localhost:5197' : 'http://teacher.localhost:5198';
    const location = new URL('/onboarding', origin);
    window.location = location;
    let destination;
    location.replace = path => { destination = path; };
    firebaseAuth.currentProfile = () => account;
    firebaseAuth.me = async () => account;
    firebaseAuth.completeOnboarding = async command => {
      assert.deepEqual(command, { expectedDraftRevision: iteration });
      return account = { ...data, id, onboarding_complete: true, account_features: { notifications: true } };
    };
    const setupRouter = createMemoryRouter([
      { path: '/onboarding', Component: Onboarding },
      // window.location.replace is recorded here, so React can finish its
      // redirect while this synthetic document is still mounted.
      { path: '/dashboard/home', Component: () => null },
    ], { initialEntries: ['/onboarding'] });
    try {
      await act(async () => root.render(h(AuthProvider, { initialSession: { account } }, h(RouterProvider, { router: setupRouter }))));
      assert.equal(setup.current.canContinue, true);
      await act(async () => setup.current.onContinue());
      assert.equal(destination, '/dashboard/home');
    } finally {
      await act(async () => root.render(null));
      setupRouter.dispose();
    }

    // Recreate the post-setup document. The first click can race the passive
    // session refresh, the bell summary, or both. No fixed sleep before entry.
    const auth = Promise.withResolvers(), summary = Promise.withResolvers();
    firebaseAuth.me = () => auth.promise;
    const requests = [];
    read = async (url, options) => {
      requests.push([options.method, url, options.headers['X-Visionary-Account']]);
      const counts = { version: 1, uid: id, unread: 0, through: null };
      if (url === inbox + '/summary') { await summary.promise; return Response.json(counts); }
      if (url !== inbox) throw Error('Unexpected request ' + url);
      const page = { filter: 'all', after: null };
      return Response.json({ ...counts, page, saved: { revision: 0, position: { ...page, scrollTop: 0 } }, items: [], next: null });
    };
    if (!(iteration & 2)) auth.resolve({ ...account });
    if (!(iteration & 4)) summary.resolve();
    // A new route graph creates a fresh React.lazy boundary every time.
    const { default: App, productRoutes } = await load('App.jsx?entry=' + iteration);
    const router = createMemoryRouter(productRoutes, { initialEntries: [destination] });
    const workspace = { id: 'personal-' + id, role: 'OWNER', isPersonal: true };
    const initialSession = { account, workspace: { status: 'ready', workspaces: [workspace], activeId: workspace.id } };
    location.pathname = destination;
    try {
      for (const { route } of router.state.matches) await route.element?.type.preload?.();
      await act(async () => root.render(h(App, { initialSession, router }, h(RouterProvider, { router }))));
      const bell = host.find('aria-label', 'Notifications');
      assert.equal(bell?.attributes.href, notifications, 'Home must offer the actual Notifications link');
      router.subscribe(state => { location.pathname = state.location.pathname; });
      // React delegates link clicks to its root. Dispatch there with the
      // actual bell as target and require the router to handle the click.
      const click = new Event('click', { bubbles: true, cancelable: true });
      Object.defineProperties(click, { target: { value: bell }, button: { value: 0 } });
      await act(async () => { assert.equal(host.dispatchEvent(click), false); });
      assert.equal(router.state.location.pathname, notifications);
      await act(async () => { auth.resolve({ ...account }); summary.resolve(); });
      // Wait for an observable terminal screen, never just a heading or spinner.
      const deadline = Date.now() + 15000;
      while (!/No notifications yet\.|Something went wrong/.test(host.textContent) && Date.now() < deadline) {
        await act(async () => nextTask(5));
      }
      const failed = host.textContent.includes('Something went wrong');
      assert.deepEqual(requests, [['GET', inbox + '/summary', id], ...(!failed ? [['GET', inbox, id]] : [])]);
      if (!failed) {
        assert.match(host.textContent, /No notifications yet\./);
        assert.ok(host.find('aria-label', 'Notification inbox'));
        assert.deepEqual(errors, []);
        const page = (await server.ssrLoadModule(updatesModule)).default;
        assert.notEqual(page, lastPage, 'each visit must resolve a fresh Notifications module');
        lastPage = page;
      }
      return host.textContent;
    } finally {
      router.dispose();
    }
  }
}

test('FAP-74 detects a rejected Notifications chunk and retains the one-reload recovery', async t => {
  const enter = await harness(t, true);
  assert.match(await enter(1), /Something went wrong.*Reload page/);
  const error = new TypeError('Failed to fetch dynamically imported module: notifications.js');
  assert.equal(needsAssetReload(error), true);
  let reloads = 0;
  const browser = { navigator: { onLine: true }, location: { href: window.location.href, reload: () => reloads++ },
    history: { state: { key: 'first' }, replaceState(state) { this.state = state; } } };
  assert.equal(recoverRouteAssets(error, browser), true);
  assert.equal(recoverRouteAssets(error, browser), false);
  assert.equal(browser.history.state.key, 'first');
  assert.equal(reloads, 1);
});

test('FAP-74 opens Notifications immediately after onboarding for 20 new accounts', async t => {
  const enter = await harness(t);
  const recurrences = [];
  for (let i = 1; i <= 20; i++) {
    if ((await enter(i)).includes('Something went wrong')) recurrences.push(i);
  }
  t.diagnostic(`First visits: 20. Recovery screens: ${recurrences.length}.`);
  assert.deepEqual(recurrences, []);
});

import { readFile, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { request } from 'node:https';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { requestReference } from '../src/lib/requestReference.js';
import { authLink, linkForDestination } from '../src/lib/authReturnTo.js';
import { workspaceOpeningTitle, workspaceText } from '../src/lib/workspaceStrings.js';
import { attachWorktreeVoice } from './worktree-voice.mjs';
import { worktreeLessonModel } from './worktree-lesson-model.mjs';
import { pairedEnabled, pairedPath, pairedRead, pairedRequest } from './worktree-postgres.mjs';

const require = createRequire(import.meta.url);
// A cold Windows Cloud SDK invocation can take longer than a network request.
const cloudCliOptions = { timeout: process.platform === 'win32' ? 60000 : 15000, windowsHide: true, maxBuffer: 32768 };

// Only the two loopback product servers use the private staging revision.
// Cloud Run verifies the developer's invoker identity separately from the
// ordinary Firebase account, CSRF token, device and membership checks.
const staging = 'visionary-product-dev-174851';
export const defaultWorktreeRevisionTag = 'worktree-v82';
const revisionTag = process.env.VISIONARY_WORKTREE_REVISION_TAG || defaultWorktreeRevisionTag;
if (!/^[a-z0-9-]{1,40}$/.test(revisionTag)) throw Error('Use a valid private Cloud Run revision tag.');
const revision = `https://${revisionTag}---visionary-staging-x37rmldtdq-el.a.run.app`;
const publicOrigin = 'https://visionary-staging-911732943361.asia-south1.run.app';
export const productPorts = new Map([[5197, 'student.localhost:5197'], [5198, 'teacher.localhost:5198']]);

// Both roles run in the same process. Keep separate module graphs, but only
// transform requested client modules. A single guest page or source probe
// should not start two recursive walks of the application.
export function roleServerOptions(port, root = process.cwd()) {
  if (!productPorts.has(port)) throw Error('Use a paired development port.');
  const ignored = ['artifacts', 'dist', 'build', 'tests'].map(name =>
    resolve(root, name).replaceAll('\\', '/'));
  return {
    define: { 'import.meta.env.VITE_HOSTED_WORKTREE': JSON.stringify('true') },
    cacheDir: 'node_modules/.vite-' + port,
    // Use the packaged browser PDF module only when the viewer opens.
    // Keep the worker URL untouched.
    resolve: {
      alias: [{ find: /^pdfjs-dist$/, replacement: require.resolve('pdfjs-dist/build/pdf.min.mjs').replaceAll('\\', '/') }],
    },
    // The two local browsers use the same packages, but must not share
    // writable optimizer caches. Seed the direct dependencies discovered on
    // both roles in addition to the core React list from vite.config.js.
    optimizeDeps: {
      include: [
        '@radix-ui/react-dialog', '@radix-ui/react-dropdown-menu', '@radix-ui/react-popover',
        'class-variance-authority', 'clsx', 'firebase/app', 'firebase/auth', 'input-otp',
        'acorn', 'lucide-react', 'parse5', 'react-markdown', 'remark-gfm', 'remark-math',
        'rehype-katex', 'saxes', 'tailwind-merge',
      ],
      exclude: ['pdfjs-dist'],
      // Skip vendor maps in paired development. Application source maps
      // and the browser and SSR production builds are unaffected.
      needsInterop: ['lucide-react'],
      esbuildOptions: {
        sourcemap: false,
        // Only prebundle the single-file Lucide distribution for the browser.
        // A global CommonJS alias also changes SSR and breaks server imports.
        plugins: [{
          name: 'visionary-paired-icons',
          setup(build) {
            build.onResolve({ filter: /^lucide-react$/ }, ({ kind }) =>
              kind === 'entry-point' ? { path: require.resolve('lucide-react') } : undefined);
          },
        }],
      },
      holdUntilCrawlEnd: false,
    },
    plugins: [{
      name: 'visionary-paired-dependencies',
      config(config) {
        // Vite merges array settings by concatenation. Remove only the
        // default entry scan after merging. Keep discovery on for new imports.
        const entries = config.optimizeDeps.entries;
        if (entries?.length === 1 && entries[0] === 'index.html') config.optimizeDeps.entries = [];
      },
    }],
    server: {
      host: '127.0.0.1', port, strictPort: true, open: false,
      preTransformRequests: false,
        // Warm the single shared public stylesheet on just one role. Never
        // walk the route graph or start a session in the background.
        ...(port === 5197 ? { warmup: { clientFiles: ['./src/index.css'] } } : {}),
      // Keep polling for Windows rename-on-save. Only exclude root trees,
      // never same-named application directories such as src/components/build.
      watch: { usePolling: true, interval: 900, binaryInterval: 1500, ignored },
    },
  };
}

export async function startRoleServers(create) {
  const ports = [...productPorts.keys()];
  const servers = [];
  // Wait for both attempts before cleanup so a slow sibling cannot open after a failure.
  const starts = await Promise.allSettled(ports.map(async (port, index) => {
    const server = await create(port);
    servers[index] = server;
    await server.listen();
  }));
  const failed = starts.findIndex(start => start.status === 'rejected');
  if (failed !== -1) {
    await Promise.allSettled(servers.map(async server => server.close()));
    if (starts[failed].reason?.name === 'WorktreeConfigError') throw starts[failed].reason;
    const host = productPorts.get(ports[failed]);
    throw Object.assign(Error('Cannot start ' + host + '. Check the worktree configuration and whether the port is already in use.'),
      { name: 'WorktreeConfigError' });
  }
  return servers;
}

// Cloud CLI failures can include command output, identities and credential
// material. Classify locally without forwarding any of that text to the UI.
const loginRequired = 'development_sign_in_required';
function needsCloudLogin(error) {
  return error?.code === loginRequired || /reauth|invalid_rapt|gcloud auth login/i.test(error?.stderr || '') ||
    ['Cloud login required', 'Cloud login expired'].includes(error?.message);
}

export function startupFailure(error) {
  if (error?.name === 'WorktreeConfigError') return error.message;
  if (error?.killed || error?.code === 'ETIMEDOUT' || error?.name === 'TimeoutError') {
    return 'The development service check timed out. Check the network and retry npm run dev.';
  }
  if (needsCloudLogin(error)) {
    return 'Google Cloud sign-in is required. Run gcloud auth login with the development account, then retry npm run dev.';
  }
  return 'Cannot reach Visionary development. Check network access and development service availability.';
}

function invalidSettings() {
  throw Object.assign(Error('Use the Visionary development Firebase configuration. Remove conflicting Firebase or emulator variables and retry.'), { name: 'WorktreeConfigError' });
}

export function publicWebSettings(config, settings) {
  if (config.projectId !== staging || config.authDomain !== staging + '.firebaseapp.com'
    || !config.appId || !config.apiKey || settings.VITE_FIREBASE_AUTH_EMULATOR_URL
    || settings.VITE_FIREBASE_EMULATOR_TEST_ENABLED === 'true') invalidSettings();
  const environment = {
    VITE_FIREBASE_PROJECT_ID: config.projectId, VITE_FIREBASE_AUTH_DOMAIN: config.authDomain,
    VITE_FIREBASE_APP_ID: config.appId, VITE_FIREBASE_API_KEY: config.apiKey,
    VITE_FIREBASE_STORAGE_BUCKET: config.storageBucket || '',
    VITE_FIREBASE_MESSAGING_SENDER_ID: config.messagingSenderId || '',
  };
  if (Object.entries(environment).some(([name, value]) => settings[name] && settings[name] !== value)) invalidSettings();
  return environment;
}

export function developmentGoogleSignIn(providers, domains) {
  const enabled = providers?.some(entry => entry.enabled === true && entry.name?.endsWith('/defaultSupportedIdpConfigs/google.com'));
  return Boolean(enabled && [...productPorts.values()].every(host => domains?.includes(host.split(':')[0])));
}

// Neither check depends on the other's credentials. Do not publish any
// settings or create a listening server until both have succeeded.
export async function verifiedDevelopment(readSettings, checkReady) {
  const [environment] = await Promise.all([readSettings(), checkReady()]);
  return environment;
}

export function stagingEnvironment(settings) {
  return verifiedDevelopment(() => firebaseEnvironment(settings), checkStagingReady);
}

async function firebaseEnvironment(settings) {
  const windows = process.platform === 'win32';
  const { stdout } = await exec(windows ? process.env.ComSpec : 'gcloud',
    windows ? ['/d', '/s', '/c', 'gcloud.cmd auth print-access-token --quiet'] : ['auth', 'print-access-token', '--quiet'],
    cloudCliOptions);
  async function readFirebase(url) {
    const response = await fetch(url, {
      redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + stdout.trim(), 'x-goog-user-project': staging },
    });
    if (!response.ok) throw Error('Firebase unavailable');
    return response.json();
  }
  const webApps = 'https://firebase.googleapis.com/v1beta1/projects/' + staging + '/webApps';
  const identity = 'https://identitytoolkit.googleapis.com/admin/v2/projects/' + staging;
  async function webSettings() {
    const { apps } = await readFirebase(webApps);
    const eligible = apps?.filter(app => app.projectId === staging && app.state === 'ACTIVE' && app.displayName === 'Visionary Web Development');
    if (eligible?.length !== 1) invalidSettings();
    const appId = eligible[0].appId;
    const config = await readFirebase(webApps + '/' + encodeURIComponent(appId) + '/config');
    if (config.appId !== appId) invalidSettings();
    return publicWebSettings(config, settings);
  }
  const [environment, providers, auth] = await Promise.all([
    webSettings(),
    readFirebase(identity + '/defaultSupportedIdpConfigs').catch(() => null),
    readFirebase(identity + '/config').catch(() => null),
  ]);
  // Project settings and OAuth secrets stay on the server. Missing permission
  // to inspect providers must never offer an unconfirmed Google sign-in.
  environment.VITE_FIREBASE_GOOGLE_ENABLED = String(developmentGoogleSignIn(
    providers?.defaultSupportedIdpConfigs, auth?.authorizedDomains,
  ));
  return environment;
}

async function checkStagingReady() {
  const local = pairedEnabled();
  const response = await fetch(revision + (local ? '/api/health' : '/api/ready'), {
    redirect: 'error', headers: { 'X-Serverless-Authorization': await invoker() }, signal: AbortSignal.timeout(30000),
  });
  if (!response.ok || !response.headers.get('content-type')?.startsWith('application/json')) throw Error('Cloud Run unavailable');
  if ((await response.json()).status !== (local ? 'ok' : 'ready')) throw Error('Cloud Run is not ready');
}

export function productHost(config, firebase) {
  const host = productPorts.get(config.port);
  if (!host) {
    if (firebase.VITE_FIREBASE_PROJECT_ID === staging) throw Error('Use the student or teacher port for Visionary staging.');
    return null;
  }
  if (firebase.VITE_FIREBASE_PROJECT_ID?.startsWith('demo-') && firebase.VITE_FIREBASE_EMULATOR_TEST_ENABLED === 'true'
      && /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d{1,5}$/.test(firebase.VITE_FIREBASE_AUTH_EMULATOR_URL || '')) return null;
  if (config.host !== '127.0.0.1' || !config.strictPort || firebase.VITE_FIREBASE_PROJECT_ID !== staging
      || firebase.VITE_FIREBASE_AUTH_DOMAIN !== staging + '.firebaseapp.com' || firebase.VITE_FIREBASE_AUTH_EMULATOR_URL) {
    throw Error('Use dev:student or dev:teacher with the Visionary development Firebase configuration.');
  }
  return host;
}

const exec = promisify(execFile);
let invocation;
async function invoker() {
  if (!invocation || invocation.until <= Date.now()) {
    const windows = process.platform === 'win32';
    // No request input is used for the CLI, destination, or identity.
    const token = exec(windows ? process.env.ComSpec : 'gcloud',
      windows ? ['/d', '/s', '/c', 'gcloud.cmd auth print-identity-token --quiet'] : ['auth', 'print-identity-token', '--quiet'],
      cloudCliOptions).then(({ stdout }) => {
      const jwt = stdout.trim();
      if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(jwt)) throw Error('Cloud login required');
      const { exp } = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
      if (!Number.isFinite(exp) || exp * 1000 <= Date.now()) throw Error('Cloud login expired');
      if (invocation?.token === token) invocation.until = Math.min(Date.now() + 300000, exp * 1000 - 30000);
      return 'Bearer ' + jwt;
    }).catch(error => {
      if (needsCloudLogin(error)) {
        // Several account reads can arrive while the developer is signing in.
        // Briefly share only the sanitized failure, never the CLI response.
        if (invocation?.token === token) invocation.until = Date.now() + 5000;
        throw Object.assign(Error('Development service sign-in required.'), { status: 503, code: loginRequired });
      }
      if (invocation?.token === token) invocation = undefined;
      throw error;
    });
    invocation = { token, until: Date.now() + cloudCliOptions.timeout + 5000 };
  }
  return invocation.token;
}

export function productHeaders(req, host) {
  const { headers, method, url } = req;
  const localOrigin = 'http://' + host;
  const navigation = method === 'GET' && headers['sec-fetch-mode'] === 'navigate'
    && headers['sec-fetch-dest'] === 'document' && !url.startsWith('/api');
  if (req.socket.remoteAddress !== '127.0.0.1' || headers.host !== host
      || (headers.origin != null && headers.origin !== localOrigin)
      || (!['GET', 'HEAD'].includes(method) && headers.origin !== localOrigin)
      || (!navigation && headers['sec-fetch-site'] && !['same-origin', 'none'].includes(headers['sec-fetch-site']))
      || !url.startsWith('/') || url.startsWith('//') || url.includes('\\')) return null;
  const result = {};
  for (const key of ['accept', 'content-type', 'content-length', 'x-csrf-token', 'x-visionary-account', 'range', 'user-agent']) {
    if (typeof headers[key] === 'string') result[key] = headers[key];
  }
  if (headers.origin) result.origin = publicOrigin;
  const cookie = headers.cookie?.split(/;\s*/).filter(value => /^__Host-visionary-(?:session|device|csrf)=/.test(value)).join('; ');
  if (cookie) result.cookie = cookie;
  return result;
}

const privateHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const privateJson = { ...privateHeaders, 'content-type': 'application/json' };

function unreachable(res, error) {
  if (res.headersSent) return res.destroy();
  res.writeHead(503, privateJson);
  res.end(JSON.stringify(error?.code === loginRequired
    ? { code: loginRequired, message: 'Development service sign-in required.' }
    : { message: 'The development cloud service is unavailable. Try again.' }));
}

// Reuse the normal classroom detail authority on the private development
// revision. No scene or other participant information leaves the local relay.
export async function liveClassDetail(path, accountId, {cookie, 'user-agent': agent}) {
  const target = new URL(path, revision);
  if (target.origin !== revision || !target.pathname.startsWith('/api/')) throw Error('Unexpected classroom route.');
  const response = await readPairedOrCloud(target, {
    accept: 'application/json', cookie, 'x-visionary-account': accountId, ...(agent && { 'user-agent': agent }),
  }, AbortSignal.timeout(6500));
  if (!response.ok) {
    await response.body?.cancel();
    throw Object.assign(Error('Classroom unavailable.'), { status: response.status });
  }
  return response.json();
}

// An old tab may have an unsaved computer edit. Never send it to a different
// store after a restart. The marker is stripped by productHeaders, not an identity.
export function hostedRequestAllowed(req, pathname) {
  const selection = req.headers['x-visionary-workspace-storage'];
  if (selection !== undefined && selection !== 'hosted') return false;
  if (!/^\/api\/workspaces\/[^/]+\/(?:apps|files)(?:\/|$)/.test(pathname)) return selection === undefined;
  if (/^\/api\/workspaces\/[^/]+\/apps\/classroom-documents(?:\/|$)/.test(pathname)) return false;
  return selection === 'hosted' || ['GET', 'HEAD'].includes(req.method);
}

async function openVoice(path, headers) {
  // Use exactly the same private revision and invoker as the ticket request.
  const target = new URL(path, revision);
  if (target.origin !== revision || target.pathname !== path) throw Error('Unexpected voice route.');
  if (pairedEnabled()) return pairedRequest(target, { method: 'GET', headers });
  return request(target, { method: 'GET', agent: false,
    headers: { ...headers, 'x-serverless-authorization': await invoker() } });
}

async function readPairedOrCloud(target, headers, signal) {
  if (target.origin !== revision) throw Error('Invalid development target');
  if (pairedEnabled() && pairedPath(target.pathname)) return pairedRead(target,headers,signal);
  return fetch(target,{cache:'no-store',redirect:'error',signal,
    headers:{...headers,'x-serverless-authorization':await invoker()}});
}

function productCloud(host, voice) {
  return async (req, res, next) => {
    const headers = productHeaders(req, host);
    if (!headers) { res.writeHead(403, privateHeaders); return res.end(); }
    if (!/^\/api(?:\/|\?|$)/.test(req.url)) return next();
    try {
      const target = new URL(req.url, revision);
      if (target.origin !== revision || !target.pathname.startsWith('/api/') || !['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
        res.writeHead(400, privateHeaders); return res.end();
      }
      if (!hostedRequestAllowed(req, target.pathname)) {
        res.writeHead(409, privateJson);
        return res.end(JSON.stringify({ code: 'workspace_changed', message: 'Keep a copy of your changes before reopening this workspace.' }));
      }
      const local = pairedEnabled() && pairedPath(target.pathname);
      if (!local) headers['x-serverless-authorization'] = await invoker();
      if (res.destroyed) return;
      const send = local ? pairedRequest : request;
      const upstream = send(target, { method: req.method, headers, timeout: 30000 }, response => {
        // No redirects, forwarding headers or invocation credentials leave the bridge.
        const mediaType = response.headers['content-type']?.split(';', 1)[0].trim().toLowerCase();
        if ((response.statusCode >= 300 && response.statusCode < 400) ||
            mediaType === 'text/html' || mediaType === 'application/xhtml+xml') {
          response.resume();
          return unreachable(res);
        }
        const output = { ...privateHeaders };
        if (local) output['x-visionary-database'] = 'local-postgresql';
        for (const name of ['content-type', 'content-disposition', 'content-length', 'content-range', 'accept-ranges', 'retry-after', 'x-request-id']) {
          if (response.headers[name]) output[name] = response.headers[name];
        }
        if (response.headers['set-cookie']) output['set-cookie'] = response.headers['set-cookie'].filter(value =>
          /^__Host-visionary-(?:csrf|session|device)=/.test(value) && /;\s*Secure(?:;|$)/i.test(value));
        voice?.remember(req, response, headers.cookie);
        res.writeHead(response.statusCode, output);
        response.on('error', () => res.destroy());
        response.pipe(res);
      });
      upstream.on('timeout', () => upstream.destroy());
      upstream.on('error', () => unreachable(res));
      res.on('close', () => upstream.destroy());
      req.pipe(upstream);
    } catch (error) { unreachable(res, error); }
  };
}

function pairedWorkspace(host, compiled, path) {
  if (compiled || ![...productPorts.values()].includes(host)) return false;
  const workspace = /^\/dashboard\/(?:home|learn|ask|practice|build|progress|career|files|documents|sheets|slides|notes|calendar|tasks|forms|canvas|messages|meetings|projects|classes)$/;
  const classroom = /^\/dashboard\/class\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
  const teaching = host===productPorts.get(5198) && /^\/dashboard\/(?:prepare|learners|insights|library|growth)$/.test(path);
  return teaching || workspace.test(path) || classroom.test(path);
}

export function workspaceShellOnTimeout(host, compiled, path, error) {
  if (!pairedWorkspace(host, compiled, path)) return false;
  if (error?.status != null || error?.statusCode != null) return false;
  const message = error?.message;
  if (message === 'Page rendering timed out.' || message === 'The render was aborted by the server without a reason.') return true;
  // Vite can hit its own deadline before React starts. Only a module fetch
  // timeout is recoverable, never a failed import or a different RPC.
  const timeout = /^transport invoke timed out after 60000ms \(data: (.+)\)$/.exec(message);
  if (!timeout) return false;
  try {
    const event = JSON.parse(timeout[1]);
    return event?.type === 'custom' && event.event === 'vite:invoke' && event.data?.name === 'fetchModule'
      && Array.isArray(event.data.data) && typeof event.data.data[0] === 'string';
  } catch { return false; }
}

// The paired dev sites can mount these public pages directly for a guest.
// Keep redirects, action links, unknown paths and account reads with the renderer.
const guestPages = new Set([
  '/', '/login', '/register', '/forgot-password', '/forgot-user-id', '/student', '/teacher', '/parent',
  '/help', '/professional', '/how-it-works', '/organization', '/about', '/pricing', '/careers', '/research',
  '/community', '/contact', '/partners', '/updates', '/referral', '/safety', '/privacy', '/terms',
  '/security', '/accessibility', '/cookies',
]);

export function clientEntry(template, path) {
  // Fetch only the public code for the matched Home route while Vite
  // loads the entry graph. The router still owns evaluation and access.
  if (path === '/dashboard/home' || path === '/dashboard/home/') {
    const links = ['DashboardLayout', 'ConnectedWorkspaceLayout', 'AccountRoleHome']
      .map(name => `<link rel="modulepreload" href="/src/components/dashboard/${name}.jsx">`).join('');
    template = template.replace('</head>', links + '</head>');
  }
  // main.jsx removes v-cloak after the matched route is ready. Keep the
  // pre-React status outside its root so it cannot interfere with hydration.
  const locale = /<html lang="(en|hi|bn)">/.exec(template)?.[1] || 'en';
  const title = workspaceOpeningTitle(locale, path) || 'Visionary';
  // Supply a safe text fallback immediately. The shared launch template in
  // index.html supplies the product wordmark before the client graph loads.
  const note = locale === 'en' ? 'Opening Visionary…' : workspaceText(locale, 'openingWorkspace');
  return template.replace('<body class="v-cloak">', () => `<body class="v-cloak">
    <main class="dev-opening" aria-busy="true" style="visibility:visible">
      <h1>${title}</h1><p role="status">${note}</p>
      <script>
        {
          const opening = document.currentScript.parentElement;
          const observer = new MutationObserver(() => {
            if (!document.body.classList.contains('v-cloak') && document.getElementById('root')?.firstElementChild) {
              observer.disconnect();
              opening.remove();
            }
          });
          observer.observe(document.body, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
        }
      </script>
    </main>`);
}

async function workspaceRenderer(server) {
  // Don't start a second graph for a workspace that's about to load the
  // entire client. A timeout alone leaves hundreds of server transforms
  // competing with both browsers after their shell was already sent.
  const graph = server.environments?.ssr?.moduleGraph;
  if (graph?.getModuleById) {
    const entry = resolve(server.config.root, 'src/entry-server.jsx').replaceAll('\\', '/');
    const node = graph.getModuleById(entry);
    if (!node?.ssrModule && !node?.ssrError) return null;
  }
  // Always let Vite surface recorded errors or refresh its warm module.
  // Bound only module loading, never renderPage or authorization checks.
  let deadline;
  try {
    return await Promise.race([
      server.ssrLoadModule('/src/entry-server.jsx'),
      // Reserve time inside the 300 ms opening budget for parsing and paint.
      new Promise(resolve => { deadline = setTimeout(() => resolve(null), 40); }),
    ]);
  } finally { clearTimeout(deadline); }
}

// This middleware runs only in the Vite worktree server. Production calls the
// same renderer with Nest's verified controllers in the product process.
export function worktreeRendering(developmentApi, previewApi, firebase) {
  function install(server, compiled) {
    const config = compiled ? server.config.preview : server.config.server;
    const host = productHost(config, firebase);
    if (!host && productPorts.has(config.port)) {
      // Disposable tests on a reserved port can use only their literal loopback URL.
      server.middlewares.use((req, res, next) => {
        if (!['127.0.0.1:' + config.port, 'localhost:' + config.port].includes(req.headers.host)) {
          res.writeHead(403);
          return res.end();
        }
        next();
      });
    }
    if (host) {
      // Never let an unhandled API request fall through to the local QA proxy.
      config.proxy = undefined;
      const voice = !compiled && server.httpServer
        ? attachWorktreeVoice(server.httpServer, host, productHeaders, openVoice) : null;
      server.middlewares.use(productCloud(host, voice));
      if (!compiled) server.middlewares.use(worktreeLessonModel({ host, productHeaders, revision, invoker,
        localPlan: pairedEnabled() ? undefined :
          async (input, signal) => (await import('./worktree-live-local.mjs')).localLiveTurn(input, signal),
      }));
    }
    const api = new URL(host ? revision : compiled ? previewApi : developmentApi);
    const root = server.config.root;
    const indexFile = resolve(root, 'index.html');
    // Guest and workspace routes use the same root-relative entry. Cache only this
    // anonymous template per server, never a request, cookie or rendered page.
    let guestEntry;
    if (host && !compiled) {
      // Prepare the anonymous template once as soon as this role is listening.
      // A failed preparation is retried by the next real request.
      server.httpServer?.once('listening', () => { void guestTemplate().catch(() => {}); });
      server.watcher?.on('all', (event, file) => {
        if (event !== 'addDir' && event !== 'unlinkDir' &&
            [indexFile, resolve(root, 'src/main.jsx')].includes(resolve(root, file))) guestEntry = undefined;
      });
    }
    function guestTemplate() {
      if (!guestEntry) {
        const pending = readFile(indexFile, 'utf8').then(html => server.transformIndexHtml('/', html));
        guestEntry = pending;
        pending.catch(() => { if (guestEntry === pending) guestEntry = undefined; });
      }
      return guestEntry;
    }
    const clientDir = resolve(root, server.config.build.outDir);
    const rendererFile = resolve(root, process.env.VISIONARY_WORKTREE_RENDERER || 'build/server/entry-server.cjs');
    let rendererVersion;
    function loadCompiledRenderer(mtimeMs) {
      if (mtimeMs !== rendererVersion) {
        delete require.cache[rendererFile];
        rendererVersion = mtimeMs;
      }
      return require(rendererFile);
    }
    server.middlewares.use(async (req, res, next) => {
      if (!['GET', 'HEAD'].includes(req.method) || !req.headers.accept?.includes('text/html')) return next();
      const url = new URL(req.url, (req.socket.encrypted ? 'https://' : 'http://') + req.headers.host);
      if (/^\/(?:api(?:\/|$)|@|src\/|assets\/|node_modules\/)/.test(url.pathname) || /\.[a-z\d]+$/i.test(url.pathname)) return next();
      try {
        const paired = host && !compiled;
        const guest = paired && !/(?:^|; )__Host-visionary-session=/.test(productHeaders(req, host)?.cookie || '');
        const protectedPage = /^\/(?:dashboard(?:\/|$)|onboarding(?:\/verification)?\/?$)/.test(url.pathname);
        if (guest && (protectedPage || url.pathname === '/signin' || url.pathname === '/career')) {
          const location = protectedPage ? linkForDestination('/login', url.pathname + url.search)
            : url.pathname === '/signin' ? authLink('/login', url) : '/careers';
          res.setHeader('Cache-Control', 'private, no-store');
          res.setHeader('Location', location);
          res.statusCode = 302;
          return res.end();
        }
        const direct = guest && guestPages.has(url.pathname);
        const workspace = pairedWorkspace(host, compiled, url.pathname);
        const template = compiled
          ? await readFile(resolve(clientDir, 'index.html'), 'utf8')
          : direct || workspace ? await guestTemplate()
            : await server.transformIndexHtml(url.pathname, await readFile(indexFile, 'utf8'));
        async function read(path, options = {}) {
          const cookie = host ? productHeaders(req, host)?.cookie : req.headers.cookie;
          if (!cookie) throw Object.assign(Error('Signed out'), { status: 401 });
          const target = new URL('/api' + path, api);
          const signal = AbortSignal.timeout(6000);
          const headers = { Cookie: cookie, ...(options.accountId && { 'X-Visionary-Account': options.accountId }) };
          const response = host ? await readPairedOrCloud(target,headers,signal)
            : await fetch(target,{redirect:'error',signal,headers});
          if (!response.ok) {
            const error = Object.assign(Error('Account read failed'), {
              status: response.status, requestId: requestReference(response.headers.get('X-Request-Id')),
            });
            // Only this confirmed diagnosis changes the first Learn render.
            // Keep upstream messages and all other response fields out of the page.
            if (host && response.status === 503 && path.split('?')[0] === '/account/learning/curriculum/progress' &&
                /^application\/json(?:\s*;|$)/i.test(response.headers.get('Content-Type') || '')) {
              const body = await response.json().catch(() => null);
              if (body?.code === 'curriculum_place_unconfirmed') error.code = 'curriculum_place_unconfirmed';
            }
            throw error;
          }
          return response.json();
        }
        async function render() {
          if (direct) return { status: 200, html: clientEntry(template) };
          const renderer = compiled
            ? loadCompiledRenderer((await stat(rendererFile)).mtimeMs)
            : workspace
              ? await workspaceRenderer(server)
              : await server.ssrLoadModule('/src/entry-server.jsx');
          if (renderer === null) return { status: 200, html: template };
          const manifest = compiled ? JSON.parse(await readFile(resolve(clientDir, '.vite/manifest.json'), 'utf8')) : {};
          return renderer.renderPage(template, url, read, manifest);
        }
        let result;
        try {
          result = await render();
        } catch (error) {
          // A cold Vite graph can take longer than the server render budget.
          // The empty shell carries no account state and requires client sign-in.
          if (!workspaceShellOnTimeout(host, compiled, url.pathname, error)) throw error;
          result = { status: 200, html: template };
        }
        const html = workspace && result.status === 200 && result.html &&
          (result.html === template || workspaceOpeningTitle('en', url.pathname))
          ? clientEntry(result.html, url.pathname) : result.html;
        res.setHeader('Cache-Control', 'private, no-store');
        if (result.location) res.setHeader('Location', result.location);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.statusCode = result.status;
        res.end(req.method === 'HEAD' ? undefined : html);
      } catch (error) { next(error); }
    });
  }
  return { name: 'visionary-worktree-rendering', configureServer: server => { install(server, false); },
    configurePreviewServer: server => { install(server, true); } };
}

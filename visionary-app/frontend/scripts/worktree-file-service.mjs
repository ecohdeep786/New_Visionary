// Only loaded by the local development server. Use the existing cloud session to
// validate the person and personal workspace before the private File module sees
// any bytes. Neither file bodies nor search terms belong in the identity calls.
import { createHash, timingSafeEqual } from 'node:crypto';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const profilePath = '/api/auth/me?passive=1&workspaceFeatures=1';
const membershipsPath = '/api/overview/workspaces?limit=20';
const expected = { 5197: 'student.localhost:5197', 5198: 'teacher.localhost:5198' };
const errors = {
  401: 'Sign in to open your files.',
  403: 'Reload this page before continuing.',
  404: 'This workspace is unavailable.',
  409: 'Your signed-in account changed. Reload your workspace.',
  429: 'Please wait before trying again.',
  503: 'File storage on this computer is unavailable. Try again.',
};

function fail(status) {
  throw Object.assign(new Error('File access could not be verified.'), { status });
}
function reject(res, error) {
  if (res.headersSent || res.destroyed) return res.destroy();
  const status = Object.hasOwn(errors, error?.status) ? error.status : 503;
  res.writeHead(status, { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-type': 'application/json' });
  res.end(JSON.stringify({ message: errors[status], code: status === 404 ? 'workspace_unavailable' : 'computer_files_' + status }));
}

function oneCookie(cookie, key) {
  const parts = cookie?.split(/;\s*/).filter(pair => pair.startsWith('__Host-visionary-' + key + '=')) || [];
  return parts.length === 1 ? parts[0].slice(parts[0].indexOf('=') + 1) : '';
}

// Keep the session and device server-side. Tickets issued for one port or
// sign-in cannot be opened from another browser, account, or role.
function socketBinding(host, cookie) {
  const session = oneCookie(cookie, 'session');
  const device = oneCookie(cookie, 'device');
  if (!session || !device) fail(401);
  return createHash('sha256').update(JSON.stringify([host, session, device])).digest('hex');
}

export function fileIdentityInput(req, host, cookie) {
  if (!Object.values(expected).includes(host) || req.headers.host !== host || req.socket.remoteAddress !== '127.0.0.1') fail(403);
  if (!oneCookie(cookie, 'session') || !oneCookie(cookie, 'device')) fail(401);
  const uid = req.headers['x-visionary-account'];
  if (typeof uid !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) fail(409);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const csrf = oneCookie(cookie, 'csrf');
    const submitted = req.headers['x-csrf-token'];
    if (req.headers.origin !== 'http://' + host || !/^[a-f0-9]{64}$/.test(csrf) || typeof submitted !== 'string'
      || !/^[a-f0-9]{64}$/.test(submitted) || !timingSafeEqual(Buffer.from(submitted), Buffer.from(csrf))) fail(403);
  }
  return uid;
}

export async function verifyFileUser(read, uid, workspaceId) {
  const [profile, page] = await Promise.all([read(profilePath), read(membershipsPath)]);
  if (profile?.id !== uid) fail(409);
  if (profile.onboarding_complete !== true || !['student', 'teacher'].includes(profile.identity)) fail(404);
  if (!Array.isArray(page?.items) || page.items.length > 20) fail(503);
  const membership = page.items.find(row => row.id === workspaceId);
  if (!membership || membership.isPersonal !== true || membership.role !== 'OWNER') fail(404);
  const email = typeof profile.email === 'string' && profile.email.includes('@') ? profile.email : null;
  const adult = profile.age_band === 'adult' && (!profile.admission || profile.admission.classification === 'adult');
  return {
    uid, workspaceId, isPersonal: true, role: profile.identity, email: adult ? email : null, emailVerified: adult && Boolean(email),
    ageBand: adult ? 'adult' : 'minor', csrfVerified: true,
  };
}

async function readDevelopment(path, uid, headers, revision) {
  const response = await fetch(new URL(path, revision), {
    redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(12000), headers: {
      accept: 'application/json', 'x-visionary-account': uid,
      'x-serverless-authorization': headers['x-serverless-authorization'], cookie: headers.cookie,
      ...(headers['user-agent'] ? { 'user-agent': headers['user-agent'] } : {}),
    },
  });
  if (!response.ok) { await response.body?.cancel(); fail(response.status); }
  return response.json();
}

// Only coalesce concurrent lookups. A later read after sign-out, a role change
// or revocation must receive its own fresh answer from the authority.
export function accountReader() {
  const pending = new Map();
  return async (uid, workspaceId, headers, revision) => {
    const key = createHash('sha256').update(JSON.stringify([uid, workspaceId, headers.cookie, revision])).digest('hex');
    if (pending.has(key)) return pending.get(key);
    const request = verifyFileUser(path => readDevelopment(path, uid, headers, revision), uid, workspaceId);
    pending.set(key, request);
    try { return await request; } finally { pending.delete(key); }
  };
}

async function computerPinned(frontend) {
  // A non-secret, ignored file records this checkout's explicit choice even
  // when the private runtime configuration has moved or is temporarily missing.
  try {
    await lstat(join(frontend, '.visionary-file-computer.local'));
    return true;
  } catch (error) { if (error?.code !== 'ENOENT') throw error; }
  return false;
}

// A compiled preview can use the same origin but cannot open the development
// database. Check the non-secret pin before allowing any hosted File traffic.
export async function previewFilePolicy(frontend) {
  if (await computerPinned(frontend)) fail(503);
  return null;
}

async function installation(frontend) {
  if (!process.env.LOCALAPPDATA || process.platform !== 'win32' || process.env.NODE_ENV === 'production' || process.env.CI) {
    return previewFilePolicy(frontend);
  }
  return fileInstallation(frontend, resolve(process.env.LOCALAPPDATA, 'Visionary', 'FileDevelopment'));
}

async function regularFile(path) {
  const info = await lstat(path);
  if (!info.isFile() || info.nlink !== 1 || await realpath(path) !== path) fail(503);
  return info;
}

export async function fileInstallation(frontend, directory) {
  const pinned = await computerPinned(frontend);
  const runtime = join(directory, 'runtime.json');
  try { await lstat(runtime); }
  catch (error) {
    if (pinned || error?.code !== 'ENOENT') throw error;
    for (const name of ['objects', 'postgres', 'admin.json']) {
      try { await lstat(join(directory, name)); }
      catch (missing) { if (missing?.code === 'ENOENT') continue; throw missing; }
      fail(503);
    }
    return null;
  }
  // An existing computer store is a storage choice, even on a fresh checkout.
  // Never interpret a moved checkout or a lost pin as consent to upload.
  if (!pinned || await realpath(directory) !== directory) fail(503);
  const root = await realpath(frontend);
  const pin = join(root, '.visionary-file-computer.local');
  await Promise.all([regularFile(runtime), regularFile(pin)]);
  if (JSON.parse(await readFile(pin, 'utf8')).storage !== 'computer') fail(503);
  const raw = await readFile(runtime, 'utf8');
  const binding = JSON.parse(raw);
  if (binding.frontendRoot !== root) fail(503);
  if (binding.version !== 1 || !isAbsolute(binding.product) || basename(binding.product) !== 'visionary-app'
    || await realpath(binding.product) !== binding.product) fail(503);
  const engine = join(binding.product, 'backend', 'scripts', 'computer-file-database.mjs');
  const service = join(binding.product, 'backend', 'upstream', 'backend', 'dist', 'src',
    'workspace-files', 'workspace-files.service.js');
  const scripts = join(binding.product, 'backend', 'scripts');
  const files = [engine, service, join(scripts, 'local-files.mjs'), join(scripts, 'local-files.identity.mjs')];
  const stamps = await Promise.all(files.map(async file => (await regularFile(file)).mtimeMs));
  const open = async (workspaceApps = false) => {
    // Vite can reload both development sites in one Node process. A rebuilt
    // File service must not reuse the earlier server's route implementations.
    const appBuild = workspaceApps ? [
      join(scripts, 'local-workspace-apps.mjs'), join(scripts, 'local-collaboration.mjs'),
      join(scripts, 'local-classroom-documents.mjs'),
      ...['workspace-native.service.js', 'workspace-meetings.signaling.js', 'document-collab.socket.js']
        .map(file => join(binding.product, 'backend', 'upstream', 'backend', 'dist', 'src', 'workspace-apps', file)),
    ] : [];
    const build = stamps.concat(await Promise.all(appBuild.map(async file => (await regularFile(file)).mtimeMs)));
    const entry = pathToFileURL(engine);
    entry.searchParams.set('build', build.join('-'));
    const module = await import(/* @vite-ignore */ entry.href);
    if (typeof module.openExistingComputerFiles !== 'function') fail(503);
    return module.openExistingComputerFiles(frontend, { workspaceApps });
  };
  open.bindingId = createHash('sha256').update(raw).update(JSON.stringify(stamps)).digest('hex');
  return open;
}

export function mountComputerFiles(frontend, host, revision, onClose, configuration = installation, lookup = accountReader()) {
  let bound = false, bindingId;
  async function currentInstallation() {
    const start = await configuration(frontend);
    if (bound && (!start || start.bindingId !== bindingId)) fail(503);
    if (start) { bound = true; bindingId = start.bindingId; }
    return start;
  }
  const openings = new Map();
  onClose(() => { for (const promise of openings.values()) promise.then(service => service.close()).catch(() => {}); });
  let sockets = false;
  const serve = async (req, res, headers, target) => {
    const selection = req.headers['x-visionary-workspace-storage'];
    const unified = selection === 'computer';
    const scope = /^\/api\/workspaces\/([^/]*)\/(files|apps)(?:\/|$)/.exec(target.pathname);
    if (!scope && selection === undefined) return false;
    const classroom = /^\/api\/workspaces\/[^/]+\/apps\/classroom-documents(?:\/|$)/.test(target.pathname);
    if (!unified && selection === undefined && scope[2] === 'apps' && !classroom) return false;
    try {
      if (!scope || ((classroom || selection !== undefined) && !unified)) fail(403);
      const start = await currentInstallation();
      if (!start) {
        // Never send a local write to a different storage provider during a restart.
        if (bound || unified) fail(503);
        return false;
      }
      if (target.pathname !== req.url.split('?')[0]) fail(404);
      let workspaceId;
      try { workspaceId = decodeURIComponent(scope[1]); } catch { fail(404); }
      if (!/^[A-Za-z0-9_:~-]{1,160}$/.test(workspaceId)) fail(404);
      const accountId = fileIdentityInput(req, host, headers.cookie);
      const principal = await lookup(accountId, workspaceId, headers, revision);
      if (res.destroyed) return true;
      if (start.bindingId) await currentInstallation();
      if (!openings.has(unified)) openings.set(unified, start(unified).then(async service => {
        if (start.bindingId) {
          try { await currentInstallation(); }
          catch (error) { await service.close?.(); throw error; }
        }
        return service;
      }).catch(error => { openings.delete(unified); throw error; }));
      const service = await openings.get(unified);
      if (!res.destroyed) {
        if (scope[2] === 'apps') {
          const actor = { ...principal, ...(sockets && { sessionBinding: socketBinding(host, headers.cookie) }) };
          // Only the assignment ID may go to Classroom. Do not proxy the
          // computer request body, local reference, document ID or tab title.
          if (classroom) actor.readAssignment = id => {
            if (typeof id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)) fail(404);
            return readDevelopment('/api/workspaces/' + encodeURIComponent(workspaceId) + '/assignments/' + id,
              accountId, headers, revision);
          };
          await service.handleApps(req, res, actor);
        } else await service.handle(req, res, principal);
      }
    } catch (error) {
      reject(res, error);
    }
    return true;
  };
  // Only a previously verified, unified HTTP client can have issued a
  // ticket. An unsolicited upgrade never starts a database or a cloud login.
  serve.attachCollaboration = (server, productHeaders, invoker) => {
    if (sockets) throw Error('Computer collaboration already attached.');
    sockets = true;
    server.on('upgrade', (req, socket, head) => {
      if (!/^\/api\/workspaces\/[^/?#]+\/apps\/items\/[^/?#]+\/collab-computer$/.test(req.url)) return;
      const open = async () => {
        const headers = productHeaders(req, host);
        if (!headers || req.headers.origin !== 'http://' + host || req.method !== 'GET' || !openings.has(true)) fail(403);
        const session = socketBinding(host, headers.cookie);
        const service = await openings.get(true);
        if (socket.destroyed) return;
        await service.handleCollaboration(req, socket, head, session, async (uid, workspaceId) => {
          if (!await currentInstallation()) fail(503);
          return lookup(uid, workspaceId, {
            ...headers, 'x-serverless-authorization': await invoker(),
          }, revision);
        });
      };
      void open().catch(() => socket.destroy());
    });
  };
  return serve;
}

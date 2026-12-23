/**
 * Windows-only isolated File preview. See FILE_PREVIEW.md for startup and
 * checkpoint semantics. Never use this runner for real accounts or records.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { cp, lstat, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const frontend = resolve(dirname(self), '..');
const backend = resolve(frontend, '../backend/upstream/backend');
const req = createRequire(join(backend, 'package.json'));
const host = '127.0.0.1';
const projectId = 'demo-visionary-kan42';
const database = 'visionary_data_test_kan42';
const ports = { auth: 59361, firestore: 58361, hub: 44361, logging: 45361, pg: 55483 };
const roles = {
  student: { origin: 'http://127.0.0.1:4617', api: 3617, email: 'student.file@example.test' },
  teacher: { origin: 'http://localhost:4618', api: 3618, email: 'teacher.file@example.test' },
};
const windows = process.env.SystemRoot;
const tools = join(windows, 'System32');
const pg = join(process.env.ProgramFiles, 'PostgreSQL', '16', 'bin');
const local = process.env.LOCALAPPDATA;
const preview = join(local, 'VisionaryFilePreview-v1' + (process.argv.includes('--verification') ? '-verification' : ''));
const lease = join(preview, 'active.json');
const signIn = join(preview, 'sign-in.json');
const current = join(preview, 'current.json');
const freshId = () => randomUUID().replaceAll('-', '');
const secret = () => randomBytes(28).toString('hex');
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const write = (file, value) => writeFile(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const validId = id => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
const requireState = (ok, message) => { if (!ok) throw new Error(message); };
const url = key => 'http://' + host + ':' + ports[key];
const running = child => child && child.exitCode === null && child.signalCode === null && child.pid;

function privateDirectory() {
  // Grant only the current Windows identity. Refuse to adopt an existing
  // shared directory, owner mismatch or junction.
  const command = String.raw`
    $ErrorActionPreference='Stop'
    $path=$env:FILE_PREVIEW_DIR
    $user=[Security.Principal.WindowsIdentity]::GetCurrent().User
    if (-not (Test-Path -LiteralPath $path)) {
      $acl=New-Object Security.AccessControl.DirectorySecurity
      $acl.SetOwner($user)
      $acl.SetAccessRuleProtection($true,$false)
      $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($user,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
      [void][IO.Directory]::CreateDirectory($path,$acl)
    }
    if ((Get-Item -LiteralPath $path).Attributes -band [IO.FileAttributes]::ReparsePoint) {exit 2}
    $acl=Get-Acl -LiteralPath $path
    $rules=$acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
    if (-not $acl.AreAccessRulesProtected -or $acl.GetOwner([Security.Principal.SecurityIdentifier]) -ne $user -or
      $rules.Count -ne 1 -or $rules[0].IdentityReference -ne $user -or
      $rules[0].AccessControlType -ne 'Allow' -or $rules[0].InheritanceFlags -ne 'ContainerInherit,ObjectInherit') {exit 3}
  `;
  const check = spawnSync(join(tools, 'WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', command], {
      windowsHide: true, stdio: 'ignore', env: { SystemRoot: windows, FILE_PREVIEW_DIR: preview, PATH: tools },
    });
  requireState(check.status === 0, 'Cannot verify private local permissions. Use an owner-only, non-linked preview directory.');
}

async function assertFree(port) {
  await new Promise((yes, no) => {
    const server = createServer();
    server.once('error', () => no(new Error('Loopback port ' + port + ' is in use. No other process will be stopped.')));
    server.listen(port, host, () => server.close(yes));
  });
}

async function folder(id) {
  requireState(validId(id), 'Invalid checkpoint identifier.');
  const dir = join(preview, id);
  if (existsSync(dir)) {
    const stat = await lstat(dir);
    requireState(stat.isDirectory() && !stat.isSymbolicLink() && await realpath(dir) === dir, 'Unexpected checkpoint location.');
  }
  return dir;
}

async function cachedFirebaseCli() {
  const cache = join(local, 'npm-cache', '_npx');
  for (const dir of await readdir(cache)) {
    const pkg = join(cache, dir, 'node_modules/firebase-tools');
    if (existsSync(join(pkg, 'package.json')) && (await json(join(pkg, 'package.json'))).version === '15.33.0') {
      return join(pkg, 'lib/bin/firebase.js');
    }
  }
  throw new Error('Cache Firebase CLI 15.33.0 before starting the preview.');
}

function environment(home) {
  // Whitelist rather than inheriting provider credentials or remote targets.
  const java = process.env.JAVA_HOME;
  requireState(java && existsSync(join(java, 'bin/java.exe')), 'Set JAVA_HOME to a local JDK 21 or newer.');
  return {
    SystemRoot: windows, WINDIR: windows, ProgramFiles: process.env.ProgramFiles, ComSpec: join(tools, 'cmd.exe'),
    PATH: [dirname(process.execPath), join(java, 'bin'), tools, windows].join(';'), JAVA_HOME: java,
    APPDATA: home, LOCALAPPDATA: home, HOME: home, USERPROFILE: home, TEMP: home, TMP: home, TMPDIR: home,
    CI: 'true', NO_UPDATE_NOTIFIER: '1', CHECKPOINT_DISABLE: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1',
    GCE_METADATA_HOST: '127.0.0.1:9', FIREBASE_CLI_DISABLE_USAGE: '1',
  };
}

function invoke(executable, args, env, label, cwd, input) {
  const result = spawnSync(executable, args, {
    cwd, env, input, windowsHide: true, encoding: 'utf8', timeout: 240_000,
    stdio: [input ? 'pipe' : 'ignore', 'ignore', 'ignore'],
  });
  // Never echo command lines, environment variables or SDK response bodies.
  requireState(result.status === 0, label + ' failed (' + (result.error?.code || result.status) + ').');
}

async function waitFor(service, check, milliseconds = 90000) {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(250);
  }
  throw new Error(service + ' timed out.');
}

async function ensureCleanConfig() {
  for (const dir of [frontend, backend, join(backend, 'prisma')]) {
    for (const file of ['.env', '.env.local', '.env.production', '.env.production.local']) {
      requireState(!existsSync(join(dir, file)), 'Use a clean worktree with no local environment files. Leave the normal development checkout intact.');
    }
  }
  requireState(existsSync(join(backend, 'dist/src/auth/firebase-product/firebase-product.module.js')), 'Build the backend first.');
}

function frontendEnv() {
  return {
    VITE_FIREBASE_API_KEY: 'fake-api-key', VITE_FIREBASE_AUTH_DOMAIN: projectId + '.firebaseapp.com',
    VITE_FIREBASE_PROJECT_ID: projectId, VITE_FIREBASE_APP_ID: '1:000000000000:web:filepreview',
    VITE_FIREBASE_EMULATOR_TEST_ENABLED: 'true', VITE_FIREBASE_AUTH_EMULATOR_URL: url('auth'),
  };
}

function build(home, env) {
  const vite = join(frontend, 'node_modules/vite/bin/vite.js');
  const buildEnv = { ...env, ...frontendEnv() };
  invoke(process.execPath, [vite, 'build', '--outDir', join(home, 'frontend-dist')], buildEnv, 'Vite build', frontend);
  invoke(process.execPath, [vite, 'build', '--ssr', 'src/entry-server.jsx', '--outDir', join(home, 'server')], buildEnv, 'SSR build', frontend);
}

async function prepareDatabase(env, dir, state, initial) {
  const db = join(dir, 'database');
  const tool = name => join(pg, name + '.exe');
  const options = { ...env, PGUSER: 'preview_owner', PGPASSWORD: state.owner, PGHOST: host, PGPORT: String(ports.pg) };
  const control = (args, operation) => invoke(tool('pg_ctl'), ['-D', db, '-w', ...args], env, operation, dir);
  if (initial) {
    const key = join(dir, 'setup.key');
    await writeFile(key, state.owner + '\n', { flag: 'wx' });
    try {
      invoke(tool('initdb'), ['-D', db, '--username=preview_owner', '--pwfile=' + key, '--auth=scram-sha-256', '--encoding=UTF8', '--locale=C'],
        env, 'PostgreSQL initdb', dir);
    } finally { await rm(key); }
  }
  const stop = () => control(['-m', 'fast', 'stop'], 'PostgreSQL stop');
  control(['-l', join(dir, 'postgres.log'), '-o', '-h ' + host + ' -p ' + ports.pg, 'start'], 'PostgreSQL start');
  try {
    const schema = 'data02_' + state.id, migration = 'data02m_' + state.id, runtime = 'data02r_' + state.id;
    const sql = statement => invoke(tool('psql'), ['-X', '-v', 'ON_ERROR_STOP=1', '-d', database],
      options, 'Isolated SQL grants', dir, statement);
    if (initial) {
      invoke(tool('createdb'), [database], options, 'Create private database', dir);
      sql([
        "CREATE ROLE " + migration + " LOGIN PASSWORD '" + state.migration + "';",
        "CREATE ROLE " + runtime + " LOGIN PASSWORD '" + state.runtime + "';",
        'CREATE SCHEMA ' + schema + ' AUTHORIZATION ' + migration + ';',
        'REVOKE ALL ON SCHEMA ' + schema + ' FROM PUBLIC;',
        'GRANT USAGE ON SCHEMA ' + schema + ' TO ' + runtime + ';',
      ].join('\n'));
    }
    const connection = (role, key) => 'postgresql://' + role + ':' + key + '@' + host + ':' + ports.pg +
      '/' + database + '?schema=' + schema + '&connection_limit=3&connect_timeout=5&pool_timeout=5';
    const migrationUrl = connection(migration, state.migration);
    invoke(process.execPath, [req.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', join(backend, 'prisma/schema.prisma')],
      { ...env, DATABASE_URL: migrationUrl, DIRECT_URL: migrationUrl }, 'Private SQL migrations', dir);
    // Mirror the synthetic test fixture. Keep mutation rights away from migration tables.
    sql([
      'GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA ' + schema + ' TO ' + runtime + ';',
      'GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA ' + schema + ' TO ' + runtime + ';',
      'REVOKE INSERT,UPDATE,DELETE ON ' + schema + '.published_topic_studies FROM ' + runtime + ';',
      'REVOKE ALL ON ' + schema + '._prisma_migrations FROM ' + runtime + ';',
    ].join('\n'));
    return { stop, connection: {
      DATA_WORKSPACE_SCHEMA: schema, DATA_WORKSPACE_RUNTIME_ROLE: runtime,
      DATA_WORKSPACE_RUNTIME_URL: connection(runtime, state.runtime),
    } };
  } catch (error) { stop(); throw error; }
}

async function roleServer({ name, initial, id, password }) {
  const role = roles[name];
  const address = new URL(role.origin);
  const { NestFactory } = req('@nestjs/core');
  const { FirebaseProductModule } = req('./dist/src/auth/firebase-product/firebase-product.module.js');
  const { FirebaseAdminService } = req('./dist/src/auth/firebase/firebase-admin.service.js');
  const { productJson } = req('./dist/src/platform/product-json.js');
  const app = await NestFactory.create(FirebaseProductModule, { logger: false, bodyParser: false });
  app.use(productJson);
  app.use(req('cookie-parser')());
  app.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff'); next(); });
  app.setGlobalPrefix('api');

  const auth = app.get(FirebaseAdminService).getAuth();
  const uid = name + '-' + id;
  const marker = req('firebase-admin/firestore').getFirestore(auth.app).doc('filePreview/' + name);
  if (initial) {
    await auth.createUser({ uid, email: role.email, password, emailVerified: true });
    await marker.create({ uid });
  }
  const user = await auth.getUser(uid);
  requireState(user.email === role.email && user.emailVerified && (await marker.get()).get('uid') === uid, 'Incomplete emulator checkpoint.');
  await app.listen(role.api, host);
  const vite = await import('vite');
  const headers = {
    'Content-Security-Policy': [
      "default-src 'self'", "connect-src 'self' " + url('auth'), "img-src 'self' data: blob:", "media-src 'self' blob:",
      "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'", "object-src 'none'", "base-uri 'self'",
      "frame-ancestors 'none'", "form-action 'self'",
    ].join('; '),
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), geolocation=(), microphone=()',
  };
  const server = await vite.preview({
    root: frontend, mode: 'production', build: { outDir: join(process.cwd(), 'frontend-dist') },
    plugins: [{ name: 'file-preview-origin', enforce: 'pre', configurePreviewServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.headers.host !== address.host || (request.headers.origin && request.headers.origin !== role.origin)) {
          response.writeHead(403).end(); return;
        }
        // SSR returns documents before Vite's static asset middleware.
        for (const [key, value] of Object.entries(headers)) response.setHeader(key, value);
        next();
      });
    } }],
    preview: { host, port: Number(address.port), strictPort: true, headers },
  });
  process.once('message', async action => {
    if (action !== 'stop') process.exit(1);
    await server.close();
    await app.close();
    process.exit(0);
  });
  process.send('ready');
}

async function emulatorSettings(dir, cli, env, previous) {
  const emulators = { ui: { enabled: false }, singleProjectMode: true };
  for (const key of ['auth', 'firestore', 'hub', 'logging']) emulators[key] = { host, port: ports[key] };
  await write(join(dir, 'firebase.json'), { firestore: { rules: 'firestore.rules' }, emulators });
  await writeFile(join(dir, 'firestore.rules'), "rules_version = '2';\nservice cloud.firestore { match /databases/{db}/documents { match /{doc=**} { allow read, write: if false; } } }\n");
  const cache = join(process.env.USERPROFILE, '.cache/firebase/emulators');
  requireState(existsSync(join(cache, 'cloud-firestore-emulator-v1.22.0.jar')), 'Cache the Firestore emulator first.');
  const args = [cli, 'emulators:start', '--project', projectId, '--only', 'auth,firestore', '--config', join(dir, 'firebase.json')];
  if (previous) args.push('--import', join(previous, 'firebase'));
  return spawn(process.execPath, args, { cwd: dir, detached: true, stdio: 'ignore', windowsHide: true,
    env: { ...env, FIREBASE_EMULATORS_PATH: cache } });
}

async function emulatorReady(child) {
  requireState(running(child), 'Local Firebase emulators stopped.');
  try {
    const result = await fetch(url('hub') + '/emulators', { redirect: 'error', signal: AbortSignal.timeout(1500) });
    const hosts = await result.json();
    return ['auth', 'firestore'].every(key => hosts[key]?.port === ports[key] && hosts[key]?.host === host);
  } catch { return false; }
}

async function checkpoint(dir, id) {
  const path = join(dir, 'firebase');
  const result = await fetch(url('hub') + '/_admin/export', {
    method: 'POST', headers: { 'content-type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(60000),
    body: JSON.stringify({ path, targets: ['auth', 'firestore'] }),
  });
  requireState(result.ok, 'Firebase export failed.');
  const data = await json(join(path, 'firebase-export-metadata.json'));
  requireState(data.auth && data.firestore && validId(id), 'Incomplete Firebase export.');
}

async function run() {
  await ensureCleanConfig();
  const cli = await cachedFirebaseCli();
  const allPorts = [...Object.values(ports), ...Object.values(roles).flatMap(role => [role.api, Number(new URL(role.origin).port)])];
  for (const port of allPorts) await assertFree(port);
  const previousId = existsSync(current) ? (await json(current)).id : null;
  const previous = previousId ? await folder(previousId) : null;
  const id = freshId();
  const dir = await folder(id);
  const stopFile = join(dir, 'stop');
  requireState(!existsSync(lease), 'A preview is active or was interrupted. See FILE_PREVIEW.md.');
  await write(lease, { id, pid: process.pid });
  let databaseProcess, emulators, ready = false, stop = false;
  const services = [];
  const onSignal = () => { stop = true; };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  try {
    await mkdir(dir);
    const scratch = join(dir, 'runtime');
    await mkdir(scratch);
    const env = environment(scratch);
    const state = previous ? await json(join(previous, 'private.json')) : {
      id: freshId(), owner: secret(), runtime: secret(), migration: secret(), authRate: secret(),
      student: secret(), teacher: secret(),
    };
    requireState(validId(state.id) && ['owner', 'runtime', 'migration', 'authRate', 'student', 'teacher'].every(
      key => typeof state[key] === 'string' && /^[a-f0-9]{56}$/.test(state[key])), 'Invalid local state.');
    await write(join(dir, 'private.json'), state);
    if (previous) {
      for (const key of ['database', 'objects']) await cp(join(previous, key), join(dir, key), { recursive: true });
    } else {
      await mkdir(join(dir, 'objects'));
    }
    console.log(previous ? 'Loading the previous local checkpoint.' : 'Creating isolated local data.');
    databaseProcess = await prepareDatabase(env, dir, state, !previous);
    emulators = await emulatorSettings(scratch, cli, env, previous);
    await waitFor('Local Firebase emulators', () => emulatorReady(emulators));
    console.log('Building the local File preview.');
    build(scratch, env);
    console.log('Opening separate loopback origins.');
    const credentials = {};
    for (const [name, role] of Object.entries(roles)) {
      const child = spawn(process.execPath, [self, '--role'], {
        cwd: scratch, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        env: {
          ...env, ...frontendEnv(), ...databaseProcess.connection, NODE_ENV: 'test',
          FIREBASE_PROJECT_ID: projectId, FIREBASE_PROJECT_KIND: 'emulator', FIRESTORE_DATABASE_ID: '(default)',
          FIREBASE_AUTH_EMULATOR_HOST: host + ':' + ports.auth, FIRESTORE_EMULATOR_HOST: host + ':' + ports.firestore,
          DATA_WORKSPACE_DATABASE_MODE: 'synthetic', DATA_WORKSPACE_ENVIRONMENT_ID: 'file-preview-' + state.id,
          DATA_OVERVIEW_ENABLED: 'true', DATA_OVERVIEW_TEST_ENABLED: 'true', DATA_WORKSPACE_PROVISIONING_ENABLED: 'true',
          DATA_WORKSPACE_SETTINGS_ENABLED: 'true', DATA_CONSENT_ENABLED: 'true', DATA_CLASSROOM_ENABLED: 'true',
          DATA_PERSONAL_CURRICULUM_ENABLED: 'true', DATA_WORKSPACE_FILES_ENABLED: 'true',
          DATA_WORKSPACE_FILES_STORAGE_MODE: 'local', DATA_WORKSPACE_FILES_STORAGE_ROOT: join(dir, 'objects'),
          AUTH_PUBLIC_ORIGIN: role.origin, AUTH_RATE_LIMIT_KEY: state.authRate, AUTH_GLOBAL_LOGOUT_ENABLED: 'true',
          VITE_PREVIEW_API_TARGET: 'http://' + host + ':' + role.api,
          VISIONARY_WORKTREE_RENDERER: join(scratch, 'server/entry-server.cjs'),
        },
      });
      services.push(child);
      let started = false;
      child.once('message', message => { started = message === 'ready'; });
      child.send({ name, initial: !previous, id: state.id, password: state[name] });
      await waitFor(name + ' startup', () => {
        requireState(running(child), name + ' local API or frontend exited early.');
        return started;
      });
      credentials[name] = { origin: role.origin, email: role.email, password: state[name] };
    }
    await write(signIn, credentials);
    ready = true;
    for (const [name, role] of Object.entries(roles)) console.log(name + ' ' + role.origin + '/login');
    console.log('Synthetic sign-in details are in ' + signIn);
    console.log('Preview ready. Use the stop command before closing this process.');
    while (!stop && !existsSync(stopFile)) {
      requireState(running(emulators) && services.every(running), 'A local preview process exited unexpectedly.');
      await delay(400);
    }
  } finally {
    let saved = false;
    try {
      await rm(signIn, { force: true });
      for (const child of services) if (child.connected) child.send('stop');
      await waitFor('API shutdown', () => services.every(child => !running(child)), 15000);
      if (ready && services.every(child => child.exitCode === 0) && await emulatorReady(emulators)) {
        await checkpoint(dir, id);
        saved = true;
      }
    } finally {
      for (const child of [...services, emulators]) {
        if (running(child)) spawnSync(join(tools, 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'],
          { windowsHide: true, stdio: 'ignore' });
      }
      databaseProcess?.stop();
      if (saved) {
        const pending = join(dir, 'ready.json');
        await write(pending, { id });
        await rename(pending, current);
        console.log('Saved a matching local database, emulator and File checkpoint.');
      }
      await rm(lease);
      if (saved && previous) await rm(await folder(previousId), { recursive: true, force: true });
      if (!ready) await rm(await folder(id), { recursive: true, force: true });
    }
    requireState(!ready || saved, 'Could not checkpoint. The last successful checkpoint remains unchanged.');
  }
}

async function main() {
  requireState(process.platform === 'win32', 'This preview runner requires Windows.');
  if (process.argv[2] === '--role' && process.send) {
    process.once('message', options => roleServer(options).catch(() => process.exit(1)));
    return;
  }
  const command = process.argv[2];
  requireState(['start', 'stop', 'status'].includes(command) && (process.argv.length === 3 ||
    (process.argv.length === 4 && process.argv[3] === '--verification')), 'Use start, status or stop with optional --verification.');
  privateDirectory();
  if (command === 'start') return run();
  if (!existsSync(lease)) {
    console.log(existsSync(current) ? 'Stopped with a local checkpoint.' : 'No active preview.');
    return;
  }
  const { id } = await json(lease);
  const dir = await folder(id);
  if (command === 'status') {
    console.log(existsSync(signIn) ? 'Preview sign-in is available in ' + signIn : 'Preview starting or stopping.');
    return;
  }
  await writeFile(join(dir, 'stop'), '');
  await waitFor('Preview shutdown', () => !existsSync(lease), 300000);
  requireState(existsSync(current) && (await json(current)).id === id, 'Stopped without a new checkpoint.');
  console.log('Stopped and saved the local File preview.');
}

main().catch(error => {
  console.error(error.code ? 'Local preview error ' + error.code + '.' : error.message);
  process.exitCode = 1;
});

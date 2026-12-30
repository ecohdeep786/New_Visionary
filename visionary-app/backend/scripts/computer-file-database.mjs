// Windows development only. Keep both server credentials outside Vite's project tree.
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync, readFileSync, mkdirSync, writeFileSync, unlinkSync, lstatSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const product = fileURLToPath(new URL('../../', import.meta.url));
const data = resolve(process.env.LOCALAPPDATA || '.', 'Visionary', 'FileDevelopment');
const cluster = join(data, 'postgres');
const storageRoot = join(data, 'objects');
const init = join(data, 'admin.json');
const runtime = join(data, 'runtime.json');
const pg = resolve(process.env.ProgramFiles || 'C:/Program Files', 'PostgreSQL', '16', 'bin');
const database = 'visionary_data_test_file_local';
const port = '55479';
const host = '127.0.0.1';

function checkLocal() {
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA || process.env.NODE_ENV === 'production'
    || process.env.K_SERVICE || process.env.CLOUD_RUN_JOB || process.env.CI) throw Error('Only available on a Windows development computer.');
  if (existsSync(data) && (lstatSync(data).isSymbolicLink() || realpathSync(data).toLowerCase() !== data.toLowerCase())) throw Error('Expected a private local storage directory.');
}

function run(program, args, extra = {}, accepted = [0]) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG/i.test(key)));
  const result = spawnSync(join(pg, program + '.exe'), args, {
    windowsHide: true, stdio: 'ignore', timeout: 60000, encoding: 'utf8', env: { ...env, ...extra },
  });
  if (result.error || !accepted.includes(result.status)) throw Error(program + ' failed for local File storage. Check PostgreSQL 16 and the private server log.');
  return result.status;
}

function checkCluster(path) {
  if (realpathSync(path).toLowerCase() !== resolve(path).toLowerCase() ||
      readFileSync(join(path, 'PG_VERSION'), 'utf8').trim() !== '16') throw Error('Unrecognized development database.');
}

// A read, retry, or reconnect must never provision or start a service.
export function requireRunningDatabase(path, probe = run) {
  checkCluster(path);
  if (probe('pg_ctl', ['-D', path, 'status'], {}, [0, 3]) !== 0) throw Error('File database is not running.');
  const info = readFileSync(join(path, 'postmaster.pid'), 'utf8').split(/\r?\n/);
  if (info[3] !== port || info[5] !== host || resolve(info[1]).toLowerCase() !== path.toLowerCase()) throw Error('Unexpected local server identity.');
}

function startForSetup() {
  checkCluster(cluster);
  if (run('pg_ctl', ['-D', cluster, 'status'], {}, [0, 3]) === 3)
    run('pg_ctl', ['-D', cluster, '-l', join(data, 'postgres.log'), '-w', 'start']);
  requireRunningDatabase(cluster);
}

function privateWrite(filename, value) {
  writeFileSync(filename, JSON.stringify(value), { flag: 'wx', mode: 0o600 });
}

export function prepareDatabase() {
  checkLocal();
  if (existsSync(init)) { startForSetup(); return; }
  if (existsSync(cluster) || existsSync(runtime) || existsSync(storageRoot)) throw Error('Existing File storage found. Refusing to replace it.');
  mkdirSync(data, { recursive: true, mode: 0o700 });
  const password = randomBytes(32).toString('hex');
  const username = 'visionary_file_setup';
  const pw = join(data, '.setup-' + randomBytes(8).toString('hex'));
  writeFileSync(pw, password + '\n', { flag: 'wx', mode: 0o600 });
  try {
    run('initdb', ['-D', cluster, '-U', username, '--auth=scram-sha-256', '--pwfile=' + pw, '--no-locale', '--encoding=UTF8']);
  } finally { unlinkSync(pw); }
  writeFileSync(join(cluster, 'postgresql.auto.conf'),
    "listen_addresses = '127.0.0.1'\nport = 55479\nlog_statement = 'none'\nlog_min_error_statement = 'panic'\nlog_parameter_max_length_on_error = 0\n", { flag: 'a' });
  privateWrite(init, { databaseUrl: 'postgresql://' + username + ':' + password + '@' + host + ':' + port + '/' + database });
  startForSetup();
  run('createdb', ['-U', username, '-p', port, '-h', host, '--no-password', database], { PGPASSWORD: password });
}

export async function configureFiles(frontend) {
  checkLocal();
  if (existsSync(runtime)) throw Error('A configured installation already exists. Existing files were left unchanged.');
  const frontendRoot = realpathSync(frontend);
  if (!existsSync(join(frontendRoot, 'scripts', 'worktree-dev.mjs'))) throw Error('Select the local product frontend directory.');
  prepareDatabase();
  const { initializeLocalFiles } = await import('./local-files.mjs');
  const { databaseUrl } = await initializeLocalFiles({ ...JSON.parse(readFileSync(init, 'utf8')), storageRoot });
  const url = new URL(databaseUrl);
  if (url.hostname !== host || url.port !== port || url.pathname !== '/' + database || !url.password || url.username === 'visionary_file_setup') {
    throw Error('Expected a limited local runtime role.');
  }
  privateWrite(runtime, { version: 1, frontendRoot, product: realpathSync(product), databaseUrl });
  privateWrite(join(frontendRoot, '.visionary-file-computer.local'), { storage: 'computer' });
}

let runtimeModule;
async function loadFileRuntime() {
  const { requireBackend } = await import('./local-files.database.mjs');
  const entry = new URL('./local-files.mjs', import.meta.url);
  const build = new URL(import.meta.url).searchParams.get('build');
  if (build) {
    // The two Vite sites share this module for the lifetime of a build.
    // Refresh only our own compiled File modules, never the Nest or Prisma runtimes.
    const root = join(product, 'backend', 'upstream', 'backend', 'dist', 'src');
    for (const path of Object.keys(requireBackend.cache)) {
      if (['workspace-files', 'workspace-apps'].some(folder => path.startsWith(join(root, folder) + sep))) delete requireBackend.cache[path];
    }
    entry.searchParams.set('build', build);
  }
  return import(entry.href);
}

const appsMarker = join(data, 'workspace-apps.json');

function binding(frontend) {
  checkLocal();
  const config = JSON.parse(readFileSync(runtime, 'utf8'));
  if (config.version !== 1 || config.frontendRoot !== realpathSync(frontend) || config.product !== realpathSync(product)) throw Error('The configured product path changed.');
  const url = new URL(config.databaseUrl);
  if (url.protocol !== 'postgresql:' || url.hostname !== host || url.port !== port || url.pathname !== '/' + database
    || !/^filedev_[0-9a-f]{32}$/.test(url.searchParams.get('schema'))) throw Error('Unexpected database.');
  requireRunningDatabase(cluster);
  return { config, schema: url.searchParams.get('schema') };
}

function checkMarker(schema) {
  const marker = JSON.parse(readFileSync(appsMarker, 'utf8'));
  if (marker.schema !== schema || marker.version !== 106) throw Error('Workspace upgrade required.');
}

async function configureWorkspace(frontend) {
  const { config, schema } = binding(frontend);
  const { databaseUrl: adminUrl } = JSON.parse(readFileSync(init, 'utf8'));
  const admin = new URL(adminUrl);
  if (admin.protocol !== 'postgresql:' || admin.hostname !== host || admin.port !== port || admin.pathname !== '/' + database
    || admin.username !== 'visionary_file_setup' || admin.search || admin.hash || !admin.password) throw Error('Unexpected setup account.');
  const { connectLocalFiles } = await import('./local-files.database.mjs');
  const checked = await connectLocalFiles({ databaseUrl: config.databaseUrl, storageRoot });
  await checked.client.$disconnect();
  const { upgradeWorkspace } = await import('./computer-workspace-upgrade.mjs');
  if (existsSync(appsMarker)) checkMarker(schema);
  else {
    const backup = join(data, 'before-apps-' + randomBytes(10).toString('hex') + '.dump');
    run('pg_dump', ['-U', admin.username, '-p', port, '-h', host, '--no-password', '--format=custom', '--file', backup, database],
      { PGPASSWORD: admin.password });
    run('pg_restore', ['--list', backup]);
  }
  const result = await upgradeWorkspace({ adminUrl, databaseUrl: config.databaseUrl, storageRoot });
  if (result.version !== 106) throw Error('Unexpected workspace schema version.');
  if (!existsSync(appsMarker)) privateWrite(appsMarker, { schema, version: result.version });
}

// This named entry point distinguishes a reviewed adapter from older builds
// which implicitly start PostgreSQL from openComputerFiles.
export async function openExistingComputerFiles(frontend, { workspaceApps = false } = {}) {
  const { config, schema } = binding(frontend);
  if (workspaceApps) checkMarker(schema);
  runtimeModule ??= loadFileRuntime().catch(error => { runtimeModule = undefined; throw error; });
  const { createLocalFiles } = await runtimeModule;
  return createLocalFiles({ databaseUrl: config.databaseUrl, storageRoot, workspaceApps });
}

export { openExistingComputerFiles as openComputerFiles };

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === 'prepare') prepareDatabase();
    else if (process.argv[2] === 'configure' && process.argv[3]) await configureFiles(process.argv[3]);
    else if (process.argv[2] === 'workspace' && process.argv[3]) await configureWorkspace(process.argv[3]);
    else throw Error('Pass prepare, configure or workspace with the frontend directory.');
    console.log('Visionary File development storage is ready on loopback.');
  } catch (error) {
    // Database clients may put the connection string in their error messages.
    console.error('Development storage setup did not complete. Check local prerequisites.', error.code || error.name);
    process.exitCode = 1;
  }
}

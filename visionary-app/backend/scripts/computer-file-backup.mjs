// Deliberately separate from the HTTP adapters. No listeners, schedules, remote
// destinations or in-place restore. The Windows command reads the pinned local
// installation only. The exported capture helper accepts disposable fixtures.
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, readFile, readdir, realpath, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';

const product = fileURLToPath(new URL('../../', import.meta.url));
const marker = '.visionary-file-instance';
const nameFormat = /^snapshot-[a-f0-9]{32}$/;
const digestFormat = /^[a-f0-9]{64}$/;
const schemaFormat = /^filedev_[a-f0-9]{32}$/;
const objectFormat = /^objects\/([a-f0-9]{2})\/\1[a-f0-9]{62}$/;
const partFormat = /^uploads\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.part$/;
const privateWrite = { flag: 'wx', mode: 0o600 };
const invalid = () => { throw Error('Snapshot integrity check failed.'); };

function developmentOnly() {
  if (process.env.K_SERVICE || process.env.CLOUD_RUN_JOB || process.env.CI ||
    ![undefined, 'test', 'development'].includes(process.env.NODE_ENV)) throw Error('Local development only.');
}

async function directory(path, create = false) {
  if (!isAbsolute(path) || path.startsWith('\\\\') || path.startsWith('//')) invalid();
  if (create) {
    try { await mkdir(path, { mode: 0o700 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  if (!(await lstat(path)).isDirectory() || relative(await realpath(path), path)) invalid();
  return path;
}

async function regularFile(path) {
  const stat = await lstat(path, { bigint: true });
  if (!stat.isFile() || stat.nlink !== 1n || relative(await realpath(path), path)) invalid();
  return stat;
}

async function checksum(path) {
  const digest = createHash('sha256');
  for await (const bytes of createReadStream(path)) digest.update(bytes);
  return digest.digest('hex');
}

// Never follow links or accept arbitrary paths from the source or manifest.
async function inventory(root, archive = false) {
  const files = new Map();
  async function scan(prefix) {
    const folder = await directory(join(root, prefix));
    for (const leaf of (await readdir(folder)).sort()) {
      const name = prefix + leaf;
      if (/^(uploads|objects(?:\/[a-f0-9]{2})?)$/.test(name)) {
        await scan(name + '/');
        continue;
      }
      if (name !== marker && !objectFormat.test(name) && !partFormat.test(name) &&
          !(archive && ['files.dump', 'manifest.json'].includes(name))) invalid();
      const file = await regularFile(join(root, name));
      files.set(name, {
        size: Number(file.size), stamp: [file.dev, file.ino, file.mtimeNs, file.ctimeNs].join('-'),
      });
    }
  }
  await scan('');
  return files;
}

async function checkRecords(tx, files) {
  const instances = await tx.$queryRaw`SELECT proof FROM local_file_instance`;
  if (instances.length !== 1 || !digestFormat.test(instances[0].proof)) invalid();
  const manifest = new Map([[marker, { size: 64, sha256: instances[0].proof }]]);
  const [bad] = await tx.$queryRaw`
    SELECT 1 FROM workspace_items i LEFT JOIN workspace_item_revisions r
      ON r.item_id = i.id AND r.revision = i.current_revision
    WHERE i.kind = 'file' AND (r.id IS NULL OR r.kind <> 'file' OR
      (r.storage_key, r.digest, r.size_bytes) IS DISTINCT FROM (i.storage_key, i.digest, i.size_bytes)) LIMIT 1`;
  if (bad) invalid();
  const objects = await tx.$queryRaw`
    SELECT DISTINCT storage_key, digest, size_bytes FROM workspace_item_revisions
    WHERE kind = 'file' OR storage_key IS NOT NULL`;
  for (const { storage_key: key, digest, size_bytes: size } of objects) {
    const name = 'objects/' + key;
    if (!objectFormat.test(name) || key.slice(3) !== digest || size < 1 || manifest.has(name)) invalid();
    manifest.set(name, { size, sha256: digest });
  }
  const uploads = await tx.$queryRaw`
    SELECT id, bytes_received, declared_size, expected_digest FROM workspace_file_uploads
    WHERE state = 'uploading' AND bytes_received > 0`;
  for (const row of uploads) {
    const name = 'uploads/' + row.id + '.part';
    const size = files.get(name)?.size;
    // Keep an unacknowledged tail. The service truncates it on the next
    // successful append using the committed offset in this database snapshot.
    if (!size || size < row.bytes_received || size > row.declared_size || !digestFormat.test(row.expected_digest)) invalid();
    manifest.set(name, { size, sha256: row.bytes_received === row.declared_size ? row.expected_digest : null });
  }
  if (manifest.size !== files.size) invalid();
  for (const [name, value] of manifest) if (files.get(name)?.size !== value.size) invalid();
  return manifest;
}

async function checkArchive(root, digest) {
  const files = await inventory(root, true);
  const raw = await readFile(join(root, 'manifest.json'));
  if (!digestFormat.test(digest) || createHash('sha256').update(raw).digest('hex') !== digest) invalid();
  const manifest = JSON.parse(raw.toString('utf8'));
  if (manifest.version !== 1 || !schemaFormat.test(manifest.schema) || !Array.isArray(manifest.files) ||
      files.get(marker)?.size !== 64 || !files.has('files.dump') || !files.delete('manifest.json')) invalid();
  if (!digestFormat.test(await readFile(join(root, marker), 'utf8'))) invalid();
  for (const { name, size, sha256 } of manifest.files) {
    if (!files.has(name) || !Number.isSafeInteger(size) || size < 1 || files.get(name).size !== size ||
        !digestFormat.test(sha256) || await checksum(join(root, name)) !== sha256) invalid();
    files.delete(name);
  }
  if (files.size) invalid();
  return manifest;
}

export async function verifyFileSnapshot(path, digest) {
  developmentOnly();
  try {
    // Only capture may inspect its own unpublished staging folder.
    if (/^pending-/i.test(basename(resolve(path)))) invalid();
    return await checkArchive(path, digest);
  }
  catch { throw Error('Snapshot verification failed.'); }
}

function dumpDatabase(admin, schema, snapshot, output, bin) {
  function run(tool, args) {
    const command = bin ? join(bin, tool + '.exe') : tool;
    const result = spawnSync(command, args, {
      stdio: 'ignore', windowsHide: true, timeout: 90000,
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP,
        PGPASSWORD: decodeURIComponent(admin.password), PGCONNECT_TIMEOUT: '5' },
    });
    if (result.status !== 0) invalid();
  }
  run('pg_dump', ['--no-password', '-h', '127.0.0.1', '-p', admin.port, '-U', admin.username,
    '--format=custom', '--strict-names', '--schema', schema, '--snapshot', snapshot, '--lock-wait-timeout=5s',
    '--file', output, admin.pathname.slice(1)]);
  run('pg_restore', ['--list', output]);
}

async function requireQuiet(tx) {
  await tx.$executeRawUnsafe('SELECT pg_stat_clear_snapshot()');
  const [other] = await tx.$queryRaw`
    SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()
      AND backend_type = 'client backend' LIMIT 1`;
  if (other) throw Error('Stop local writers first.');
}

async function capture({ adminUrl, databaseUrl, storageRoot }, bin, copying = undefined) {
  developmentOnly();
  let admin, stage = 'checking the installation';
  try {
    // Verification must remain usable when the compiled backend is unavailable.
    const { connectLocalFiles, requireBackend } = await import('./local-files.database.mjs');
    const { PrismaClient } = requireBackend('@prisma/client');
    const { assertSyntheticUrl } = requireBackend('./dist/src/data/migration-identities.js');
    const source = assertSyntheticUrl(adminUrl), runtime = assertSyntheticUrl(databaseUrl);
    const schema = runtime.searchParams.get('schema');
    if (source.hostname !== '127.0.0.1' || !source.port || source.username !== 'visionary_file_setup' ||
        !source.password || source.search || source.hash || runtime.host !== source.host ||
        runtime.pathname !== source.pathname || !schemaFormat.test(schema) ||
        (bin ? source.port !== '55479' || source.pathname !== '/visionary_data_test_file_local'
          : source.port === '55479' || !/^\/visionary_data_test_file_local_[a-f0-9]{8}$/.test(source.pathname))) invalid();
    await directory(storageRoot);
    await regularFile(join(storageRoot, marker));
    const installation = await connectLocalFiles({ databaseUrl, storageRoot });
    await installation.client.$disconnect();
    const backups = await directory(join(dirname(storageRoot), 'snapshots'), true);
    const name = 'snapshot-' + randomBytes(16).toString('hex');
    const pending = join(backups, 'pending-' + name);
    await mkdir(pending, { mode: 0o700 });
    const staging = await directory(pending);
    const url = new URL(source);
    url.searchParams.set('schema', schema);
    url.searchParams.set('connection_limit', '1');
    url.searchParams.set('connect_timeout', '5');
    admin = new PrismaClient({ datasources: { db: { url: String(url) } } });
    const digest = await admin.$transaction(async tx => {
      stage = 'checking for open sessions or concurrent writes';
      await requireQuiet(tx);
      const [target] = await tx.$queryRaw`
        SELECT pg_get_userbyid(nspowner) AS owner, current_setting('server_version_num')::int AS version
        FROM pg_namespace WHERE nspname = current_schema() AND current_user = 'visionary_file_setup'`;
      if (target?.owner !== schema + '_migration' || target.version < 160000 || target.version >= 170000) invalid();
      // Lock the entire private schema against changes. Reading clients and
      // pg_dump can still acquire ACCESS SHARE. Never wait behind a writer.
      const [tables] = await tx.$queryRaw`
        SELECT string_agg(format('%I.%I', schemaname, tablename), ', ' ORDER BY tablename) AS names
        FROM pg_tables WHERE schemaname = current_schema()`;
      if (!tables?.names) invalid();
      await tx.$executeRawUnsafe('LOCK TABLE ' + tables.names + ' IN SHARE MODE NOWAIT');
      const [view] = await tx.$queryRaw`SELECT pg_export_snapshot() AS snapshot`;
      stage = 'matching the database and storage';
      const before = await inventory(storageRoot);
      const records = await checkRecords(tx, before);
      // Incomplete uploads have no server digest for the committed prefix.
      // Pin their bytes before dumping and compare again during verification.
      for (const [key, record] of records) {
        if (record.sha256 === null) record.sha256 = await checksum(join(storageRoot, key));
      }
      stage = 'creating the database archive';
      const dump = join(staging, 'files.dump');
      dumpDatabase(source, schema, view.snapshot, dump, bin);
      const files = [{ name: 'files.dump', size: Number((await regularFile(dump)).size), sha256: await checksum(dump) }];
      stage = 'copying and checking storage';
      if (copying) await copying();
      for (const [key, { size, sha256 }] of records) {
        const from = join(storageRoot, key), to = join(staging, key);
        await regularFile(from);
        if (await checksum(from) !== sha256) invalid();
        await mkdir(dirname(to), { recursive: true, mode: 0o700 });
        await pipeline(createReadStream(from), createWriteStream(to, { flags: 'wx', mode: 0o600 }));
        files.push({ name: key, size, sha256 });
      }
      stage = 'verifying the matched snapshot';
      const manifest = join(staging, 'manifest.json');
      await writeFile(manifest, JSON.stringify({ version: 1, schema, createdAt: new Date().toISOString(), files }), privateWrite);
      const digest = await checksum(manifest);
      await checkArchive(staging, digest);
      if (JSON.stringify([...before]) !== JSON.stringify([...await inventory(storageRoot)])) invalid();
      await requireQuiet(tx);
      return digest;
    }, { timeout: 300000, isolationLevel: 'RepeatableRead' });
    stage = 'publishing the verified snapshot';
    const final = join(backups, name);
    if (dirname(staging) !== backups || dirname(final) !== backups || !nameFormat.test(name)) invalid();
    await directory(staging);
    await rename(staging, final);
    return { name, path: final, digest };
  } catch {
    // Never echo database diagnostics, credentials, private paths or item IDs.
    throw Error('Local snapshot failed while ' + stage + '.');
  } finally { await admin?.$disconnect(); }
}

export const captureTestSnapshot = (config, onCopying) => capture(config, null, onCopying);

async function main(args) {
  developmentOnly();
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) invalid();
  const data = await directory(resolve(process.env.LOCALAPPDATA, 'Visionary', 'FileDevelopment'));
  if (args.length === 3 && args[0] === 'verify' && nameFormat.test(args[1])) {
    await verifyFileSnapshot(join(data, 'snapshots', args[1]), args[2]);
    console.log('Verified every snapshot file.');
    return;
  }
  if (args.length !== 2 || args[0] !== 'capture' || args[1] !== '--writers-stopped') {
    throw Error('Use capture --writers-stopped or verify with a snapshot name and digest.');
  }
  const config = async name => {
    const path = join(data, name);
    await regularFile(path);
    return JSON.parse(await readFile(path, 'utf8'));
  };
  const cluster = await directory(join(data, 'postgres'));
  const pid = (await readFile(join(cluster, 'postmaster.pid'), 'utf8')).split(/\r?\n/);
  if (relative(cluster, resolve(pid[1])) || pid[3] !== '55479' || pid[5] !== '127.0.0.1') invalid();
  const runtime = await config('runtime.json');
  if (runtime.version !== 1 || runtime.product !== await realpath(product)) invalid();
  const bin = await directory(resolve(process.env.ProgramFiles || 'C:/Program Files', 'PostgreSQL', '16', 'bin'));
  const result = await capture({ adminUrl: (await config('admin.json')).databaseUrl,
    databaseUrl: runtime.databaseUrl, storageRoot: join(data, 'objects') }, bin);
  console.log(result.name, result.digest);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message?.startsWith('Local snapshot failed while ') ? error.message : 'Local snapshot command failed.');
    process.exitCode = 1;
  });
}

import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, realpath, readdir, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const backend = fileURLToPath(new URL('../upstream/backend/', import.meta.url));
export const requireBackend = createRequire(join(backend, 'package.json'));
const { PrismaClient } = requireBackend('@prisma/client');
const { assertSyntheticUrl, quoteIdentifier } = requireBackend('./dist/src/data/migration-identities.js');
const { assertWorkspaceRuntimeIdentity } = requireBackend('./dist/src/workspaces/workspace-runtime-identity.js');
const { PostgresMigrationStore } = requireBackend('./dist/src/data/migration-store.js');
const { canonicalMigrations } = requireBackend('./dist/src/data/migration-registry.js');
const { MigrationRunner } = requireBackend('./dist/src/data/migration-runner.js');

// The Computer File marker and grants cover the workspace schema through form-depth.
// Hosted classroom and career changes must not extend the private installation.
export function localFileMigrations() {
  const migrations = canonicalMigrations(backend).filter(row => row.version <= 106);
  if (migrations.filter(row => row.version > 102).map(row => row.version).join(',') !== '103,104,105,106') {
    throw Error('Unexpected Computer File migration plan.');
  }
  return migrations;
}

const markerFile = '.visionary-file-instance';
const hash = value => createHash('sha256').update(value).digest('hex');
const privateName = /^filedev_[a-f0-9]{32}$/;
const dbName = /^\/visionary_data_test_file_local(?:_[a-f0-9]{8})?$/;
const prisma = url => new PrismaClient({ datasources: { db: { url: String(url) } } });

function target(raw, setup = false) {
  if (!['development', 'test', undefined].includes(process.env.NODE_ENV)) throw Error('Local File requires development mode.');
  let url;
  try { url = assertSyntheticUrl(raw); }
  catch { throw Error('Expected a dedicated local File database.'); }
  if (!dbName.test(url.pathname) || url.hostname !== '127.0.0.1' || !url.port || !url.username || !url.password ||
    url.hash || (setup && url.search)) throw Error('Expected a dedicated local File database.');
  if (!setup) {
    const schema = url.searchParams.get('schema');
    if (!privateName.test(schema) || url.username !== schema + '_runtime') throw Error('Expected a local File runtime role.');
  }
  url.searchParams.set('connection_limit', '3');
  url.searchParams.set('pool_timeout', '5');
  url.searchParams.set('connect_timeout', '5');
  return url;
}

async function privateRoot(path, setup = false) {
  if (typeof path !== 'string' || !isAbsolute(path) || resolve(path) === parse(path).root ||
    path.startsWith('\\\\') || path.startsWith('//')) throw Error('Choose a private local directory.');
  const root = resolve(path);
  const repository = resolve(backend, '../../../..');
  const distance = relative(repository, root);
  if (!distance || (!distance.startsWith('..' + sep) && !isAbsolute(distance))) throw Error('Keep File storage outside the repository.');
  if (setup) await mkdir(root, { recursive: true, mode: 0o700 });
  const canonical = await realpath(root);
  if (relative(canonical, root) || !(await stat(root)).isDirectory() || (setup && (await readdir(root)).length)) {
    throw Error('Expected a dedicated private directory without links. Setup requires an empty directory.');
  }
  return root;
}

function credential(base, role, password, schema) {
  const url = new URL(base);
  url.username = role;
  url.password = password;
  url.searchParams.set('schema', schema);
  return String(url);
}

// Only File relations are writable. There is no runtime DDL or access to
// migration receipts. FOR UPDATE and FOR SHARE require a column UPDATE grant.
async function localTables(db, role, proof) {
  const user = quoteIdentifier(role);
  await db.$executeRawUnsafe(`CREATE TABLE local_file_instance (proof TEXT PRIMARY KEY)`);
  await db.$executeRaw`INSERT INTO local_file_instance(proof) VALUES (${proof})`;
  await db.$executeRawUnsafe(`CREATE TABLE local_file_accounts (
    uid TEXT PRIMARY KEY REFERENCES persons(uid),
    workspace_id TEXT UNIQUE NOT NULL REFERENCES workspaces(id),
    email TEXT, adult BOOLEAN NOT NULL, checked_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
  )`);
  await db.$executeRawUnsafe('CREATE INDEX local_file_email ON local_file_accounts(email) WHERE email IS NOT NULL');
  await db.$executeRawUnsafe(`GRANT SELECT ON local_file_instance, deletion_tombstones, admission_assurances,
    classrooms, classroom_enrollments, assignments, assignment_versions, workspace_native_documents, workspace_tasks,
    workspace_form_responses, workspace_calendar_events, workspace_event_attendees, workspace_meetings,
    workspace_meeting_participants, workspace_meeting_messages, workspace_conversations, workspace_conversation_members,
    workspace_messages TO ${user}`);
  await db.$executeRawUnsafe(`GRANT SELECT, INSERT, UPDATE ("updatedAt") ON persons, workspaces TO ${user}`);
  await db.$executeRawUnsafe(`GRANT SELECT, UPDATE (id) ON workspace_memberships TO ${user}`);
  await db.$executeRawUnsafe(`GRANT SELECT, INSERT, UPDATE (email, adult, checked_at) ON local_file_accounts TO ${user}`);
  await db.$executeRawUnsafe(`GRANT SELECT, INSERT ON command_results TO ${user}`);
  await db.$executeRawUnsafe(`GRANT SELECT, INSERT, UPDATE, DELETE ON workspace_items, workspace_item_revisions,
    workspace_item_stars, workspace_item_shares, workspace_item_links, workspace_resource_comments, workspace_file_uploads,
    workspace_file_search, workspace_file_requests, workspace_file_opens, workspace_file_cleanup, workspace_file_dismissals TO ${user}`);

  // No classroom relationships are imported. Both sides must be locally
  // verified adults, including on previously redeemed links and inherited
  // folder permissions. A loss of verified status suspends, never deletes.
  const sender = 'EXISTS (SELECT 1 FROM local_file_accounts a WHERE a.uid = created_by AND a.adult AND a.email IS NOT NULL)';
  const receiver = 'EXISTS (SELECT 1 FROM local_file_accounts a WHERE a.uid = recipient_uid AND a.adult AND a.email = lower(recipient_email))';
  for (const [name, check] of [
    ['workspace_item_links', sender],
    ['workspace_item_shares', sender + ' AND ' + receiver],
    ['workspace_file_requests', receiver],
  ]) {
    await db.$executeRawUnsafe(`ALTER TABLE ${name} ENABLE ROW LEVEL SECURITY`);
    await db.$executeRawUnsafe(`CREATE POLICY local_file_adults ON ${name} TO ${user} USING (${check}) WITH CHECK (${check})`);
  }
}

/** One-time provisioning. No listener, configuration file or service process
 * is started. Caller keeps only the generated runtime URL outside the project.
 */
export async function initializeLocalFiles({ databaseUrl, storageRoot }) {
  const base = target(databaseUrl, true);
  const root = await privateRoot(storageRoot, true);
  const schema = 'filedev_' + randomBytes(16).toString('hex');
  const migrationRole = schema + '_migration', runtimeRole = schema + '_runtime';
  const migrationSecret = randomBytes(32).toString('hex'), runtimeSecret = randomBytes(32).toString('hex');
  const marker = randomBytes(32).toString('hex');
  const migrationUrl = credential(base, migrationRole, migrationSecret, schema);
  const runtimeUrl = credential(base, runtimeRole, runtimeSecret, schema);
  const admin = prisma(base);
  let store;
  let stage = 'database admission';
  try {
    await admin.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1859374924)`;
      const [database] = await tx.$queryRaw`
        SELECT current_database() AS name,
          EXISTS (SELECT 1 FROM pg_namespace WHERE nspname NOT LIKE 'pg_%' AND nspname NOT IN ('public','information_schema'))
          OR EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace) AS occupied`;
      if (database.name !== base.pathname.slice(1) || database.occupied) throw Error();
      stage = 'private roles and schema';
      // Only locally generated lowercase hex and fixed role names enter DDL.
      for (const [role, password] of [[migrationRole, migrationSecret], [runtimeRole, runtimeSecret]]) {
        await tx.$executeRawUnsafe(`CREATE ROLE ${quoteIdentifier(role)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '${password}'`);
      }
      const namespace = quoteIdentifier(schema);
      await tx.$executeRawUnsafe(`CREATE SCHEMA ${namespace} AUTHORIZATION ${quoteIdentifier(migrationRole)}`);
      await tx.$executeRawUnsafe(`REVOKE ALL ON SCHEMA ${namespace} FROM PUBLIC`);
      await tx.$executeRawUnsafe(`GRANT USAGE ON SCHEMA ${namespace} TO ${quoteIdentifier(runtimeRole)}`);
    });
    stage = 'canonical migrations';
    store = new PostgresMigrationStore({ migrationUrl, runtimeUrl, migrationRole, runtimeRole, schema });
    // Keep the registry's dependency and drift checks for every batch while
    // staying inside the standard transaction budget on busy developer PCs.
    const migrations = localFileMigrations();
    for (let index = 0; index < migrations.length; index += 25) {
      await new MigrationRunner(store, migrations.slice(0, index + 25)).applyAll();
    }
    stage = 'local permissions';
    await store.migration.$transaction(tx => localTables(tx, runtimeRole, hash(marker)), { timeout: 15000 });
    await admin.$executeRawUnsafe(`ALTER ROLE ${quoteIdentifier(migrationRole)} NOLOGIN`);
    stage = 'private storage binding';
    await writeFile(join(root, markerFile), marker, { flag: 'wx', mode: 0o600 });
    return { databaseUrl: runtimeUrl };
  } catch {
    // Prisma errors may include the source connection. Never echo credentials.
    throw Error('Local File setup failed during ' + stage + '. Check the dedicated database and protected storage directory.');
  } finally {
    await Promise.all([admin.$disconnect(), store?.close()]);
  }
}

export async function connectLocalFiles({ databaseUrl, storageRoot }) {
  const url = target(databaseUrl);
  const root = await privateRoot(storageRoot);
  const client = prisma(url);
  const identity = { role: url.username, schema: url.searchParams.get('schema'), database: url.pathname.slice(1) };
  try {
    const marker = await readFile(join(root, markerFile), 'utf8');
    if (!/^[a-f0-9]{64}$/.test(marker)) throw Error();
    await client.$transaction(async tx => {
      await assertWorkspaceRuntimeIdentity(tx, identity);
      const [instance] = await tx.$queryRaw`SELECT proof FROM local_file_instance`;
      if (instance?.proof !== hash(marker)) throw Error();
      const [policies] = await tx.$queryRaw`
        SELECT count(*)::int AS count FROM pg_policies WHERE schemaname = current_schema()
          AND policyname = 'local_file_adults' AND row_security_active((schemaname || '.' || tablename)::regclass)`;
      if (policies.count !== 3) throw Error();
    });
    return { root, client, identity };
  } catch {
    await client.$disconnect();
    throw Error('Local File identity, storage binding or grants are missing.');
  }
}

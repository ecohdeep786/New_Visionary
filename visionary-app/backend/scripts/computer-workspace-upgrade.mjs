// Add the workspace applications to a private, already initialized Computer File
// installation. The runtime never receives setup credentials, DDL, or ledger access.
import { backend, connectLocalFiles, requireBackend } from './local-files.database.mjs';

const { PrismaClient } = requireBackend('@prisma/client');
const { assertSyntheticUrl, quoteIdentifier } = requireBackend('./dist/src/data/migration-identities.js');
const { PostgresMigrationStore } = requireBackend('./dist/src/data/migration-store.js');
const { MigrationRunner } = requireBackend('./dist/src/data/migration-runner.js');
const { canonicalMigrations } = requireBackend('./dist/src/data/migration-registry.js');

const grants = [
  ['SELECT, INSERT, UPDATE, DELETE', [
    'workspace_native_documents', 'workspace_tasks', 'workspace_calendar_events', 'workspace_event_attendees',
    'workspace_form_responses', 'workspace_meeting_participants', 'workspace_meetings',
  ]],
  ['SELECT, INSERT, UPDATE', ['workspace_conversation_members', 'workspace_conversations', 'workspace_messages']],
  ['SELECT, INSERT', ['workspace_meeting_messages', 'workspace_message_attachments', 'workspace_message_reports']],
  ['SELECT, INSERT, DELETE', [
    'workspace_message_reactions', 'workspace_message_stars', 'workspace_resource_comment_reactions', 'workspace_resource_revisions',
  ]],
  // Follow and pin use ON CONFLICT DO UPDATE. The message identity stays immutable.
  ['SELECT, INSERT, UPDATE (following, last_read_at, updated_at)', ['workspace_thread_follows']],
  ['SELECT, INSERT, DELETE, UPDATE (pinned_by, created_at)', ['workspace_message_pins']],
  ['SELECT (item_id), DELETE', ['workspace_site_publications']],
];

function setupTarget(adminUrl, databaseUrl) {
  const admin = assertSyntheticUrl(adminUrl);
  const runtime = assertSyntheticUrl(databaseUrl);
  if (process.env.K_SERVICE || process.env.CLOUD_RUN_JOB || process.env.NODE_ENV === 'production' ||
    admin.username !== 'visionary_file_setup' || !admin.password || admin.search || admin.hash ||
    admin.hostname !== '127.0.0.1' || admin.hostname !== runtime.hostname || !admin.port || admin.port !== runtime.port ||
    admin.pathname !== runtime.pathname || !/^\/visionary_data_test_file_local(?:_[a-f0-9]{8})?$/.test(admin.pathname)) throw Error();
  admin.searchParams.set('connection_limit', '1');
  admin.searchParams.set('connect_timeout', '5');
  return String(admin);
}

// Use the canonical receipt, checksum, dependency and physical drift checks.
// Local setup adds private relations AFTER the last canonical receipt.
// Exclude only those relations from the canonical schema fingerprint, for both
// comparison and recording. Never alter old receipts to reconcile a mismatch.
function computerStore(tx, schema, runtimeRole) {
  const pg = PostgresMigrationStore.prototype;
  const local = new Set(['local_file_accounts', 'local_file_instance', 'local_classroom_documents']);
  return {
    config: { schema, runtimeRole },
    transaction: work => work(tx),
    history: pg.history,
    appliedReceipts: pg.appliedReceipts,
    recordReceipt: pg.recordReceipt,
    verifyLibraryRuntimeGrants: pg.verifyLibraryRuntimeGrants,
    isDomainEmpty: pg.isDomainEmpty,
    schemaDigest(connection) {
      return pg.schemaDigest.call(this, {
        async $queryRawUnsafe(sql, ...args) {
          const rows = await connection.$queryRawUnsafe(sql, ...args);
          return rows.filter(row => !local.has(row.relname ?? row.tablename));
        },
      });
    },
  };
}

export async function upgradeWorkspace({ adminUrl, databaseUrl, storageRoot }) {
  let admin, installation;
  let stage = 'checking the dedicated database and File storage binding';
  try {
    const url = setupTarget(adminUrl, databaseUrl);
    installation = await connectLocalFiles({ databaseUrl, storageRoot });
    const { schema, role, database } = installation.identity;
    const owner = schema + '_migration';
    const migrations = canonicalMigrations(backend);
    if (migrations.filter(m => m.version > 102).map(m => m.version).join(',') !== '103,104,105,106') throw Error();
    const baseline = migrations.filter(m => m.version <= 102);
    admin = new PrismaClient({ datasources: { db: { url } } });
    const applied = await admin.$transaction(async tx => {
      stage = 'checking private schema ownership';
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '5s'");
      await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '10s'");
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1859374924)`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${schema + ':visionary-data'},0))`;
      const [target] = await tx.$queryRaw`
        SELECT current_database() AS name, current_user AS actor, pg_get_userbyid(n.nspowner) AS owner
        FROM pg_namespace n WHERE n.nspname = ${schema}
          AND NOT EXISTS (SELECT 1 FROM pg_namespace other WHERE other.nspname NOT LIKE 'pg_%'
            AND other.nspname NOT IN ('public','information_schema',${schema}))
          AND NOT EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace)`;
      if (target?.actor !== 'visionary_file_setup' || target.name !== database || target.owner !== owner) throw Error();

      // The original installer deliberately sets the migration role NOLOGIN.
      // Restrict this transaction to its existing privileges. Never reset its password.
      await tx.$executeRawUnsafe('SET LOCAL ROLE ' + quoteIdentifier(owner));
      await tx.$executeRawUnsafe('SET LOCAL search_path TO ' + quoteIdentifier(schema));
      const [binding] = await tx.$queryRaw`
        SELECT current_schema() AS namespace, current_user AS role FROM pg_roles
        WHERE rolname = current_user AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls OR rolcanlogin)
          AND NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = current_schema()::regnamespace
            AND c.relowner <> pg_roles.oid)
          AND (SELECT count(*) FROM pg_policies WHERE schemaname = current_schema()
            AND tablename IN ('workspace_item_shares','workspace_item_links','workspace_file_requests')
            AND policyname = 'local_file_adults' AND roles = ARRAY[${role}::name]) = 3`;
      if (binding?.namespace !== schema || binding.role !== owner) throw Error();
      stage = 'verifying the migration baseline';
      const store = computerStore(tx, schema, role);
      const receipts = await store.history(tx);
      if (![baseline.length, migrations.length].includes(receipts.length) ||
        receipts.some((row, i) => row.status !== 'applied' || row.version !== migrations[i].version || row.appliedBy !== owner)) throw Error();
      stage = 'applying canonical migrations 103–106';
      const result = await new MigrationRunner(store, migrations).applyAll();
      // Classroom stays on its own service. Keep only the opaque association
      // here, with no enrollment, submission, document text or login material.
      stage = 'preparing private Classroom document references';
      await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS local_classroom_documents (
        reference uuid PRIMARY KEY,
        assignment_id uuid NOT NULL, classroom_id uuid NOT NULL,
        owner_uid text NOT NULL REFERENCES local_file_accounts(uid) ON DELETE CASCADE,
        document_id uuid NOT NULL REFERENCES workspace_items(id) ON DELETE CASCADE,
        tab_id text NOT NULL CHECK (length(tab_id) BETWEEN 1 AND 100),
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        revoked_at timestamptz
      )`);
      await tx.$executeRawUnsafe(`GRANT SELECT, INSERT, UPDATE (revoked_at) ON local_classroom_documents TO ${quoteIdentifier(role)}`);
      stage = 'granting limited workspace access';
      for (const [privileges, names] of grants) {
        const relations = names.map(name => quoteIdentifier(schema) + '.' + quoteIdentifier(name)).join(', ');
        await tx.$executeRawUnsafe('GRANT ' + privileges + ' ON ' + relations + ' TO ' + quoteIdentifier(role));
      }
      await store.verifyLibraryRuntimeGrants(tx);
      return result.applied;
    }, { timeout: 30000 });
    stage = 'rechecking runtime identity and File policies';
    const verified = await connectLocalFiles({ databaseUrl, storageRoot });
    await verified.client.$disconnect();
    return { applied, version: 106 };
  } catch {
    // Raw client errors can contain private connection data.
    throw Error('Computer workspace setup failed while ' + stage + '.');
  } finally {
    await Promise.allSettled([admin?.$disconnect(), installation?.client.$disconnect()]);
  }
}

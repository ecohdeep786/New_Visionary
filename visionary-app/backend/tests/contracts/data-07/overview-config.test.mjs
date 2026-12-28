import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../../upstream/backend/package.json', import.meta.url));
const { ProductOverviewStore } = require('./dist/src/overview/product-overview.store.js');
const { WorkspaceRuntimeConnection } = require('./dist/src/overview/workspace-runtime-connection.js');
function runtime(values) {
  const config = { get: key => values[key] };
  const connection = new WorkspaceRuntimeConnection(config);
  return { connection, store: new ProductOverviewStore({}, {}, config, connection) };
}
const base = () => ({ DATA_OVERVIEW_ENABLED: 'true', NODE_ENV: 'development', FIREBASE_PROJECT_ID: 'visionary-research',
  FIREBASE_PROJECT_KIND: 'production', FIRESTORE_DATABASE_ID: 'default', DATA_WORKSPACE_DATABASE_MODE: 'synthetic',
  DATA_WORKSPACE_ENVIRONMENT_ID: 'isolated-overview-check', DATA_WORKSPACE_SCHEMA: 'synthetic_overview', DATA_WORKSPACE_RUNTIME_ROLE: 'overview_reader',
  DATA_WORKSPACE_RUNTIME_URL: 'postgresql://overview_reader:synthetic@127.0.0.1:55442/visionary_data_test_kan42?schema=synthetic_overview&connection_limit=3&pool_timeout=5&connect_timeout=5' });
for (const [label, change] of [
  ['disabled', { DATA_OVERVIEW_ENABLED: 'false' }], ['foreign project', { FIREBASE_PROJECT_ID: 'foreign-project' }],
  ['different Firestore database', { FIRESTORE_DATABASE_ID: '(default)' }], ['no environment', { NODE_ENV: '' }],
  ['no environment binding', { DATA_WORKSPACE_ENVIRONMENT_ID: '' }], ['wrong SQL role', { DATA_WORKSPACE_RUNTIME_ROLE: 'other' }],
  ['wrong schema', { DATA_WORKSPACE_SCHEMA: 'other' }], ['unbounded pool', { DATA_WORKSPACE_RUNTIME_URL: base().DATA_WORKSPACE_RUNTIME_URL.replace('connection_limit=3', 'connection_limit=30') }],
  ['production synthetic SQL', { NODE_ENV: 'production' }], ['production test switch', { NODE_ENV: 'production', DATA_OVERVIEW_TEST_ENABLED: 'true' }],
]) test(`product overview configuration denies ${label} before client creation`, async () => {
  const values = { ...base(), ...change }, { store, connection } = runtime(values);
  assert.throws(() => store.store(), e => e.getStatus?.() === 503);
  assert.equal(connection.client, undefined); await connection.onModuleDestroy();
});
test('valid binding is lazy; configuration drift and disabling cannot reuse the cached SQL client', async () => {
  const values = base(), { store, connection } = runtime(values);
  const first = store.store(); assert.ok(first); assert.equal(store.store(), first);
  values.DATA_WORKSPACE_ENVIRONMENT_ID = 'changed';
  assert.throws(() => store.store(), e => e.getStatus?.() === 503);
  values.DATA_WORKSPACE_ENVIRONMENT_ID = 'isolated-overview-check'; values.DATA_OVERVIEW_ENABLED = 'false';
  assert.throws(() => store.store(), e => e.getStatus?.() === 503);
  await connection.onModuleDestroy();
});

test('the fenced synthetic test realm is allowed to boot its workspace connection', async () => {
  // Regression: the production-project guard used to run after the explicit
  // test-realm fence, so a supported demo-visionary-kan42 + data02_* target
  // always threw and every QA workspace showed "Workspace unavailable".
  const schema = 'data02_' + 'a'.repeat(32);
  const values = { ...base(), NODE_ENV: 'test', DATA_OVERVIEW_TEST_ENABLED: 'true',
    FIREBASE_PROJECT_KIND: 'emulator', FIREBASE_PROJECT_ID: 'demo-visionary-kan42', FIRESTORE_DATABASE_ID: '(default)',
    DATA_WORKSPACE_SCHEMA: schema, DATA_WORKSPACE_RUNTIME_ROLE: 'postgres',
    DATA_WORKSPACE_RUNTIME_URL: `postgresql://postgres@127.0.0.1:5433/visionary_data_test_kan42?schema=${schema}&connection_limit=3&pool_timeout=15&connect_timeout=15` };
  const previous = { firestore: process.env.FIRESTORE_EMULATOR_HOST, auth: process.env.FIREBASE_AUTH_EMULATOR_HOST };
  process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
  process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
  try {
    const valid = runtime(values);
    assert.ok(valid.store.store());
    await valid.connection.onModuleDestroy();
  } finally {
    if (previous.firestore === undefined) delete process.env.FIRESTORE_EMULATOR_HOST; else process.env.FIRESTORE_EMULATOR_HOST = previous.firestore;
    if (previous.auth === undefined) delete process.env.FIREBASE_AUTH_EMULATOR_HOST; else process.env.FIREBASE_AUTH_EMULATOR_HOST = previous.auth;
  }
});

test('a production-mode dev image binds workspace reads and writes to its own live identity and database', async () => {
  const { workspaceCloudSqlTarget } = require('./dist/src/workspaces/workspace-sql-target.js');
  const { canonicalProvisionTarget } = require('./dist/src/workspaces/provision-types.js');
  const project = 'visionary-product-dev-174851', instance = 'visionary-staging-sql', database = 'visionary_data_staging_app';
  const values = { ...base(), NODE_ENV: 'production', FIREBASE_PROJECT_KIND: 'staging', FIREBASE_PROJECT_ID: project,
    DATA_WORKSPACE_ENVIRONMENT_ID: project, DATA_WORKSPACE_DATABASE_MODE: 'cloud-sql', DATA_WORKSPACE_DATABASE_NAME: database,
    DATA_WORKSPACE_SQL_INSTANCE: instance, DATA_WORKSPACE_SCHEMA: 'product', DATA_WORKSPACE_RUNTIME_ROLE: 'visionary_staging_runtime' };
  const url = new URL('postgresql://visionary_staging_runtime@localhost/' + database);
  url.search = new URLSearchParams({ host: '/cloudsql/' + project + ':asia-south1:' + instance, schema: values.DATA_WORKSPACE_SCHEMA,
    connection_limit: '2', connect_timeout: '5', pool_timeout: '5' }).toString();
  values.DATA_WORKSPACE_RUNTIME_URL = String(url);
  const config = { get: key => values[key] };
  const target = workspaceCloudSqlTarget(config);
  assert.deepEqual(target, { environment: 'staging', project, region: 'asia-south1', instance, database });
  const provisioning = { ...target, environmentId: project, firebaseProject: project, firebaseDatabase: 'default', firestoreMode: 'live',
    sqlProject: project, schema: values.DATA_WORKSPACE_SCHEMA };
  assert.equal(canonicalProvisionTarget(provisioning).firebaseProject, project);
  for (const drift of [{ sqlProject: 'visionary-research' }, { firebaseProject: 'visionary-research' }, { firebaseDatabase: '(default)' },
    { environmentId: 'another-environment' }, { database: 'visionary_data_staging_retrieval' }, { firestoreMode: 'emulator' }]) {
    assert.throws(() => canonicalProvisionTarget({ ...provisioning, ...drift }));
  }
  const valid = runtime(values);
  assert.ok(valid.store.store());
  await valid.connection.onModuleDestroy();
  for (const drift of [{ FIREBASE_PROJECT_ID: 'visionary-research' }, { FIREBASE_PROJECT_KIND: 'production' },
    { DATA_WORKSPACE_ENVIRONMENT_ID: '' }, { DATA_WORKSPACE_SQL_INSTANCE: 'other' }, { DATA_WORKSPACE_DATABASE_NAME: 'visionary_data_staging_retrieval' },
    { FIRESTORE_DATABASE_ID: '(default)' }, { DATA_WORKSPACE_RUNTIME_URL: String(url).replace(project, 'visionary-research') },
    { DATA_WORKSPACE_RUNTIME_ROLE: 'visionary_staging_migrator' }, { DATA_WORKSPACE_SCHEMA: 'public' }, { DATA_WORKSPACE_DATABASE_MODE: 'synthetic' }]) {
    const changed = { ...values, ...drift };
    const invalid = runtime(changed);
    assert.throws(() => invalid.store.store(), e => e.getStatus?.() === 503);
    assert.equal(invalid.connection.client, undefined);
    await invalid.connection.onModuleDestroy();
  }
});

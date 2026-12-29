import { spawnSync } from 'node:child_process';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readdirSync } from 'node:fs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const backend = join(root, 'backend/upstream/backend');
const url = process.env.DATA_TEST_DATABASE_URL;
if (!url) throw Error('Set DATA_TEST_DATABASE_URL to a disposable loopback visionary_data_test_* PostgreSQL database. See backend/README.md.');
const parsed = new URL(url);
if (!['localhost','127.0.0.1','[::1]'].includes(parsed.hostname) || !/^\/visionary_data_test(?:_|$)/.test(parsed.pathname)) throw Error('Synthetic database boundary required.');
const env = { ...process.env, DATABASE_URL: url, DIRECT_URL: url };
function run(args, cwd = root) {
  const result = spawnSync(process.execPath, args, { cwd, env, stdio: 'inherit', windowsHide: true });
  if (result.error || result.status !== 0) throw Error('Domain verification failed (' + (result.status ?? result.error?.code) + ').');
}
const cli = join(backend, 'node_modules/prisma/build/index.js');
run([cli, 'validate'], backend);
run([cli, 'generate'], backend);
run([join(backend, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.workspace.json'], backend);
run([join(backend, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.data.json'], backend);
// SQL contracts import production readiness and the runtime services on clean checkouts.
run([join(backend, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.product.json'], backend);
run([join(backend, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.invitations.json'], backend);
run(['--test', '--test-reporter=tap', join(root, 'backend/tests/contracts/data-content/content.test.mjs')]);
run([join(root, 'scripts/ingestion-check.mjs')]);
run([join(root, 'scripts/publication-check.mjs')]);
run([join(root, 'scripts/catalogadapter-check.mjs')]);
run([join(root, 'scripts/domain-ddl.mjs')]);
run(['--test', '--test-reporter=tap', join(root, 'backend/tests/contracts/changefeed/changefeed.test.mjs')]);
const tests = readdirSync(join(root, 'backend/tests/contracts/data-01')).filter((f) => f.endsWith('.test.mjs'));
run(['--test', '--test-reporter=tap', ...tests.map((f) => join(root, 'backend/tests/contracts/data-01', f))]);
const migrationTests = readdirSync(join(root, 'backend/tests/contracts/data-02')).filter((f) => f.endsWith('.test.mjs'));
// Each file can replay the whole migration chain against the same PostgreSQL server.
// Bound file-level concurrency without changing the transaction budgets or race tests.
run(['--test', '--test-concurrency=2', '--test-reporter=tap', ...migrationTests.map((f) => join(root, 'backend/tests/contracts/data-02', f)),
  join(root, 'backend/tests/contracts/learning/personal-curriculum.migration.test.mjs')]);
run([join(root, 'scripts/provision-check.mjs')]);
const invitationTests = readdirSync(join(root, 'backend/tests/contracts/data-04')).filter(f => f.endsWith('.test.mjs'));
// Each invitation file builds a full database. Serialize fixture setup without
// changing the transaction deadlines or the competing operations in each test.
run(['--test', '--test-concurrency=1', '--test-reporter=tap', ...invitationTests.map(f => join(root, 'backend/tests/contracts/data-04', f))]);

run([join(root, 'scripts/privacycore-check.mjs')]);
run(['--test', '--test-reporter=tap', join(root, 'backend/tests/contracts/data-05/consent.test.mjs')]);

run(['--test', '--test-reporter=tap', join(root, 'backend/tests/contracts/data-files/download.test.mjs'),
  join(root, 'backend/tests/contracts/data-files/download.sql.test.mjs'), join(root, 'backend/tests/contracts/data-files/upload.test.mjs'),
  join(root, 'backend/tests/contracts/data-files/manifest.test.mjs'), join(root, 'backend/tests/contracts/data-files/cloud-inspection.test.mjs')]);

run(['--test', '--test-reporter=tap', join(root, 'backend/tests/contracts/data-06/workspace-commands.sql.test.mjs')]);
const overviewTests = readdirSync(join(root, 'backend/tests/contracts/data-07')).filter(f => f.endsWith('.test.mjs'));
run(['--test', '--test-reporter=tap', ...overviewTests.map(f => join(root, 'backend/tests/contracts/data-07', f))]);
const concurrencyTests = readdirSync(join(root, 'backend/tests/contracts/data-08')).filter(f => f.endsWith('.test.mjs'));
run(['--test', '--test-reporter=tap', ...concurrencyTests.map(f => join(root, 'backend/tests/contracts/data-08', f))]);

const admissionTests = readdirSync(join(root, 'backend/tests/contracts/data-09')).filter(f => f.endsWith('.test.mjs'));
run(['--test', '--test-reporter=tap', ...admissionTests.map(f => join(root, 'backend/tests/contracts/data-09', f))]);

run(['--test', '--test-reporter=tap',
  join(root, 'backend/tests/contracts/data-jobs/outbox.test.mjs'),
  join(root, 'backend/tests/contracts/data-jobs/outbox.sql.test.mjs'),
  join(root, 'backend/tests/contracts/data-jobs/jobs.test.mjs'),
  join(root, 'backend/tests/contracts/data-jobs/jobs.sql.test.mjs'),
  join(root, 'backend/tests/contracts/data-jobs/admission.test.mjs'),
]);
run(['--test', '--test-reporter=tap', join(root, 'backend/tests/contracts/projects/private-projects.test.mjs')]);
// ROLE-01 depends on the real workspace grants and physical enrollment state.
run(['--test', '--test-concurrency=1', '--test-reporter=tap', join(root, 'backend/tests/contracts/classroom/classroom.test.mjs'),
  join(root, 'backend/tests/contracts/classroom/assignment-lifecycle.sql.test.mjs')]);
run(['--test', '--test-reporter=tap', '--test-name-pattern=^an identified minor|^bulk sharing enforces classroom eligibility',
  join(root, 'backend/tests/contracts/workspace-files/files.test.mjs')]);

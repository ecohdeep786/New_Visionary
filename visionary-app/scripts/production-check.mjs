import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// Exercise the deployed dependency lock without installing into the pinned
// upstream checkout or following another worker's dependency junction.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const runtime = join(root, 'infrastructure/gcp/runtime');
const temporary = mkdtempSync(join(tmpdir(), 'visionary-production-check-'));
const backend = join(temporary, 'backend/upstream/backend');
const dependencies = join(backend, 'node_modules');
let linked = false;
const run = (args, cwd) => {
  const result = spawnSync(process.execPath, args, { cwd, stdio: 'inherit', windowsHide: true });
  if (result.error || result.status !== 0) throw Error(`Production check failed (${result.status ?? 'spawn'}).`);
};
try {
  mkdirSync(backend, { recursive: true });
  for (const name of ['src', 'tsconfig.json', 'tsconfig.product.json']) cpSync(join(root, 'backend/upstream/backend', name), join(backend, name), { recursive: true });
  cpSync(join(runtime, 'package.json'), join(backend, 'package.json'));
  mkdirSync(join(backend, 'prisma'), { recursive: true });
  cpSync(join(root, 'backend/upstream/backend/prisma/schema.prisma'), join(backend, 'prisma/schema.prisma'));
  symlinkSync(realpathSync(join(runtime, 'node_modules')), dependencies, process.platform === 'win32' ? 'junction' : 'dir');
  linked = true;
  run([join(runtime, 'node_modules/prisma/build/index.js'), 'generate', '--schema', join(backend, 'prisma/schema.prisma')], backend);
  const tests = ['firebase-admin', 'firebase-product', 'account-storage', 'billing', 'billing-invoice-integrity', 'billing-live-mode', 'feedback', 'production-http', 'production-readiness', 'privacy-jobs', 'organization-audit', 'organization-seat-requests', 'organization-cohorts', 'organization-curriculum', 'organization-analytics', 'organization-notifications', 'organization-report-exports', 'guardian', 'device-project-transfer', 'device-review-transfer'];
  // Main predates the independently delivered account-directory feature. Its
  // source and regressions must arrive together when that feature is released.
  const hasDirectory = existsSync(join(backend, 'src/auth/firebase-product/account-directory.ts'));
  if (hasDirectory !== existsSync(join(root, 'backend/tests/account-directory.test.cjs'))) throw Error('Account directory source/test scope is incomplete.');
  if (hasDirectory) tests.push('account-directory');
  const hasKnowledge = existsSync(join(backend, 'src/learning/knowledge-projection.service.ts'));
  if (hasKnowledge !== existsSync(join(root, 'backend/tests/knowledge-projection.test.cjs'))) throw Error('Knowledge projection source/test scope is incomplete.');
  if (hasKnowledge) tests.push('knowledge-projection');
  const hasLearning = existsSync(join(backend, 'src/learning/learning.service.ts'));
  if (hasLearning !== existsSync(join(root, 'backend/tests/learning-loop.test.cjs'))) throw Error('Learning loop source/test scope is incomplete.');
  if (hasLearning) tests.push('learning-loop');
  if (existsSync(join(backend, 'src/guide/ask-run-worker.ts'))) tests.push('guide-learning-scope');
  if (existsSync(join(backend, 'src/voice/voice-state.ts'))) tests.push('live-voice');
  if (existsSync(join(backend, 'src/projects/build-copilot-adapter.ts'))) tests.push('build-copilot');
  tests.push('classroom-live-hub', 'classroom-live-socket');
  const testRoot = join(temporary, 'backend/tests');
  mkdirSync(testRoot, { recursive: true });
  cpSync(join(root, 'backend/tests/fixtures'), join(testRoot, 'fixtures'), { recursive: true });
  for (const name of tests) cpSync(join(root, 'backend/tests', `${name}.test.cjs`), join(testRoot, `${name}.test.cjs`));
  run([join(runtime, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.product.json'], backend);
  const outboxConfig = join(root, 'backend/upstream/backend/tsconfig.outbox.json');
  if (existsSync(outboxConfig)) {
    cpSync(outboxConfig, join(backend, 'tsconfig.outbox.json'));
    run([join(runtime, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.outbox.json'], backend);
  }
  // Historical account repair/verifier regressions use the same dependency lock,
  // but these offline tools are deliberately absent from the deployed graph.
  const config = JSON.parse(readFileSync(join(backend, 'tsconfig.product.json'), 'utf8'));
  // The publication readiness fixture imports curated content using the same code as the curriculum job.
  const importer = 'prisma/curriculum-import.ts';
  const schoolEdition = 'prisma/curriculum/cbse-secondary-2026-27.json';
  cpSync(join(root, 'backend/upstream/backend', importer), join(backend, importer));
  cpSync(join(root, 'backend/upstream/backend', schoolEdition), join(backend, schoolEdition));
  const trackFixture = 'frontend/scripts/professional-track-fixture.mjs';
  cpSync(join(root, trackFixture), join(temporary, trackFixture));
  config.files.push(importer);
  for (const name of ['account-migration', 'account-tree-verifier']) {
    const source = `src/auth/firebase-product/${name}.ts`;
    if (existsSync(join(backend, source))) config.files.push(source);
  }
  const hasProvisioning = existsSync(join(backend, 'src/workspaces/personal-workspace.service.ts'));
  const hasInvitations = existsSync(join(backend, 'src/invitations/invitation.service.ts'));
  const invitationTests = hasInvitations ? readdirSync(join(root, 'backend/tests/contracts/data-04')).filter(name => name.endsWith('.test.mjs')) : [];
  if (hasInvitations) {
    config.files.push('src/invitations/invitation.service.ts', 'src/invitations/invitation-store.ts', 'src/invitations/institution-approval.ts');
    if (!invitationTests.length) throw Error('Invitation source without registered regressions.');
    for (const name of invitationTests) {
      const destination = join(testRoot, 'contracts/data-04', name); mkdirSync(dirname(destination), { recursive: true });
      cpSync(join(root, 'backend/tests/contracts/data-04', name), destination);
    }
  }
  if (hasProvisioning) {
    config.files.push('src/data/migration-runner.ts', 'src/data/migration-store.ts', 'src/data/migration-registry.ts');
    // Prisma readiness rehearses the full upgrade history. The canonical runner reads its registered subset.
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations'), join(backend, 'prisma/migrations'), { recursive: true });
    for (const file of ['data-01/postgres-fixture.cjs', 'data-02/postgres-fixture.cjs', 'data-02/device-guide-transfer.test.mjs', 'data-02/guide-saved-view.test.mjs', 'data-02/guide-ask-health.cjs', 'data-02/guide-ask-runs.test.mjs', 'data-02/support-case-intake.test.mjs', 'data-02/family-home.test.mjs', 'data-02/privacy-saved-work.test.mjs',
      'data-03/provisioning.test.mjs', 'data-03/provisioning-tombstones.test.mjs', 'data-07/workspace-leave.sql.test.mjs']) {
      const destination = join(testRoot, 'contracts', file); mkdirSync(dirname(destination), { recursive: true });
      cpSync(join(root, 'backend/tests/contracts', file), destination);
    }
  }
  const hasPrivacy = existsSync(join(backend, 'src/privacycore/privacy-core-service.ts'));
  if (hasPrivacy) {
    config.files.push('src/privacycore/privacy-core-service.ts', 'src/privacycore/firestore-privacy-store.ts');
    cpSync(join(root, 'backend/tests/privacycore.test.cjs'), join(testRoot, 'privacycore.test.cjs'));
  }
  writeFileSync(join(backend, 'tsconfig.tests.json'), JSON.stringify(config));
  run([join(runtime, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.tests.json'], backend);
  run(['--test', '--test-reporter=tap', ...tests.map(name => join(testRoot, `${name}.test.cjs`))], root);
  if (hasProvisioning) run([join(root, 'scripts/provision-check.mjs'), '--root', temporary], root);
  // Full-schema fixtures share a local PostgreSQL instance on Windows.
  const postgresConcurrency = process.platform === 'win32' ? 1 : 2;
  if (hasProvisioning) run(['--test', '--test-concurrency=' + postgresConcurrency, join(testRoot, 'contracts/data-07/workspace-leave.sql.test.mjs'),
    join(testRoot, 'contracts/data-02/device-guide-transfer.test.mjs'),
    join(testRoot, 'contracts/data-02/guide-saved-view.test.mjs'),
    join(testRoot, 'contracts/data-02/guide-ask-runs.test.mjs'),
    join(testRoot, 'contracts/data-02/support-case-intake.test.mjs'),
    join(testRoot, 'contracts/data-02/family-home.test.mjs'),
    join(testRoot, 'contracts/data-02/privacy-saved-work.test.mjs')], root);
  if (hasInvitations) run(['--test', '--test-concurrency=' + postgresConcurrency, '--test-reporter=tap',
    ...invitationTests.map(name => join(testRoot, 'contracts/data-04', name))], root);
  if (hasPrivacy) run([join(root, 'scripts/provision-check.mjs'), '--suite', 'privacycore', '--root', temporary], root);
} finally {
  const actual = realpathSync(temporary);
  if (dirname(actual) !== realpathSync(tmpdir()) || !basename(actual).startsWith('visionary-production-check-')) throw Error('Temporary check cleanup boundary mismatch.');
  if (linked) rmSync(dependencies, { force: true });
  rmSync(actual, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
}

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
  symlinkSync(realpathSync(join(runtime, 'node_modules')), join(backend, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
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
  if (existsSync(join(backend, 'src/voice/voice-state.ts'))) tests.push('live-voice');
  if (existsSync(join(backend, 'src/projects/build-copilot-adapter.ts'))) tests.push('build-copilot');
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
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261024000001_data_01_workspaces'), join(backend, 'prisma/migrations/20261024000001_data_01_workspaces'), { recursive: true });
    if (hasInvitations) cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261102000002_data_04_invitation_reissue'), join(backend, 'prisma/migrations/20261102000002_data_04_invitation_reissue'), { recursive: true });
    if (hasInvitations) cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261103000003_data_04_institution_approval'), join(backend, 'prisma/migrations/20261103000003_data_04_institution_approval'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261106000004_file_03_downloads'), join(backend, 'prisma/migrations/20261106000004_file_03_downloads'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261106000005_data_06_command_revision'), join(backend, 'prisma/migrations/20261106000005_data_06_command_revision'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261108000006_data_09_admission'), join(backend, 'prisma/migrations/20261108000006_data_09_admission'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261120000007_job_01_outbox_delivery'), join(backend, 'prisma/migrations/20261120000007_job_01_outbox_delivery'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261121000008_job_02_workload_jobs'), join(backend, 'prisma/migrations/20261121000008_job_02_workload_jobs'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261121000009_job_03_admission_events'), join(backend, 'prisma/migrations/20261121000009_job_03_admission_events'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261129000010_learning_library'), join(backend, 'prisma/migrations/20261129000010_learning_library'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261129000011_library_reading_order'), join(backend, 'prisma/migrations/20261129000011_library_reading_order'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261130000012_publication_revisions'), join(backend, 'prisma/migrations/20261130000012_publication_revisions'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261130000013_library_entry_revision'), join(backend, 'prisma/migrations/20261130000013_library_entry_revision'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261130000014_library_navigation'), join(backend, 'prisma/migrations/20261130000014_library_navigation'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261130000015_library_topic_readings'), join(backend, 'prisma/migrations/20261130000015_library_topic_readings'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261130000016_file_01_private_upload'), join(backend, 'prisma/migrations/20261130000016_file_01_private_upload'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261130000017_file_02_originals'), join(backend, 'prisma/migrations/20261130000017_file_02_originals'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261130000018_build_private_projects'), join(backend, 'prisma/migrations/20261130000018_build_private_projects'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261130000019_project_file_uploads'), join(backend, 'prisma/migrations/20261130000019_project_file_uploads'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261130000020_project_upload_inspections'), join(backend, 'prisma/migrations/20261130000020_project_upload_inspections'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261130000021_build_revision_files'), join(backend, 'prisma/migrations/20261130000021_build_revision_files'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261130000022_curriculum_ingestion'), join(backend, 'prisma/migrations/20261130000022_curriculum_ingestion'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261207000025_continuity_kernel'), join(backend, 'prisma/migrations/20261207000025_continuity_kernel'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261208000026_library_reading_positions'), join(backend, 'prisma/migrations/20261208000026_library_reading_positions'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261208000027_account_workspace_preference'), join(backend, 'prisma/migrations/20261208000027_account_workspace_preference'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000028_local_learning_migration'), join(backend, 'prisma/migrations/20261209000028_local_learning_migration'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000029_guide_continuity'), join(backend, 'prisma/migrations/20261209000029_guide_continuity'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000030_project_source_drafts'), join(backend, 'prisma/migrations/20261209000030_project_source_drafts'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000031_build_runs'), join(backend, 'prisma/migrations/20261209000031_build_runs'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000032_build_deployments'), join(backend, 'prisma/migrations/20261209000032_build_deployments'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000033_classroom_classwork'), join(backend, 'prisma/migrations/20261209000033_classroom_classwork'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000034_classroom_study_gradebook'), join(backend, 'prisma/migrations/20261209000034_classroom_study_gradebook'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000035_classroom_curriculum'), join(backend, 'prisma/migrations/20261209000035_classroom_curriculum'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000036_classroom_assessment'), join(backend, 'prisma/migrations/20261209000036_classroom_assessment'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000037_classroom_guide'), join(backend, 'prisma/migrations/20261209000037_classroom_guide'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000038_career_workspace'), join(backend, 'prisma/migrations/20261209000038_career_workspace'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000039_notifications_support'), join(backend, 'prisma/migrations/20261209000039_notifications_support'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000040_workspace_settings'), join(backend, 'prisma/migrations/20261209000040_workspace_settings'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000041_organization_audit'), join(backend, 'prisma/migrations/20261209000041_organization_audit'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000042_organization_seat_requests'), join(backend, 'prisma/migrations/20261209000042_organization_seat_requests'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000043_organization_cohorts'), join(backend, 'prisma/migrations/20261209000043_organization_cohorts'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000044_organization_curriculum'), join(backend, 'prisma/migrations/20261209000044_organization_curriculum'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000045_organization_analytics'), join(backend, 'prisma/migrations/20261209000045_organization_analytics'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000046_organization_notifications'), join(backend, 'prisma/migrations/20261209000046_organization_notifications'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000047_organization_report_exports'), join(backend, 'prisma/migrations/20261209000047_organization_report_exports'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000048_guardian_reports'), join(backend, 'prisma/migrations/20261209000048_guardian_reports'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000049_project_draft_transfer'), join(backend, 'prisma/migrations/20261209000049_project_draft_transfer'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000050_guide_conversation_transfer'), join(backend, 'prisma/migrations/20261209000050_guide_conversation_transfer'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000051_classroom_editor_positions'), join(backend, 'prisma/migrations/20261209000051_classroom_editor_positions'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000052_guide_saved_view'), join(backend, 'prisma/migrations/20261209000052_guide_saved_view'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000053_support_case_intakes'), join(backend, 'prisma/migrations/20261209000053_support_case_intakes'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000054_role_home_timestamps'), join(backend, 'prisma/migrations/20261209000054_role_home_timestamps'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000055_project_learning_origin'), join(backend, 'prisma/migrations/20261209000055_project_learning_origin'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000056_guide_ask_runs'), join(backend, 'prisma/migrations/20261209000056_guide_ask_runs'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000057_published_topic_studies'), join(backend, 'prisma/migrations/20261209000057_published_topic_studies'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000058_build_copilot'), join(backend, 'prisma/migrations/20261209000058_build_copilot'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000059_interactive_build_apps'), join(backend, 'prisma/migrations/20261209000059_interactive_build_apps'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000060_guide_voice_clips'), join(backend, 'prisma/migrations/20261209000060_guide_voice_clips'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000061_classwork_draft_transfer'), join(backend, 'prisma/migrations/20261209000061_classwork_draft_transfer'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000062_classwork_study_transfer'), join(backend, 'prisma/migrations/20261209000062_classwork_study_transfer'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000063_organization_topic_reference'), join(backend, 'prisma/migrations/20261209000063_organization_topic_reference'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261209000064_organization_membership_events'), join(backend, 'prisma/migrations/20261209000064_organization_membership_events'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261210000065_career_mentoring'), join(backend, 'prisma/migrations/20261210000065_career_mentoring'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261210000066_teacher_review_transfer'), join(backend, 'prisma/migrations/20261210000066_teacher_review_transfer'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261210000067_organization_seat_transfer'), join(backend, 'prisma/migrations/20261210000067_organization_seat_transfer'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261210000068_teacher_preparation'), join(backend, 'prisma/migrations/20261210000068_teacher_preparation'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261210000069_teacher_preparation_transfer'), join(backend, 'prisma/migrations/20261210000069_teacher_preparation_transfer'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261210000070_teacher_growth'), join(backend, 'prisma/migrations/20261210000070_teacher_growth'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261210000071_guardian_report_views'), join(backend, 'prisma/migrations/20261210000071_guardian_report_views'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261210000072_plan_deferrals'), join(backend, 'prisma/migrations/20261210000072_plan_deferrals'), { recursive: true });
    cpSync(join(root, 'backend/upstream/backend/prisma/migrations/20261210000073_learning_stage_transfer'), join(backend, 'prisma/migrations/20261210000073_learning_stage_transfer'), { recursive: true });
    for (const file of ['data-01/postgres-fixture.cjs', 'data-02/postgres-fixture.cjs', 'data-02/device-guide-transfer.test.mjs', 'data-02/guide-saved-view.test.mjs', 'data-02/guide-ask-runs.test.mjs', 'data-02/support-case-intake.test.mjs', 'data-02/family-home.test.mjs', 'data-02/privacy-saved-work.test.mjs', 'data-03/provisioning.test.mjs', 'data-07/workspace-leave.sql.test.mjs']) {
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
  // rm removes the dependency link itself, not its external target.
  rmSync(actual, { recursive: true, force: true });
}

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { PrismaClient } from '@prisma/client';

export const appliedDomainMigrations = Object.freeze([
  '20261024000001_data_01_workspaces',
  '20261102000002_data_04_invitation_reissue',
  '20261103000003_data_04_institution_approval',
  '20261106000004_file_03_downloads',
  '20261106000005_data_06_command_revision',
  '20261108000006_data_09_admission',
  '20261120000007_job_01_outbox_delivery',
  '20261121000008_job_02_workload_jobs',
  '20261121000009_job_03_admission_events',
  '20261129000010_learning_library',
  '20261129000011_library_reading_order',
  '20261130000012_publication_revisions',
  '20261130000013_library_entry_revision',
  '20261130000014_library_navigation',
  '20261130000015_library_topic_readings',
  '20261130000016_file_01_private_upload',
  '20261130000017_file_02_originals',
  '20261130000018_build_private_projects',
  '20261130000019_project_file_uploads',
  '20261130000020_project_upload_inspections',
  '20261130000021_build_revision_files',
]);

const directory = join(process.cwd(), 'prisma', 'migrations');
const pendingMigrations = readdirSync(directory)
  .filter(name => /^\d{14}_/.test(name) && !appliedDomainMigrations.includes(name))
  .sort();
if (pendingMigrations.length !== 15 || !pendingMigrations.includes('20261204000024_curriculum_provenance_integrity')) {
  throw new Error('Unexpected pending curriculum migration set.');
}

function createdTables(migration) {
  const sql = readFileSync(join(directory, migration, 'migration.sql'), 'utf8');
  return [...sql.matchAll(/CREATE TABLE(?: IF NOT EXISTS)? "([^"]+)"/g)].map(match => match[1]);
}

async function relationExists(prisma, name) {
  const rows = await prisma.$queryRaw`SELECT to_regclass(${'product.' + name}) IS NOT NULL AS present`;
  return rows[0].present === true;
}

function resolveApplied(name) {
  return new Promise((resolve, reject) => {
    const child = spawn('./node_modules/.bin/prisma', ['migrate', 'resolve', '--schema', 'prisma/schema.prisma', '--applied', name], { stdio: 'inherit', env: process.env });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`Could not baseline ${name} (${signal ?? code}).`));
    });
  });
}

const prisma = new PrismaClient();
try {
  const ledger = await prisma.$queryRaw`SELECT DISTINCT ON (version) version, name, status FROM product."_visionary_migrations" ORDER BY version, sequence DESC`;
  if (ledger.length !== appliedDomainMigrations.length || ledger.some((row, index) => row.version !== index + 1 || row.status !== 'applied')) {
    throw new Error('The staging domain ledger does not contain exactly 21 applied migrations.');
  }
  for (const migration of appliedDomainMigrations) {
    for (const table of createdTables(migration)) {
      if (!await relationExists(prisma, table)) throw new Error(`Domain table ${table} is missing for ${migration}.`);
    }
  }
  for (const migration of pendingMigrations) {
    for (const table of createdTables(migration)) {
      if (await relationExists(prisma, table)) throw new Error(`Pending table ${table} already exists for ${migration}; manual schema review is required.`);
    }
  }

  const recorded = await relationExists(prisma, '_prisma_migrations')
    ? await prisma.$queryRaw`SELECT migration_name AS name, finished_at AS finished, rolled_back_at AS rolled_back FROM product."_prisma_migrations"`
    : [];
  if (recorded.some(row => row.finished === null || row.rolled_back !== null || !appliedDomainMigrations.includes(row.name))) {
    throw new Error('The Prisma ledger contains an unexpected or failed migration.');
  }
  const completed = new Set(recorded.map(row => row.name));
  for (const migration of appliedDomainMigrations) {
    if (!completed.has(migration)) await resolveApplied(migration);
  }
  console.log(JSON.stringify({ baseline: 'verified', appliedDomainMigrations: appliedDomainMigrations.length, pendingMigrations }));
} finally {
  await prisma.$disconnect();
}

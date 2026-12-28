import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function verifyPrismaLedger(prisma, directory, complete = false) {
  const names = readdirSync(directory).filter(name => /^\d{14}_[a-z0-9_]+$/.test(name)).sort();
  const applied = new Set();
  const ledger = await prisma.$queryRaw`
    SELECT migration_name AS name, checksum, finished_at IS NOT NULL AS finished
    FROM "_prisma_migrations" WHERE rolled_back_at IS NULL ORDER BY migration_name
  `;
  if (!ledger.length) throw Error('An existing Prisma migration history is required.');
  for (const { name, checksum, finished } of ledger) {
    if (!finished || !names.includes(name) || applied.has(name)) throw Error('Prisma migration history is inconsistent.');
    // Migration 92 was published with mixed line endings. Verify its exact
    // bytes as well as the existing LF and CRLF checkout forms.
    const rawSql = readFileSync(join(directory, name, 'migration.sql'));
    const sql = rawSql.toString('utf8').replace(/\r\n/g, '\n');
    const checksums = [rawSql, sql, sql.replace(/\n/g, '\r\n')].map(bytes => createHash('sha256').update(bytes).digest('hex'));
    if (!checksums.includes(checksum)) throw Error(`A recorded Prisma migration differs from the release artifact (${name}).`);
    applied.add(name);
  }
  const pending = names.filter(name => !applied.has(name));
  if (complete && pending.length) throw Error('The Prisma migration history is missing release migrations.');
  return { applied: [...applied], pending };
}

async function checkStaging(phase) {
  const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!['before', 'after'].includes(phase) || !url || process.env.CURRICULUM_IMPORT_TARGET !== 'staging') {
    throw Error('A staging migration target is required.');
  }
  const { assertCloudSqlUrl, isolatedWorkspaceAccess, isolatedWorkspaceSql } = await import('./dist/src/data/migration-identities.js');
  const target = assertCloudSqlUrl(url, isolatedWorkspaceSql);
  if (target.searchParams.get('schema') !== isolatedWorkspaceAccess.schema ||
      decodeURIComponent(target.username) !== isolatedWorkspaceAccess.migrationRole) throw Error('Staging migration identity does not match.');
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    const history = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const [identity] = await tx.$queryRaw`SELECT current_database() AS database, current_schema() AS schema, current_user AS role`;
      if (identity.database !== isolatedWorkspaceSql.database || identity.schema !== isolatedWorkspaceAccess.schema ||
          identity.role !== isolatedWorkspaceAccess.migrationRole) throw Error('Staging connection identity does not match.');
      return verifyPrismaLedger(tx, join('prisma', 'migrations'), phase === 'after');
    });
    console.log(JSON.stringify({ event: 'staging.prisma.schema', phase, ...history }));
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  checkStaging(process.argv[2]).catch(() => {
    console.error('Staging Prisma verification failed. Check the migration identity and saved history against the release artifact.');
    process.exitCode = 1;
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import fixture from '../data-01/postgres-fixture.cjs';

const { backend, client, req, testUrl } = fixture;
const prismaCli = req.resolve('prisma/build/index.js');
const migrations = resolve(backend, 'prisma/migrations');
const names = readdirSync(migrations).filter(name => /^\d{14}_/.test(name)).sort();
assert.equal(names.at(-2), '20261202000023_personal_curriculum');
assert.equal(names.at(-1), '20261204000024_curriculum_provenance_integrity');

function deploy(directory, url) {
  const result = spawnSync(process.execPath, [prismaCli, 'migrate', 'deploy', '--schema', join(directory, 'prisma/schema.prisma')], {
    env: { ...process.env, DATABASE_URL: String(url), DIRECT_URL: String(url), NO_COLOR: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1' },
    encoding: 'utf8', timeout: 180_000, windowsHide: true,
  });
  assert.equal(result.status, 0, `Prisma migrate deploy failed:\n${result.stdout}\n${result.stderr}`);
}

function copyMigrations(directory, included) {
  const prismaDirectory = join(directory, 'prisma'), target = join(prismaDirectory, 'migrations');
  mkdirSync(target, { recursive: true });
  copyFileSync(resolve(backend, 'prisma/schema.prisma'), join(prismaDirectory, 'schema.prisma'));
  copyFileSync(join(migrations, 'migration_lock.toml'), join(target, 'migration_lock.toml'));
  for (const name of names.filter(included)) cpSync(join(migrations, name), join(target, name), { recursive: true });
}

async function disposable(work) {
  const base = testUrl(), admin = client(base), schema = `curriculum_${randomUUID().replaceAll('-', '')}`;
  const directory = mkdtempSync(join(tmpdir(), 'visionary-curriculum-migration-'));
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  const url = new URL(base); url.searchParams.set('schema', schema);
  const db = client(url);
  try {
    await work({ db, directory, schema, url });
  } finally {
    await db.$disconnect();
    if (!/^curriculum_[a-f0-9]{32}$/.test(schema)) throw Error('Synthetic schema cleanup boundary mismatch.');
    await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.$disconnect();
    rmSync(directory, { recursive: true, force: true });
  }
}

function source(id, patch = {}) {
  return {
    id, provider: 'CBSE', officialUrl: 'https://cbseacademic.nic.in/source.pdf', kind: 'syllabus',
    version: '2026-27', medium: 'en', verifiedOn: new Date('2026-12-02T00:00:00.000Z'), sha256: 'a'.repeat(64), ...patch,
  };
}

async function identityIndex(db, schema) {
  const indexes = await db.$queryRawUnsafe('SELECT indexname,indexdef FROM pg_indexes WHERE schemaname=$1 AND tablename=$2', schema, 'curriculum_sources');
  const current = indexes.find(row => row.indexname === 'curriculum_sources_identity_key');
  assert.ok(current, 'the seven-field provenance identity exists');
  assert.match(current.indexdef.replaceAll('"', ''), /\(officialUrl, sha256, provider, kind, version, medium, verifiedOn\)/);
  assert.equal(indexes.some(row => row.indexname === 'curriculum_sources_officialUrl_sha256_key'), false);
}

async function verifyIdentityConstraint(db) {
  await db.curriculumSource.create({ data: source('different-provider', { provider: 'NCERT' }) });
  await assert.rejects(db.curriculumSource.create({ data: source('duplicate-identity') }), { code: 'P2002' });
  assert.equal(await db.curriculumSource.count(), 2);
}

test('fresh PostgreSQL databases migrate to the complete seven-field source identity', async () => disposable(async ({ db, directory, schema, url }) => {
  copyMigrations(directory, () => true);
  deploy(directory, url);
  await identityIndex(db, schema);
  await db.curriculumSource.create({ data: source('original') });
  await verifyIdentityConstraint(db);
  assert.equal(await db.$queryRawUnsafe('SELECT count(*)::int AS count FROM "_prisma_migrations"').then(rows => rows[0].count), names.length);
}));

test('populated migration 23 databases upgrade additively without rewriting source rows', async () => disposable(async ({ db, directory, schema, url }) => {
  copyMigrations(directory, name => name !== '20261204000024_curriculum_provenance_integrity');
  deploy(directory, url);
  const original = await db.curriculumSource.create({ data: source('original') });
  const before = await db.$queryRawUnsafe('SELECT indexname FROM pg_indexes WHERE schemaname=$1 AND tablename=$2', schema, 'curriculum_sources');
  assert.ok(before.some(row => row.indexname === 'curriculum_sources_officialUrl_sha256_key'));

  cpSync(join(migrations, '20261204000024_curriculum_provenance_integrity'), join(directory, 'prisma/migrations/20261204000024_curriculum_provenance_integrity'), { recursive: true });
  deploy(directory, url);

  assert.deepEqual(await db.curriculumSource.findUnique({ where: { id: original.id } }), original);
  await identityIndex(db, schema);
  await verifyIdentityConstraint(db);
  assert.equal(await db.$queryRawUnsafe('SELECT count(*)::int AS count FROM "_prisma_migrations"').then(rows => rows[0].count), names.length);
}));

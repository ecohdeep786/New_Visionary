import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import fixture from '../data-01/postgres-fixture.cjs';
import { verifyPrismaLedger } from '../../../../infrastructure/gcp/curriculum-job/migration-ledger.mjs';

const { backend, client, req, testUrl } = fixture;
const prismaCli = req.resolve('prisma/build/index.js');
const migrations = resolve(backend, 'prisma/migrations');
const names = readdirSync(migrations).filter(name => /^\d{14}_/.test(name)).sort();
const provenance = '20261204000024_curriculum_provenance_integrity';
const curriculumMigrations = names.filter(name => name <= provenance);
const hostedStagingMigrations = names.filter(name => name < provenance ||
  name === '20261207000025_continuity_kernel' || name === '20261208000027_account_workspace_preference');
assert.equal(curriculumMigrations.at(-2), '20261202000023_personal_curriculum');
assert.equal(curriculumMigrations.at(-1), provenance);

function deploy(directory, url) {
  const result = spawnSync(process.execPath, [prismaCli, 'migrate', 'deploy', '--schema', join(directory, 'prisma/schema.prisma')], {
    cwd: backend,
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
  copyMigrations(directory, name => curriculumMigrations.includes(name));
  deploy(directory, url);
  await identityIndex(db, schema);
  await db.curriculumSource.create({ data: source('original') });
  await verifyIdentityConstraint(db);
  assert.equal(await db.$queryRawUnsafe('SELECT count(*)::int AS count FROM "_prisma_migrations"').then(rows => rows[0].count), curriculumMigrations.length);
}));

test('populated migration 23 databases upgrade additively without rewriting source rows', async () => disposable(async ({ db, directory, schema, url }) => {
  copyMigrations(directory, name => name < provenance);
  deploy(directory, url);
  const original = await db.curriculumSource.create({ data: source('original') });
  const before = await db.$queryRawUnsafe('SELECT indexname FROM pg_indexes WHERE schemaname=$1 AND tablename=$2', schema, 'curriculum_sources');
  assert.ok(before.some(row => row.indexname === 'curriculum_sources_officialUrl_sha256_key'));

  cpSync(join(migrations, '20261204000024_curriculum_provenance_integrity'), join(directory, 'prisma/migrations/20261204000024_curriculum_provenance_integrity'), { recursive: true });
  deploy(directory, url);

  assert.deepEqual(await db.curriculumSource.findUnique({ where: { id: original.id } }), original);
  await identityIndex(db, schema);
  await verifyIdentityConstraint(db);
  assert.equal(await db.$queryRawUnsafe('SELECT count(*)::int AS count FROM "_prisma_migrations"').then(rows => rows[0].count), curriculumMigrations.length);
}));

test('Career directions migrate the existing Prisma history and preserve earlier Teacher preparation', async () => disposable(async ({ db, directory, url }) => {
  const migration = '20261210000078_earlier_career_directions';
  copyMigrations(directory, name => name < migration);
  deploy(directory, url);
  const uid = 'retained-teacher', workspaceId = 'retained-preparation', resourceId = randomUUID();
  await db.person.create({ data: { uid } });
  await db.workspace.create({ data: { id: workspaceId, uid, name: 'Personal workspace', slug: workspaceId, isPersonal: true } });
  await db.$executeRaw`INSERT INTO resources(id,uid,workspace_id,kind) VALUES (${resourceId}::uuid,${uid},${workspaceId},'teacher-lesson')`;
  await db.$executeRaw`INSERT INTO resource_drafts(resource_id,title,instructions) VALUES (${resourceId}::uuid,'Earlier plan','Retain this lesson.')`;
  const snapshot = () => db.$queryRaw`SELECT to_jsonb(r) AS resource,to_jsonb(d) AS draft FROM resources r
    JOIN resource_drafts d ON d.resource_id=r.id WHERE r.id=${resourceId}::uuid`;
  const before = await snapshot();
  assert.equal(before.length, 1);
  const pending = names.filter(name => name >= migration);
  assert.equal(pending[0], migration);
  assert.deepEqual((await verifyPrismaLedger(db, migrations)).pending, pending);

  const migrationDir = join(directory, 'prisma/migrations', migration);
  cpSync(join(migrations, migration), migrationDir, { recursive: true });
  deploy(directory, url);
  assert.deepEqual(await snapshot(), before);
  assert.deepEqual((await verifyPrismaLedger(db, migrations)).pending, pending.slice(1));
  const [row] = await db.$queryRaw`SELECT to_regclass('career_direction_drafts') IS NOT NULL AS installed`;
  assert.equal(row.installed, true);
  copyMigrations(directory, name => name > migration);
  deploy(directory, url);
  assert.deepEqual((await verifyPrismaLedger(db, migrations, true)).pending, []);
  assert.deepEqual(await snapshot(), before);
  deploy(directory, url);
  assert.deepEqual(await snapshot(), before);
}));

test('the hosted Prisma history upgrades every role and retains existing curriculum and account work', async () => disposable(async ({ db, directory, url }) => {
  copyMigrations(directory, name => hostedStagingMigrations.includes(name));
  deploy(directory, url);
  const uid = 'retained-student';
  const workspaceId = 'retained-workspace';
  const activityId = 'retained-lesson';
  await db.person.create({ data: { uid } });
  await db.workspace.create({ data: { id: workspaceId, uid, name: 'My workspace', slug: workspaceId, isPersonal: true } });
  await db.workspaceMembership.create({ data: { uid, workspaceId, role: 'OWNER', source: 'direct' } });
  await db.activity.create({ data: { id: activityId, uid, workspaceId, kind: 'LEARN',
    objectType: 'lesson', objectId: 'fixture-lesson', route: '/dashboard/learn',
    title: 'Fixture lesson', currentStep: 'check', revision: 3 } });
  const draft = await db.activityDraft.create({ data: { activityId, uid, workspaceId, kind: 'answer',
    content: { answer: 'My saved answer' }, contentDigest: 'd'.repeat(64), revision: 3 } });
  // Seed only the columns present at this historical staging revision.
  const [settings] = await db.$queryRaw`INSERT INTO account_preferences (uid, "lastWorkspaceId", revision)
    VALUES (${uid}, ${workspaceId}, 7) RETURNING "lastWorkspaceId", revision`;
  const publishedSource = await db.curriculumSource.create({ data: source('retained-source') });
  const receipts = () => db.$queryRaw`SELECT migration_name AS name, checksum, id, finished_at
    FROM "_prisma_migrations" ORDER BY migration_name`;
  const prior = await receipts();
  assert.deepEqual(prior.map(row => row.name), hostedStagingMigrations);

  copyMigrations(directory, () => true);
  const artifact = join(directory, 'prisma/migrations');
  const before = await verifyPrismaLedger(db, artifact);
  assert.deepEqual(before.pending, names.filter(name => !hostedStagingMigrations.includes(name)));
  assert.ok(before.pending.includes(provenance));
  assert.ok(before.pending.includes('20261208000026_library_reading_positions'));
  await assert.rejects(verifyPrismaLedger(db, artifact, true), /missing release migrations/);
  deploy(directory, url);
  assert.deepEqual(await verifyPrismaLedger(db, artifact, true), { applied: names, pending: [] });
  assert.deepEqual((await receipts()).filter(row => hostedStagingMigrations.includes(row.name)), prior);
  assert.deepEqual(await db.curriculumSource.findUnique({ where: { id: publishedSource.id } }), publishedSource);
  assert.deepEqual(await db.activityDraft.findUnique({ where: { activityId } }), draft);
  const actual = await db.accountPreference.findUnique({ where: { uid } });
  assert.deepEqual({ lastWorkspaceId: actual.lastWorkspaceId, revision: actual.revision }, {
    lastWorkspaceId: settings.lastWorkspaceId, revision: settings.revision,
  });
  assert.equal(actual.theme, 'system');
  assert.equal(actual.reducedMotion, false);
  assert.equal(actual.largerText, false);
  assert.equal(await db.workspaceMembership.count({ where: { uid, workspaceId, role: 'OWNER' } }), 1);

  for (const table of ['classrooms', 'guardian_links', 'career_goals', 'organization_cohorts', 'organization_notification_reads']) {
    const [row] = await db.$queryRaw`SELECT to_regclass(${table}) IS NOT NULL AS present`;
    assert.equal(row.present, true, `Missing release table ${table}`);
  }
  const upgraded = await receipts();
  deploy(directory, url);
  assert.deepEqual(await receipts(), upgraded);
  await db.$executeRaw`UPDATE "_prisma_migrations" SET checksum = 'changed' WHERE migration_name = ${provenance}`;
  await assert.rejects(verifyPrismaLedger(db, artifact), /differs from the release artifact/);
}));

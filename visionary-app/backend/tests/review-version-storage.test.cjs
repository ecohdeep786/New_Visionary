const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { canonicalMigrations, assertTransactionalStatement, migrationChecksum } = require('../upstream/backend/dist/src/data/migration-registry.js');
const { readSavedWork, verifySavedWorkReader } = require('../upstream/backend/dist/src/privacycore/privacy-work-export.js');
const { verifyCareerAccess } = require('../upstream/backend/dist/src/career/career-database.js');

test('the saved version schema is additive, private to the goal and never backfills draft text', () => {
  const root = resolve(__dirname, '../upstream/backend');
  const migration = canonicalMigrations(root).find(entry => entry.version === 108);
  assert.ok(migration);
  assert.deepEqual(migration.requires, [107]);
  assert.equal(migration.statements.length, 1);
  const [sql] = migration.statements;
  assertTransactionalStatement(sql);
  assert.match(sql, /^CREATE TABLE self_review_versions/);
  assert.match(sql, /REFERENCES career_goals\(id\) ON DELETE CASCADE/);
  assert.match(sql, /PRIMARY KEY \(goal_id, revision\)/);
  assert.match(sql, /octet_length\(body\) BETWEEN 1 AND 12000/);
  assert.doesNotMatch(sql, /INSERT INTO|UPDATE |DELETE FROM/i);
  const digest = migrationChecksum({ ...migration, statements: [sql.replaceAll('\r\n', '\n')] });
  assert.ok(readFileSync(resolve(root, 'src/data/migration-runner.ts'), 'utf8').includes("[108, '" + digest + "']"));
  const dataJob = readFileSync(resolve(__dirname, '../../infrastructure/gcp/data-job/Dockerfile'), 'utf8');
  assert.equal(dataJob.split('\n').filter(line => line.startsWith('COPY ') && line.includes('00108_self_review_versions/')).length, 2);
});

const query = (parts, values) => parts.reduce((text, part, i) => text + (i ? values[i - 1]?.text ?? '?' : '') + part, '');

test('a version writer must have append-only access only when the feature is enabled', async () => {
  let versionChecks = 0;
  const tx = { async $queryRaw(parts, ...values) {
    const sql = query(parts, values);
    if (!sql.includes('self_review_versions')) return [{ allowed: true }];
    versionChecks++;
    assert.match(sql, /INSERT/);
    assert.match(sql, /UPDATE/);
    assert.match(sql, /DELETE/);
    return [{ allowed: false }];
  } };
  await verifyCareerAccess(tx);
  await assert.rejects(verifyCareerAccess(tx, false, true), /unavailable/);
  assert.equal(versionChecks, 1);
});

function exporter(installed, { allowed = true, overflow = false, safe = true } = {}) {
  const item = { goalId: 'one', revision: 3, body: 'One saved reflection', savedAt: '2026-12-27T12:21:05.000Z' };
  return { item, tx: { async $queryRaw(parts, ...values) {
    const sql = query(parts, values);
    if (sql.includes("to_regclass('self_review_versions')")) return [{ installed }];
    if (sql.includes('WITH expected')) {
      assert.equal(values.flatMap(value => value?.values ?? []).includes('self_review_versions'), installed);
      return [{ safe }];
    }
    assert.match(sql, /owned_workspace.*"isPersonal".*deletion_tombstones.*owned_goals.*g.uid=/s);
    assert.equal(sql.includes('JOIN self_review_versions'), installed);
    if (installed) {
      assert.match(sql, /FROM owned_goals g JOIN self_review_versions.*g\.goal_kind='professional'/s);
      assert.match(sql, /JOIN self_review_versions.*LIMIT .*totals.*octet_length/s);
    }
    return [{ allowed, records: overflow ? null : { growthReviewVersions: [item] } }];
  } } };
}

test('private exports include explicitly saved versions after installation, even when saving is paused', async () => {
  for (const installed of [false, true]) {
    const { tx, item } = exporter(installed);
    await verifySavedWorkReader(tx);
    const result = await readSavedWork(tx, 'one', 'personal');
    assert.deepEqual(result.savedGrowth.selfReviewVersions, installed ? [item] : undefined);
    assert.deepEqual(result.savedGrowth.selfReviews, []);
  }
});

test('version export fails closed on denied grants, tombstones, missing schema checks or an oversize archive', async () => {
  await assert.rejects(verifySavedWorkReader(exporter(true, { safe: false }).tx), /grants/);
  await assert.rejects(readSavedWork(exporter(true, { allowed: false }).tx, 'one', 'personal'), { status: 404 });
  await assert.rejects(readSavedWork(exporter(null).tx, 'one', 'personal'), /unavailable/);
  assert.equal(await readSavedWork(exporter(true, { overflow: true }).tx, 'one', 'personal'), null);
});

test('earlier pinned archives remain readable, but malformed version lists are rejected', () => {
  const { PrivacyJobsService } = require('../upstream/backend/dist/src/privacycore/privacy-jobs.service.js');
  const job = { kind: 'export', archiveVersion: 2, id: 'test-export', uid: 'one', workspaceId: 'personal' };
  const archive = { version: 2, exportId: job.id, uid: job.uid, workspaceId: job.workspaceId, exportedAt: '2026-12-26T10:00:00.000Z',
    savedLessons: [], savedBuild: { projects: [], versions: [], drafts: [], sourceDrafts: [], versionSources: [], sourceSnapshots: [], attachmentNames: [] },
    savedAsk: { conversations: [], drafts: [], messages: [], importedMessages: [] },
    savedGrowth: { goals: [], evidence: [], selfReviews: [], shares: [] } };
  const validate = () => PrivacyJobsService.prototype.validateArchive(job, Buffer.from(JSON.stringify(archive)));
  assert.equal(validate(), archive.exportedAt);
  archive.savedGrowth.selfReviewVersions = [];
  assert.equal(validate(), archive.exportedAt);
  archive.savedGrowth.selfReviewVersions = {};
  assert.throws(validate, /Export content/);
});

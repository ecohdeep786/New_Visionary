const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { migrationBatch, migrationDigest, migrationManifestEntry, migrationObjectId, migrationProjectDraft, migrationProjectQuery } =
  require('../upstream/backend/dist/src/migration/local-migration.contract.js');

const record = { id: 'artifact-1', artifactId: 'artifact-1', originalTitle: 'Design brief',
  savedAt: '2026-12-07T15:00:00.000Z', base: null,
  draft: { title: 'Revised design', body: 'Unfinished writing', milestones: [true,false,false], status: 'in-progress' } };
const batch = { version: 1, commandId: randomUUID(), batchIndex: 0, sourceDigest: 'sha256:' + 'a'.repeat(64),
  sourceWorkspaceId: 'approved-owner:student', targetWorkspaceId: 'personal-owner',
  records: { projectDrafts: [record] } };
const invalid = error => error.getStatus?.() === 400;
test('Build transfer batches accept one typed project and use a different identity domain than lessons', () => {
  assert.deepEqual(migrationBatch(batch).projects, [record]);
  assert.notEqual(migrationObjectId('user', 'workspace', record.id), migrationObjectId('user', 'workspace', record.id, 'projectDrafts'));
  assert.match(migrationObjectId('user', 'workspace', record.id, 'projectDrafts'), /^prj_[a-f0-9-]{36}$/);
  assert.throws(() => migrationBatch({ ...batch, records: { ...batch.records, learningUnits: [] } }), invalid);
  assert.throws(() => migrationBatch({ ...batch, records: { projectDrafts: [record, record] } }), invalid);
});

test('the original saved document and working draft have separate, bounded fields', () => {
  const pinned = { ...record, id: record.id + ':tab:' + randomUUID(), base: {
    savedAt: '2026-12-01T15:00:00.000Z', payload: { ...record.draft, title: 'Original version', body: 'Previous body' },
  } };
  const before = migrationProjectDraft(pinned);
  assert.deepEqual(before, pinned);
  assert.throws(() => migrationProjectDraft({ ...pinned, id: 'other-artifact' }), invalid);
  assert.throws(() => migrationProjectDraft({ ...pinned, draft: { ...record.draft, body: '漢'.repeat(5462) } }), invalid);
  assert.throws(() => migrationProjectDraft({ ...pinned, draft: { ...record.draft, recipient: 'other-user' } }), invalid);
  const old = { batchIndex: 0, digest: 'sha256:' + 'b'.repeat(64), count: 2 };
  assert.deepEqual(migrationManifestEntry(old), old);
});

test('a standalone saved project pins its head and its strictly bounded chronological text history', () => {
  const saved = { ...record, id: 'saved-project:' + record.artifactId, originalTitle: record.draft.title,
    base: { savedAt: record.savedAt, payload: record.draft },
    history: [{ savedAt: '2026-09-03T15:00:00.000Z', body: 'First notes 🌱' },
      { savedAt: '2026-12-01T15:00:00.000Z', body: 'Revised notes' }] };
  assert.deepEqual(migrationProjectDraft(saved), saved);
  const { id, artifactId, savedAt, originalTitle, base, draft } = record;
  assert.equal(migrationDigest(migrationProjectDraft(record)), migrationDigest({ id, artifactId, savedAt, originalTitle, base, draft }));
  assert.throws(() => migrationProjectDraft({ ...record, history: [] }), invalid);
  assert.throws(() => migrationProjectDraft({ ...saved, base: null }), invalid);
  assert.throws(() => migrationProjectDraft({ ...saved, draft: { ...saved.draft, status: 'draft' } }), invalid);
  assert.throws(() => migrationProjectDraft({ ...saved, history: saved.history.toReversed() }), invalid);
  assert.throws(() => migrationProjectDraft({ ...saved, history: [{ ...saved.history[0], savedAt: '2027-01-01T00:00:00.000Z' }] }), invalid);
  assert.throws(() => migrationProjectDraft({ ...saved, history: [{ ...saved.history[0], sharedWith: ['recipient'] }] }), invalid);
  assert.throws(() => migrationProjectDraft({ ...saved, history: [{ ...saved.history[0], body: '\ud800' }] }), invalid);
  assert.throws(() => migrationProjectDraft({ ...saved, history: Array(13).fill({ ...saved.history[0], body: 'a'.repeat(16384) }) }), invalid);
  assert.throws(() => migrationProjectDraft({ ...saved, history: Array(101).fill(saved.history[0]) }), invalid);
  assert.deepEqual(migrationProjectQuery({ workspaceId: 'personal-owner', artifacts: 'artifact-1,artifact-2' }),
    { workspaceId: 'personal-owner', artifactIds: ['artifact-1', 'artifact-2'] });
  assert.throws(() => migrationProjectQuery({ workspaceId: 'personal-owner', artifacts: 'artifact-1,artifact-1' }), invalid);
});

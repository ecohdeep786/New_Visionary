const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { reportBytes, reportExportCommand, reportExportQuery } =
  require('../upstream/backend/dist/src/organization/organization-export.contract.js');
const { GcsPrivateJsonExports, maxOrganizationExportBytes } =
  require('../upstream/backend/dist/src/privacycore/privacy-export.gcs.js');

const snapshotId = randomUUID();
const exportId = 'd'.repeat(64);
const report = {
  id: snapshotId, cohortId: null, cohortName: null, period: 7, source: 'curriculum', sourceRevision: 'c'.repeat(64),
  periodStart: new Date('2026-12-03T00:00:00.000Z'), capturedAt: new Date('2026-12-09T12:00:00.000Z'),
  metrics: { activeCohorts: 1, activeAssignments: 2, cohortMembers: null, cohortChanges: 0, assigned: 1, withdrawn: 0,
    privateName: 'synthetic hidden field' },
  activity: Array.from({length: 7}, (_, offset) => ({ day: '2026-12-0' + (9 - offset), cohortChanges: 0,
    assigned: offset ? 0 : 1, withdrawn: 0, internalUid: 'synthetic-hidden-identity' })),
};

test('report export requests identify one saved snapshot and a replayable command', () => {
  const commandId = randomUUID();
  assert.deepEqual(reportExportCommand({ version: 1, snapshotId, commandId }), { snapshotId, commandId });
  assert.equal(reportExportQuery({ snapshotId }), snapshotId);
  assert.throws(() => reportExportCommand({ version: 1, snapshotId, commandId, objectName: 'explicit-bucket-key' }),
    error => error.getStatus() === 400);
});

test('archive bytes are reproducible, retain suppression and disclose only the pinned metrics', () => {
  const first = reportBytes(exportId, 'workspace-fixture', report);
  assert.deepEqual(first, reportBytes(exportId, 'workspace-fixture', report));
  const decoded = JSON.parse(first);
  assert.equal(decoded.sourceRevision, report.sourceRevision);
  assert.equal(decoded.snapshotId, snapshotId);
  assert.equal(decoded.metrics.cohortMembers, null);
  assert.ok(!first.includes('synthetic-hidden-identity') && !first.includes('synthetic hidden field'));
  assert.throws(() => reportBytes(exportId, 'workspace-fixture', { ...report, metrics: { ...report.metrics, cohortMembers: 3 } }));
  assert.throws(() => reportBytes(exportId, 'workspace-fixture', { ...report, activity: report.activity.slice(1) }));
});

test('organization exports use a dedicated object prefix, cap and generation-pinned integrity check', async () => {
  const bytes = reportBytes(exportId, 'workspace-fixture', report);
  const digest = createHash('sha256').update(bytes).digest('hex');
  const name = 'organization-exports/v1/' + exportId + '.json';
  let malformed = false;
  const store = new GcsPrivateJsonExports('synthetic-private-exports', async () => 'fixture-token', async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer fixture-token');
    if (options.method === 'POST') {
      assert.equal(url.searchParams.get('ifGenerationMatch'), '0');
      assert.ok(options.body.includes(name));
      return Response.json({ bucket: 'synthetic-private-exports', name, generation: '7', contentType: 'application/json',
        size: bytes.length, metadata: { sha256: digest } });
    }
    assert.ok(url.pathname.endsWith(encodeURIComponent(name)));
    assert.equal(url.searchParams.get('generation'), '7');
    assert.equal(url.searchParams.get('ifGenerationMatch'), '7');
    return new Response(malformed ? Buffer.alloc(bytes.length) : bytes);
  }, 'organization');
  const artifact = await store.put(exportId, bytes);
  assert.deepEqual(await store.read(exportId, artifact), bytes);
  await assert.rejects(store.put(exportId, Buffer.alloc(maxOrganizationExportBytes + 1)));
  malformed = true;
  await assert.rejects(store.read(exportId, artifact), /integrity/);
});

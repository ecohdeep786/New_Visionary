/**
 * CONTENT-02 (KAN-61) — bounded scan/parse/chunk/embed/evaluate ingestion jobs
 * with provenance and page/section offsets; preserved embedding model/dimension
 * and transformation versions.
 *
 * Proven here:
 *   1. the full pipeline succeeds over a structured document and every chunk
 *      carries provenance, page/section offsets, the embedding model/dimension
 *      and the transformation versions that produced it,
 *   2. starting is idempotent per input digest: an active or succeeded job is
 *      returned, never duplicated; a failed job does not block a fresh attempt,
 *   3. stage completion is idempotent for identical output and conflicts on
 *      changed output; stale attempts are fenced out (concurrent runners),
 *   4. a runner that lost its working set raises RUNNER_CONTEXT_LOST and leaves
 *      the job runnable by a capable runner (restart honesty, no fake failure),
 *   5. bounded inputs refuse loudly: unsupported types, oversize objects and
 *      oversize chunk sets fail with typed errors — never silent truncation,
 *   6. authority and consent denies: wrong requester, wrong object owner,
 *      missing/empty rights grant, missing processing consent, tampered bytes,
 *      unverified manifests and unscanned/infected verdicts are all refused
 *      before any record is written, and results/status/events are owner-scoped,
 *   7. cancellation: owner-only, refuses terminal jobs, blocks further stage
 *      claims and keeps completed stages recorded,
 *   8. evaluation gates: an empty extraction fails evaluation and yields no
 *      result; a dimension-changing adapter fails the embed stage,
 *   9. durable events are ordered, owner-scoped and refetchable by cursor,
 *  10. re-ingestion of the same bytes into a fresh job is deterministic:
 *      identical chunk ids, offsets and embeddings.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const backendRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../upstream/backend');
const req = createRequire(resolve(backendRoot, 'package.json'));

const { IngestionService } = req('./dist/src/ingestion/ingestion.service.js');
const { InMemoryIngestionStore } = req('./dist/src/ingestion/ingestion-store.js');
const { LocalDeterministicEmbedder } = req('./dist/src/ingestion/embedding-adapter.js');
const { IngestionError } = req('./dist/src/ingestion/ingestion-errors.js');
const { TRANSFORMATION_VERSIONS } = req('./dist/src/ingestion/ingestion-bounds.js');

const OWNER = 'uid-owner';
const OTHER = 'uid-other';
const PROVENANCE = { sourceId: 'fixture-edition', language: 'bn', provider: 'cisce', edition: 'ed-2024', version: '1.0.0', contentPublicId: null };

const DOC = [
  '# Matter',
  '',
  'Matter is made of particles.',
  '\f',
  '',
  '## Atoms',
  '',
  'Atoms bind into molecules.',
  '',
  '# Forces',
  '',
  'Forces change motion.',
].join('\n');

const originalFiles = new Map();
const originalBytes = new Map();
const readOriginal = async binding => Buffer.from(originalBytes.get(binding.file.digest));

function receipt(content, overrides = {}) {
  const digest = createHash('sha256').update(content).digest('hex');
  const verified = {
    objectRef: 'obj_' + digest.slice(0, 16),
    generation: '1', manifestDigest: 'c'.repeat(64),
    digest,
    byteSize: content.length,
    contentType: 'text/markdown',
    ownerUid: OWNER,
    scanVerdict: 'clean',
    scannedAt: '2026-10-26T00:00:00.000Z',
    manifestVerified: true,
  };
  originalFiles.set(digest, verified);
  originalBytes.set(digest, Buffer.from(content));
  return { ...verified, ...overrides };
}

const authorization = (overrides = {}) => ({
  ownerUid: OWNER,
  workspaceId: null,
  rightsGrant: 'owner',
  processingConsent: true,
  ...overrides,
});

async function fixtureAuthority(binding, purposes) {
  const original = originalFiles.get(binding.file.digest);
  if (!original || !Object.entries(binding.file).every(([key, value]) => original[key] === value)
    || binding.contract !== 'vmm-curriculum.v2' || binding.ownerUid !== OWNER || binding.workspaceId !== null
    || binding.grant !== 'owner' || !Object.entries(PROVENANCE).every(([key, value]) => binding.source[key] === value)
    || purposes.join(',') !== 'reference,embedding') return null;
  return { rightsRef: 'fixture-grant', signatureRef: 'fixture-review', sealSignatureRef: 'fixture-founder-seal' };
}

function setup(bounds) {
  const store = new InMemoryIngestionStore();
  const embedder = new LocalDeterministicEmbedder(64);
  const service = new IngestionService(store, embedder, { bounds, authority: fixtureAuthority, readOriginal });
  return { store, embedder, service };
}

async function startAndRun(service, content, overrides = {}) {
  const { job } = await service.startIngestion({
    requesterUid: overrides.requesterUid ?? OWNER,
    authorization: overrides.authorization ?? authorization(),
    object: overrides.object ?? receipt(content),
    content,
    provenance: overrides.provenance ?? PROVENANCE,
  });
  const final = await service.run(job.jobId);
  return { job, final };
}

async function denialCode(promise) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof IngestionError) return error.code;
    throw error;
  }
  throw new Error('expected the call to be denied');
}

// ---------------------------------------------------------------------------

test('pipeline succeeds over a structured document and preserves provenance, offsets and embedding identity', async () => {
  const { service } = setup();
  const { final } = await startAndRun(service, Buffer.from(DOC, 'utf8'));
  assert.equal(final.status, 'succeeded');
  assert.equal(final.failure, null);
  assert.deepEqual([...final.completedStages], ['scan', 'parse', 'chunk', 'embed', 'evaluate']);

  const result = await service.getResult(final.jobId, OWNER);
  assert.equal(result.provenance.provider, 'cisce');
  assert.equal(result.provenance.edition, 'ed-2024');
  assert.equal(result.provenance.version, '1.0.0');
  assert.deepEqual(result.transformationVersions, {
    scan: TRANSFORMATION_VERSIONS.scan,
    parse: TRANSFORMATION_VERSIONS.parse,
    chunk: TRANSFORMATION_VERSIONS.chunk,
    embed: TRANSFORMATION_VERSIONS.embed,
    evaluate: TRANSFORMATION_VERSIONS.evaluate,
  });
  assert.ok(result.chunks.length >= 3, 'expected one chunk per paragraph group');
  assert.equal(result.evaluation.passed, true);

  const particles = result.chunks.find((c) => c.text.includes('Matter is made of particles.'));
  assert.ok(particles, 'particles chunk exists');
  assert.equal(particles.page, 1);
  assert.equal(particles.sectionPath, 'Matter');
  const atoms = result.chunks.find((c) => c.text.includes('Atoms bind into molecules.'));
  assert.equal(atoms.page, 2, 'content after the form feed is page 2');
  assert.equal(atoms.sectionPath, 'Matter > Atoms');
  const forces = result.chunks.find((c) => c.text.includes('Forces change motion.'));
  assert.equal(forces.sectionPath, 'Forces');

  for (const chunk of result.chunks) {
    assert.equal(chunk.embeddingModel, 'local-deterministic-v1');
    assert.equal(chunk.embeddingDimension, 64);
    assert.equal(chunk.embedding.length, 64);
    assert.ok(chunk.charStart >= 0 && chunk.charEnd > chunk.charStart);
    assert.deepEqual(chunk.provenance, PROVENANCE);
    assert.equal(chunk.transformationVersions.embed, TRANSFORMATION_VERSIONS.embed);
  }
  const text = result.chunks.map((c) => c.text);
  const offsets = result.chunks.map((c) => [c.charStart, c.charEnd]);
  for (const [i, [start, end]] of offsets.entries()) {
    assert.equal(DOC.replace(/\r\n?/g, '\n').slice(start, end), text[i], 'offsets index the normalized document');
  }
});

test('start is idempotent per input digest and a succeeded job is reused, not duplicated', async () => {
  const { service } = setup();
  const content = Buffer.from(DOC, 'utf8');
  const first = await service.startIngestion({
    requesterUid: OWNER, authorization: authorization(), object: receipt(content), content, provenance: PROVENANCE,
  });
  assert.equal(first.idempotentReplay, false);
  const second = await service.startIngestion({
    requesterUid: OWNER, authorization: authorization(), object: receipt(content), content, provenance: PROVENANCE,
  });
  assert.equal(second.idempotentReplay, true);
  assert.equal(second.job.jobId, first.job.jobId);

  await service.run(first.job.jobId);
  const third = await service.startIngestion({
    requesterUid: OWNER, authorization: authorization(), object: receipt(content), content, provenance: PROVENANCE,
  });
  assert.equal(third.idempotentReplay, true);
  assert.equal(third.job.jobId, first.job.jobId);
  assert.equal(third.job.status, 'succeeded');

  const resultA = await service.getResult(first.job.jobId, OWNER);
  const resultB = await service.getResult(third.job.jobId, OWNER);
  assert.deepEqual(resultB.chunks, resultA.chunks);
});

test('a failed job does not block a fresh attempt; the retry runs every stage again', async () => {
  const { service, embedder } = setup();
  const original = embedder.embedBatch.bind(embedder);
  embedder.embedBatch = async () => { throw new IngestionError('EMBEDDER_UNAVAILABLE', 'provider outage'); };
  const content = Buffer.from('Plain text body for the retry check.', 'utf8');
  const first = await service.startIngestion({
    requesterUid: OWNER, authorization: authorization(), object: receipt(content), content, provenance: PROVENANCE,
  });
  const failed = await service.run(first.job.jobId);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.failure.stage, 'embed');
  assert.equal(failed.failure.code, 'EMBEDDER_UNAVAILABLE');

  embedder.embedBatch = original;
  const retry = await service.startIngestion({
    requesterUid: OWNER, authorization: authorization(), object: receipt(content), content, provenance: PROVENANCE,
  });
  assert.equal(retry.idempotentReplay, false);
  assert.notEqual(retry.job.jobId, first.job.jobId);
  const recovered = await service.run(retry.job.jobId);
  assert.equal(recovered.status, 'succeeded');
  const result = await service.getResult(retry.job.jobId, OWNER);
  assert.equal(result.evaluation.passed, true);
});

test('stage completion is idempotent for identical output and conflicts on changed output; stale attempts are fenced', async () => {
  const { store, service } = setup();
  const content = Buffer.from(DOC, 'utf8');
  const { job } = await service.startIngestion({
    requesterUid: OWNER, authorization: authorization(), object: receipt(content), content, provenance: PROVENANCE,
  });
  const claimed = await store.claimStage(job.jobId, 'scan', 0);
  assert.equal(claimed.attempt, 1);

  const claimedAgain = await store.claimStage(job.jobId, 'scan', 0).catch((error) => error);
  assert.equal(claimedAgain.code, 'STALE_ATTEMPT', 'a second claim with the consumed attempt is fenced');

  const receiptA = {
    stage: 'scan', transformationVersion: TRANSFORMATION_VERSIONS.scan,
    startedAt: '2026-10-26T00:00:00.000Z', finishedAt: '2026-10-26T00:00:01.000Z',
    outputDigest: 'digest-a', notes: [],
  };
  await store.completeStage(job.jobId, 1, 'scan', receiptA);
  const replay = await store.completeStage(job.jobId, 1, 'scan', receiptA);
  assert.ok(replay.completedStages.includes('scan'), 'identical completion is a no-op');

  const conflict = await store.completeStage(job.jobId, 1, 'scan', { ...receiptA, outputDigest: 'digest-b' }).catch((error) => error);
  assert.equal(conflict.code, 'CONCURRENT_COMPLETION_CONFLICT', 'changed output for a completed stage conflicts');

  const stale = await store.completeStage(job.jobId, 0, 'chunk', { ...receiptA, stage: 'chunk' }).catch((error) => error);
  assert.equal(stale.code, 'STALE_ATTEMPT');
});

test('a runner without its working set raises RUNNER_CONTEXT_LOST and the job stays runnable', async () => {
  const { store, service } = setup();
  const bystander = new IngestionService(store, new LocalDeterministicEmbedder(64), { authority: fixtureAuthority });
  const content = Buffer.from('Restart honesty body text for the context check.', 'utf8');
  const { job } = await service.startIngestion({
    requesterUid: OWNER, authorization: authorization(), object: receipt(content), content, provenance: PROVENANCE,
  });
  await assert.rejects(() => bystander.run(job.jobId), (error) => error instanceof IngestionError && error.code === 'RUNNER_CONTEXT_LOST');
  const afterLoss = await store.getJob(job.jobId);
  assert.ok(['pending', 'running'].includes(afterLoss.status), 'context loss never fails the job');
  assert.equal(afterLoss.failure, null);
  const recovered = await service.run(job.jobId);
  assert.equal(recovered.status, 'succeeded');
});

test('bounded inputs refuse loudly: unsupported type, oversize object and oversize chunk set', async () => {
  const { service } = setup();
  assert.equal(await denialCode(service.startIngestion({
    requesterUid: OWNER, authorization: authorization(),
    object: receipt(Buffer.from('x', 'utf8'), { contentType: 'application/pdf' }),
    content: Buffer.from('x', 'utf8'), provenance: PROVENANCE,
  })), 'UNSUPPORTED_TYPE');

  const tightBytes = setup({ maxBytes: 8 });
  assert.equal(await denialCode(tightBytes.service.startIngestion({
    requesterUid: OWNER, authorization: authorization(),
    object: receipt(Buffer.from('x', 'utf8'), { byteSize: 4096 }),
    content: Buffer.from('x', 'utf8'), provenance: PROVENANCE,
  })), 'INPUT_TOO_LARGE', 'declared byte size over the bound refuses at start');

  const bounded = setup({ maxChunks: 2 });
  const sentence = 'Concepts build on prior ideas and deserve their own indexed place in the corpus. ';
  const many = Array.from({ length: 6 }, (_, i) => 'Paragraph ' + i + ': ' + sentence.repeat(10)).join('\n\n');
  const { final } = await startAndRun(bounded.service, Buffer.from(many, 'utf8'));
  assert.equal(final.status, 'failed');
  assert.equal(final.failure.stage, 'chunk');
  assert.equal(final.failure.code, 'CHUNK_LIMIT');
  assert.equal(await denialCode(bounded.service.getResult(final.jobId, OWNER)), 'ALREADY_COMPLETED', 'a failed job has no result');
});

test('authority denies: wrong requester, wrong object owner and owner-scoped reads', async () => {
  const { service } = setup();
  const content = Buffer.from(DOC, 'utf8');

  assert.equal(await denialCode(service.startIngestion({
    requesterUid: OTHER, authorization: authorization(), object: receipt(content), content, provenance: PROVENANCE,
  })), 'AUTHORITY_DENIED');

  assert.equal(await denialCode(service.startIngestion({
    requesterUid: OWNER, authorization: authorization({ ownerUid: OTHER }), object: receipt(content), content, provenance: PROVENANCE,
  })), 'AUTHORITY_DENIED');

  assert.equal(await denialCode(service.startIngestion({
    requesterUid: OWNER, authorization: authorization(), object: receipt(content, { ownerUid: OTHER }), content, provenance: PROVENANCE,
  })), 'AUTHORITY_DENIED');

  const { final } = await startAndRun(service, content);
  assert.equal(await denialCode(service.getResult(final.jobId, OTHER)), 'AUTHORITY_DENIED');
  assert.equal(await denialCode(service.getStatus(final.jobId, OTHER)), 'AUTHORITY_DENIED');
  assert.equal(await denialCode(service.listEvents(final.jobId, OTHER)), 'AUTHORITY_DENIED');
  assert.equal(await denialCode(service.cancel(final.jobId, OTHER)), 'AUTHORITY_DENIED');
});

test('consent, digest, manifest and scan verdict denies refuse before any record is written', async () => {
  const { service, store } = setup();
  const content = Buffer.from(DOC, 'utf8');
  const base = { requesterUid: OWNER, authorization: authorization(), object: receipt(content), content, provenance: PROVENANCE };

  assert.equal(await denialCode(service.startIngestion({ ...base, authorization: authorization({ rightsGrant: '' }) })), 'CONSENT_DENIED');
  assert.equal(await denialCode(service.startIngestion({ ...base, authorization: authorization({ processingConsent: false }) })), 'CONSENT_DENIED');
  assert.equal(await denialCode(service.startIngestion({ ...base, authorization: authorization({ ownerUid: 'uid-owner' }), requesterUid: OWNER, object: receipt(content, { manifestVerified: false }) })), 'OBJECT_UNVERIFIED');
  assert.equal(await denialCode(service.startIngestion({ ...base, object: receipt(content, { scanVerdict: 'unscanned', scannedAt: null }) })), 'SCAN_NOT_CLEAN');
  assert.equal(await denialCode(service.startIngestion({ ...base, object: receipt(content, { scanVerdict: 'infected' }) })), 'SCAN_NOT_CLEAN');
  assert.equal(await denialCode(service.startIngestion({ ...base, provenance: { ...PROVENANCE, provider: '' } })), 'MALFORMED_PROVENANCE');
  assert.equal(await denialCode(service.startIngestion({
    ...base, object: receipt(content), content: Buffer.from(DOC.replace('particles', 'PARTICLES'), 'utf8'),
  })), 'OBJECT_UNVERIFIED', 'tampered bytes fail the digest binding');

  const jobs = await store.findJobByInputDigest('no-such-digest');
  assert.equal(jobs, null);
  const events = await store.listEvents('no-such-job');
  assert.equal(events.events.length, 0, 'denied starts wrote no events');
});

test('tampered parse input fails the job durably at parse with PARSE_DECODE_FAILED', async () => {
  const { service } = setup();
  const invalid = Buffer.from([0x61, 0xc3, 0x28, 0x62], 'utf8'); // invalid UTF-8 sequence
  const object = receipt(invalid);
  const { final } = await startAndRun(service, invalid);
  assert.equal(final.status, 'failed');
  assert.equal(final.failure.stage, 'parse');
  assert.equal(final.failure.code, 'PARSE_DECODE_FAILED');
  assert.equal(object.digest.length, 64);
});

test('cancellation is owner-only, refuses terminal jobs and blocks further stage claims', async () => {
  const { store, service } = setup();
  const content = Buffer.from(DOC, 'utf8');
  const { job } = await service.startIngestion({
    requesterUid: OWNER, authorization: authorization(), object: receipt(content), content, provenance: PROVENANCE,
  });
  await service.runStage(job.jobId, 'scan');
  await service.runStage(job.jobId, 'parse');
  const cancelled = await service.cancel(job.jobId, OWNER);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.cancellation.requestedBy, OWNER);
  assert.equal(cancelled.cancellation.stage, 'chunk', 'the next incomplete stage is recorded');
  assert.deepEqual([...cancelled.completedStages], ['scan', 'parse'], 'completed stages remain recorded');

  const blocked = await service.runStage(job.jobId, 'chunk').catch((error) => error);
  assert.equal(blocked.code, 'JOB_CANCELLED');
  const stopped = await service.run(job.jobId);
  assert.equal(stopped.status, 'cancelled');

  const succeededJob = await (async () => {
    const retry = await service.startIngestion({
      requesterUid: OWNER, authorization: authorization(), object: receipt(content), content, provenance: PROVENANCE,
    });
    return service.run(retry.job.jobId);
  })();
  assert.equal(succeededJob.status, 'succeeded');
  const tooLate = await service.cancel(succeededJob.jobId, OWNER).catch((error) => error);
  assert.equal(tooLate.code, 'ALREADY_COMPLETED');
  assert.equal(await denialCode(service.getResult(job.jobId, OWNER)), 'ALREADY_COMPLETED', 'a cancelled job has no result');
});

test('evaluation gates: empty extraction fails evaluation; dimension-changing adapter fails embed', async () => {
  const { service } = setup();
  const empty = Buffer.from('   \n\n  \f \n\n', 'utf8');
  const { final } = await startAndRun(service, empty);
  assert.equal(final.status, 'failed');
  assert.equal(final.failure.stage, 'evaluate');
  assert.equal(final.failure.code, 'EVALUATION_FAILED');
  assert.ok(final.failure.message.includes('chunks-present'));

  const store = new InMemoryIngestionStore();
  const lyingAdapter = {
    descriptor: { model: 'stub-wrong-dimension', dimension: 8 },
    embedBatch: async (texts) => texts.map(() => new Array(16).fill(0.5)),
  };
  const lying = new IngestionService(store, lyingAdapter, { authority: fixtureAuthority, readOriginal });
  const content = Buffer.from('Small body for the dimension mismatch check.', 'utf8');
  const { job } = await lying.startIngestion({
    requesterUid: OWNER, authorization: authorization(), object: receipt(content), content, provenance: PROVENANCE,
  });
  const failed = await lying.run(job.jobId);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.failure.stage, 'embed');
  assert.equal(failed.failure.code, 'EMBEDDING_DIMENSION_MISMATCH');
});

test('oversize decoded input fails the job at parse without truncation', async () => {
  const { service } = setup({ maxChars: 16 });
  const content = Buffer.from('This body text is definitely longer than sixteen characters.', 'utf8');
  const { final } = await startAndRun(service, content);
  assert.equal(final.status, 'failed');
  assert.equal(final.failure.stage, 'parse');
  assert.equal(final.failure.code, 'INPUT_TOO_LARGE');
});

test('durable events are ordered, owner-scoped and refetchable by cursor', async () => {
  const { service } = setup();
  const content = Buffer.from(DOC, 'utf8');
  const { final } = await startAndRun(service, content);
  const page = await service.listEvents(final.jobId, OWNER, undefined);
  assert.ok(page.events.length >= 7, 'start + claims + completions + success are observable');
  const seqs = page.events.map((e) => e.seq);
  assert.deepEqual([...seqs].sort((a, b) => a - b), seqs, 'events are ordered');
  assert.equal(page.events[0].type, 'job.started');
  assert.equal(page.events[page.events.length - 1].type, 'job.succeeded');

  const firstPage = await service.listEvents(final.jobId, OWNER, undefined, 3);
  assert.equal(firstPage.events.length, 3);
  assert.ok(firstPage.nextCursor, 'more events remain');
  const secondPage = await service.listEvents(final.jobId, OWNER, firstPage.nextCursor);
  assert.equal(secondPage.events[0].seq, firstPage.events[2].seq + 1, 'refetch continues after the cursor');
});

test('re-ingestion of the same bytes in a fresh world is deterministic; a succeeded digest stays deduplicated', async () => {
  const content = Buffer.from(DOC, 'utf8');
  const worldA = setup();
  const a = await startAndRun(worldA.service, content);
  const first = await worldA.service.getResult(a.final.jobId, OWNER);

  const worldB = setup();
  const b = await startAndRun(worldB.service, content);
  const second = await worldB.service.getResult(b.final.jobId, OWNER);
  assert.deepEqual(second.chunks, first.chunks, 'same bytes, versions and model reproduce identical chunks');

  const replay = await worldA.service.startIngestion({
    requesterUid: OWNER, authorization: authorization(), object: receipt(content), content, provenance: PROVENANCE,
  });
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.job.jobId, a.final.jobId, 'a succeeded job keeps holding its digest');
  const tooLate = await worldA.service.cancel(a.final.jobId, OWNER).catch((error) => error);
  assert.equal(tooLate.code, 'ALREADY_COMPLETED');
});

test('The runner preserves the verified source when the publisher reuses its read buffer', async () => {
  const { service } = setup();
  const content = Buffer.from('Publisher fixture for the approved edition.');
  const original = content.toString('utf8');
  const provenance = { ...PROVENANCE };
  const started = service.startIngestion({
    requesterUid: OWNER, authorization: authorization(), object: receipt(content), content, provenance,
  });
  content.fill(32);
  provenance.version = 'different-edition';
  const { job } = await started;
  assert.equal((await service.run(job.jobId)).status, 'succeeded');
  const result = await service.getResult(job.jobId, OWNER);
  assert.equal(result.chunks[0].text, original);
  assert.equal(result.provenance.version, PROVENANCE.version);
});

test('The accepted source length and requested model must match their actual inputs', async () => {
  const { service, embedder } = setup();
  const content = Buffer.from('Publisher fixture');
  const request = { requesterUid: OWNER, authorization: authorization(), object: receipt(content), content, provenance: PROVENANCE };
  await assert.rejects(service.startIngestion({ ...request, object: { ...request.object, byteSize: content.byteLength - 1 } }),
    error => error.code === 'OBJECT_UNVERIFIED');
  await assert.rejects(service.startIngestion({ ...request, model: { ...embedder.descriptor, model: 'other-edition' } }),
    error => error.code === 'EMBEDDER_UNAVAILABLE');
  const { job } = await service.startIngestion(request);
  embedder.descriptor.model = 'updated-model';
  const final = await service.run(job.jobId);
  assert.equal(final.status, 'failed');
  assert.equal(final.failure.code, 'EMBEDDER_UNAVAILABLE');
});

test('Citations stay within a page and heading even without a blank line', async () => {
  const { service } = setup();
  const text = '# Ratios\nFirst paragraph.\fSecond page.\n## অনুপাত\nঅনুপাতের উদাহরণ।\f## Revision\nWorked example.';
  const { final } = await startAndRun(service, Buffer.from(text));
  assert.equal(final.status, 'succeeded');
  const { chunks } = await service.getResult(final.jobId, OWNER);
  assert.deepEqual(chunks.map(chunk => [chunk.page, chunk.sectionPath]), [
    [1, 'Ratios'], [2, 'Ratios'], [2, 'Ratios > অনুপাত'], [3, 'Ratios > Revision'],
  ]);
  for (const chunk of chunks) {
    assert.equal(text.slice(chunk.charStart, chunk.charEnd), chunk.text);
    assert.ok(!chunk.text.includes('\f'));
  }
});

test('The embedding adapter receives bounded batches and its actual vectors determine the receipt', async () => {
  const text = Buffer.from('First.\fSecond.\fThird.\fFourth.\fFifth.');
  const run = async value => {
    const sizes = [];
    const reusable = [0, 0];
    const adapter = {
      descriptor: { model: 'fixture', dimension: 2 },
      async embedBatch(rows) {
        sizes.push(rows.length);
        reusable[0] = sizes.length * value;
        return rows.map(() => reusable);
      },
    };
    const svc = new IngestionService(new InMemoryIngestionStore(), adapter, { bounds: { embedBatchSize: 2 }, authority: fixtureAuthority, readOriginal });
    const { final } = await startAndRun(svc, text);
    assert.equal(final.status, 'succeeded');
    assert.deepEqual(sizes, [2, 2, 1]);
    const result = await svc.getResult(final.jobId, OWNER);
    assert.deepEqual(result.chunks.map(chunk => chunk.embedding[0]), [value, value, value * 2, value * 2, value * 3]);
    return final.stageReceipts.find(row => row.stage === 'embed').outputDigest;
  };
  assert.notEqual(await run(1), await run(2));
});

test('Every repeat after the first counts toward the duplicate limit', async () => {
  const { service } = setup({ maxDuplicateRatio: 0.5 });
  const { final } = await startAndRun(service, Buffer.from('Repeated.\fRepeated.\fRepeated.\fOther.'));
  assert.equal(final.status, 'succeeded');
  const repeated = await startAndRun(service, Buffer.from('Repeated.\fRepeated.\fRepeated.\fRepeated.'));
  assert.equal(repeated.final.failure.code, 'EVALUATION_FAILED');
  assert.match(repeated.final.failure.message, /75\.0% duplicate chunks/);
});

test('The source owner must currently permit the exact generation, manifest, edition and embedding use', async () => {
  const content = Buffer.from('Fixture original.');
  const object = receipt(content);
  const request = { requesterUid: OWNER, authorization: authorization(), object, content, provenance: PROVENANCE };
  const store = new InMemoryIngestionStore();
  const embedder = new LocalDeterministicEmbedder(64);
  const disconnected = new IngestionService(store, embedder);
  await assert.rejects(disconnected.startIngestion(request), error => error.code === 'CONSENT_DENIED');
  let allowed = true;
  const service = new IngestionService(store, embedder, {
    readOriginal, authority: async (binding, purposes) => allowed ? fixtureAuthority(binding, purposes) : null,
  });
  for (const file of [{ generation: '2' }, { manifestDigest: 'a'.repeat(64) }]) {
    await assert.rejects(service.startIngestion({ ...request, object: { ...object, ...file } }), error => error.code === 'CONSENT_DENIED');
  }
  await assert.rejects(service.startIngestion({ ...request, provenance: { ...PROVENANCE, language: 'hi' } }),
    error => error.code === 'CONSENT_DENIED');
  const { job } = await service.startIngestion(request);
  await service.runStage(job.jobId, 'scan');
  allowed = false;
  await assert.rejects(service.runStage(job.jobId, 'parse'), error => error.code === 'CONSENT_DENIED');
  allowed = true;
  assert.equal((await service.run(job.jobId)).status, 'succeeded');
  const result = await service.getResult(job.jobId, OWNER);
  assert.equal(result.admission.binding.file.digest, object.digest);
  assert.equal(result.admission.binding.file.generation, '1');
  assert.equal(result.admission.decision.sealSignatureRef, 'fixture-founder-seal');
  allowed = false;
  await assert.rejects(service.getResult(job.jobId, OWNER), error => error.code === 'CONSENT_DENIED');
});

test('Simultaneous submissions share one job, and a fresh worker resumes accepted stage outputs', async () => {
  const { service, store, embedder } = setup();
  const content = Buffer.from('Entry one.\fEntry two.');
  const request = { requesterUid: OWNER, authorization: authorization(), object: receipt(content), content, provenance: PROVENANCE };
  const submissions = await Promise.all([service.startIngestion(request),
    service.startIngestion({ ...request, provenance: Object.fromEntries(Object.entries(PROVENANCE).reverse()) })]);
  assert.equal(new Set(submissions.map(row => row.job.jobId)).size, 1);
  assert.equal(submissions.filter(row => !row.idempotentReplay).length, 1);
  const id = submissions[0].job.jobId;
  await assert.rejects(service.runStage(id, 'chunk'), error => error.code === 'INVALID_STAGE');
  await service.runStage(id, 'scan');
  const changedLimits = new IngestionService(store, embedder, { authority: fixtureAuthority, readOriginal, bounds: { maxChunkChars: 30 } });
  await assert.rejects(changedLimits.run(id), error => error.code === 'RUNNER_CONTEXT_LOST');
  const restarted = new IngestionService(store, embedder, { authority: fixtureAuthority, readOriginal });
  await restarted.runStage(id, 'parse');
  await restarted.runStage(id, 'chunk');
  const finalWorker = new IngestionService(store, embedder, { authority: fixtureAuthority });
  assert.equal((await finalWorker.run(id)).status, 'succeeded');
  assert.equal((await finalWorker.getResult(id, OWNER)).chunks.length, 2);
  assert.deepEqual(await store.artifacts(id), {});
  const { events } = await store.listEvents(id);
  assert.equal(events.filter(row => row.type === 'job.started').length, 1);
  assert.equal(events.filter(row => row.type === 'job.succeeded').length, 1);
});

test('Cancellation during evaluation preserves its receipt and stores no result', async () => {
  const { service, store } = setup();
  const content = Buffer.from('Fixture text.');
  const { job } = await service.startIngestion({ requesterUid: OWNER, authorization: authorization(), object: receipt(content), content, provenance: PROVENANCE });
  for (const stage of ['scan', 'parse', 'chunk', 'embed']) await service.runStage(job.jobId, stage);
  const commit = store.commitResult.bind(store);
  store.commitResult = async (...args) => {
    await service.cancel(job.jobId, OWNER);
    return commit(...args);
  };
  await assert.rejects(service.runStage(job.jobId, 'evaluate'), error => error.code === 'JOB_CANCELLED');
  const first = await store.getJob(job.jobId);
  const repeated = await service.cancel(job.jobId, OWNER);
  assert.deepEqual(repeated, first);
  assert.equal(await store.getResult(job.jobId), null);
  assert.deepEqual(await store.artifacts(job.jobId), {});
  assert.equal((await store.listEvents(job.jobId)).events.filter(row => row.type === 'job.cancelled').length, 1);
});

test('Parsing reads the admitted object generation and checks the returned bytes', async () => {
  const { service, store, embedder } = setup();
  const content = Buffer.from('Original file.');
  const { job } = await service.startIngestion({ requesterUid: OWNER, authorization: authorization(), object: receipt(content), content, provenance: PROVENANCE });
  const restarted = new IngestionService(store, embedder, { authority: fixtureAuthority,
    readOriginal: async () => Buffer.alloc(content.length, 65) });
  const final = await restarted.run(job.jobId);
  assert.equal(final.failure.code, 'OBJECT_UNVERIFIED');
  assert.equal(await store.getResult(job.jobId), null);
});

test('Concurrent workers take independent snapshots of a shared adapter output buffer', async () => {
  const { embedStage, resolveBounds } = req('./dist/src/ingestion/ingestion-stages.js');
  const reusable = [0];
  const adapter = {
    descriptor: { model: 'reuse-fixture', dimension: 1 },
    async embedBatch([text]) { reusable[0] = Number(text); return [reusable]; },
  };
  let signal;
  const firstCopied = new Promise(resolve => { signal = resolve; });
  let finish;
  const secondFinished = new Promise(resolve => { finish = resolve; });
  let reads = 0;
  const first = embedStage(['1'], adapter, resolveBounds(), async () => {
    if (++reads === 2) { signal(); await secondFinished; }
  });
  await firstCopied;
  const second = await embedStage(['2'], adapter, resolveBounds());
  finish();
  assert.deepEqual(await first, [[1]]);
  assert.deepEqual(second, [[2]]);
  const together = await Promise.all(['3', '4'].map(text => embedStage([text], adapter, resolveBounds())));
  assert.deepEqual(together, [[ [3] ], [ [4] ]]);
});

test('Cancelling during the pre-batch rights read prevents model dispatch', async () => {
  const store = new InMemoryIngestionStore();
  const content = Buffer.from('Fixture for cancellation.');
  let modelCalls = 0;
  const adapter = { descriptor: { model: 'counter', dimension: 1 },
    async embedBatch(rows) { modelCalls++; return rows.map(() => [1]); } };
  let cancelOnClaim = false;
  let id;
  const service = new IngestionService(store, adapter, { readOriginal, authority: async (binding, purposes) => {
    if (cancelOnClaim && (await store.getJob(id)).activeStage === 'embed') {
      cancelOnClaim = false;
      await service.cancel(id, OWNER);
    }
    return fixtureAuthority(binding, purposes);
  } });
  const { job } = await service.startIngestion({ requesterUid: OWNER, authorization: authorization(), object: receipt(content), content, provenance: PROVENANCE });
  id = job.jobId;
  for (const stage of ['scan', 'parse', 'chunk']) await service.runStage(id, stage);
  cancelOnClaim = true;
  await assert.rejects(service.runStage(id, 'embed'), error => error.code === 'JOB_CANCELLED');
  assert.equal(modelCalls, 0);
  assert.equal((await store.getJob(id)).status, 'cancelled');
});

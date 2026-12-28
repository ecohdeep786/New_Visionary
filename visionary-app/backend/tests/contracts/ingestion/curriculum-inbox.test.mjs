import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(new URL('../../../upstream/backend/package.json', import.meta.url));
const {createCurriculumIngestion, InMemoryIngestionStore, LocalDeterministicEmbedder} = require('./dist/src/ingestion/index.js');
const seal = JSON.parse(readFileSync(new URL('./registry-seal.fixture.json', import.meta.url), 'utf8'));
const eligibility = JSON.parse(readFileSync(new URL('./registry-eligibility.fixture.json', import.meta.url), 'utf8'));
const bytes = Buffer.from('Disposable measure of a page.\n');

function fixture() {
  const row = seal.files[0];
  const bucket = 'disposable-inbox';
  const generation = '9007199254740993';
  const source = {sourceId: row.sourceId, language: 'English', provider: 'NCERT',
    edition: '2024 edition', version: 'fixture-v1', contentPublicId: null};
  const ownerUid = 'disposable-worker';
  const workspaceId = 'disposable-workspace';
  const request = {requesterUid: ownerUid, authorization: {ownerUid, workspaceId, rightsGrant: 'fixture-license', processingConsent: true},
    provenance: source, object: {objectRef: `gs://${bucket}/${row.objectName}`, generation, ownerUid,
      digest: row.sha256, byteSize: row.sizeBytes, contentType: 'text/markdown', manifestDigest: seal.manifestDigest,
      manifestVerified: true, scanVerdict: 'clean', scannedAt: seal.sealedAt}};
  const evidence = {manifest: structuredClone(seal), eligibility: structuredClone(eligibility), registryVersion: eligibility.registryVersion, founder: {manifestDigest: seal.manifestDigest,
    reviewerUid: seal.sealedBy, reviewerRole: 'founder', status: 'approved', signatureRef: seal.signatureRef},
    original: {...request.object, workspaceId}, permission: {ownerUid, workspaceId, grant: 'fixture-license', source: {...source},
      sha256: row.sha256, rightsRef: 'disposable-rights', signatureRef: 'disposable-review', reviewerUid: 'fixture-reviewer',
      status: 'approved', permissions: {reference: true, embedding: true}}};
  const state = {fetches: 0, tokens: 0, result: () => new Response(bytes)};
  const owners = {currentEvidence: async (_binding, uses) => {
    assert.deepEqual(uses, ['reference', 'embedding']);
    return structuredClone(evidence);
  }};
  const transport = async (url, options) => {
    state.fetches++;
    assert.equal(url.origin, 'https://storage.googleapis.com');
    assert.equal(url.pathname, '/storage/v1/b/disposable-inbox/o/' + encodeURIComponent(row.objectName));
    assert.equal(url.searchParams.get('generation'), generation);
    assert.equal(url.searchParams.get('ifGenerationMatch'), generation);
    assert.equal(url.searchParams.get('alt'), 'media');
    assert.equal(options.redirect, 'error');
    return state.result();
  };
  const store = new InMemoryIngestionStore();
  const worker = () => createCurriculumIngestion(store, new LocalDeterministicEmbedder(16), {
    bucket, owners, accessToken: async () => { state.tokens++; return 'disposable-token'; },
  }, transport);
  return {worker, request, evidence, state};
}

test('Python v2 envelope enters the canonical job store, resumes from the same object generation and stops serving on withdrawal', async () => {
  const {worker, request, evidence, state} = fixture();
  const {job} = await worker().startFromOriginal(request);
  const replay = await worker().startFromOriginal(request);
  assert.equal(replay.job.jobId, job.jobId);
  assert.equal(replay.idempotentReplay, true);
  assert.equal((await worker().run(job.jobId)).status, 'succeeded');
  const result = await worker().getResult(job.jobId, request.requesterUid);
  assert.equal(result.chunks[0].text.trim(), bytes.toString().trim());
  assert.deepEqual(result.provenance, request.provenance);
  assert.equal(state.fetches, 3);
  evidence.permission.permissions.embedding = false;
  await assert.rejects(worker().getResult(job.jobId, request.requesterUid), {code: 'CONSENT_DENIED'});
});

const mismatches = {
  'legacy manifest': e => { e.manifest.contract = 'vmm-curriculum.v1'; },
  'edited sibling file': e => { e.manifest.files[1].filename = 'edited.md'; },
  'sibling without embedding rights': e => {
    e.eligibility.readyForIngest = false;
    e.eligibility.allSourcesApproved = false;
    e.eligibility.unapprovedSourceIds = [e.manifest.files[1].sourceId];
  },
  'another envelope eligibility receipt': e => { e.eligibility.manifestDigest = '0'.repeat(64); },
  'stale catalog eligibility': e => { e.registryVersion++; },
  'eligibility for different uses': e => { e.eligibility.requiredUses = ['reference','ocr']; },
  'extra unsigned file field': e => { e.manifest.files[0].extra = true; },
  'signature from another founder': e => { e.founder.reviewerUid = 'different-founder'; },
  'changed signature': e => { e.founder.signatureRef = 'replaced'; },
  'withdrawn founder approval': e => { e.founder.status = 'withdrawn'; },
  'unscanned generation': e => { e.original.scanVerdict = 'unscanned'; },
  'other generation': e => { e.original.generation = '9007199254740992'; },
  'other storage owner': e => { e.original.ownerUid = 'other-owner'; },
  'other workspace grant': e => { e.permission.workspaceId = 'other-workspace'; },
  'other edition': e => { e.permission.source.edition = 'other-edition'; },
  'other source bytes': e => { e.permission.sha256 = '1'.repeat(64); },
  'reference without embedding': e => { e.permission.permissions.embedding = false; },
};
for (const [name, change] of Object.entries(mismatches)) {
  test(`refuses ${name} before requesting object credentials`, async () => {
    const {worker, request, evidence, state} = fixture();
    change(evidence);
    await assert.rejects(worker().startFromOriginal(request), {code: 'CONSENT_DENIED'});
    assert.equal(state.tokens, 0);
  });
}
test('refuses other buckets, unsupported source types and non-canonical generations before reading', async () => {
  for (const patch of [{objectRef:'gs://other/file'}, {generation:'1e4'}, {generation:'9223372036854775808'}, {contentType:'application/pdf'}]) {
    const {worker, request, state} = fixture();
    Object.assign(request.object, patch);
    await assert.rejects(worker().startFromOriginal(request));
    assert.equal(state.tokens, 0);
  }
});
test('changed, truncated and oversized bytes cannot start an ingestion job', async () => {
  for (const data of [Buffer.alloc(bytes.length), bytes.subarray(1), Buffer.concat([bytes, bytes])]) {
    const {worker, request, state} = fixture();
    state.result = () => new Response(data);
    await assert.rejects(worker().startFromOriginal(request), {code: 'OBJECT_UNVERIFIED'});
    state.result = () => new Response(bytes);
    assert.equal((await worker().startFromOriginal(request)).idempotentReplay, false);
  }
});
test('a generation read failure can be retried without creating a job', async () => {
  const {worker, request, state} = fixture();
  state.result = () => new Response(null,{status:404});
  await assert.rejects(worker().startFromOriginal(request), {code:'RUNNER_CONTEXT_LOST'});
  state.result = () => new Response(bytes);
  assert.equal((await worker().startFromOriginal(request)).idempotentReplay, false);
});
test('a source withdrawn while the object streams cannot enter the job store', async () => {
  const {worker, request, evidence, state} = fixture();
  state.result = () => { evidence.permission.status = 'withdrawn'; return new Response(bytes); };
  await assert.rejects(worker().startFromOriginal(request), {code:'CONSENT_DENIED'});
  evidence.permission.status = 'approved';
  state.result = () => new Response(bytes);
  assert.equal((await worker().startFromOriginal(request)).idempotentReplay, false);
});

test('a catalog change during a generation read requires a fresh whole-manifest decision', async () => {
  const {worker, request, evidence, state} = fixture();
  state.result = () => { evidence.registryVersion++; return new Response(bytes); };
  await assert.rejects(worker().startFromOriginal(request), {code:'CONSENT_DENIED'});
  evidence.eligibility.registryVersion = evidence.registryVersion;
  state.result = () => new Response(bytes);
  assert.equal((await worker().startFromOriginal(request)).idempotentReplay, false);
});

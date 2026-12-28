import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const req = createRequire(new URL('../../../upstream/backend/package.json', import.meta.url));
const { PublicationService, PublicationAuthority, InMemoryPublicationStore } = req('./dist/src/publication/index.js');
const { CatalogService } = req('./dist/src/content/catalog.service.js');
const { InMemoryCatalogStore } = req('./dist/src/content/content-store.js');
const { catalogExpectation } = req('./dist/src/content/content-types.js');
const { IngestionService } = req('./dist/src/ingestion/ingestion.service.js');
const { InMemoryIngestionStore } = req('./dist/src/ingestion/ingestion-store.js');
const { LocalDeterministicEmbedder } = req('./dist/src/ingestion/embedding-adapter.js');

export const owner = 'fixture-publisher', reviewer = 'fixture-reviewer', learner = 'fixture-student';
const workspace = 'fixture-workspace';
const signed = { rightsRef: 'fixture-rights', signatureRef: 'fixture-review', sealSignatureRef: 'fixture-seal' };
const sha = value => createHash('sha256').update(value).digest('hex');
export const command = (row, head) => ({ commandId: randomUUID(), expectedRevision: row.revision,
  ...(head === undefined ? {} : { expectedHeadRevision: head }) });
export const denied = (promise, code) => assert.rejects(promise, error => error.code === code);

export async function setup() {
  const permissions = { ingest: true, distribute: true, review: true, learn: true, retrieve: true };
  const bytesByDigest = new Map();
  const catalog = new CatalogService(new InMemoryCatalogStore(), async () => permissions.retrieve);
  const ingestion = new IngestionService(new InMemoryIngestionStore(), new LocalDeterministicEmbedder(16), {
    authority: async (binding, purposes) => permissions.ingest && bytesByDigest.has(binding.file.digest)
      && purposes.join() === 'reference,embedding' ? signed : null,
    readOriginal: async binding => bytesByDigest.get(binding.file.digest),
  });
  const authority = new PublicationAuthority(catalog, ingestion, {
    publicationGrant: async (admission, source, purposes) => {
      assert.deepEqual(purposes, ['retrieval', 'redistribution']);
      assert.equal(source.license, 'fixture license');
      assert.equal(source.sha256, admission.binding.file.digest);
      return permissions.distribute ? { ...signed, signatureRef: 'fixture-distribution' } : null;
    },
    reviewerAssigned: async (uid, scope) => permissions.review && uid === reviewer && scope.workspaceId === workspace,
    learnerAllowed: async (uid, scope) => permissions.learn && uid === learner && scope.workspaceId === workspace,
  });
  const store = new InMemoryPublicationStore();
  const service = new PublicationService(store, authority);
  let node;
  async function edition(version, onStaged) {
    const bytes = Buffer.from('# Fixture ' + version + '\n\nA synthetic paragraph for a publication contract.');
    const digest = sha(bytes);
    bytesByDigest.set(digest, bytes);
    const identity = { provider: 'fixture', edition: 'fixture-edition', version };
    const source = { ...identity, provenance: { sourceId: 'fixture-' + version, sha256: digest,
      sourceUrl: 'https://publisher.example/test', lastVerifiedOn: new Date().toISOString().slice(0, 10) } };
    if (node) node = await catalog.updateSourceVersion(node.publicId, owner, source, catalogExpectation(node));
    else node = await catalog.register({ name: 'Disposable curriculum', kind: 'curriculum', parentId: null,
      sourceNodeId: 'unit-1', ownerUid: owner, authoredLanguage: 'bn', license: 'fixture license', source });
    if (onStaged) await onStaged();
    if (node.rights.visibility !== 'public') node = await catalog.setVisibility(node.publicId, owner, 'public', catalogExpectation(node));
    node = await catalog.approveSource(node.publicId, owner, 'approved', catalogExpectation(node));
    node = await catalog.approveSource(node.publicId, owner, 'released', catalogExpectation(node));
    node = await catalog.publish(node.publicId, owner, catalogExpectation(node));
    const { job } = await ingestion.startIngestion({ requesterUid: owner, authorization: { ownerUid: owner,
      workspaceId: workspace, rightsGrant: 'fixture-processing-grant', processingConsent: true }, object: { ownerUid: owner,
      objectRef: 'fixture/' + digest, generation: '1', manifestDigest: sha('manifest-' + digest), digest,
      byteSize: bytes.length, contentType: 'text/markdown', scanVerdict: 'clean', scannedAt: new Date().toISOString(), manifestVerified: true },
      content: bytes, provenance: { ...identity, language: 'bn', sourceId: source.provenance.sourceId, contentPublicId: node.publicId } });
    assert.equal((await ingestion.run(job.jobId)).status, 'succeeded');
    return { nodeKey: node.publicId, ownerUid: owner, workspaceId: workspace, source: identity, jobId: job.jobId };
  }
  const scope = await edition('1');
  const draft = (input = scope, id = randomUUID()) => service.createDraft(owner, id, input);
  const submit = row => service.submitDraft(row.publicationId, owner, command(row));
  const approve = row => service.approve(row.publicationId, reviewer, command(row), 'Reviewed the fixture.');
  const release = async row => service.release(row.publicationId, owner, command(row, (await service.getHead(row.publicationId, owner)).revision));
  const withdraw = async row => service.withdraw(row.publicationId, owner, command(row, (await service.getHead(row.publicationId, owner)).revision));
  const publish = async input => release(await approve(await submit(await draft(input))));
  return { scope, permissions, store, service, catalog, ingestion, authority, edition, draft, submit, approve, release, withdraw, publish };
}

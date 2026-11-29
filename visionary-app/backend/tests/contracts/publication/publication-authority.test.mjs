import test from 'node:test';
import assert from 'node:assert/strict';
import { command, denied, learner, owner, reviewer, setup } from './fixture.mjs';

test('a rejection during release prevents both the pointer write and its audit event', async () => {
  const f = await setup(), row = await f.approve(await f.submit(await f.draft()));
  const commit = f.store.commit.bind(f.store);
  f.store.commit = async write => {
    f.store.commit = commit;
    await f.service.reject(row.publicationId, reviewer, command(row), 'Correct the edition.');
    return commit(write);
  };
  await denied(f.release(row), 'CONCURRENT_REVISION_CONFLICT');
  assert.equal((await f.store.getHead(row.nodeKey)).publicationId, null);
  assert.equal((await f.service.listEvents(row.publicationId, owner)).events.at(-1).type, 'review_rejected');
});

test('withdrawal during permission checks prevents the reader from receiving a stale pointer', async () => {
  const f = await setup(), row = await f.publish(f.scope);
  const evidence = f.authority.evidence.bind(f.authority);
  f.authority.evidence = async scope => {
    const proof = await evidence(scope);
    await f.withdraw(row);
    return proof;
  };
  await denied(f.service.readPointer(row.nodeKey, learner), 'CONCURRENT_REVISION_CONFLICT');
});

test('distribution permission is checked at release, read and restore independently of ingestion', async () => {
  const f = await setup(), row = await f.approve(await f.submit(await f.draft()));
  f.permissions.distribute = false;
  await denied(f.release(row), 'AUTHORITY_DENIED');
  f.permissions.distribute = true;
  const live = await f.release(row);
  f.permissions.distribute = false;
  await denied(f.service.readPointer(row.nodeKey, learner), 'AUTHORITY_DENIED');
  const stopped = await f.withdraw(live);
  await denied(f.service.restore(stopped.publicationId, owner, command(stopped)), 'AUTHORITY_DENIED');
  f.permissions.distribute = true;
  f.permissions.ingest = false;
  await assert.rejects(f.service.restore(stopped.publicationId, owner, command(stopped)));
});

test('input cannot substitute a job, node, edition, workspace or caller readiness flag', async () => {
  const f = await setup();
  for (const patch of [{ source: { ...f.scope.source, version: '2' } }, { workspaceId: null }, { nodeKey: 'wrong' },
    { jobId: 'unknown' }, { ownerUid: learner }]) {
    await assert.rejects(f.draft({ ...f.scope, ...patch, evaluationPassed: true }));
  }
  const status = f.ingestion.getEvaluatedJob.bind(f.ingestion);
  f.ingestion.getEvaluatedJob = async (...args) => ({ ...await status(...args), status: 'running' });
  await denied(f.draft({ ...f.scope, evaluationPassed: true }), 'INGESTION_INCOMPLETE');
  f.ingestion.getEvaluatedJob = status;
  const result = f.ingestion.getResult.bind(f.ingestion);
  f.ingestion.getResult = async (...args) => ({ ...await result(...args), evaluation: { passed: false } });
  await denied(f.draft(f.scope), 'INGESTION_INCOMPLETE');
  assert.equal((await f.store.getHead(f.scope.nodeKey)).revision, 0);
});

test('changed generation, original, manifest, signed decision, evaluation or catalog revision requires fresh review', async () => {
  const f = await setup(), row = await f.approve(await f.submit(await f.draft()));
  const evidence = f.authority.evidence.bind(f.authority);
  for (const change of [e => e.admission.binding.file.generation = '2', e => e.admission.binding.file.digest = '1'.repeat(64),
    e => e.admission.binding.file.manifestDigest = '2'.repeat(64), e => e.publicationGrant.signatureRef = 'replacement',
    e => e.evaluationDigest = '3'.repeat(64), e => e.catalogRevision++]) {
    f.authority.evidence = async scope => { const proof = structuredClone(await evidence(scope)); change(proof); return proof; };
    await denied(f.release(row), 'CONCURRENT_REVISION_CONFLICT');
  }
  assert.equal((await f.store.getHead(row.nodeKey)).revision, 0);
});

test('concurrent commands cannot duplicate an active edition and a fresh review prevents restoring its predecessor', async () => {
  const f = await setup(), both = await Promise.allSettled([f.draft(), f.draft()]);
  const row = both.find(result => result.status === 'fulfilled').value;
  assert.equal(both.find(result => result.status === 'rejected').reason.code, 'DUPLICATE_PUBLICATION');
  const stopped = await f.withdraw(await f.release(await f.approve(await f.submit(row))));
  const fresh = await f.draft();
  assert.notEqual(fresh.publicationId, stopped.publicationId);
  await denied(f.service.restore(stopped.publicationId, owner, command(stopped)), 'DUPLICATE_PUBLICATION');
  await denied(f.service.readPointer(fresh.nodeKey, learner), 'PUB_NOT_RELEASED');
});

test('learner navigation reads verified job metadata without fetching chunks or embeddings', async () => {
  const f = await setup(), released = await f.publish(f.scope);
  f.ingestion.getResult = async () => assert.fail('A pointer read should not load the evaluated corpus.');
  assert.deepEqual(await f.service.readPointer(released.nodeKey, learner), released.pointer);
});

test('a membership revoked during source verification denies the pending read', async () => {
  const f = await setup(), released = await f.publish(f.scope);
  const evidence = f.authority.evidence.bind(f.authority);
  f.authority.evidence = async row => {
    const proof = await evidence(row);
    f.permissions.learn = false;
    return proof;
  };
  await denied(f.service.readPointer(released.nodeKey, learner), 'AUTHORITY_DENIED');
});

test('the store fences node ownership and separates publisher identifiers containing punctuation', async () => {
  const f = await setup(), template = await f.draft();
  async function insert(id, nodeKey, version, workspaceId = template.workspaceId, ownerUid = owner) {
    const next = { ...template, publicationId: id, nodeKey, source: { ...template.source, version }, workspaceId, ownerUid };
    return f.store.commit({ key: { actorUid: ownerUid, commandId: id, digest: id }, next, expectedRevision: null,
      event: { actorUid: ownerUid, at: template.createdAt, type: 'created', detail: next.jobId } });
  }
  await insert('one', 'book@part', 'v1');
  await insert('two', 'book', 'part@v1');
  await denied(insert('three', 'book', 'v2', 'another-workspace'), 'AUTHORITY_DENIED');
  await denied(insert('four', 'book', 'v2', template.workspaceId, 'another-owner'), 'AUTHORITY_DENIED');
});

test('losing the reviewer assignment during evidence verification prevents approval and release', async () => {
  const f = await setup(), row = await f.submit(await f.draft());
  const evidence = f.authority.evidence.bind(f.authority);
  const revoke = async (...args) => {
    const result = await evidence(...args);
    f.permissions.review = false;
    return result;
  };
  f.authority.evidence = revoke;
  await denied(f.approve(row), 'AUTHORITY_DENIED');
  f.permissions.review = true;
  f.authority.evidence = evidence;
  const approved = await f.approve(row);
  f.authority.evidence = revoke;
  await denied(f.release(approved), 'AUTHORITY_DENIED');
  assert.equal((await f.store.getHead(row.nodeKey)).publicationId, null);
});

test('withdrawal or privacy restriction of the catalog also revokes a retained released original', async () => {
  for (const action of ['withdraw', 'setVisibility']) {
    const f = await setup(), live = await f.publish(f.scope);
    await f.edition('2');
    assert.deepEqual(await f.service.readPointer(live.nodeKey, learner), live.pointer);
    const [node] = await f.catalog.lineage(live.nodeKey);
    const expected = { publicId: node.publicId, revision: node.revision, version: node.source.version, sha256: node.source.provenance.sha256 };
    if (action === 'withdraw') await f.catalog.withdraw(node.publicId, owner, expected);
    else await f.catalog.setVisibility(node.publicId, owner, 'private', expected);
    await assert.rejects(f.service.readPointer(live.nodeKey, learner));
  }
});

test('restaging the identical original preserves its active publication until its source is rejected', async () => {
  const f = await setup();
  const live = await f.publish(f.scope);
  const [original] = await f.catalog.lineage(live.nodeKey);
  const expected = row => ({ publicId:row.publicId, revision:row.revision, version:row.source.version, sha256:row.source.provenance.sha256 });
  assert.deepEqual(await f.catalog.setVisibility(live.nodeKey,owner,'public',expected(original)),original);
  assert.deepEqual(await f.catalog.publish(live.nodeKey,owner,expected(original)),original);
  assert.deepEqual(await f.catalog.updateMetadata(live.nodeKey,owner,{name:original.name},expected(original)),original);
  await f.edition('2');
  const [successor] = await f.catalog.lineage(live.nodeKey);
  const staged = await f.catalog.updateSourceVersion(live.nodeKey,owner,original.source,expected(successor));
  assert.deepEqual(await f.service.readPointer(live.nodeKey,learner),live.pointer);
  await f.catalog.rejectSource(live.nodeKey,owner,expected(staged));
  await assert.rejects(f.service.readPointer(live.nodeKey,learner));
});

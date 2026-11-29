import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../upstream/backend');
const req = createRequire(resolve(backendRoot, 'package.json'));

const { catalogExpectation } = req('./dist/src/content/content-types.js');
const { CatalogService } = req('./dist/src/content/catalog.service.js');
const { InMemoryCatalogStore } = req('./dist/src/content/content-store.js');

const provenance = {
  sourceId: 'fixture-1', sha256: 'a'.repeat(64),
  sourceUrl: 'https://publisher.example/edition', lastVerifiedOn: new Date().toISOString().slice(0, 10),
};
const PUB = { provider: 'cisce', edition: 'ed-2024', version: '1.0', provenance };
const revisedSource = { ...PUB, version: '2.0', provenance: { ...provenance, sourceId: 'fixture-2', sha256: 'b'.repeat(64) } };
const editionFields = { source: PUB, authoredLanguage: 'en', license: 'fixture-only' };

async function fixtureRights(sources) {
  return sources.every(binding => {
    const source = [PUB, revisedSource].find(row => row.version === binding.version);
    return source && binding.provider === source.provider && binding.edition === source.edition
      && binding.license === 'fixture-only' && binding.language === 'en'
      && Object.entries(source.provenance).every(([field, value]) => binding[field] === value);
  });
}

async function current(svc, publicId) {
  return catalogExpectation((await svc.lineage(publicId)).at(-1));
}

function setup(authority = fixtureRights) {
  const store = new InMemoryCatalogStore();
  const svc = new CatalogService(store, authority);
  return { store, svc };
}

test('KAN-60 registration retries compare the original publisher request after a version change', async () => {
  const { svc, store } = setup();
  const input = {
    kind: 'curriculum', parentId: null, sourceNodeId: 'fixture-2026', name: 'Fixture edition', ownerUid: 'fixture-publisher',
    source: {provider: 'fixture', edition: '2026', version: '1'}, authoredLanguage: 'bn', license: 'fixture',
  };
  const created = await svc.register(input);
  const next = await svc.updateSourceVersion(created.publicId, input.ownerUid, { ...input.source, version: '2' }, await current(svc, created.publicId));
  const replay = await svc.register(input);
  assert.equal(replay.publicId, created.publicId);
  assert.equal(replay.source.version, next.source.version);
  for (const changed of [{authoredLanguage: 'hi'}, {license: null}, {grade: '8'}, {category: 'other'},
    {source: {...input.source, version: '2'}}]) {
    await assert.rejects(svc.register({...input, ...changed}), error => error.code === 'already_registered');
  }
  // A caller can discard or edit its response without changing the stored receipt.
  created.registration.license = 'edited response';
  assert.equal((await svc.register(input)).registration.license, 'fixture');
  const legacy = {...next};
  delete legacy.registration;
  await store.insert(legacy);
  assert.equal((await store.byPublicId(legacy.publicId)).source.version, '2');
  await assert.rejects(svc.register(input), error => error.code === 'already_registered');
});


test('KAN-60 an incomplete import stays unavailable until its curriculum and book exist', async () => {
  const source = setup();
  const { curriculum, book, chapter } = await seed(source.svc);
  const target = setup();
  await target.store.insert(chapter);
  assert.deepEqual(await target.svc.eligibleForRetrieval(chapter.publicId), {ok: false, reason: 'invalid_parent'});
  await target.store.insert(book);
  assert.deepEqual(await target.svc.eligibleForRetrieval(chapter.publicId), {ok: false, reason: 'invalid_parent'});
  await target.store.insert(curriculum);
  assert.deepEqual((await target.svc.lineage(chapter.publicId)).map(node => node.publicId),
    [curriculum.publicId, book.publicId, chapter.publicId]);
});

async function seed(svc) {
  const curriculum = await svc.register({ kind: 'curriculum', sourceNodeId: 'curriculum-1', name: 'ICSE', parentId: null, ownerUid: 'uid-pub', ...editionFields, grade: '6-10', category: 'national' });
  const book = await svc.register({ kind: 'book', sourceNodeId: 'book-7', name: 'Science 7', parentId: curriculum.publicId, ownerUid: 'uid-pub', ...editionFields, grade: '7', category: 'science' });
  const chapter = await svc.register({ kind: 'chapter', sourceNodeId: 'chapter-1', name: 'Matter', parentId: book.publicId, ownerUid: 'uid-pub', ...editionFields });
  return { curriculum, book, chapter };
}

/** Approve → release → publish an entire lineage chain (leaf last). */
async function releaseAndPublish(svc, nodes) {
  for (const node of nodes) {
    await svc.approveSource(node.publicId, 'uid-pub', 'approved', await current(svc, node.publicId));
    await svc.approveSource(node.publicId, 'uid-pub', 'released', await current(svc, node.publicId));
    await svc.publish(node.publicId, 'uid-pub', await current(svc, node.publicId));
  }
}

test('KAN-60 publisher title corrections and source revisions keep the issued ID', async () => {
  const { svc } = setup();
  const { book } = await seed(svc);
  const publicIdBefore = book.publicId;
  // Grade/category are metadata — editable, ID unchanged.
  const retitled = await svc.updateMetadata(book.publicId, 'uid-pub', { grade: '8', category: 'science' }, await current(svc, book.publicId));
  assert.equal(retitled.publicId, publicIdBefore, 'metadata edits keep the stable public ID');
  await releaseAndPublish(svc, [book]);
  const corrected = await svc.updateMetadata(book.publicId, 'uid-pub', { name: 'Science 7 (Rev C)' }, await current(svc, book.publicId));
  assert.equal(corrected.publicId, publicIdBefore);
  assert.equal(corrected.name, 'Science 7 (Rev C)');
  assert.equal(corrected.source.approval, 'pending');
  assert.equal((await seed(svc)).book.name, corrected.name);
  const advanced = await svc.updateSourceVersion(book.publicId, 'uid-pub', { provider: 'cisce', edition: 'ed-2024', version: '1.2' }, await current(svc, book.publicId));
  assert.equal(advanced.publicId, publicIdBefore, 'source-version advance keeps the stable public ID');
  assert.equal(advanced.source.version, '1.2');
  assert.equal(advanced.source.approval, 'pending', 'new version is a fresh release candidate');
  assert.equal(advanced.source.provider, 'cisce');
});

test('KAN-60 distinct publisher keys identify sibling nodes within an edition', async () => {
  const { svc, store } = setup();
  const { curriculum, book } = await seed(svc);
  const matter = await svc.register({ kind: 'chapter', sourceNodeId: 'chapter-1', name: 'Matter', parentId: book.publicId, ownerUid: 'uid-pub', ...editionFields });
  const motion = await svc.register({ kind: 'chapter', sourceNodeId: 'chapter-2', name: 'Motion', parentId: book.publicId, ownerUid: 'uid-pub', ...editionFields });
  assert.notEqual(matter.publicId, motion.publicId, 'two sibling chapters with different titles have different public IDs');
  const matterAgain = await svc.register({ kind: 'chapter', sourceNodeId: 'chapter-1', name: 'Matter', parentId: book.publicId, ownerUid: 'uid-pub', ...editionFields });
  assert.equal(matterAgain.publicId, matter.publicId, 'the same sibling identity stays idempotent');
  assert.equal((await svc.children(book.publicId)).length, 2, 'both sibling chapters are durable rows');
  // Books have edition-scoped publisher keys as well.
  const s7 = await svc.register({ kind: 'book', sourceNodeId: 'book-7', name: 'Science 7', parentId: curriculum.publicId, ownerUid: 'uid-pub', ...editionFields, grade: '7', category: 'science' });
  const s8 = await svc.register({ kind: 'book', sourceNodeId: 'book-8', name: 'Science 8', parentId: curriculum.publicId, ownerUid: 'uid-pub', ...editionFields });
  assert.notEqual(s7.publicId, s8.publicId);
  assert.equal(s7.publicId, book.publicId, 're-registering the seed book identity stays idempotent');
  assert.equal(store.nodes.size, 5, 'curriculum + Science 7 + Matter + Motion + Science 8 — no collapsed identities');
});

test('KAN-60 idempotent registration: same identity returns the same node; concurrent duplicates converge to one row', async () => {
  const { svc, store } = setup();
  const { curriculum } = await seed(svc);
  const book = await svc.register({ kind: 'book', sourceNodeId: 'book-7', name: 'Science 7', parentId: curriculum.publicId, ownerUid: 'uid-pub', ...editionFields, grade: '7', category: 'science' });
  const again = await svc.register({ kind: 'book', sourceNodeId: 'book-7', name: 'Science 7', parentId: curriculum.publicId, ownerUid: 'uid-pub', ...editionFields, grade: '7', category: 'science' });
  assert.equal(again.publicId, book.publicId, 'identical retry returns the same node, not a duplicate');
  assert.equal(store.nodes.size, 3, 'curriculum + book + chapter from seed; the retry added no duplicate identity');

  // Concurrent duplicate registration converges to a single durable row.
  const racing = await Promise.all(
    Array.from({ length: 5 }, () => svc.register({ kind: 'chapter', sourceNodeId: 'chapter-1', name: 'Matter', parentId: book.publicId, ownerUid: 'uid-pub', ...editionFields })),
  );
  const ids = new Set(racing.map((n) => n.publicId));
  assert.equal(ids.size, 1, 'all concurrent registrations resolve to the same public ID');
  assert.equal(await svc.children(book.publicId).then((c) => c.length), 1, 'exactly one durable row for the identity');

  // A different owner cannot attach beneath the curriculum (the child inherits
  // the parent's owner), and cannot claim the same curriculum identity either.
  await assert.rejects(
    svc.register({ kind: 'book', sourceNodeId: 'other', name: 'Other', parentId: curriculum.publicId, ownerUid: 'uid-other', ...editionFields }),
    (e) => e.code === 'unauthorized',
  );
  await assert.rejects(
    svc.register({ kind: 'curriculum', sourceNodeId: 'curriculum-1', name: 'ICSE', parentId: null, ownerUid: 'uid-other', ...editionFields }),
    (e) => e.code === 'id_claimed',
  );
});

test('KAN-60 concurrent different-owner registration is fenced: one winner, the loser refused, first owner durable', async () => {
  const { svc, store } = setup();
  // Two different uids race to register the SAME curriculum identity.
  const [a, b] = await Promise.allSettled([
    svc.register({ kind: 'curriculum', sourceNodeId: 'curriculum-1', name: 'ICSE', parentId: null, ownerUid: 'uid-a', ...editionFields }),
    svc.register({ kind: 'curriculum', sourceNodeId: 'curriculum-1', name: 'ICSE', parentId: null, ownerUid: 'uid-b', ...editionFields }),
  ]);
  const outcomes = [a, b];
  assert.equal(outcomes.filter((r) => r.status === 'fulfilled').length, 1, 'exactly one racing registration wins');
  assert.equal(outcomes.filter((r) => r.status === 'rejected').length, 1, 'the racing loser is refused, not overwritten');
  const loser = outcomes.find((r) => r.status === 'rejected');
  assert.equal(loser.reason.code, 'id_claimed', 'the loser is fenced as an id claim, not silently converged');
  const winner = outcomes.find((r) => r.status === 'fulfilled');
  assert.equal(store.nodes.size, 1, 'the race converged to exactly one durable row');
  const durable = [...store.nodes.values()][0];
  assert.equal(durable.rights.ownerUid, winner.value.rights.ownerUid, 'the durable row keeps the FIRST owner');
  // A retry by the losing owner is still refused after the race settles.
  const losingOwner = durable.rights.ownerUid === 'uid-a' ? 'uid-b' : 'uid-a';
  await assert.rejects(
    svc.register({ kind: 'curriculum', sourceNodeId: 'curriculum-1', name: 'ICSE', parentId: null, ownerUid: losingOwner, ...editionFields }),
    (e) => e.code === 'id_claimed',
  );
});

test('KAN-60 structural lineage: a chapter needs a book, a book needs a curriculum, wrong kind refused', async () => {
  const { svc } = setup();
  const { curriculum } = await seed(svc);
  await assert.rejects(
    svc.register({ kind: 'curriculum', sourceNodeId: 'root-x', name: 'X', parentId: 'content:any', ownerUid: 'u', authoredLanguage: 'en', source: { provider: 'p', edition: 'e1', version: '1' } }),
    (e) => e.code === 'invalid_parent',
  );
  await assert.rejects(
    svc.register({ kind: 'chapter', sourceNodeId: 'chapter-c', name: 'C', parentId: curriculum.publicId, ownerUid: 'u', authoredLanguage: 'en', source: { provider: 'p', edition: 'e2', version: '1' } }),
    (e) => e.code === 'invalid_parent',
  );
  await assert.rejects(
    svc.register({ kind: 'book', sourceNodeId: 'book-b', name: 'B', parentId: 'content:none', ownerUid: 'u', authoredLanguage: 'en', source: { provider: 'p', edition: 'e3', version: '1' } }),
    (e) => e.code === 'missing_parent',
  );
  const { book, chapter } = await seed(svc);
  const topic = await svc.register({ kind: 'topic', sourceNodeId: 'topic-1', name: '1.1', parentId: chapter.publicId, ownerUid: 'uid-pub', ...editionFields });
  const concept = await svc.register({ kind: 'concept', sourceNodeId: 'concept-1', name: 'Atom', parentId: topic.publicId, ownerUid: 'uid-pub', ...editionFields });
  assert.equal(concept.kind, 'concept');
  assert.equal((await svc.lineage(concept.publicId)).length, 5); // curriculum, book, chapter, topic, concept
  assert.equal(book.parentId, curriculum.publicId);
});

test('KAN-60 same-version source update is an idempotent no-op; provider/edition identity anchor is immutable', async () => {
  const { svc } = setup();
  const { book } = await seed(svc);
  await svc.approveSource(book.publicId, 'uid-pub', 'approved', await current(svc, book.publicId));
  const before = await svc.updateSourceVersion(book.publicId, 'uid-pub', { provider: 'cisce', edition: 'ed-2024', version: '1.0' }, await current(svc, book.publicId));
  assert.equal(before.source.version, '1.0', 'version unchanged');
  assert.equal(before.source.approval, 'approved', 'a retried same-version command does not reset an approved review');
  assert.ok(before.source.approvedAt, 'approval instant preserved');
  // A retried same-version command on a released version keeps it released.
  await svc.approveSource(book.publicId, 'uid-pub', 'released', await current(svc, book.publicId));
  const released = await svc.updateSourceVersion(book.publicId, 'uid-pub', { provider: 'cisce', edition: 'ed-2024', version: '1.0' }, await current(svc, book.publicId));
  assert.equal(released.source.approval, 'released');
  // provider/edition are part of the stable identity — repointing them on the
  // same node would desync the ID from its identity, so it is refused.
  await assert.rejects(
    svc.updateSourceVersion(book.publicId, 'uid-pub', { provider: 'ncert', edition: 'ed-2024', version: '2.0' }, await current(svc, book.publicId)),
    (e) => e.code === 'identity_immutable',
  );
  await assert.rejects(
    svc.updateSourceVersion(book.publicId, 'uid-pub', { provider: 'cisce', edition: 'ed-2025', version: '2.0' }, await current(svc, book.publicId)),
    (e) => e.code === 'identity_immutable',
  );
});

test('KAN-60 source approval is ordered and a rejected version stays unavailable', async () => {
  const { svc } = setup();
  const { book } = await seed(svc);
  // pending cannot be released directly, cannot be rejected after release, etc.
  await assert.rejects(svc.approveSource(book.publicId, 'uid-pub', 'released', await current(svc, book.publicId)), (e) => e.code === 'invalid_approval_transition');
  const approved = await svc.approveSource(book.publicId, 'uid-pub', 'approved', await current(svc, book.publicId));
  assert.equal(approved.source.approval, 'approved');
  const released = await svc.approveSource(book.publicId, 'uid-pub', 'released', await current(svc, book.publicId));
  assert.equal(released.source.approval, 'released');
  assert.ok(released.source.releasedAt, 'releasedAt recorded');
  // Downgrades refuse.
  await assert.rejects(svc.approveSource(book.publicId, 'uid-pub', 'approved', await current(svc, book.publicId)), (e) => e.code === 'invalid_approval_transition');
  // A rejected source is terminal for that version.
  const rejected = await svc.rejectSource(book.publicId, 'uid-pub', await current(svc, book.publicId));
  assert.equal(rejected.source.approval, 'rejected');
  await assert.rejects(svc.approveSource(book.publicId, 'uid-pub', 'approved', await current(svc, book.publicId)), (e) => e.code === 'source_rejected');
  // A rejected version can be replaced by a NEW version (fresh release candidate).
  const next = await svc.updateSourceVersion(book.publicId, 'uid-pub', revisedSource, await current(svc, book.publicId));
  assert.equal(next.source.approval, 'pending');
});

test('KAN-60 publishing requires a released source', async () => {
  const { svc } = setup();
  const { book } = await seed(svc);
  await assert.rejects(svc.publish(book.publicId, 'uid-pub', await current(svc, book.publicId)), (e) => e.code === 'not_approved');
  await svc.rejectSource(book.publicId, 'uid-pub', await current(svc, book.publicId));
  await assert.rejects(svc.publish(book.publicId, 'uid-pub', await current(svc, book.publicId)), (e) => e.code === 'source_rejected');
  await svc.updateSourceVersion(book.publicId, 'uid-pub', revisedSource, await current(svc, book.publicId));
  await svc.approveSource(book.publicId, 'uid-pub', 'approved', await current(svc, book.publicId));
  await assert.rejects(svc.publish(book.publicId, 'uid-pub', await current(svc, book.publicId)), error => error.code === 'not_approved');
  await svc.approveSource(book.publicId, 'uid-pub', 'released', await current(svc, book.publicId));
  const published = await svc.publish(book.publicId, 'uid-pub', await current(svc, book.publicId));
  assert.equal(published.publication, 'published');
  assert.equal(published.rights.visibility, 'public');
  assert.ok(published.publishedAt, 'publishedAt recorded');
});

test('KAN-60 owner authority: only the owning uid may update, advance, approve, publish or withdraw; identity stays immutable', async () => {
  const { svc } = setup();
  const { book } = await seed(svc);
  await assert.rejects(svc.updateMetadata(book.publicId, 'uid-other', { name: 'hijack' }, await current(svc, book.publicId)), (e) => e.code === 'unauthorized');
  await assert.rejects(svc.updateSourceVersion(book.publicId, 'uid-other', { provider: 'cisce', edition: 'ed-2024', version: '9.9' }, await current(svc, book.publicId)), (e) => e.code === 'unauthorized');
  await assert.rejects(svc.approveSource(book.publicId, 'uid-other', 'approved', await current(svc, book.publicId)), (e) => e.code === 'unauthorized');
  await assert.rejects(svc.publish(book.publicId, 'uid-other', await current(svc, book.publicId)), (e) => e.code === 'unauthorized');
  await assert.rejects(svc.withdraw(book.publicId, 'uid-other', await current(svc, book.publicId)), (e) => e.code === 'unauthorized');
  // Unknown nodes refuse every operation.
  const ghost = 'content:deadbeef';
  await assert.rejects(svc.updateMetadata(ghost, 'uid-pub', { name: 'x' }, null), (e) => e.code === 'unknown_node');
  await assert.rejects(svc.updateSourceVersion(ghost, 'uid-pub', { provider: 'p', edition: 'e', version: '1' }, null), (e) => e.code === 'unknown_node');
  await assert.rejects(svc.approveSource(ghost, 'uid-pub', 'approved', null), (e) => e.code === 'unknown_node');
  await assert.rejects(svc.rejectSource(ghost, 'uid-pub', null), (e) => e.code === 'unknown_node');
  await assert.rejects(svc.publish(ghost, 'uid-pub', null), (e) => e.code === 'unknown_node');
  await assert.rejects(svc.withdraw(ghost, 'uid-pub', null), (e) => e.code === 'unknown_node');
  await assert.rejects(svc.lineage(ghost), (e) => e.code === 'unknown_node');
  // Owner approves the source, then publishes and withdraws its own node.
  await svc.approveSource(book.publicId, 'uid-pub', 'approved', await current(svc, book.publicId));
  await svc.approveSource(book.publicId, 'uid-pub', 'released', await current(svc, book.publicId));
  const published = await svc.publish(book.publicId, 'uid-pub', await current(svc, book.publicId));
  assert.equal(published.rights.visibility, 'public');
  const withdrawn = await svc.withdraw(book.publicId, 'uid-pub', await current(svc, book.publicId));
  assert.equal(withdrawn.publication, 'withdrawn');
  assert.ok(withdrawn.withdrawnAt, 'withdrawnAt recorded');
});

test('KAN-60 a typed metadata patch cannot bypass approval/publication or replace the owner (service + store)', async () => {
  const { svc, store } = setup();
  const { book } = await seed(svc);
  // Publication, source approval, the source key and a rights rewrite are all
  // unreachable through the metadata command — each is refused.
  await assert.rejects(
    svc.updateMetadata(book.publicId, 'uid-pub', { publication: 'published' }, await current(svc, book.publicId)),
    (e) => e.code === 'invalid_metadata_patch',
  );
  await assert.rejects(
    svc.updateMetadata(book.publicId, 'uid-pub', { source: { provider: 'cisce', edition: 'ed-2024', version: '9.9', approval: 'released', approvedAt: 'x', releasedAt: 'y' } }, await current(svc, book.publicId)),
    (e) => e.code === 'invalid_metadata_patch',
  );
  await assert.rejects(
    svc.updateMetadata(book.publicId, 'uid-pub', { rights: { ownerUid: 'uid-evil', visibility: 'public', license: null } }, await current(svc, book.publicId)),
    (e) => e.code === 'invalid_metadata_patch',
  );
  await assert.rejects(
    svc.updateMetadata(book.publicId, 'uid-pub', { sourceNodeId: 'new-key' }, await current(svc, book.publicId)),
    (e) => e.code === 'invalid_metadata_patch',
  );
  // Store-level defense: even a raw lifecycle patch can never reassign the owner.
  const raw = await store.updateIfCurrent(book, { rights: { ownerUid: 'uid-evil', visibility: 'school', license: 'cc-by-4.0' } });
  assert.equal(raw.ok, true);
  assert.equal(raw.node.rights.ownerUid, 'uid-pub', 'the durable owner survives a hostile rights patch');
  // A metadata change on an already approved/released pointer forces re-review:
  // the released record cannot be edited in place without a fresh approval.
  await svc.approveSource(book.publicId, 'uid-pub', 'approved', await current(svc, book.publicId));
  await svc.approveSource(book.publicId, 'uid-pub', 'released', await current(svc, book.publicId));
  const edited = await svc.updateMetadata(book.publicId, 'uid-pub', { grade: '8' }, await current(svc, book.publicId));
  assert.equal(edited.source.approval, 'pending', 'the released pointer is reset to pending by a content edit');
  await assert.rejects(svc.publish(book.publicId, 'uid-pub', await current(svc, book.publicId)), (e) => e.code === 'not_approved', 'the edited node cannot publish until re-approved');
});

test('KAN-60 eligibility gating: a private/draft ancestor or pending source blocks retrieval; a fully released public chain is eligible', async () => {
  const { svc } = setup();
  const { curriculum, book, chapter } = await seed(svc);
  // Nothing published / source pending → ineligible.
  assert.equal((await svc.eligibleForRetrieval(chapter.publicId)).ok, false);
  // Approve + release + publish the whole chain, then the leaf is eligible.
  await releaseAndPublish(svc, [curriculum, book, chapter]);
  const topic = await svc.register({ kind: 'topic', sourceNodeId: 'topic-1', name: '1.1', parentId: chapter.publicId, ownerUid: 'uid-pub', ...editionFields });
  // Chapter is released+public but topic is draft → ineligible.
  assert.equal((await svc.eligibleForRetrieval(topic.publicId)).ok, false, 'draft leaf is ineligible');
  await releaseAndPublish(svc, [topic]);
  assert.equal((await svc.eligibleForRetrieval(topic.publicId)).ok, true, 'fully released public chain eligible');
  // Withdraw the book → whole subtree becomes ineligible immediately.
  await svc.withdraw(book.publicId, 'uid-pub', await current(svc, book.publicId));
  assert.equal((await svc.eligibleForRetrieval(topic.publicId)).ok, false, 'withdrawing an ancestor blocks the whole subtree');
  // Unknown public IDs are never eligible.
  assert.equal((await svc.eligibleForRetrieval('content:ghost')).ok, false);
});

test('KAN-60 a rejected or pending ANCESTOR source blocks the whole subtree from retrieval', async () => {
  const { svc } = setup();
  const { curriculum, book, chapter } = await seed(svc);
  await releaseAndPublish(svc, [curriculum, book, chapter]);
  const topic = await svc.register({ kind: 'topic', sourceNodeId: 'topic-1', name: '1.1', parentId: chapter.publicId, ownerUid: 'uid-pub', ...editionFields });
  await releaseAndPublish(svc, [topic]);
  assert.equal((await svc.eligibleForRetrieval(topic.publicId)).ok, true, 'baseline: the chain is fully released');

  // A PENDING ancestor (fresh source version under review) blocks the child.
  await svc.updateSourceVersion(book.publicId, 'uid-pub', revisedSource, await current(svc, book.publicId));
  const pendingVerdict = await svc.eligibleForRetrieval(topic.publicId);
  assert.equal(pendingVerdict.ok, false, 'a pending ancestor source blocks the subtree');
  assert.equal(pendingVerdict.reason, 'source_not_approved:book');
  await releaseAndPublish(svc, [book]); // restore the book pointer

  // A REJECTED ancestor blocks the child just as hard.
  await svc.rejectSource(chapter.publicId, 'uid-pub', await current(svc, chapter.publicId));
  const rejectedVerdict = await svc.eligibleForRetrieval(topic.publicId);
  assert.equal(rejectedVerdict.ok, false, 'a rejected ancestor source blocks the subtree');
  assert.equal(rejectedVerdict.reason, 'source_rejected:chapter');
  // Replacing the rejected chapter version restores eligibility after re-review.
  await svc.updateSourceVersion(chapter.publicId, 'uid-pub', revisedSource, await current(svc, chapter.publicId));
  await releaseAndPublish(svc, [chapter]);
  assert.equal((await svc.eligibleForRetrieval(topic.publicId)).ok, true, 'eligible again once every ancestor pointer is released');
});

test('KAN-60 school visibility is a scoped bucket, not broadly retrievable', async () => {
  const { svc } = setup();
  const { curriculum, book } = await seed(svc);
  await releaseAndPublish(svc, [curriculum, book]);
  // Visibility is an owner-scoped command, not a metadata patch.
  const scoped = await svc.setVisibility(book.publicId, 'uid-pub', 'school', await current(svc, book.publicId));
  assert.equal(scoped.rights.visibility, 'school');
  const verdict = await svc.eligibleForRetrieval(book.publicId);
  assert.equal(verdict.ok, false, 'school-scoped content is not publicly retrievable');
  assert.equal(verdict.reason, 'not_public:book');
  // A non-owner cannot rescope, and the owner can restore public visibility.
  await assert.rejects(svc.setVisibility(book.publicId, 'uid-other', 'public', await current(svc, book.publicId)), (e) => e.code === 'unauthorized');
  const restored = await svc.setVisibility(book.publicId, 'uid-pub', 'public', await current(svc, book.publicId));
  assert.equal(restored.rights.visibility, 'public');
  assert.equal((await svc.eligibleForRetrieval(book.publicId)).ok, true);
});

test('KAN-60 re-publication after withdraw keeps the first publish instant and clears the withdraw record', async () => {
  const { svc } = setup();
  const { book } = await seed(svc);
  await svc.approveSource(book.publicId, 'uid-pub', 'approved', await current(svc, book.publicId));
  await svc.approveSource(book.publicId, 'uid-pub', 'released', await current(svc, book.publicId));
  const first = await svc.publish(book.publicId, 'uid-pub', await current(svc, book.publicId));
  const firstAt = first.publishedAt;
  await svc.withdraw(book.publicId, 'uid-pub', await current(svc, book.publicId));
  const again = await svc.publish(book.publicId, 'uid-pub', await current(svc, book.publicId));
  assert.equal(again.publication, 'published');
  assert.equal(again.publishedAt, firstAt, 'the original publish time is preserved across withdraw/re-publish');
  assert.equal(again.withdrawnAt, null, 'an active publication carries no withdraw record');
});

test('KAN-60 grade, category and authored language are recorded and editable', async () => {
  const { svc } = setup();
  const { book } = await seed(svc);
  assert.equal(book.grade, '7');
  assert.equal(book.category, 'science');
  assert.equal(book.authoredLanguage, 'en');
  const updated = await svc.updateMetadata(book.publicId, 'uid-pub', { grade: '8', authoredLanguage: 'hi' }, await current(svc, book.publicId));
  assert.equal(updated.grade, '8');
  assert.equal(updated.authoredLanguage, 'hi');
  assert.equal(updated.source.provider, 'cisce');
  assert.equal(updated.source.edition, 'ed-2024');
  assert.equal(updated.publicId, book.publicId);
  // byKind inventories the durable rows per kind.
  assert.equal((await svc.byKind('book')).length, 1);
  assert.equal((await svc.byKind('concept')).length, 0);
});

test('KAN-60 a foreign owner cannot attach content beneath a parent it does not own', async () => {
  const { svc } = setup();
  const { curriculum } = await seed(svc);
  // The parent is private/draft: a foreign uid cannot attach under it.
  await assert.rejects(
    svc.register({ kind: 'book', sourceNodeId: 'foreign', name: 'Foreign Book', parentId: curriculum.publicId, ownerUid: 'uid-other', ...editionFields }),
    (e) => e.code === 'unauthorized',
  );
  // Nor once the parent is published and public — the lineage belongs to its owner.
  await releaseAndPublish(svc, [curriculum]);
  await assert.rejects(
    svc.register({ kind: 'book', sourceNodeId: 'foreign', name: 'Foreign Book', parentId: curriculum.publicId, ownerUid: 'uid-other', ...editionFields }),
    (e) => e.code === 'unauthorized',
  );
  assert.equal((await svc.children(curriculum.publicId)).length, 1, 'no foreign child row was created');
  // The owner itself still attaches normally beneath its own parent.
  const own = await svc.register({ kind: 'book', sourceNodeId: 'own', name: 'Own Book', parentId: curriculum.publicId, ownerUid: 'uid-pub', ...editionFields });
  assert.equal(own.parentId, curriculum.publicId);
});

test('Publisher identifiers survive Unicode composition and distinguish fields and editions', async () => {
  const { svc } = setup();
  const input = {
    kind: 'curriculum', parentId: null, ownerUid: 'owner', name: 'Café',
    sourceNodeId: 'clé|1', ...editionFields,
  };
  const original = await svc.register(input);
  const equivalent = await svc.register({ ...input, name: input.name.normalize('NFD'), sourceNodeId: input.sourceNodeId.normalize('NFD') });
  assert.equal(equivalent.publicId, original.publicId);
  const sibling = await svc.register({ ...input, sourceNodeId: 'clé|2' });
  assert.notEqual(sibling.publicId, original.publicId);
  const anotherEdition = await svc.register({ ...input, source: { ...PUB, edition: 'next-edition' } });
  assert.notEqual(anotherEdition.publicId, original.publicId);
  const a = await svc.register({ ...input, sourceNodeId: '1', source: { ...PUB, provider: 'ab|cd', edition: 'e' } });
  const b = await svc.register({ ...input, sourceNodeId: '1', source: { ...PUB, provider: 'ab', edition: 'cd|e' } });
  assert.notEqual(a.publicId, b.publicId);
  await assert.rejects(svc.register({ ...input, name: 'Another title' }), error => error.code === 'already_registered');
  await assert.rejects(svc.register({ ...input, authoredLanguage: undefined }), error => error.code === 'invalid_metadata_patch');
});

test('Historical title-keyed records keep their issued ID and cannot be minted again under a publisher key', async () => {
  const { svc, store } = setup();
  const input = { kind: 'curriculum', parentId: null, name: 'ICSE', ownerUid: 'uid-pub', ...editionFields };
  await assert.rejects(svc.register(input), error => error.code === 'source_identity_required');
  const { curriculum } = await seed(new CatalogService(new InMemoryCatalogStore()));
  const old = { ...curriculum, publicId: 'content:00285625204065d984c79d6a92e16f986177b87b7ebd8c2e2af3997a144798c1', grade: null, category: null };
  delete old.sourceNodeId;
  delete old.revision;
  old.registration = { ...old.registration, grade: null, category: null };
  delete old.registration.name;
  await store.insert(old);
  assert.equal((await svc.register(input)).publicId, old.publicId);
  assert.equal((await svc.lineage(old.publicId))[0].name, 'ICSE');
  await assert.rejects(svc.updateMetadata(old.publicId, 'uid-pub', { name: 'Other' }, await current(svc, old.publicId)), error => error.code === 'invalid_metadata_patch');
  await assert.rejects(svc.register({ ...input, sourceNodeId: 'new-key' }), error => error.code === 'legacy_mapping_required');
  await assert.rejects(svc.register({ ...input, name: 'Different spelling', sourceNodeId: 'new-key' }),
    error => error.code === 'legacy_mapping_required');
  // The publisher supplies the historical correspondence and original title during migration.
  await store.insert({ ...old, sourceNodeId: 'new-key', registration: { ...old.registration, name: 'ICSE' } });
  const adopted = await svc.register({ ...input, sourceNodeId: 'new-key' });
  assert.equal(adopted.publicId, old.publicId);
  const corrected = await svc.updateMetadata(adopted.publicId, 'uid-pub', { name: 'Updated display title' }, catalogExpectation(adopted));
  assert.equal((await svc.register({ ...input, sourceNodeId: 'new-key' })).publicId, old.publicId);
  assert.equal((await svc.register(input)).name, corrected.name);
  assert.equal((await svc.byKind('curriculum')).length, 1);
});

test('Every released source requires a current retrieval decision for its exact edition', async () => {
  const { svc, store } = setup();
  const { curriculum, book, chapter } = await seed(svc);
  await releaseAndPublish(svc, [curriculum, book, chapter]);
  assert.deepEqual(await new CatalogService(store).eligibleForRetrieval(chapter.publicId), { ok: false, reason: 'rights_unavailable' });
  const sources = [];
  let permitted = true;
  const reader = new CatalogService(store, async bindings => {
    sources.push(...bindings);
    return permitted && await fixtureRights(bindings);
  });
  assert.equal((await reader.eligibleForRetrieval(chapter.publicId)).ok, true);
  assert.equal(sources.length, 3);
  assert.deepEqual(sources[0], { ...provenance, provider: PUB.provider, edition: PUB.edition, version: PUB.version, language: 'en', license: 'fixture-only' });
  permitted = false;
  assert.deepEqual(await reader.eligibleForRetrieval(chapter.publicId), { ok: false, reason: 'retrieval_unapproved' });
  const unavailable = new CatalogService(store, async () => { throw new Error('offline'); });
  assert.deepEqual(await unavailable.eligibleForRetrieval(chapter.publicId), { ok: false, reason: 'authority_unavailable' });
  await svc.updateMetadata(book.publicId, 'uid-pub', { authoredLanguage: 'bn' }, await current(svc, book.publicId));
  await releaseAndPublish(svc, [book]);
  assert.equal((await svc.eligibleForRetrieval(chapter.publicId)).reason, 'retrieval_unapproved');
});

test('An unbound, expired or malformed source cannot enter retrieval', async () => {
  for (const [evidence, reason] of [[undefined, 'source_evidence_missing'], [{ ...provenance, lastVerifiedOn: '2001-02-01' }, 'source_review_expired']]) {
    const { svc } = setup();
    const node = await svc.register({ kind: 'curriculum', parentId: null, ownerUid: 'uid-pub', name: 'Edition',
      sourceNodeId: 'edition', ...editionFields, source: { ...PUB, provenance: evidence } });
    await releaseAndPublish(svc, [node]);
    assert.equal((await svc.eligibleForRetrieval(node.publicId)).reason, reason);
  }
  const { svc } = setup();
  const { book } = await seed(svc);
  for (const changed of [{ lastVerifiedOn: '2020-02-30' }, { sha256: 'invalid' }, { sourceUrl: 'relative' }]) {
    await assert.rejects(svc.updateSourceVersion(book.publicId, 'uid-pub', { ...PUB, provenance: { ...provenance, ...changed } }, await current(svc, book.publicId)),
      error => error.code === 'invalid_provenance');
  }
  await svc.rejectSource(book.publicId, 'uid-pub', await current(svc, book.publicId));
  await assert.rejects(svc.updateSourceVersion(book.publicId, 'uid-pub', { ...PUB, provenance: { ...provenance, sourceUrl: 'https://publisher.example/update' } }, await current(svc, book.publicId)),
    error => error.code === 'source_rejected');
});

test('A changed catalog revision requires a fresh publisher read and a fresh retrieval check', async () => {
  const { svc, store } = setup();
  const { curriculum, book, chapter } = await seed(svc);
  await releaseAndPublish(svc, [curriculum, book, chapter]);
  const original = await store.byPublicId(book.publicId);
  const changes = await Promise.allSettled([
    svc.updateMetadata(book.publicId, 'uid-pub', { name: 'Revised' }, catalogExpectation(original)),
    svc.withdraw(book.publicId, 'uid-pub', catalogExpectation(original)),
  ]);
  assert.equal(changes.filter(change => change.status === 'fulfilled').length, 1);
  assert.equal(changes.find(change => change.status === 'rejected').reason.code, 'revision_conflict');
  assert.equal((await store.byPublicId(book.publicId)).revision, original.revision + 1);
  const after = await store.byPublicId(book.publicId);
  if (after.source.approval === 'pending') await releaseAndPublish(svc, [after]);
  else await svc.publish(book.publicId, 'uid-pub', await current(svc, book.publicId));
  const reader = new CatalogService(store, async bindings => {
    await svc.withdraw(curriculum.publicId, 'uid-pub', await current(svc, curriculum.publicId));
    return fixtureRights(bindings);
  });
  assert.deepEqual(await reader.eligibleForRetrieval(chapter.publicId), { ok: false, reason: 'revision_conflict' });
  assert.equal((await svc.eligibleForRetrieval(chapter.publicId)).reason, 'not_published:curriculum');
});

test('A delayed approval, rejection or source update refers to the edition the publisher inspected', async () => {
  const { svc, store } = setup();
  const { book } = await seed(svc);
  const firstReview = catalogExpectation(book);
  const second = await svc.updateSourceVersion(book.publicId, 'uid-pub', revisedSource, firstReview);
  const secondReview = catalogExpectation(second);
  for (const review of [firstReview, { ...secondReview, sha256: firstReview.sha256 }, { ...secondReview, version: '1.0' }]) {
    await assert.rejects(svc.approveSource(book.publicId, 'uid-pub', 'approved', review), error => error.code === 'revision_conflict');
    await assert.rejects(svc.rejectSource(book.publicId, 'uid-pub', review), error => error.code === 'revision_conflict');
  }
  assert.equal((await store.byPublicId(book.publicId)).source.approval, 'pending');
  const approved = await svc.approveSource(book.publicId, 'uid-pub', 'approved', secondReview);
  const next = { ...PUB, version: '3.0', provenance: { ...provenance, sourceId: 'fixture-3', sha256: 'c'.repeat(64) } };
  const third = await svc.updateSourceVersion(book.publicId, 'uid-pub', next, catalogExpectation(approved));
  await assert.rejects(svc.updateSourceVersion(book.publicId, 'uid-pub', revisedSource, firstReview), error => error.code === 'revision_conflict');
  await assert.rejects(svc.approveSource(book.publicId, 'uid-pub', 'released', catalogExpectation(approved)), error => error.code === 'revision_conflict');
  assert.deepEqual(await store.byPublicId(book.publicId), third);
});

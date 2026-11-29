import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { owner, reviewer, learner, command, denied, setup } from './fixture.mjs';

test('evaluated ingestion enters draft, review, release, withdrawal and fresh review', async () => {
  const f = await setup(), draft = await f.draft();
  assert.equal(draft.state, 'draft');
  assert.equal(draft.evidence.admission.binding.source.language, 'bn');
  assert.equal(draft.evidence.admission.binding.file.generation, '1');
  assert.match(draft.evidence.evaluationDigest, /^[a-f0-9]{64}$/);
  await denied(f.service.readPointer(draft.nodeKey, learner), 'PUB_NOT_RELEASED');
  await denied(f.approve(draft), 'INVALID_TRANSITION');
  await denied(f.release(draft), 'INVALID_TRANSITION');
  await denied(f.withdraw(draft), 'INVALID_TRANSITION');
  await denied(f.service.restore(draft.publicationId, owner, command(draft)), 'INVALID_TRANSITION');
  const submitted = await f.submit(draft);
  await denied(f.release(submitted), 'INVALID_TRANSITION');
  const released = await f.release(await f.approve(submitted));
  assert.equal(released.pointer.revision, 1);
  assert.deepEqual(await f.service.readPointer(draft.nodeKey, learner), released.pointer);
  const withdrawn = await f.withdraw(released);
  await denied(f.service.readPointer(draft.nodeKey, learner), 'PUB_NOT_RELEASED');
  const restored = await f.service.restore(draft.publicationId, owner, command(withdrawn));
  assert.equal(restored.state, 'in_review');
  assert.equal(restored.review, null);
  await denied(f.release(restored), 'INVALID_TRANSITION');
  const current = await f.release(await f.approve(restored));
  assert.equal(current.pointer.revision, 3);
  await denied(f.service.withdraw(draft.publicationId, owner, command(released, 1)), 'CONCURRENT_REVISION_CONFLICT');
});

test('replacement retires the old edition atomically and withdrawal never revives it', async () => {
  const f = await setup(), first = await f.publish(f.scope);
  const current = () => f.service.readPointer(first.nodeKey, learner);
  const version = await f.edition('2', async () => assert.deepEqual(await current(), first.pointer));
  assert.deepEqual(await current(), first.pointer);
  const next = await f.approve(await f.submit(await f.draft(version)));
  assert.deepEqual(await current(), first.pointer);
  await denied(f.service.release(next.publicationId, owner, command(next, 0)), 'CONCURRENT_REVISION_CONFLICT');
  const second = await f.release(next);
  assert.equal(second.pointer.revision, 2);
  assert.equal((await f.service.readPointer(first.nodeKey, learner)).source.version, '2');
  const old = await f.service.getRecord(first.publicationId, owner);
  assert.equal(old.state, 'withdrawn');
  const audit = await f.service.listEvents(old.publicationId, owner);
  assert.equal(audit.events.at(-1).type, 'superseded');
  assert.equal(old.pointer, null);
  assert.equal(audit.events.at(-1).detail, second.publicationId);
  await denied(f.service.withdraw(first.publicationId, owner, command(first, 1)), 'CONCURRENT_REVISION_CONFLICT');
  await f.withdraw(second);
  assert.deepEqual(await f.store.getHead(first.nodeKey), { revision: 3, publicationId: null });
  await denied(f.service.readPointer(first.nodeKey, learner), 'PUB_NOT_RELEASED');
});

test('command replay after withdrawal returns the original receipt and never repeats an event', async () => {
  const f = await setup(), id = randomUUID();
  const [a,b] = await Promise.all([f.draft(f.scope, id), f.draft(f.scope, id)]);
  assert.deepEqual(a, b);
  const submitted = await f.submit(a), review = command(submitted);
  const approved = await f.service.approve(a.publicationId, reviewer, review, 'Verified');
  await denied(f.service.approve(a.publicationId, reviewer, review, 'Changed'), 'CONCURRENT_REVISION_CONFLICT');
  const release = command(approved, 0);
  const issue = () => f.service.release(a.publicationId, owner, release);
  const [first, retry] = await Promise.all([issue(), issue()]);
  assert.deepEqual(first, retry);
  await f.withdraw(first);
  assert.deepEqual(await f.draft(f.scope, id), a);
  assert.deepEqual(await issue(), first);
  assert.deepEqual(await f.service.approve(a.publicationId, reviewer, review, 'Verified'), approved);
  await denied(f.service.readPointer(a.nodeKey, learner), 'PUB_NOT_RELEASED');
  const events = await f.service.listEvents(a.publicationId, owner);
  assert.deepEqual(events.events.map(event => event.type), ['created', 'submitted_for_review', 'review_approved', 'released', 'withdrawn']);
  const page = await f.service.listEvents(a.publicationId, owner, 0, 2);
  const rest = await f.service.listEvents(a.publicationId, owner, page.nextCursor);
  assert.deepEqual([...page.events, ...rest.events], events.events);
  assert.equal(rest.nextCursor, null);
});

test('owners, assigned reviewers and authorized learners have distinct permissions', async () => {
  const f = await setup(), row = await f.submit(await f.draft());
  for (const action of ['approve','reject']) {
    await denied(f.service[action](row.publicationId, owner, command(row), 'self'), 'SELF_APPROVAL_DENIED');
    await denied(f.service[action](row.publicationId, learner, command(row), 'unassigned'), 'AUTHORITY_DENIED');
  }
  for (const action of ['release','withdraw','restore','submitDraft']) {
    await denied(f.service[action](row.publicationId, learner, command(row, 0)), 'AUTHORITY_DENIED');
  }
  for (const action of ['getRecord','getHead','listEvents']) await denied(f.service[action](row.publicationId, learner), 'AUTHORITY_DENIED');
  await denied(f.service.createDraft(learner, randomUUID(), f.scope), 'AUTHORITY_DENIED');
  const ready = await f.approve(row);
  f.permissions.review = false;
  await denied(f.release(ready), 'AUTHORITY_DENIED');
  f.permissions.review = true;
  const released = await f.release(ready);
  for (const uid of ['', owner, reviewer]) await denied(f.service.readPointer(row.nodeKey, uid), 'AUTHORITY_DENIED');
  f.permissions.learn = false;
  await denied(f.service.readPointer(row.nodeKey, learner), 'AUTHORITY_DENIED');
  f.permissions.learn = true;
  f.permissions.retrieve = false;
  await denied(f.service.readPointer(row.nodeKey, learner), 'AUTHORITY_DENIED');
  assert.equal((await f.withdraw(released)).state, 'withdrawn');
});

test('rejection supersedes approval and stale decisions cannot edit a new review', async () => {
  const f = await setup(), row = await f.submit(await f.draft()), approved = await f.approve(row);
  const rejected = await f.service.reject(row.publicationId, reviewer, command(approved), 'Recheck the edition.');
  assert.equal(rejected.review, null);
  assert.equal(rejected.rejection.note, 'Recheck the edition.');
  await denied(f.release(approved), 'CONCURRENT_REVISION_CONFLICT');
  await denied(f.release(rejected), 'INVALID_TRANSITION');
  const fresh = await f.submit(rejected);
  assert.equal(fresh.rejection, null);
  const released = await f.release(await f.approve(fresh));
  const restored = await f.service.restore(row.publicationId, owner, command(await f.withdraw(released)));
  await denied(f.service.approve(row.publicationId, reviewer, command(row), 'Old review'), 'CONCURRENT_REVISION_CONFLICT');
  assert.equal(restored.review, null);
});

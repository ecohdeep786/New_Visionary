import test from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { lessonRecovery, lessonRetryAt, readTeachingLinks, teachingClasses, teachingSubjects } from '../src/lib/teachingSubjects.js';

const room = { classId: 'c', name: 'Class 9', subject: 'Maths' };
const published = { assignmentId: 'a', version: 2 };
const rows = [{ classId: 'c', detail: { assignments: [published, { assignmentId: 'draft', version: null }], nextAfter: null } }];
const classes = teachingClasses([room], rows, []);
const material = {
  status: 'ready',
  release: { id: 'board-1', kind: 'school', medium: 'en', revision: 1, academicYear: '2026', board: 'Board', grade: '8', exam: null, state: null },
  reference: { releaseId: 'board-1', topicId: 't', digest: 'a'.repeat(64) },
  topic: { id: 't', title: 'Fractions', subject: 'Maths', book: 'Book', chapter: 'Numbers', point: '1', section: null },
  source: { provider: 'Board', version: '1', kind: 'textbook', officialUrl: 'https://example.org/', sha256: 'a'.repeat(64), verifiedOn: '2026-01-01' },
};
const draft = { id: 'd', revision: 3, updatedAt: '2026-02-01T00:00:00Z' };
const detail = { id: draft.id, draft: { ...draft, value: { curriculum: material.reference, instructions: 'private' } }, curriculum: material };
const client = {
  preparation: async () => detail,
  classLibrary: async () => ({ classId: 'c', items: [{ ...published, curriculum: material }], nextAfter: null }),
};
const inputs = { rooms: classes, preparations: { items: [draft], nextAfter: null } };

test('KAN-64 library retry respects the latest class, draft and linked lesson cooldown', () => {
  const read = retryAt => ({ error: { status: 503, retryAt } });
  const home = { classes: read(11), insights: read(18), rows: [read(31), {}] };
  assert.equal(lessonRetryAt(home, read(22), read(1), { retryAt: 16 }), 31);
  assert.equal(lessonRetryAt(home, read(38)), 38);
  assert.equal(lessonRetryAt(home, {}, read(40)), 40);
  assert.equal(lessonRetryAt(home, {}, null, { retryAt: 46 }), 46);
  assert.equal(lessonRetryAt({ classes: {}, insights: {}, rows: [] }, {}), 0);
});

test('KAN-64 a temporarily unavailable preparation can be retried without inventing a new draft', async () => {
  const interrupted = await readTeachingLinks({ ...client, preparation: async () => {
    throw { status: 503, retryAt: Date.now() + 5000 };
  } }, inputs, new AbortController().signal);
  assert.equal(interrupted.failed, true);
  assert.ok(interrupted.retryAt > Date.now());
  assert.equal(teachingSubjects(classes, [], interrupted).drafts.size, 0);
  const fresh = await readTeachingLinks(client, inputs, new AbortController().signal);
  assert.equal(fresh.failed, false);
  assert.equal(teachingSubjects(classes, [], fresh).drafts.get('["board-1","t"]'), draft.id);
});
const run = (api = client, input = inputs) => readTeachingLinks(api, input, new AbortController().signal);

test('KAN-64 failed classroom reads respect cooldowns and share a pending refresh', async () => {
  const calls = [];
  const home = { classes: {}, insights: { isError: true }, rows: [],
    refetch: options => calls.push(options) };
  const lessons = { isFetching: true };
  assert.equal(lessonRecovery(home, lessons).retrying, false);
  await lessonRecovery({ ...home, refreshing: true }, lessons).retry();
  await lessonRecovery(home, { error: { retryAt: Date.now() + 60_000 } }).retry();
  assert.deepEqual(calls, []);
  await lessonRecovery(home, lessons).retry();
  assert.deepEqual(calls, [{ cancelRefetch: false }]);
});

test('KAN-64 two activations share the same lesson list and detail retry without cancelling either', async t => {
  const cache = new QueryClient();
  t.after(() => cache.clear());
  const gate = Promise.withResolvers();
  const reads = [];
  function observe(name, initialData, fresh) {
    return new QueryObserver(cache, { queryKey: [name], initialData, retry: false,
      queryFn: async ({ signal }) => {
        reads.push({ name, signal });
        await gate.promise;
        signal.throwIfAborted();
        return fresh;
      } });
  }
  const list = observe('list', inputs.preparations, inputs.preparations);
  const details = observe('details', { failed: true, links: [] }, await run());
  const home = { classes: {}, rows: [], insights: {} };
  const state = () => lessonRecovery(home, list.getCurrentResult(), details.getCurrentResult(), details.getCurrentResult().data);
  const view = state();
  assert.equal(view.retrying, false);
  const first = view.retry();
  const second = view.retry();
  list.updateResult();
  details.updateResult();
  assert.equal(state().retrying, true);
  await state().retry();
  assert.deepEqual(reads.map(r => r.name), ['list', 'details']);
  assert.ok(reads.every(r => !r.signal.aborted));
  gate.resolve();
  await Promise.all([first, second]);
  assert.equal(state().retrying, false);
  const recovered = teachingSubjects(classes, [], details.getCurrentResult().data);
  assert.equal(recovered.drafts.get('["board-1","t"]'), draft.id);
});

test('Assignments take precedence over draft links without inflating per-release topic counts', async () => {
  const result = await run();
  assert.equal(result.partial, false);
  assert.ok(!JSON.stringify(result).includes('private'));
  for (const links of [result.links, [...result.links].reverse()]) {
    const { subjects, topics } = teachingSubjects(classes, ['Maths', 'Art', 'Art'], { links });
    assert.deepEqual(subjects.map(row => row.title), ['Maths', 'Art']);
    assert.equal(subjects[0].firstTopicId, 't');
    assert.equal(subjects[0].key, '["board-1","Maths"]');
    assert.equal(subjects[0].topicCount, 1);
    assert.equal(subjects[0].assignedCount, 1);
    assert.equal(topics.get('["board-1","t"]'), 'assigned');
  }
  const second = { ...result.links[0], release: { id: 'board-2' }, reference: { releaseId: 'board-2', topicId: 't' } };
  assert.equal(teachingSubjects(classes, [], { links: [...result.links, second] }).subjects.length, 2);
});

test('Class subject names survive a missing library and incomplete pages never imply publication totals', async () => {
  const api = { classLibrary: async () => { throw new Error('Unavailable'); },
    list: async () => ({ items: [{ classId: 'b', subject: 'History' }], nextAfter: null }) };
  const data = await run(api, { rooms: classes, classAfter: 'c' });
  assert.ok(data.partial && data.failed);
  const { subjects } = teachingSubjects(classes, [], data);
  assert.deepEqual(subjects.map(row => row.title).sort(), ['History', 'Maths']);
  const maths = subjects.find(item => item.classId === 'c');
  assert.equal(maths.className, 'Class 9');
  const other = { ...room, classId: 'other', name: 'Class 10' };
  const both = teachingClasses([room, other], [], []);
  assert.deepEqual(teachingSubjects(both, ['Maths']).subjects.map(item => item.className), ['Class 9', 'Class 10']);
  assert.equal(maths.assignmentCount, 2);
  assert.equal(maths.publishedCount, 1);
  const incomplete = teachingClasses([room], [{ classId: 'c', detail: { ...rows[0].detail, nextAfter: 'a' } }], []);
  assert.equal(incomplete[0].assignmentCount, null);
  assert.equal(incomplete[0].publishedCount, null);
  assert.deepEqual(teachingClasses([room], [{ classId: 'c', failed: true, error: { status: 403 } }], []), []);
});

test('Stale, missing and revoked material never supplies links', async () => {
  const stale = await run({
    preparation: async () => ({ ...detail, draft: { ...detail.draft, revision: 5 } }),
    classLibrary: async () => ({ classId: 'c', items: [{ ...published, version: 1, curriculum: material }] }),
  });
  assert.ok(stale.partial);
  assert.deepEqual(stale.links, []);
  const denied = status => ({ ...client, classLibrary: async () => { throw Object.assign(new Error('Denied'), { status }); } });
  await assert.rejects(run(denied(403)), { status: 403 });
  const gone = await run(denied(404), { rooms: classes });
  assert.deepEqual(teachingSubjects(classes, [], gone).subjects, []);
  await assert.rejects(readTeachingLinks(client, inputs, AbortSignal.abort()), { name: 'AbortError' });
});

test('Detail reads are bounded and use update times across preparation pages', async () => {
  const seen = [];
  const list = Array.from({ length: 5 }, (_, i) => ({ ...draft, id: String(i), updatedAt: '2026-01-0' + (i + 1) + 'T00:00:00Z' }));
  const result = await run({
    preparations: async () => ({ items: [draft], nextAfter: null }),
    preparation: async id => { seen.push(id); return id === draft.id ? detail : { id, draft: { ...list[Number(id)], value: { curriculum: null } }, curriculum: null }; },
  }, { rooms: [], preparations: { items: list, nextAfter: '4' } });
  assert.deepEqual(seen.sort(), ['2', '3', '4', 'd']);
  assert.ok(result.partial);
  assert.equal(teachingSubjects([], [], result).topics.get('["board-1","t"]'), 'draft');
});

test('Resuming a subject picks the newest matching draft regardless of network order', async () => {
  const result = await run();
  const saved = result.links.find(row => row.draftId);
  const older = { ...saved, draftId: 'older', updatedAt: '2025-01-01T00:00:00Z' };
  for (const links of [[older, saved], [saved, older]]) {
    const state = teachingSubjects([], [], { links });
    assert.equal(state.drafts.get(JSON.stringify(['board-1', 't'])), draft.id);
    assert.equal(state.subjects[0].topicCount, 1);
  }
});

test('Home prioritises the latest unassigned lesson, even when class and draft reads finish out of order', async () => {
  const { links } = await run();
  const draftLink = links.find(row => row.draftId);
  const lesson = (title, updatedAt) => ({ ...draftLink, title, draftId: title, updatedAt,
    reference: { ...draftLink.reference, topicId: title } });
  const all = [...links, lesson('Art', '2026-01-01'), lesson('Science', '2026-01-09')];
  for (const values of [all, [...all].reverse()]) {
    const { subjects } = teachingSubjects(classes, ['French'], { links: values });
    assert.deepEqual(subjects.map(row => row.title), ['Science', 'Art', 'Maths', 'French']);
    assert.equal(subjects[2].assignedCount, 1);
  }
});

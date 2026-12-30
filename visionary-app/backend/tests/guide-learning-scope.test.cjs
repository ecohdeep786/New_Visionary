const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const { resolve } = require('node:path');
const req = createRequire(resolve(__dirname, '../upstream/backend/package.json'));
const { AskRunWorker, guideWorkerScope } = req('./dist/src/guide/ask-run-worker.js');
const { GuideClipWorker } = req('./dist/src/guide/guide-clip-worker.js');

const target = { role: 'worker', schema: 'product', database: 'fixture' };
const context = { uid: 'student', workspaceId: 'personal', archived: false, contextKind: 'lesson',
  contextId: 'session', sourceRevision: 'release' };

function fixture(row, scope) {
  const writes = [];
  const tx = {
    $queryRawUnsafe: async () => [target],
    async $queryRaw(parts) {
      const sql = parts.join(' ');
      if (sql.includes('set_config')) return [];
      if (sql.includes('AS active')) return [{ active: true }];
      if (sql.includes('FROM guide_turns')) return [{ sequence: 1 }];
      if (sql.includes('FROM guide_drafts')) return [{ revision: row.draftRevision, text: row.request.question }];
      if (sql.includes('FROM guide_ask_jobs')) return [row];
      if (sql.includes('FROM guide_transcriptions')) return [{ ...row }];
      if (sql.includes('v.curriculum_link')) return [{ assignmentVersion: 1, activeVersion: 1, curriculumReference: null }];
      assert.match(sql, /workspace_memberships/);
      return [scope];
    },
    async $executeRaw(parts, ...values) { writes.push({ sql: parts.join(' '), values }); return 1; },
  };
  return { tx, writes, db: { $transaction: run => run(tx) } };
}

for (const contextKind of ['lesson', 'curriculum']) {
  const row = { ...context, contextKind, id: 'job', conversationId: 'conversation',
    conversationSource: context.sourceRevision, audioDigest: 'audio', adapterVersion: '1', attempt: 1 };
  test(contextKind + ' requires current ownership and a complete saved context', async () => {
    const { tx } = fixture(row, { allowed: true, owner: true, personal: true });
    assert.equal(await guideWorkerScope(tx, row, false), true);
    for (const field of ['contextId', 'sourceRevision']) {
      assert.equal(await guideWorkerScope(tx, { ...row, [field]: null }, false), false);
    }
    const denied = fixture(row, { allowed: false, owner: true, personal: true });
    assert.equal(await guideWorkerScope(denied.tx, row, false), false);
  });

  for (const phase of ['claim', 'finish']) {
    for (const [reason, scope] of [
      ['ownership lost', { owner: false, personal: true }],
      ['shared workspace', { owner: true, personal: false }],
      ['unconfirmed workspace type', { owner: true }],
    ]) test(contextKind + ' ' + reason + ' before ' + phase + ' cancels Ask and discards the voice clip', async () => {
      const access = { allowed: true, owner: true, personal: true };
      const text = fixture(queued({ ...askInput, context: { kind: contextKind, id: 'session', title: 'Study' },
        sourceRevision: 'release' }), access);
      const voice = fixture({ ...queuedClip(), contextKind }, access);
      const ask = new AskRunWorker(text.db, target, {}, false);
      const clip = new GuideClipWorker(voice.db, target, {}, false);
      const question = phase === 'finish' && await ask.claim('1');
      const recording = phase === 'finish' && await clip.claim('1');
      text.writes.length = voice.writes.length = 0;
      Object.assign(access, { personal: undefined }, scope);
      if (phase === 'claim') {
        assert.equal(await ask.claim('1'), null);
        assert.equal(await clip.claim('1'), null);
      } else {
        assert.ok(question && recording);
        assert.equal(await ask.finish(question, { outcome: 'answered', answer: 'Private', sources: [], cards: [] }), false);
        await clip.finish(recording, 'Private transcript');
      }
      const writes = text.writes.concat(voice.writes);
      assert.equal(writes.find(w => w.sql.includes('UPDATE guide_runs'))?.values[0], 'cancelled');
      assert.equal(writes.find(w => w.sql.includes('UPDATE guide_transcriptions'))?.values[0], 'discarded');
      assert.ok(!writes.some(w => /guide_turns|guide_drafts/.test(w.sql)));
    });
  }
}

const profile = { category: 'student', subcategory: 'school', locale: 'en' };
function queuedClip() {
  const audio = Buffer.alloc(6400);
  return { ...context, id: '66010498-ef01-40ee-a0fa-000000000003',
    conversationId: '66010498-ef01-40ee-a0fa-000000000004', requestId: '66010498-ef01-40ee-a0fa-000000000005',
    conversationSource: context.sourceRevision, attempt: 0, expired: false, adapterVersion: '1',
    audio, audioDigest: createHash('sha256').update(audio).digest('hex'), profile: { ...profile } };
}

test('voice jobs accept a language tag but reject a coerced locale before dispatch', async () => {
  for (const locale of ['en', 'hi-IN', 'bn', ['en'], { language: 'hi' }, null, '', 'bad tag']) {
    const row = queuedClip();
    row.profile.locale = locale;
    const { db, writes } = fixture(row, { allowed: true, owner: true, personal: true });
    const worker = new GuideClipWorker(db, target, {}, false);
    const claim = await worker.claim('1');
    if (['en', 'hi-IN', 'bn'].includes(locale)) assert.equal(claim.context.locale, locale);
    else {
      assert.equal(claim, null);
      assert.deepEqual(writes.at(-1).values.slice(0, 2), ['failed', null]);
    }
  }
});

for (const [change, update] of [
  ['contextId', { contextId: 'another-session' }],
  ['contextKind', { contextKind: 'curriculum' }],
  ['owner', { uid: 'another' }],
  ['workspace', { workspaceId: 'another' }],
  ['request', { requestId: '66010498-ef01-40ee-a0fa-000000000006' }],
  ['source', { sourceRevision: 'new', conversationSource: 'new' }],
  ['locale', { profile: { ...profile, locale: 'hi' } }],
  ['category', { profile: { ...profile, category: 'teacher' } }],
  ['subcategory', { profile: { ...profile, subcategory: null } }],
  ['missing profile', { profile: null }],
  ['unchanged', {}],
]) {
  for (const result of ['Example transcript', null]) test('voice clip checks ' + change +
      ' before ' + (result ? 'delivery' : 'retry'), async () => {
    const row = queuedClip();
    const { db, writes } = fixture(row, { allowed: true, owner: true, personal: true });
    const worker = new GuideClipWorker(db, target, {}, false);
    const claim = await worker.claim('1');
    assert.ok(claim);
    writes.length = 0;
    Object.assign(row, update, { attempt: 1 });
    await worker.finish(claim, result);
    const finished = writes.filter(w => w.sql.includes('UPDATE guide_transcriptions'));
    if (!result && change === 'unchanged') {
      assert.equal(finished.length, 0, 'leave the original transient retry intact');
      return;
    }
    assert.equal(finished.length, 1);
    assert.match(finished[0].sql, /audio=NULL,model_profile=NULL/);
    assert.match(finished[0].sql, /lease_token=NULL,lease_until=NULL/);
    assert.deepEqual(finished[0].values.slice(0, 2),
      change === 'unchanged' ? ['ready', 'Example transcript'] : ['discarded', null]);
  });
}

const { AskIntelligenceAdapter } = req('./dist/src/guide/ask-intelligence-adapter.js');
const askInput = { version: 1, requestId: '66010498-ef01-40ee-a0fa-000000000001',
  runId: '66010498-ef01-40ee-a0fa-000000000002', uid: 'student', workspaceId: 'personal',
  category: 'student', subcategory: 'school', locale: 'en', sources: [], history: [],
  question: 'private example', sourceRevision: null, context: null };

function queued(input) {
  const request = req('./dist/src/guide/ask-adapter.contract.js').askInput(input);
  return { ...context, contextKind: request.context?.kind ?? null, contextId: request.context?.id ?? null,
    sourceRevision: request.sourceRevision, request, id: request.runId, attempt: 1, conversationId: 'thread',
    draftRevision: 1, adapterVersion: '1', remainingMs: 600000,
    requestDigest: createHash('sha256').update(JSON.stringify([request])).digest('hex') };
}
for (const kind of ['lesson','curriculum']) {
  for (const change of ['contextId','sourceRevision','conversationId','draftRevision','adapterVersion','requestDigest','unchanged']) {
    test(kind + ' completion verifies ' + change + ' before either delivery or retry', async () => {
      for (const answered of [true, false]) {
        const row = queued({ ...askInput, context: { kind, id: 'session', title: 'Study' }, sourceRevision: 'release' });
        const { db, writes } = fixture(row, { allowed: true, owner: true, personal: true });
        const worker = new AskRunWorker(db, target, {}, false);
        const claim = await worker.claim('1');
        assert.ok(claim);
        writes.length = 0;
        if (change !== 'unchanged') row[change] = change === 'draftRevision' ? 2 : 'other';
        const delivered = await worker.finish(claim, answered ? { outcome: 'answered', answer: 'Checked', sources: [], cards: [] } : null);
        const same = change === 'unchanged';
        assert.equal(delivered, same && answered);
        assert.equal(writes.some(w => /guide_turns|guide_drafts/.test(w.sql)), same && answered);
        assert.equal(writes.some(w => w.sql.includes('requested_at')), same && !answered);
        if (!same) assert.ok(writes.some(w => w.values.includes('cancelled')));
      }
    });
  }
}

const studySource = { id: 'digest', title: 'Study guide', url: 'https://example.test/study' };
const otherSource = { id: 'second', title: 'More', url: 'https://example.test/second' };

async function claimedStudy(sources, kind = 'curriculum') {
  const row = queued({ ...askInput, context: { kind, id: 'session', title: 'Study' }, sources,
    sourceRevision: kind === 'lesson' ? studySource.id : 'release' });
  const { db, writes } = fixture(row, { allowed: true, owner: true, personal: true });
  const worker = new AskRunWorker(db, target, {}, false);
  const claim = await worker.claim('1');
  assert.ok(claim);
  writes.length = 0;
  return { row, worker, claim, writes };
}

for (const change of ['malformed request', 'changed source', 'replaced request and digest']) {
  test('Ask cancels before delivery or retry after a queued change (' + change + ')', async () => {
    for (const answered of [true, false]) {
      const { row, worker, claim, writes } = await claimedStudy([studySource]);
      row.request = change === 'malformed request' ? null : { ...row.request, sources: [otherSource] };
      if (change === 'replaced request and digest') row.requestDigest = queued(row.request).requestDigest;
      const reply = { outcome: 'answered', answer: 'Checked', sources: [studySource], cards: [] };
      assert.equal(await worker.finish(claim, answered ? reply : null), false);
      assert.ok(writes.some(w => w.values.includes('cancelled')));
      assert.ok(!writes.some(w => /guide_drafts|guide_turns|requested_at/.test(w.sql)));
    }
  });
}

test('Ask preserves the voice digest and source-free classwork reply or retry', async () => {
  for (const answered of [true, false]) {
    const row = queued({ ...askInput, context: { kind: 'classwork', id: askInput.runId, title: 'Study' }, sourceRevision: '1' });
    row.draftRevision = null;
    row.requestDigest = createHash('sha256').update(JSON.stringify([row.request, 'voice'])).digest('hex');
    const { db, writes } = fixture(row, { allowed: true });
    const worker = new AskRunWorker(db, target, {}, true);
    const claim = await worker.claim('1');
    assert.ok(claim);
    writes.length = 0;
    const reply = { outcome: 'answered', answer: 'Checked', sources: [], cards: [] };
    assert.equal(await worker.finish(claim, answered ? reply : null), answered);
    assert.equal(writes.some(w => w.sql.includes('INSERT INTO guide_turns')), answered);
    assert.equal(writes.some(w => w.sql.includes('requested_at')), !answered);
    assert.ok(!writes.some(w => w.sql.includes('guide_drafts')));
  }
});

for (const [reason, sources] of [
  ['missing', []], ['malformed', [null]], ['duplicate', [studySource, studySource]],
  ['unknown', [{ ...studySource, id: 'different' }]], ['retitled', [{ ...studySource, title: 'Different' }]],
  ['redirected', [{ ...studySource, url: 'https://example.test/changed' }]],
]) {
  test('Ask rejects ' + reason + ' citations before touching a draft or saving turns', async () => {
    const { worker, claim, writes } = await claimedStudy([studySource, otherSource]);
    assert.equal(await worker.finish(claim, { outcome: 'answered', answer: 'Checked', sources, cards: [] }), false);
    assert.ok(writes.some(w => w.values.includes('failed')));
    assert.ok(!writes.some(w => /guide_drafts|guide_turns|requested_at/.test(w.sql)));
  });
}

for (const kind of ['lesson', 'curriculum']) {
  test(kind + ' accepts verified citations after JSON key reordering', async () => {
    const { row, worker, claim, writes } = await claimedStudy([studySource], kind);
    row.request = Object.fromEntries(Object.entries(row.request).reverse());
    const { url, title, id } = studySource;
    const response = { outcome: 'answered', answer: 'Checked', sources: [{ url, title, id }], cards: [] };
    assert.equal(await worker.finish(claim, response), true);
    assert.ok(writes.find(w => w.sql.includes('INSERT INTO guide_turns')).values.includes(JSON.stringify([studySource])));
  });
}

async function interrupted(status, delay, { allowed = true, attempt = 1, fits = true } = {}) {
  const row = { ...queued(askInput), attempt };
  const { db, writes, tx } = fixture(row, { allowed, owner: true });
  const execute = tx.$executeRaw;
  tx.$executeRaw = async (...args) => {
    await execute(...args);
    return fits || !writes.at(-1).sql.includes('requested_at') ? 1 : 0;
  };
  let calls = 0;
  const adapter = new AskIntelligenceAdapter('https://fixture.run.app', async () => ({ Authorization: 'Bearer a.b.c' }),
    async () => {
      calls++;
      return new Response('private reply', { status, headers: delay === null ? {} : { 'Retry-After': delay } });
    });
  const worker = new AskRunWorker(db, target, adapter, false);
  worker.claim = async () => ({ id: row.id, token: 'lease', input: row.request, adapterVersion: '1', deadline: performance.now() + 600000,
    conversationId: row.conversationId, draftRevision: row.draftRevision });
  await worker.runOne('1');
  assert.equal(calls, 1);
  assert.doesNotMatch(JSON.stringify(writes), /private reply|private example/);
  const update = writes.find(w => w.sql.includes('UPDATE guide_runs'));
  const state = update.sql.includes("status='pending'") ? 'pending' : update.values[0];
  const schedule = writes.find(w => w.sql.includes('requested_at'));
  return { state, schedule };
}

test('Ask stops an in-flight transport on durable cancellation and cannot save its late answer', { timeout: 5000 }, async () => {
  const row = queued(askInput);
  const { db, tx, writes } = fixture(row, { allowed: true, owner: true });
  const original = tx.$queryRaw;
  let checks = 0, aborted = false;
  tx.$queryRaw = async (sql, ...args) => {
    if (sql.join(' ').includes('AS "stillActive"')) {
      checks++;
      assert.match(sql.join(' '), /lease_token/);
      assert.match(sql.join(' '), /cancel_requested/);
      return [{ stillActive: false }];
    }
    return original(sql, ...args);
  };
  const worker = new AskRunWorker(db, target, { reply: async (input, version, signal) => {
    row.cancelled = true;
    await new Promise(resolve => {
      if (!signal) return resolve();
      signal.addEventListener('abort', () => { aborted = true; resolve(); }, { once: true });
    });
    return { outcome: 'answered', answer: 'late' };
  } }, false);
  assert.equal(await worker.runOne('1'), true);
  assert.equal(checks, 1);
  assert.equal(aborted, true);
  assert.ok(writes.some(w => w.values.includes('cancelled')));
  assert.ok(!writes.some(w => /guide_drafts|guide_turns|requested_at/.test(w.sql)));
});

test('Ask stops reading a partial response when its original queue budget is spent', { timeout: 3000 }, async () => {
  const row = { ...queued(askInput), remainingMs: 100 };
  const { db, writes } = fixture(row, { allowed: true, owner: true });
  let cancelled = false;
  const adapter = new AskIntelligenceAdapter('https://fixture.run.app', async () => ({ Authorization: 'Bearer a.b.c' }),
    async () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(Buffer.from('{"answer":"partial')); },
      cancel() { cancelled = true; row.expired = true; },
    }), { headers: { 'Content-Type': 'application/json' } }));
  const worker = new AskRunWorker(db, target, adapter, false);
  await worker.runOne('1');
  assert.ok(cancelled);
  assert.ok(!writes.some(w => /guide_drafts|guide_turns|requested_at/.test(w.sql)));
  assert.ok(writes.some(w => w.values.includes('failed')));
});

test('a stopped worker cannot claim a new Ask request', async () => {
  const worker = new AskRunWorker({}, target, {}, false);
  worker.claim = () => assert.fail('a stopped worker claimed more work');
  assert.equal(await worker.runOne('1', AbortSignal.abort()), false);
});

test('shutdown interrupts an unanswered teaching call and releases its observer even when the adapter ignores abort', async () => {
  const { teachingReply } = req('./dist/src/guide/cloud-run-intelligence-client.js');
  const stop = new AbortController();
  let cleaned = 0, active, finish;
  const task = teachingReply(5000, stop.signal, () => () => { cleaned++; }, signal => {
    active = signal;
    return new Promise(resolve => { finish = resolve; });
  });
  stop.abort();
  await assert.rejects(task, { name: 'AbortError' });
  assert.equal(active.aborted, true);
  assert.equal(cleaned, 1);
  finish('late');
  assert.equal(cleaned, 1);
});

test('an exhausted queue budget never starts a provider or watcher', async () => {
  const { teachingReply } = req('./dist/src/guide/cloud-run-intelligence-client.js');
  for (const budget of [0, -1, NaN, Infinity]) {
    let calls = 0;
    await assert.rejects(teachingReply(budget, undefined, () => { calls++; }, () => { calls++; }));
    assert.equal(calls, 0);
  }
});

test('leaving a tutor question aborts the provider and releases the job observer', { timeout: 3000 }, async () => {
  const { TutorWorker } = req('./dist/src/learning/tutor-worker.js');
  let changed, released = 0, stopped = false;
  const ref = { onSnapshot(next) { changed = next; return () => { released++; }; } };
  const worker = new TutorWorker({}, { explain: async (input, version, signal) => {
    if (!signal || !changed) return null;
    signal.addEventListener('abort', () => { stopped = true; }, { once: true });
    changed({ data: () => ({ leaseToken: 'mine' }) });
    assert.ok(!stopped);
    changed({ data: () => undefined });
    return null;
  } }, async () => true);
  worker.due = () => ({ get: async () => ({ docs: [{ ref }] }) });
  worker.claim = async () => ({ ref, token: 'mine', input: {}, adapterVersion: '1', expiresAt: Date.now() + 2000 });
  worker.finish = async (_, result) => assert.ok(!result || result === 'retry' || result === 'withdrawn');
  assert.equal(await worker.runOne('1'), true);
  assert.ok(stopped);
  assert.equal(released, 1);
});

test('Ask honors provider delay on throttling and outages without shortening the existing retry floor', async () => {
  for (const [status, delay, expected] of [[429, '90', 90], [503, '125', 125], [429, '1', 10],
    [503, null, 10], [500, '120', 10]]) {
    const { state, schedule } = await interrupted(status, delay, { attempt: 2 });
    assert.equal(state, 'pending');
    assert.equal(schedule.values[0], expected);
    assert.match(schedule.sql, /enqueued_at/);
    assert.match(schedule.sql, /10 minutes/);
  }
});

test('Ask accepts an HTTP date without retrying early', async () => {
  const until = new Date(Date.now() + 90000).toUTCString();
  const { schedule } = await interrupted(429, until);
  assert.ok(schedule.values[0] >= 88 && schedule.values[0] <= 90);
});

test('Ask fails closed when a hold cannot fit the remaining job lifetime', async () => {
  for (const delay of ['600', '999999999999999999999', '-1', 'raw upstream detail']) {
    const { state, schedule } = await interrupted(429, delay);
    assert.equal(state, 'failed');
    assert.equal(schedule, undefined);
  }
  assert.equal((await interrupted(503, '100', { fits: false })).state, 'failed');
});

test('Revocation and the last attempt take priority over Retry-After', async () => {
  const cancelled = await interrupted(429, '80', { allowed: false });
  assert.deepEqual(cancelled, { state: 'cancelled', schedule: undefined });
  const failed = await interrupted(429, '80', { attempt: 3 });
  assert.deepEqual(failed, { state: 'failed', schedule: undefined });
});

test('a general conversation does not require personal workspace ownership', async () => {
  const { tx } = fixture(context, { allowed: true, owner: false });
  const general = { ...context, contextKind: null, contextId: null, sourceRevision: null };
  assert.equal(await guideWorkerScope(tx, general, false), true);
  assert.equal(await guideWorkerScope(tx, { ...general, archived: true }, false), false);
  assert.equal(await guideWorkerScope(tx, { ...context, contextKind: 'classwork' }, false), false);
  assert.equal(await guideWorkerScope(tx, { ...context, contextKind: 'career' }, false), false);
});

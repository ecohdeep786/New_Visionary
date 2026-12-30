import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import { reserveReply, tierFor } from '../scripts/worktree-ai-budget.mjs';

const uid = 'private_account_abcdef0123456789';
const start = Date.UTC(2026, 11, 30, 12, 0, 5);
const active = { uid, mode: 'live', plan: 'personal', entitlement: {
  state: 'active', source: 'subscription', plan: 'personal', revision: 3, validUntil: new Date(start + 60000).toISOString(),
} };
const localKey = process.platform === 'win32' ? 'LOCALAPPDATA' : 'XDG_DATA_HOME';
const free = { maxTokens: 512, maxChars: 600 };
const paid = { maxTokens: 1024, maxChars: 1600 };

function storage(t) {
  const base = mkdtempSync(join(tmpdir(), 'visionary-reply-budget-'));
  const previous = process.env[localKey];
  process.env[localKey] = base;
  t.after(() => {
    if (previous === undefined) delete process.env[localKey];
    else process.env[localKey] = previous;
    rmSync(base, { recursive: true, force: true });
  });
  let now = start;
  t.mock.method(Date, 'now', () => now);
  return { base, setTime: time => { now = time; } };
}

test('only current matching live personal or family entitlements can raise a budget', () => {
  assert.equal(tierFor(uid, active, start), 'paid');
  for (const source of ['subscription', 'family-membership']) {
    assert.equal(tierFor(uid, { ...active, plan: 'family', entitlement: { ...active.entitlement, plan: 'family', source } }, start), 'paid');
  }
  for (const value of [null, undefined, {}, { ...active, uid: 'different' }, { ...active, mode: 'test' },
    { ...active, mode: undefined }, { ...active, plan: 'start' }, { ...active, plan: 'family' },
    ...[{ state: 'pending' }, { state: 'free' }, { source: 'family-membership' }, { source: 'unknown' },
      { revision: undefined }, { revision: -1 }, { validUntil: null }, { validUntil: 'not a date' },
      { validUntil: new Date(start).toISOString() }].map(fields => ({ ...active, entitlement: { ...active.entitlement, ...fields } })),
  ]) {
    assert.equal(tierFor(uid, value, start), 'free');
  }
  assert.equal(tierFor('', { ...active, uid: '' }, start), 'free');
});

test('free requests share a UTC minute and day budget, resetting on UTC boundaries', async t => {
  const { setTime } = storage(t);
  for (let minute = 0; minute < 5; minute++) {
    setTime(start + 60000 * minute);
    for (let index = 0; index < 2; index++) {
      assert.deepEqual(await reserveReply(uid, 'free'),
        { allowed: true, ...free, remaining: 9 - 2 * minute - index, retryAfter: 0 });
    }
    const denied = await reserveReply(uid, 'free');
    assert.equal(denied.allowed, false);
    assert.equal(denied.remaining, 8 - 2 * minute);
    assert.equal(denied.retryAfter, minute === 4 ? 12 * 3600 - 245 : 55);
  }
  assert.equal((await reserveReply('other', 'free')).remaining, 9);
  setTime(Date.UTC(2026, 11, 30, 23, 59, 59, 950));
  assert.equal((await reserveReply(uid, 'free')).retryAfter, 1);
  setTime(Date.UTC(2026, 11, 31));
  assert.deepEqual(await reserveReply(uid, 'free'), { allowed: true, ...free, remaining: 9, retryAfter: 0 });
});

test('plan changes keep a single account tally and paid has six per minute, 100 per day', async t => {
  const { setTime } = storage(t);
  assert.equal((await reserveReply(uid, 'free')).remaining, 9);
  assert.deepEqual(await reserveReply(uid, 'paid'), { allowed: true, ...paid, remaining: 98, retryAfter: 0 });
  assert.equal((await reserveReply(uid, 'free')).allowed, false);
  for (let index = 2; index < 100; index++) {
    if (index % 6 === 0) {
      assert.equal((await reserveReply(uid, 'paid')).allowed, false);
      setTime(start + index / 6 * 60000);
    }
    assert.deepEqual(await reserveReply(uid, 'paid'), { allowed: true, ...paid, remaining: 99 - index, retryAfter: 0 });
  }
  assert.equal((await reserveReply(uid, 'paid')).allowed, false);
  assert.equal((await reserveReply(uid, 'free')).allowed, false);
});

test('a duplicate run cannot start another generation and no raw IDs or text are stored', async t => {
  const { base, setTime } = storage(t);
  const runId = randomUUID();
  assert.equal((await reserveReply(uid, 'free', runId)).allowed, true);
  assert.equal((await reserveReply(uid, 'paid', runId)).allowed, false);
  const second = await import('../scripts/worktree-ai-budget.mjs?second-instance');
  setTime(start + 60000);
  assert.equal((await second.reserveReply(uid, 'free', runId)).allowed, false);
  assert.equal((await second.reserveReply(uid, 'free')).remaining, 8);
  const folder = join(base, 'VisionaryReplyDevelopment');
  const names = readdirSync(folder);
  assert.ok(names.includes('replies.sqlite'));
  for (const file of names) {
    const bytes = readFileSync(join(folder, file));
    assert.ok(!bytes.includes(uid));
    assert.ok(!bytes.includes(runId));
  }
});

test('a retry crossing UTC midnight does not repeat the prior run or consume a new-day slot', async t => {
  const { setTime } = storage(t);
  const midnight = Date.UTC(2026, 11, 31);
  const runId = randomUUID();
  setTime(midnight - 1);
  assert.equal((await reserveReply(uid, 'free', runId)).allowed, true);
  setTime(midnight + 1);
  const replay = await reserveReply(uid, 'free', runId);
  assert.equal(replay.allowed, false);
  assert.equal(replay.remaining, 10);
  assert.equal((await reserveReply(uid, 'free')).remaining, 9);
});

test('independent workers sharing one folder cannot both take the last free slot', async t => {
  storage(t);
  assert.equal((await reserveReply(uid, 'free')).remaining, 9);
  const module = new URL('../scripts/worktree-ai-budget.mjs', import.meta.url).href;
  const code = [
    "import { parentPort, workerData } from 'node:worker_threads';",
    'import { reserveReply } from ' + JSON.stringify(module) + ';',
    'Date.now = () => workerData.now;',
    "parentPort.once('message', async () => parentPort.postMessage(await reserveReply(workerData.uid, 'free')));",
    "parentPort.postMessage('ready');",
  ].join('\n');
  const workers = Array.from({ length: 2 }, () => new Worker(new URL('data:text/javascript,' + encodeURIComponent(code)),
    { workerData: { now: start, uid }, execArgv: ['--import', new URL('../../scripts/test-without-listeners.mjs', import.meta.url).href] }));
  t.after(() => Promise.all(workers.map(worker => worker.terminate())));
  const responses = () => Promise.all(workers.map(worker => new Promise((resolve, reject) => {
    worker.once('message', resolve);
    worker.once('error', reject);
  })));
  assert.deepEqual(await responses(), ['ready', 'ready']);
  const results = responses();
  for (const worker of workers) worker.postMessage('start');
  assert.equal((await results).filter(r => r.allowed).length, 1);
  assert.equal((await reserveReply(uid, 'free')).allowed, false);
});

test('missing identity and inaccessible or corrupt storage deny without disclosing details or resetting usage', async t => {
  const { base } = storage(t);
  for (const account of ['', 'invalid uid', 'a'.repeat(129), undefined, {}, null]) {
    assert.equal((await reserveReply(account, 'free')).allowed, false);
  }
  assert.equal((await reserveReply(uid, 'unverified')).allowed, false);
  assert.equal((await reserveReply(uid, 'paid', 'unverified run')).allowed, false);
  assert.deepEqual(readdirSync(base), []);
  const folder = join(base, 'VisionaryReplyDevelopment');
  mkdirSync(folder, { mode: 0o700 });
  const db = join(folder, 'replies.sqlite');
  writeFileSync(db, 'corrupt local storage', { mode: 0o600 });
  const failed = await reserveReply(uid, 'paid');
  assert.equal(failed.allowed, false);
  assert.equal(failed.remaining, 0);
  assert.equal(JSON.stringify(failed).includes(uid), false);
  assert.equal(JSON.stringify(failed).includes(base), false);
  assert.equal(readFileSync(db, 'utf8'), 'corrupt local storage');
  process.env[localKey] = 'relative';
  assert.equal((await reserveReply(uid, 'free')).allowed, false);
});

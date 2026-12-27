const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createRequire } = require('node:module');
const { resolve } = require('node:path');
const req = createRequire(resolve(__dirname, '../upstream/backend/package.json'));
req('reflect-metadata');
const { Prisma } = req('@prisma/client');
const { CareerController } = req('./dist/src/career/career.controller.js');
const { CareerDatabase } = req('./dist/src/career/career-database.js');
const { CareerService } = req('./dist/src/career/career.service.js');

const goalId = randomUUID(), otherGoal = randomUUID();
const envelope = { version: 1, uid: 'owner', workspaceId: 'personal', goalId };
const when = '2026-10-09T14:00:00.000Z';
const save = expectedRevision => ({ version: 1, goalId, expectedRevision });

// Run the controller, validators, owner checks, scoped transaction and service.
// Substitute only the external session and SQL connections.
function fixture() {
  const state = { flag: 'true', uid: 'owner', personal: true, member: true, identity: 'professional',
    goalKind: 'professional', draft: null, versions: new Map(), writes: 0, versionReads: 0 };
  const config = { get: key => ({
    AUTH_PUBLIC_ORIGIN: 'https://career.test', DATA_CAREER_ENABLED: 'true',
    DATA_CAREER_REVIEW_VERSIONS_ENABLED: state.flag,
  })[key] };
  const accounts = {
    authenticate: async () => ({ uid: state.uid }),
    me: async () => ({ identity: state.identity, age_band: 'adult', onboarding_complete: true }),
    rateLimit: async () => {},
  };
  const database = new CareerDatabase();
  database.transaction = async (run, write) => {
    let ownerChecked = false, locked = false;
    const execute = async (strings, ...args) => {
      const { sql, values } = Prisma.sql(strings, ...args);
      if (sql.includes('FROM persons p WHERE p.uid =') && sql.includes('FOR UPDATE')) {
        locked = write === true;
        return [{ uid: state.uid }];
      }
      if (sql.includes('FOR SHARE')) return [{ uid: state.uid }];
      if (sql.includes('AS allowed')) return [{ allowed: state.member }];
      if (sql.includes('AS personal FROM workspaces')) return state.member ? [{ personal: state.personal }] : [];
      if (sql.includes('FROM career_goals')) {
        ownerChecked = values[0] === 'owner' && values[1] === 'personal' &&
          values[2] === state.goalKind && values[3] === goalId;
        return ownerChecked ? [{ id: goalId }] : [];
      }
      if (sql.includes('FROM career_commands')) return [];
      assert.ok(ownerChecked, 'goal ownership must precede draft, history and receipt access');
      if (sql.includes('FROM self_review_versions')) {
        state.versionReads++;
        assert.equal(values[0], goalId);
        const versions = [...state.versions.values()].sort((a, b) => b.revision - a.revision);
        if (sql.includes('MAX(revision)')) return [{ latestVersionRevision: versions[0]?.revision ?? null }];
        if (sql.includes('ORDER BY revision DESC')) {
          assert.match(sql, /LIMIT 11/);
          if (values.length > 1) assert.match(sql, /revision\s*</);
          return versions.filter(row => values.length === 1 || row.revision < values[1]).slice(0, 11);
        }
        const found = state.versions.get(values[1]);
        return found ? [{ savedAt: found.savedAt }] : [];
      }
      if (sql.includes('FROM self_reviews')) {
        assert.equal(values[0], goalId);
        if (values.length === 2) {
          assert.ok(locked);
          assert.match(sql, /revision\s*=\s*\?.*FOR UPDATE/s);
          if (state.draft?.revision !== values[1]) return [];
        }
        return state.draft ? [{ ...state.draft }] : [];
      }
      assert.ok(locked, 'writes must use the existing workspace lock');
      if (sql.includes('INSERT INTO self_review_versions')) {
        const [id, revision, body] = values;
        assert.equal(id, goalId);
        assert.equal(state.versions.has(revision), false, 'a retry must not reinsert');
        const savedAt = new Date(when);
        state.versions.set(revision, { revision, body, savedAt });
        state.writes++;
        return [{ savedAt }];
      }
      if (sql.includes('INSERT INTO self_reviews')) {
        state.draft = { revision: values[1], body: values[2], updatedAt: new Date(when) };
        return 1;
      }
      if (sql.includes('UPDATE career_goals') || sql.includes('INSERT INTO career_commands')) return 1;
      assert.fail('Unexpected Career query');
    };
    return run({ $queryRaw: execute, $executeRaw: execute });
  };
  const service = new CareerService(database, config);
  const api = new CareerController(accounts, config, service);
  const token = 'f'.repeat(64);
  const request = (body, headers = {}) => ({
    body, cookies: { '__Host-visionary-csrf': token },
    get: key => ({ Origin: 'https://career.test', 'X-CSRF-Token': token, 'X-Visionary-Account': state.uid, ...headers })[key],
  });
  return { state,
    read: () => api.review(request(), 'personal', { goal: goalId }),
    draft: (expectedRevision, body) => {
      const data = { ...save(expectedRevision), body, commandId: randomUUID() };
      return api.saveReview(request(data), 'personal', data);
    },
    post: (body, workspace = 'personal', headers) => api.saveReviewVersion(request(body, headers), workspace, body),
    list: (query = { goal: goalId }, workspace = 'personal') => api.reviewVersions(request(), workspace, query),
  };
}

test('autosave changes only the private draft and explicit save copies the exact current revision', async () => {
  const { read, draft, post, list, state } = fixture();
  assert.deepEqual(await read(), { ...envelope, draft: { revision: 0, body: '', updatedAt: null },
    canSaveVersions: true, latestVersionRevision: null });
  await draft(0, '  My reflection.\n');
  assert.deepEqual(await list(), { ...envelope, items: [], next: null });
  const receipt = { ...envelope, revision: 1, savedAt: when };
  assert.deepEqual(await post(save(1)), receipt);
  await draft(1, 'Updated draft only.');
  assert.deepEqual(await post(save(1)), receipt);
  assert.equal(state.writes, 1);
  assert.deepEqual(await read(), { ...envelope, draft: { revision: 2, body: 'Updated draft only.', updatedAt: when },
    canSaveVersions: true, latestVersionRevision: 1 });
  assert.deepEqual(await list(), { ...envelope, items: [{ revision: 1, body: '  My reflection.\n', savedAt: when }], next: null });
});

test('no version can be created for a nonexistent, blank, superseded or future draft', async () => {
  const { draft, post, list } = fixture();
  await assert.rejects(post(save(1)), { status: 409 });
  await draft(0, ' \t\n');
  await assert.rejects(post(save(1)), { status: 409 });
  await draft(1, 'Second draft');
  for (const revision of [1, 3]) await assert.rejects(post(save(revision)), { status: 409 });
  assert.deepEqual((await list()).items, []);
});

test('the last valid draft revision can still be saved and used as an exclusive cursor', async () => {
  const { state, draft, post, list } = fixture();
  state.draft = { revision: 2147483646, body: 'Previous', updatedAt: new Date(when) };
  await post(save(2147483646));
  await draft(2147483646, 'Final text');
  assert.deepEqual(await post(save(2147483647)), { ...envelope, revision: 2147483647, savedAt: when });
  assert.deepEqual((await list({ goal: goalId, before: '2147483647' })).items,
    [{ revision: 2147483646, body: 'Previous', savedAt: when }]);
  await assert.rejects(draft(2147483647, 'Cannot increment again'), { status: 400 });
});

test('versions require feature opt-in, a personal workspace and an explicit professional profile', async () => {
  for (const settings of [{ flag: undefined }, { flag: 'false' }, { flag: true }, { personal: false },
    { identity: 'teacher', goalKind: 'teaching' }]) {
    const { read, state, post, list } = fixture();
    Object.assign(state, settings);
    assert.deepEqual(await read(), { ...envelope, ...(settings.identity && { goalKind: 'teaching' }),
      draft: { revision: 0, body: '', updatedAt: null } });
    await assert.rejects(post(save(1)), { status: 404 });
    await assert.rejects(list(), { status: 404 });
    assert.equal(state.versionReads, 0);
  }
});

test('history and retries recheck ownership, workspace, membership and goal kind', async () => {
  const { state, draft, post, list } = fixture();
  await draft(0, 'Private draft');
  await post(save(1));
  const reads = state.versionReads;
  await assert.rejects(post(save(1), 'other'), { status: 404 });
  await assert.rejects(list({ goal: goalId }, 'other'), { status: 404 });
  await assert.rejects(post({ ...save(1), goalId: otherGoal }), { status: 404 });
  await assert.rejects(list({ goal: otherGoal }), { status: 404 });
  for (const denied of [{ uid: 'other' }, { goalKind: 'teaching' }, { member: false }, { personal: false }, { flag: 'false' }]) {
    const previous = { ...state };
    Object.assign(state, denied);
    await assert.rejects(post(save(1)), { status: 404 });
    await assert.rejects(list(), { status: 404 });
    assert.equal(state.versionReads, reads);
    assert.equal(state.writes, 1);
    Object.assign(state, previous);
  }
});

test('version endpoints reject injected content, invalid revisions, cursors, CSRF and stale accounts', async () => {
  const { post, list, state } = fixture();
  for (const change of [{ version: 2 }, { body: 'replacement' }, { goalKind: 'professional' }, { uid: 'owner' },
    { commandId: randomUUID() }, { goalId: 'invalid' }, ...[0, -1, 1.5, '1', null, 2147483648].map(expectedRevision => ({ expectedRevision }))]) {
    await assert.rejects(post({ ...save(1), ...change }), { status: 400 });
  }
  for (const before of ['', '0', '-1', '01', '1.5', 1, ['1'], '2147483648']) {
    await assert.rejects(list({ goal: goalId, before }), { status: 400 });
  }
  await assert.rejects(list({ goal: goalId, after: '1' }), { status: 400 });
  await assert.rejects(post(save(1), 'personal', { 'X-CSRF-Token': '' }), { status: 403 });
  await assert.rejects(post(save(1), 'personal', { 'X-Visionary-Account': 'other' }), { status: 409 });
  assert.equal(state.versionReads, 0);
});

test('history uses descending saved revisions and an exclusive cursor even with gaps and later saves', async () => {
  const { state, draft, list, post } = fixture();
  for (let n = 1; n <= 12; n++) {
    await draft(n - 1, 'Version ' + n);
    if (n !== 6) await post(save(n));
  }
  const page = await list();
  assert.deepEqual(page.items.map(row => row.revision), [12, 11, 10, 9, 8, 7, 5, 4, 3, 2]);
  assert.equal(page.next, 2);
  await draft(12, 'Later');
  await post(save(13));
  assert.deepEqual(await list({ goal: goalId, before: '2' }), {
    ...envelope, items: [{ revision: 1, body: 'Version 1', savedAt: when }], next: null });
  assert.equal((await list({ goal: goalId, before: '12' })).next, null);
  assert.equal(state.writes, 12);
});

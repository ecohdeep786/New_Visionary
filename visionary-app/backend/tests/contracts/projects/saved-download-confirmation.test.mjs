import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const req = createRequire(new URL('../../../upstream/backend/package.json', import.meta.url));
const { PrivateProjectService } = req('./dist/src/projects/project-service.js');
const owner = { uid: 'reader', workspaceId: 'personal' };
const project = 'prj_' + randomUUID();
const upload = 'file_' + randomUUID();
const policy = 'review-v1';
const confirm = () => ({ policy, confirmed: true, confirmationId: randomUUID() });
const denied = { code: 'download_permission' };

function fixture(dynamic = false) {
  const state = { reads: 0, grants: new Map(), now: 0, allowed: true, generation: 1 };
  const tx = { async $queryRaw(strings, ...args) {
    const sql = strings.join('?');
    if (/SELECT p.uid FROM persons|SELECT uid FROM workspaces/.test(sql)) return [{ uid: owner.uid }];
    if (/SELECT id FROM workspace_memberships/.test(sql)) return [];
    if (/AS allowed/.test(sql)) return [{ allowed: state.allowed }];
    if (/FROM build_revision_files/.test(sql)) return [{
      scanner: 'ClamAV/1.2.3/456', objectId: 'object', generation: state.generation, storageGeneration: '17',
      digest: 'a'.repeat(64), type: 'text/plain', bucket: 'test', objectName: 'saved', size: 1,
    }];
    if (/saved_download_once/.test(sql)) {
      const [uid, id, scope, edition, action] = args;
      const grant = state.grants.get(id);
      if (action === 'issue') {
        if (grant) return [{ accepted: false }];
        state.grants.set(id, { uid, scope, edition, until: state.now + 300000 });
      } else {
        assert.equal(action, 'consume');
        if (!grant || grant.revoked || grant.used || grant.until <= state.now ||
            grant.uid !== uid || grant.scope !== scope || grant.edition !== edition) return [{ accepted: false }];
        grant.used = true;
      }
      return [{ accepted: true }];
    }
    // Even a legacy reusable grant must never authorize an unconfirmed download.
    if (/FROM consent_grants/.test(sql)) return [{ id: 'reusable' }];
    assert.fail('Unexpected statement ' + sql);
  } };
  const service = new PrivateProjectService({ $transaction: work => work(tx) }, undefined, undefined, {
    read: async () => { state.reads++; return Uint8Array.of(1); },
  }, dynamic ? () => state.policy ?? policy : policy);
  const run = (body, recheck = async () => {}, version = 3, file = upload) =>
    service.downloadFile(project, owner, version, file, recheck, undefined, body);
  return { state, run };
}

test('only explicit confirmation of the current policy can start a read', async () => {
  const { state, run } = fixture();
  for (const body of [null, undefined, {}, { ...confirm(), confirmed: false }, { ...confirm(), confirmed: 'true' },
    { ...confirm(), policy: 'old' }, { ...confirm(), confirmationId: 'invalid' }, { ...confirm(), uid: 'other' }])
    await assert.rejects(run(body), denied);
  assert.equal(state.reads, 0);
});

test('a policy change during storage cancels delivery and invalidates older reviews', async () => {
  const { state, run } = fixture(true);
  await assert.rejects(run(confirm(), async () => { state.policy = 'review-v2'; }), denied);
  await assert.rejects(run(confirm()), denied);
  assert.equal(state.reads, 1);
  assert.deepEqual(await run({ ...confirm(), policy: state.policy }), Uint8Array.of(1));
});

test('one confirmation survives neither concurrent replay nor a different file or revision', async () => {
  const { state, run } = fixture();
  const body = confirm();
  const results = await Promise.allSettled([run(body), run(body)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.ok([...state.grants.values()][0].used);
  await assert.rejects(run(body), denied);
  await assert.rejects(run(body, undefined, 4), denied);
  await assert.rejects(run(body, undefined, 3, 'file_' + randomUUID()), denied);
  assert.equal(state.reads, 1);
  assert.deepEqual(await run(confirm()), Uint8Array.of(1));
});

for (const cause of ['withdrawn', 'expired', 'membership', 'generation', 'session']) {
  test('refuse delivery after ' + cause + ' changes during storage and require a new decision', async () => {
    const { state, run } = fixture();
    const body = confirm();
    await assert.rejects(run(body, async () => {
      if (cause === 'withdrawn') [...state.grants.values()][0].revoked = true;
      if (cause === 'expired') state.now = 300000;
      if (cause === 'membership') state.allowed = false;
      if (cause === 'generation') state.generation++;
      if (cause === 'session') throw Error('Session ended');
    }), cause === 'session' ? /Session ended/ : ['generation','membership'].includes(cause) ? { code: 'unavailable' } : denied);
    state.allowed = true;
    await assert.rejects(run(body), denied);
    assert.equal(state.reads, 1);
    await run(confirm(), async () => { state.now += 299999; });
  });
}

test('the isolated permission routine is scoped to one purpose and closes at the database clock', () => {
  const sql = readFileSync(new URL('../../../../infrastructure/gcp/project-api/saved-download-once.sql', import.meta.url), 'utf8');
  for (const pattern of [/SET search_path = pg_catalog, pg_temp/, /interval '5 minutes'/, /ON CONFLICT DO NOTHING/,
    /"expiresAt" > stamp/, /"revokedAt" IS NULL/, /purpose = 'downloads'/, /REVOKE ALL .* FROM PUBLIC/])
    assert.match(sql, pattern);
  assert.doesNotMatch(sql, /GRANT (?:INSERT|UPDATE|DELETE|ALL)/);
});

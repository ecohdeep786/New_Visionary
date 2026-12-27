const test = require('node:test');
const assert = require('node:assert/strict');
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
      if (sql.includes('FROM guide_ask_jobs') || sql.includes('FROM guide_transcriptions')) return [row];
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
    const { tx } = fixture(row, { allowed: true, owner: true });
    assert.equal(await guideWorkerScope(tx, row, false), true);
    for (const field of ['contextId', 'sourceRevision']) {
      assert.equal(await guideWorkerScope(tx, { ...row, [field]: null }, false), false);
    }
    const denied = fixture(row, { allowed: false, owner: true });
    assert.equal(await guideWorkerScope(denied.tx, row, false), false);
  });

  for (const phase of ['claim', 'finish']) {
    test(contextKind + ' ownership lost before ' + phase + ' cancels Ask and discards the voice clip', async () => {
      const { db, writes } = fixture(row, { allowed: true, owner: false });
      const ask = new AskRunWorker(db, target, {}, false);
      const clip = new GuideClipWorker(db, target, {}, false);
      if (phase === 'claim') {
        assert.equal(await ask.claim('1'), null);
        assert.equal(await clip.claim('1'), null);
      } else {
        assert.equal(await ask.finish({ id: row.id, token: 'lease' }, null), false);
        await clip.finish({ clip: row, token: 'lease' }, null);
      }
      assert.equal(writes.find(w => w.sql.includes('UPDATE guide_runs'))?.values[0], 'cancelled');
      assert.equal(writes.find(w => w.sql.includes('UPDATE guide_transcriptions'))?.values[0], 'discarded');
      assert.ok(!writes.some(w => /guide_turns|guide_drafts/.test(w.sql)));
    });
  }
}

test('a general conversation does not require personal workspace ownership', async () => {
  const { tx } = fixture(context, { allowed: true, owner: false });
  const general = { ...context, contextKind: null, contextId: null, sourceRevision: null };
  assert.equal(await guideWorkerScope(tx, general, false), true);
  assert.equal(await guideWorkerScope(tx, { ...general, archived: true }, false), false);
  assert.equal(await guideWorkerScope(tx, { ...context, contextKind: 'classwork' }, false), false);
  assert.equal(await guideWorkerScope(tx, { ...context, contextKind: 'career' }, false), false);
});

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const req = createRequire(new URL('../../../upstream/backend/package.json', import.meta.url));
const { prepareUploadIntent, UploadService } = req('./dist/src/file/upload.service.js');

test('KAN-59 rejects paths and unsupported types before reserving storage', async () => {
  const intent = { uid: 'owner', name: 'notes.txt', declaredType: 'text/plain', declaredSize: 1, expectedDigest: 'a'.repeat(64) };
  const clock = async () => new Date(0);
  assert.equal((await prepareUploadIntent(intent, clock)).state, 'INTENT');
  for (const change of [{ name: '../notes' }, { name: 'folder\\notes' }, { declaredType: 'text/html' }]) {
    await assert.rejects(prepareUploadIntent({ ...intent, ...change }, clock), { code: 'invalid_intent' });
  }
});

test('KAN-59 scoped scan skips other owners, cancelled work and already accepted generations', async () => {
  let state = 'CANCELLED';
  const store = { get: async (uid, id) => uid === 'owner' ? { uid, id, state } : null };
  const service = new UploadService(store, {});
  await assert.rejects(service.scan('file', 'other'), { code: 'not_found' });
  await assert.rejects(service.scan('file', 'owner'), { code: 'state_conflict' });
  state = 'READY';
  assert.equal((await service.scan('file', 'owner')).state, 'READY');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import config from '../vite.config.js';

const modulePath = fileURLToPath(new URL('../node_modules/@firebase/app/dist/esm/index.esm.js', import.meta.url));
const sdk = await readFile(modulePath, 'utf8');
const oldChoice = 'this._canUseIndexedDBPromise = this.runIndexedDBEnvironmentCheck();';
const memory = 'this._canUseIndexedDBPromise = Promise.resolve(false);';
const find = plugins => plugins?.find(p => p?.name === 'visionary-firebase-heartbeat');

test('returning accounts run cleanup without an identity SDK call or a dashboard visit', async () => {
  const context = await readFile(new URL('../src/lib/AuthContext.jsx', import.meta.url), 'utf8');
  const client = await readFile(new URL('../src/api/firebase/client.js', import.meta.url), 'utf8');
  assert.match(context, /if \(user\?\.id\) void retireHeartbeat\(import\.meta\.env\.VITE_FIREBASE_APP_ID\?\.trim\(\)\)/);
  assert.match(client, /void retireHeartbeat\(config\.appId\)/);
  assert.match(client, /persistence: inMemoryPersistence/);
});

test('the installed browser SDK uses only the existing memory fallback in both bundle paths', async () => {
  const prod = config({ mode: 'production', isSsrBuild: false });
  const dev = config({ mode: 'development', isSsrBuild: false });
  const plugin = find(prod.plugins);
  assert.ok(plugin);
  const expected = sdk.replace(oldChoice, memory);
  assert.notEqual(expected, sdk);
  assert.equal(plugin.transform(sdk, modulePath.replaceAll('\\', '/')).code, expected);
  assert.equal(plugin.transform(sdk, '/other/package/dist/esm/index.esm.js'), null);
  assert.equal(plugin.transform(sdk, modulePath, { ssr: true }), null);
  assert.equal(find(dev.plugins).transform(sdk, modulePath).code, expected);
  let matched = false;
  await find(dev.optimizeDeps.esbuildOptions.plugins).setup({ onLoad({ filter }, cb) {
    assert.ok(filter.test(modulePath));
    assert.ok(filter.test(modulePath.replaceAll('\\', '/')));
    assert.equal(filter.test('/other/package/dist/esm/index.esm.js'), false);
    matched = cb;
  } });
  assert.equal((await matched({ path: modulePath })).contents, expected);
  for (const changed of [sdk.replace(oldChoice, ''), sdk + oldChoice, sdk.replace('0.16.3', '0.16.4')]) {
    assert.throws(() => plugin.transform(changed, modulePath), /heartbeat/i);
  }
});

test('the migration removes only the previous record of this exact Firebase application', async () => {
  const { retireHeartbeat } = await import('../src/api/firebase/heartbeat.js');
  const calls = [];
  const db = { version: 1, objectStoreNames: { contains: name => name === 'firebase-heartbeat-store' },
    transaction(name, mode) {
      calls.push([name, mode]);
      const tx = { objectStore: store => ({ delete(key) {
        calls.push([store, key]);
        queueMicrotask(() => tx.oncomplete());
      } }) };
      return tx;
    },
    close() { calls.push('closed'); },
  };
  const storage = {
    databases: async () => [{ name: 'firebase-heartbeat-database', version: 1 }],
    open(name) {
      calls.push(name);
      const req = { result: db };
      queueMicrotask(() => req.onsuccess());
      return req;
    },
  };
  await retireHeartbeat('sample-app', storage);
  assert.deepEqual(calls, ['firebase-heartbeat-database', ['firebase-heartbeat-store', 'readwrite'],
    ['firebase-heartbeat-store', 'visionary-auth!sample-app'], 'closed']);
});

test('storage restrictions and missing or replaced databases never block authentication', async () => {
  const { retireHeartbeat } = await import('../src/api/firebase/heartbeat.js');
  let opens = 0, aborts = 0;
  const absent = { databases: async () => [], open() { opens++; } };
  await retireHeartbeat('sample-app', absent);
  await retireHeartbeat('', { open() { opens++; } });
  await retireHeartbeat('sample-app', { databases() { throw Error('denied'); } });
  await retireHeartbeat('sample-app', { open() { throw Error('disabled'); } });
  assert.equal(opens, 0);
  await retireHeartbeat('sample-app', { open() {
    const req = { transaction: { abort() { aborts++; } } };
    queueMicrotask(() => { req.onupgradeneeded(); req.onerror(); });
    return req;
  } });
  assert.equal(aborts, 1);
});

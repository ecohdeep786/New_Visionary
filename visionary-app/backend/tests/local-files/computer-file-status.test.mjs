import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { mkdtemp, mkdir, realpath, rm, unlink, writeFile } from 'node:fs/promises';
import { fileRuntimeEntries } from '../../scripts/computer-file-layout.mjs';
import { inspectComputerFiles } from '../../scripts/computer-file-status.mjs';
import { requireRunningDatabase } from '../../scripts/computer-file-database.mjs';

async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'file-check-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const product = join(root, 'visionary-app'), directory = join(root, 'private'), cluster = join(directory, 'postgres');
  const frontend = join(product, 'frontend');
  for (const folder of [frontend, cluster, join(directory, 'objects')]) await mkdir(folder, { recursive: true });
  await writeFile(join(cluster, 'PG_VERSION'), '16\n');
  const bind = (extra = {}) => writeFile(join(directory, 'runtime.json'), JSON.stringify({
    version: 1, frontendRoot: frontend, product, databaseUrl: 'secret-value', ...extra,
  }));
  return { product, directory, cluster, frontend, bind };
}

test('a stopped cluster stays stopped on repeated opens', async t => {
  const { cluster } = await fixture(t);
  const calls = [];
  function probe(program, args) { calls.push([program, ...args]); return 3; }
  for (let attempt = 0; attempt < 2; attempt++)
    assert.throws(() => requireRunningDatabase(cluster, probe), /not running/);
  assert.deepEqual(calls, Array(2).fill(['pg_ctl', '-D', cluster, 'status']));
});

test('a running process must belong to the expected local cluster', async t => {
  const { cluster } = await fixture(t);
  const pid = data => writeFile(join(cluster, 'postmaster.pid'), ['123', data, '1', '55479', '', '127.0.0.1'].join('\n'));
  await pid(join(cluster, 'wrong'));
  assert.throws(() => requireRunningDatabase(cluster, () => 0), /identity/);
  await pid(cluster);
  assert.doesNotThrow(() => requireRunningDatabase(cluster, () => 0));
});

test('inspection reports independent blockers without printing data or treating a partial installation as ready', async t => {
  const { product, directory, frontend, bind } = await fixture(t);
  const inspect = () => inspectComputerFiles(product, directory);
  const missing = await inspect();
  assert.ok(missing.includes('runtime'));
  await bind({ frontendRoot: join(product, 'old'), product: join(product, 'missing') });
  const stale = await inspect();
  for (const problem of ['frontend', 'product', 'pin', 'build', 'marker', 'database']) assert.ok(stale.includes(problem), problem);
  assert.doesNotMatch(JSON.stringify(stale), /secret-value|file-check-|runtime.json/);
  await bind();
  await writeFile(join(frontend, '.visionary-file-computer.local'), '{"storage":"computer"}');
  await writeFile(join(directory, 'objects', '.visionary-file-instance'), 'a'.repeat(64));
  const partial = await inspect();
  for (const fixed of ['frontend', 'product', 'pin', 'marker']) assert.ok(!partial.includes(fixed), fixed);
  assert.ok(partial.includes('database'));
  assert.ok(partial.includes('build'));
  for (const file of [...fileRuntimeEntries, 'scripts/computer-file-backup.mjs']) {
    const path = join(product, 'backend', file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, '');
  }
  assert.ok(!(await inspect()).includes('build'));
  for (const file of ['scripts/local-files.database.mjs', 'upstream/backend/dist/src/workspace-files/workspace-files.storage.js']) {
    const path = join(product, 'backend', file);
    await unlink(path);
    assert.ok((await inspect()).includes('build'), file);
    await writeFile(path, '');
  }
});

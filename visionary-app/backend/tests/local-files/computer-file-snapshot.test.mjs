import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, realpath, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { verifyFileSnapshot } from '../../scripts/computer-file-backup.mjs';

const hash = data => createHash('sha256').update(data).digest('hex');
const marker = '.visionary-file-instance';
const object = 'objects/ab/ab' + 'c'.repeat(62);
const part = 'uploads/1ad31181-bc88-439a-b838-aa7b8c51be03.part';

async function archive(t, { pending = false, instance = 'c'.repeat(64) } = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'file-proof-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, (pending ? 'pending-' : '') + 'snapshot-' + 'd'.repeat(32));
  await mkdir(join(path, 'objects', 'ab'), { recursive: true });
  await mkdir(join(path, 'uploads'));
  const files = [];
  for (const [name, data] of [[marker, instance], ['files.dump', 'synthetic dump'], [object, 'worksheet'], [part, 'partial']]) {
    await writeFile(join(path, name), data);
    files.push({ name, size: Buffer.byteLength(data), sha256: hash(data) });
  }
  const raw = JSON.stringify({ version: 1, schema: 'filedev_' + 'b'.repeat(32), files });
  await writeFile(join(path, 'manifest.json'), raw);
  return { root, path, digest: hash(raw) };
}

test('archive verification also works before backend or database dependencies are installed', async t => {
  const { path, root, digest } = await archive(t);
  const tool = join(root, 'computer-file-backup.mjs');
  await copyFile(new URL('../../scripts/computer-file-backup.mjs', import.meta.url), tool);
  const { verifyFileSnapshot: verify } = await import(pathToFileURL(tool).href);
  const manifest = await verify(path, digest);
  assert.deepEqual(manifest.files.map(file => file.name), [marker, 'files.dump', object, part]);
});

test('interrupted capture and invalid instance records are rejected even with matching hashes', async t => {
  for (const options of [{ pending: true }, { instance: 'x'.repeat(64) }, { instance: '123' }]) {
    const { path, digest } = await archive(t, options);
    await assert.rejects(verifyFileSnapshot(path, digest), /verification failed/);
  }
});

test('verification detects a wrong receipt, altered bytes, lost partial upload and untracked file', async t => {
  const { path, digest } = await archive(t);
  const verify = () => verifyFileSnapshot(path, digest);
  assert.equal((await verify()).files.length, 4);
  await assert.rejects(verifyFileSnapshot(path, '1'.repeat(64)), /verification failed/);
  await writeFile(join(path, object), 'worksheet'.toUpperCase());
  await assert.rejects(verify(), /verification failed/);
  await writeFile(join(path, object), 'worksheet');
  await unlink(join(path, part));
  await assert.rejects(verify(), /verification failed/);
  await writeFile(join(path, part), 'partial');
  await writeFile(join(path, 'other'), 'untracked');
  await assert.rejects(verify(), /verification failed/);
});

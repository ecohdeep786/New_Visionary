import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as cloud from '../scripts/worktree-rendering.mjs';

const base = '/api/workspaces/personal%3A123/';
const permits = (path, method, selection) => cloud.hostedRequestAllowed(
  { method, headers: { 'x-visionary-workspace-storage': selection } }, base + path,
);

test('both role hosts stay online with a previous computer choice, without reading or changing it', async () => {
  for (const host of cloud.productPorts.values()) {
    globalThis.window = { location: { host } };
    globalThis.document = { get cookie() { throw Error('Must not read the old preference'); } };
    try {
      const source = await readFile(new URL('../src/lib/workspaceProvider.js', import.meta.url), 'utf8');
      const mod = await import('data:text/javascript,' + encodeURIComponent(source.replaceAll('import.meta.env', '({ DEV: true })')) + '#' + host);
      assert.equal(mod.computerWorkspace(), false);
      assert.equal(mod.workspaceChooserAvailable(), false);
      assert.equal(mod.switchWorkspaceStorage(), false);
      for (const path of ['apps/documents/items', 'files?view=home']) {
        assert.deepEqual(mod.workspaceRequestHeaders('/api', base.slice(4) + path), { 'X-Visionary-Workspace-Storage': 'hosted' });
      }
      assert.deepEqual(mod.workspaceRequestHeaders('/api', '/session'), {});
    } finally {
      delete globalThis.document;
      delete globalThis.window;
    }
  }
});

test('the hosted bridge blocks stale writes, computer reads and local-only classroom documents', () => {
  for (const path of ['apps/documents/items', 'files', 'files/items/abc']) {
    assert.ok(permits(path, 'GET'));
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      assert.ok(permits(path, method, 'hosted'));
      assert.equal(permits(path, method), false);
    }
    for (const marker of ['computer', 'unknown', 'hosted, computer']) {
      assert.equal(permits(path, 'GET', marker), false);
      assert.equal(permits(path, 'POST', marker), false);
    }
  }
  assert.equal(permits('apps/classroom-documents/test', 'POST', 'hosted'), false);
  assert.equal(permits('classes', 'GET', 'computer'), false);
  assert.ok(permits('classes', 'POST'));
});

test('paired startup never mounts a computer database or a loopback classroom hub', async () => {
  for (const script of ['worktree-dev', 'worktree-rendering']) {
    const text = await readFile(new URL('../scripts/' + script + '.mjs', import.meta.url), 'utf8');
    assert.doesNotMatch(text, /mountComputerFiles|worktreeClassroom|visionary-file-computer|visionary-computer-apps/);
  }
});

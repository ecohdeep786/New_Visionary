import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createComputerCopy } from '../src/lib/filePickerImport.js';
import { sourceLimit } from '../src/lib/deviceImport.js';
import { pickerPageResults } from '../src/lib/filePickerSources.js';
import { workspaceAppsCopy } from '../src/lib/workspaceAppsCopy.js';

function fixture(app = 'documents', data = 'Read chapter 4') {
  const sheets = app === 'sheets';
  const bytes = Buffer.from(data);
  const source = {
    id: 'cb5b26f9-fffb-44bd-b03c-e39421b63f7a', name: sheets ? 'Lab.csv' : 'Lab.txt',
    kind: 'file', mimeType: sheets ? 'text/csv' : 'text/plain', previewKind: 'text',
    workspaceId: 'workspace', ownerUid: 'person', capability: 'owner', shared: false, trashedAt: null,
    revision: 7, sizeBytes: bytes.length, digest: createHash('sha256').update(bytes).digest('hex'),
  };
  const current = { ...source };
  const controller = new AbortController();
  const receipt = { capabilities: { edit: true } };
  const body = { blob: new Blob([bytes], { type: source.mimeType }), mimeType: source.mimeType + '; charset=utf-8' };
  const reads = [], posts = [];
  const files = {
    async detail(id, signal) {
      assert.equal(signal, controller.signal);
      reads.push(['detail', id]);
      return { item: current, capabilities: receipt.capabilities };
    },
    async content(id, { version, signal }) {
      assert.equal(signal, controller.signal);
      reads.push(['content', id, version]);
      return body;
    },
  };
  const client = {
    workspaceId: 'workspace', accountId: 'person',
    async appCreate(target, name, content, signal) {
      assert.equal(signal, controller.signal);
      posts.push({ target, name, content });
      return {
        item: { id: 'b1e15580-7ee8-4a0c-9f76-1615c64be2a9', app, kind: sheets ? 'sheet' : 'document',
          workspaceId: 'workspace', shared: false, revision: 1, name },
        app, content, revision: 1, capabilities: { edit: true },
      };
    },
  };
  const run = () => createComputerCopy(app, source, files, client, controller.signal);
  return { run, controller, client, source, current, receipt, files, body, reads, posts };
}

test('an import reads precisely the confirmed revision, then sends only the validated copy', async () => {
  for (const [app, input] of [['documents', 'Chapter 4\nবাংলা'], ['sheets', 'Name,Code\nExample,=A1']]) {
    const { run, source, reads, posts } = fixture(app, input);
    await run();
    assert.deepEqual(reads, [['detail', source.id], ['content', source.id, 7]]);
    assert.equal(posts.length, 1);
    assert.equal(posts[0].name, 'Lab');
    assert.equal(posts[0].target, app);
    if (app === 'sheets') assert.deepEqual(posts[0].content.sheets[0].cells.B2, { v: '=A1' });
    else assert.equal(posts[0].content.blocks[1].runs[0].text, 'বাংলা');
    for (const privateValue of [source.id, source.digest, source.ownerUid]) assert.ok(!JSON.stringify(posts).includes(privateValue));
  }
});

test('changes in ownership, metadata or permission prevent even the versioned byte request', async () => {
  for (const change of [
    { id: 'another' }, { workspaceId: 'other' }, { ownerUid: 'other' }, { shared: true }, { capability: 'viewer' },
    { revision: 8 }, { digest: '1'.repeat(64) }, { sizeBytes: 4 }, { name: 'Changed.txt' },
    { mimeType: 'text/markdown' }, { trashedAt: '2027-01-01' }, { previewKind: 'none' },
  ]) {
    const { run, current, reads, posts } = fixture();
    Object.assign(current, change);
    await assert.rejects(run());
    assert.equal(reads.length, 1);
    assert.equal(posts.length, 0);
  }
  const locked = fixture();
  locked.receipt.capabilities.edit = false;
  await assert.rejects(locked.run(), /denied/);
  assert.equal(locked.reads.length, 1);
  assert.equal(locked.posts.length, 0);
});

test('MIME, byte count, digest, encoding, size and parser failures never issue an online write', async () => {
  for (const patch of [
    { mimeType: 'application/octet-stream' }, { blob: new Blob(['Read chapter 4'], { type: 'text/csv' }) },
    { blob: new Blob(['Read chapter']) }, { blob: new Blob(['Read chapter 5']) },
    { blob: { size: 14, arrayBuffer: async () => new ArrayBuffer(4) } },
  ]) {
    const { run, body, posts } = fixture();
    Object.assign(body, patch);
    await assert.rejects(run(), /unreadable/);
    assert.equal(posts.length, 0);
  }
  for (const [app, data] of [['documents', [0xc3, 0x28]], ['documents', 'A\0B'],
    ['documents', 'A'.repeat(sourceLimit + 1)], ['sheets', '"unfinished'], ['sheets', 'x,y\nz']]) {
    const { run, posts } = fixture(app, data);
    await assert.rejects(run());
    assert.equal(posts.length, 0);
  }
});

test('a cancelled dialog or account switch cannot finish an import from the previous selection', async () => {
  const aborted = fixture();
  aborted.files.content = async () => { aborted.controller.abort(); return aborted.body; };
  await assert.rejects(aborted.run(), { name: 'AbortError' });
  assert.equal(aborted.posts.length, 0);
  const changed = fixture();
  changed.client.accountId = 'other';
  await assert.rejects(changed.run());
  assert.equal(changed.reads.length, 0);
  assert.equal(changed.posts.length, 0);
});

test('pagination preserves earlier matches and rejects opaque cursor loops and mixed sources', () => {
  const first = { mode: 'copy', nextCursor: 'page_2', items: [{ id: 'a', name: 'Recent' }] };
  const next = { mode: 'copy', nextCursor: null, items: [first.items[0], { id: 'b', name: 'Older' }] };
  assert.deepEqual(pickerPageResults([first, next]).items.map(item => item.name), ['Recent', 'Older']);
  assert.equal(pickerPageResults([first, first]), null);
  assert.equal(pickerPageResults([first, { ...next, mode: 'original' }]), null);
  assert.equal(pickerPageResults([{ ...first, nextCursor: '?q=private' }]), null);
  assert.equal(pickerPageResults([{ ...first, nextCursor: 'x'.repeat(65) }]), null);
  for (const key of ['Load more', 'Load more files to continue searching.', 'Refresh files',
    'The selected version could not be verified. Refresh files and choose a version again.']) {
    assert.match(workspaceAppsCopy('hi')(key), /\p{Script=Devanagari}/u);
    assert.match(workspaceAppsCopy('bn')(key), /\p{Script=Bengali}/u);
  }
});

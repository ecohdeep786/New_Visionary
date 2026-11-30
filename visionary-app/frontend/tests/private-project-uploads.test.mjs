import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { privateProjectUploads } from '../src/services/privateProjectUploads.js';
import { createAuthTransport } from '../src/api/firebase/authTransport.js';
import { projectCopy, uploadedPercent } from '../src/lib/projectCopy.js';

const id = 'file_e678f9ee-f308-4fdb-a217-fcd9e2f562b7';
test('a new browser instance resumes from the server offset and refuses a different file', async () => {
  const bytes = Buffer.alloc(524290, 65);
  const file = new File([bytes], 'My notes.txt', { type: 'text/plain' });
  const root = '/project/assets/uploads';
  const receipt = {
    uploadId: id,
    name: file.name,
    expectedDigest: createHash('sha256').update(bytes).digest('hex'),
    declaredSize: file.size,
    declaredType: file.type,
    chunkBytes: 524288,
    bytesReceived: 0,
    state: 'uploading',
    expiresAt: '2026-12-01T00:00:00Z',
  };
  const offsets = [];
  let lost = true;
  const server = async (path, options) => {
    if (path === root && options.method === 'POST')
      assert.equal(options.body.expectedDigest, receipt.expectedDigest);
    else if (path.includes('/parts/')) {
      const offset = Number(path.split('/').at(-1));
      offsets.push(offset);
      assert.equal(offset, receipt.bytesReceived);
      const part = Buffer.from(await options.bytes.arrayBuffer());
      assert.deepEqual(part, bytes.subarray(offset, offset + part.length));
      receipt.bytesReceived += part.length;
      if (lost) {
        lost = false;
        throw Error('Connection lost after commit');
      }
    } else if (path.endsWith('/complete')) receipt.state = 'checking';
    else assert.equal(path, root + '/' + id);
    return { ...receipt };
  };
  const client = () => privateProjectUploads(() => '/project', server);
  const opts = { commandId: 'cmd', signal: new AbortController().signal, onProgress: () => {} };
  await assert.rejects(client().transfer('project', file, opts), /Connection lost/);
  await assert.rejects(
    client().transfer('project', new File([Buffer.alloc(bytes.length, 66)], file.name, { type: file.type }), {
      ...opts,
      resumeId: id,
    }),
    { code: 'different_file' },
  );
  const result = await client().transfer('project', file, { ...opts, resumeId: id });
  assert.equal(result.state, 'checking');
  assert.deepEqual(offsets, [0, 524288]);
});

test('binary project parts use the ordinary account and CSRF transport without JSON serialization', async () => {
  const calls = [];
  const api = createAuthTransport({
    basePath: '/api',
    getLocks: () => null,
    fetchImpl: async (url, opts) => {
      calls.push({ url, ...opts });
      return Response.json(url === '/api/auth/csrf' ? { token: 'fixture' } : { bytesReceived: 3 });
    },
  });
  const bytes = new Blob([Uint8Array.of(0, 128, 255)], { type: 'application/octet-stream' });
  await api('/workspaces/w/projects/p/assets/uploads/f/parts/0', { method: 'PUT', bytes, accountId: 'u' });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body, bytes);
  assert.equal(calls[1].headers['Content-Type'], 'application/octet-stream');
  assert.equal(calls[1].headers['X-CSRF-Token'], 'fixture');
  assert.equal(calls[1].headers['X-Visionary-Account'], 'u');
  assert.equal(calls[1].cache, 'no-store');
  assert.equal(calls[1].credentials, 'same-origin');
});

test('project upload actions and recovery messages have Hindi and Bengali copy', () => {
  for (const [locale, script] of [
    ['hi', /[\u0900-\u097f]/u],
    ['bn', /[\u0980-\u09ff]/u],
  ]) {
    for (const label of [
      'Project files',
      'Add file',
      'Choose file',
      'Checking file…',
      'Ready',
      'Choose the same file to resume.',
      'Resume',
      'Retry upload',
      'Upload expired',
      'File unavailable',
    ]) {
      assert.match(projectCopy(locale)(label), script, label);
    }
  }
});

test('the upload percentage reaches 100 only after the server has recorded every byte', () => {
  for (const locale of ['en', 'hi', 'bn']) {
    const fmt = new Intl.NumberFormat(locale, {style: 'percent'});
    assert.equal(uploadedPercent(0, 524291, locale), fmt.format(0));
    assert.equal(uploadedPercent(524288, 524291, locale), fmt.format(0.99));
    assert.equal(uploadedPercent(524291, 524291, locale), fmt.format(1));
  }
});

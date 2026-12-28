import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { privateProjectUploads } from '../src/services/privateProjectUploads.js';
import { createAuthTransport } from '../src/api/firebase/authTransport.js';
import { projectCopy, uploadedPercent } from '../src/lib/projectCopy.js';

const id = 'file_e678f9ee-f308-4fdb-a217-fcd9e2f562b7';

const smallFile = new File(['notes'], 'Notes.txt', { type: 'text/plain' });
const original = {
  uploadId: id, name: smallFile.name, expectedDigest: createHash('sha256').update('notes').digest('hex'),
  declaredSize: smallFile.size, declaredType: smallFile.type, chunkBytes: 4,
  state: 'uploading', bytesReceived: 4, expiresAt: '2027-01-01T00:00:00Z',
};
const full = { ...original, bytesReceived: smallFile.size };

const rows = Array.from({ length: 22 }, (_, index) => ({
  ...original, uploadId: 'file_' + index.toString(16).padStart(8, '0') + id.slice(13),
}));

test('upload pages advance from the exact last ID and can include a freshly uploaded file', async () => {
  const cursor = rows[19].uploadId;
  const last = rows.at(-1);
  const files = privateProjectUploads(() => '/project', async path => {
    if (path.endsWith('/' + last.uploadId)) return last;
    if (path.endsWith('/uploads')) return { items: rows.slice(0, 20), next: cursor };
    assert.equal(path, '/project/assets/uploads?after=' + cursor);
    return { items: rows.slice(20), next: null };
  });
  const first = await files.list('project', null);
  assert.equal(first.next, cursor);
  assert.deepEqual(await files.progress('project', last.uploadId), last);
  const second = await files.list('project', first.next);
  assert.deepEqual([...first.items, ...second.items], rows);
  assert.equal(second.next, null);
});

test('invalid upload cursors never reach the service', async () => {
  let calls = 0;
  const files = privateProjectUploads(() => '/project', async () => {
    calls++;
    return { items: [], next: null };
  });
  for (const after of ['', false, 0, 'bad', [id]]) await assert.rejects(files.list('project', after), /Invalid file cursor/);
  assert.equal(calls, 0);
});

test('upload pages reject duplicate IDs, unordered rows and overlap with the requested cursor', async () => {
  for (const items of [[rows[2], { ...rows[2], name: 'replaced.txt' }], [rows[3], rows[2]], [rows[1]], [rows[0]]]) {
    const files = privateProjectUploads(() => '/project', async () => ({ items, next: null }));
    await assert.rejects(files.list('project', rows[1].uploadId), /Invalid project files/);
  }
});

test('only the last row of a full page can be an upload continuation', async () => {
  const items = rows.slice(1, 21);
  for (const page of [
    { items, next: rows[0].uploadId }, { items, next: rows[19].uploadId },
    { items, next: rows[21].uploadId }, { items, next: 'invalid' },
    { items: [], next: rows[2].uploadId }, { items: [rows[2]], next: rows[2].uploadId },
  ]) {
    const files = privateProjectUploads(() => '/project', async () => page);
    await assert.rejects(files.list('project', rows[0].uploadId), /Invalid project files/);
  }
  const files = privateProjectUploads(() => '/project', async () => ({ items, next: null }));
  assert.deepEqual(await files.list('project', rows[0].uploadId), { items, next: null });
});

test('only complete files can be checking or ready, including list and status reads', async () => {
  for (const state of ['checking', 'ready']) {
    for (const bytesReceived of [0, 4, 5]) {
      const row = { ...original, state, bytesReceived };
      const files = privateProjectUploads(() => '/project', async path =>
        path.endsWith('/uploads') ? { items: [row], next: null } : row);
      if (bytesReceived < row.declaredSize) {
        await assert.rejects(files.list('project'), /Invalid project file receipt/);
        await assert.rejects(files.progress('project', id), /Invalid project file receipt/);
      } else {
        assert.deepEqual((await files.list('project')).items, [row]);
        assert.deepEqual(await files.progress('project', id), row);
      }
    }
  }
  for (const state of ['uploading', 'cancelled', 'expired', 'rejected', 'unavailable']) {
    const files = privateProjectUploads(() => '/project', async () => ({ ...original, state }));
    assert.equal((await files.progress('project', id)).state, state);
  }
});

for (const mode of ['create', 'resume']) {
  test(mode + ' checks the first receipt before showing a file or sending any bytes', async () => {
    const calls = [], progress = [];
    const files = privateProjectUploads(() => '/project', async (path, options) => {
      calls.push(options.method ?? 'GET');
      return { ...full, name: 'Other notes.txt', state: 'ready' };
    });
    await assert.rejects(files.transfer('project', smallFile, {
      signal: new AbortController().signal, commandId: 'new',
      ...(mode === 'resume' && { resumeId: id, reviewed: original }),
      onProgress: receipt => progress.push(receipt),
    }), /Invalid project file receipt/);
    assert.deepEqual(calls, [mode === 'resume' ? 'GET' : 'POST']);
    assert.deepEqual(progress, []);
  });
}

for (const stage of ['part', 'completion']) {
  test(stage + ' must still describe the selected file before reporting progress or success', async () => {
    for (const change of [{ name: 'renamed.txt' }, { declaredType: 'image/png' }, { expectedDigest: '0'.repeat(64) },
      { declaredSize: 6, bytesReceived: 6 }]) {
      const progress = [];
      const files = privateProjectUploads(() => '/project', async path => {
        if (path.endsWith('/parts/4')) return stage === 'part' ? { ...full, ...change } : full;
        if (path.endsWith('/complete')) return { ...full, state: 'ready', ...change };
        return original;
      });
      await assert.rejects(files.transfer('project', smallFile, {
        signal: new AbortController().signal, resumeId: id, reviewed: original, onProgress: receipt => progress.push(receipt),
      }), /could not be confirmed|Invalid project file receipt/);
      assert.deepEqual(progress, stage === 'part' ? [original] : [original, full]);
    }
  });
}

test('a status refresh, manual completion or cancellation cannot replace the displayed file', async () => {
  for (const change of [{ name: 'renamed.txt' }, { expectedDigest: '0'.repeat(64) }]) {
    const files = privateProjectUploads(() => '/project', async () => ({ ...full, ...change }));
    for (const action of ['progress', 'complete', 'cancel']) {
      await assert.rejects(files[action]('project', id, undefined, full), /Invalid project file receipt/);
    }
  }
});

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
      resumeId: id, reviewed: { ...receipt },
    }),
    { code: 'different_file' },
  );
  const localCopy = new File([bytes], 'Renamed locally.txt', { type: file.type });
  const result = await client().transfer('project', localCopy, { ...opts, resumeId: id, reviewed: { ...receipt } });
  assert.equal(result.name, file.name);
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

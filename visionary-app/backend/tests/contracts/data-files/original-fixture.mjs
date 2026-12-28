import assert from 'node:assert/strict';
import fixture from '../data-01/postgres-fixture.cjs';

const { OriginalStorage } = fixture.req('./dist/src/file/index.js');

export function fakePrivateBucket() {
  const bucket = 'originals-qa';
  const markers = new Map(),
    versions = new Map();
  const files = new Map(),
    deleted = [];
  let serial = 9007199254740992n;
  const state = { afterPut: undefined, loseDelete: false };
  const transport = async (url, opts) => {
    assert.equal(url.origin, 'https://storage.googleapis.com');
    assert.equal(opts.redirect, 'error');
    const name = url.searchParams.get('name') ?? decodeURIComponent(url.pathname.split('/').at(-1));
    assert.match(name, /^file-02\/originals\/file_[a-f0-9-]{36}\/[a-f0-9]{64}$/);
    if (opts.method === 'POST') {
      const marker = opts.headers['Content-Type'] === 'application/vnd.visionary.retired';
      const current = files.get(name) ?? markers.get(name);
      const condition = url.searchParams.get('ifGenerationMatch');
      if (!marker) assert.equal(condition, '0');
      if ((condition === '0' && current) || (condition !== '0' && current?.meta.generation !== condition))
        return new Response(null, { status: 412 });
      const file = {
        bytes: Buffer.from(opts.body),
        meta: {
          bucket,
          name,
          generation: String(++serial),
          size: String(opts.body.length),
          contentType: opts.headers['Content-Type'],
        },
      };
      if (marker) {
        assert.equal(file.bytes.length, 0);
        if (current) versions.set(current.meta.generation, current);
        files.delete(name);
        markers.set(name, file);
        return Response.json(file.meta);
      }
      files.set(name, file);
      if (state.afterPut) await state.afterPut();
      return Response.json(file.meta);
    }
    const pin = url.searchParams.get('generation');
    const file = (pin && versions.get(pin)) || files.get(name) || markers.get(name);
    if (pin) assert.equal(url.searchParams.get('ifGenerationMatch'), pin);
    if (!file || (pin && pin !== file.meta.generation)) return new Response(null, { status: 404 });
    if (opts.method === 'DELETE') {
      assert.ok(pin);
      deleted.push(pin);
      if (!versions.delete(pin)) files.delete(name);
      if (state.loseDelete) {
        state.loseDelete = false;
        throw Error('response lost');
      }
      return new Response(null, { status: 204 });
    }
    if (url.searchParams.get('alt') === 'media') {
      assert.ok(pin);
      return new Response(file.bytes);
    }
    return Response.json(file.meta);
  };
  return {
    files,
    deleted,
    state,
    markers,
    transport,
    originals: new OriginalStorage(bucket, async () => 'fixture-access', transport),
  };
}

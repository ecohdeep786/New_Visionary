import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const backend = resolve(fileURLToPath(new URL('../../../upstream/backend/package.json', import.meta.url)));
const req = createRequire(backend);
const contract = req('./dist/src/workspace-files/workspace-files.contract.js');

test('advanced search contract validates versioned bodies and private people filters', () => {
  const parsed = contract.parseSearchRequest({
    version: 1,
    query: { view: 'home', type: 'folder', sort: 'name', scope: 'name' },
    people: { owner: 'me', from: 'Teacher@Example.test' },
    recursive: true, starred: true, paths: true, title: '  Physics  ',
  });
  assert.equal(parsed.query.view, 'home');
  assert.equal(parsed.query.type, 'folder');
  assert.deepEqual(parsed.people, { owner: 'me', from: 'teacher@example.test' });
  assert.equal(parsed.recursive, true);
  assert.equal(parsed.starred, true);
  assert.equal(parsed.paths, true);
  assert.equal(parsed.title, 'Physics');

  const minimal = contract.parseSearchRequest({ version: 1, query: { view: 'my' }, people: {} });
  assert.equal(minimal.recursive, false);
  assert.equal(minimal.starred, false);
  assert.equal(minimal.paths, false);
  assert.equal(minimal.title, '');
});

test('advanced search contract rejects malformed, conflicting and unsafe requests', () => {
  const base = { version: 1, query: { view: 'home' }, people: {} };
  const invalid = error => error.getStatus() === 400;
  for (const body of [
    null, [], { ...base, version: 2 }, { ...base, extra: true },
    { ...base, people: { owner: 'me' }, query: { view: 'home', owner: 'me' } },
    { ...base, paths: true, query: { view: 'home', type: 'file' } },
    { ...base, paths: true, query: { view: 'home', type: 'folder', parentId: crypto.randomUUID() } },
    { ...base, recursive: true, query: { view: 'recent' } },
    { ...base, starred: 'yes' }, { ...base, title: 'x'.repeat(101) }, { ...base, title: 'bad\u0000title' },
    { ...base, people: { from: 'not-an-email' } }, { ...base, people: { from: 'a@example.test, b@example.test' } },
    { ...base, people: { owner: 'me', unknown: 'me' } },
  ]) {
    assert.throws(() => contract.parseSearchRequest(body), invalid, JSON.stringify(body));
  }
});

test('list query keeps trash, search and storage view validation explicit', () => {
  assert.equal(contract.parseListQuery({ view: 'trash' }).view, 'trash');
  assert.equal(contract.parseListQuery({ view: 'storage', type: 'file', sort: 'size', direction: 'desc' }).sort, 'size');
  assert.equal(contract.parseListQuery({ view: 'home', q: 'is:trashed' }).search, 'is:trashed');
  assert.throws(() => contract.parseListQuery({ view: 'activity' }), e => e.getStatus() === 400);
  assert.throws(() => contract.parseListQuery({ view: 'storage', parentId: crypto.randomUUID() }), e => e.getStatus() === 400);
});

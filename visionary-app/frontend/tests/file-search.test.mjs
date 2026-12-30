import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homeFileDestination, scopedFileSearch, fileSearchHistory, fileSearchPerson, parseFileSearch } from '../src/lib/fileSearch.js';
import { workspaceFilesCopy } from '../src/lib/workspaceFilesCopy.js';
import { createWorkspaceFilesClient } from '../src/services/workspaceFilesClient.js';

const parse = term => parseFileSearch(term, ['pdf', 'text']);
const folder = { kind: 'folder', id: crypto.randomUUID(), shared: true, name: 'Physics', parentNames: ['Unit 3'] };
const create = request => createWorkspaceFilesClient({ workspaceId: 'class', getAccountId: () => 'learner', request });

test('KAN-59 file lists reject identifiers that only stringify as UUIDs', async () => {
  const invalid = { ...folder, id: [folder.id] };
  await assert.rejects(create(async () => ({ items: [invalid], usage: {} })).list({}), /Invalid file/);
  await assert.rejects(create(async () => ({ folder, items: [invalid] })).children(folder.id), /Invalid file/);
});

test('KAN-59 detail and archive reads must match the requested item and folder', async () => {
  const other = { ...folder, id: crypto.randomUUID() };
  const wrong = create(async () => ({ item: other, folder: other, items: [] }));
  await assert.rejects(wrong.detail(folder.id), /Invalid file/);
  await assert.rejects(wrong.children(folder.id), /Invalid folder/);
  for (const bad of [{ ...folder, kind: 'file' }, { ...folder, id: [folder.id] }]) {
    await assert.rejects(create(async () => ({ folder: bad, items: [] })).children(folder.id), /Invalid/);
  }
  const valid = create(async () => ({ item: folder, folder, items: [other] }));
  assert.equal((await valid.detail(folder.id.toUpperCase())).item.id, folder.id);
  assert.equal((await valid.children(folder.id)).items[0].id, other.id);
});

test('structured search combines phrase, title, scope, owner, creator, sharing, date and starred filters', () => {
  assert.deepEqual(parse('owner:ANA@example.test creator:me from:ana@example.test to:me type:text is:starred in:shared title:"Unit 3" after:2024-02-01 before:2024-03-01 "light waves"'), {
    filters: { q: 'light waves', type: 'text', title: 'Unit 3', owner: null, view: 'shared', folder: null, star: '1',
      date: 'custom', from: '2024-02-01', to: '2024-02-29' },
    people: { creator: 'me', owner: 'ana@example.test', from: 'ana@example.test', to: 'me' },
  });
  assert.deepEqual(parse('is:trashed "owner:me.txt"').filters, { view: 'trash', folder: null, q: 'owner:me.txt' });
  assert.deepEqual(parse('sharedwith:me unrecognized:value'), { filters: { q: 'unrecognized:value' }, people: { to: 'me' } });
  assert.equal(fileSearchPerson(' Me '), 'me');
  assert.equal(fileSearchPerson('r@example.test, t@example.test'), null);
  assert.equal(fileSearchPerson('r<@example.test'), null);
});

test('invalid known operators produce actionable errors without issuing a broader search', () => {
  for (const value of ['owner:', 'owner:abc', 'type:pdf type:text', 'owner:me owner:others', 'in:trash in:my',
    'is:trashed in:shared', 'type:executable', 'to:me from:me', 'before:2026-02-29', 'after:2026-05-01 before:2026-05-01',
    'after:0000-12-23', 'before:0001-01-01', 'title:"unclosed', 'x'.repeat(101)]) {
    const result = parse(value);
    assert.equal(result.filters, undefined, value);
    assert.ok(result.issue, value);
    for (const locale of ['hi', 'bn']) assert.notEqual(workspaceFilesCopy(locale)(result.issue), result.issue);
  }
});

test('browser-history keys never contain addresses and do not survive another account or reload', () => {
  const history = fileSearchHistory();
  const people = { to: 'recipient@example.test' };
  const state = history.save(people, 'Unit 3', 'light');
  assert.doesNotMatch(JSON.stringify(state), /@/);
  assert.deepEqual(history.read(state.people), { people });
  assert.equal(fileSearchHistory().read(state.people), undefined);
  const privateText = history.save({}, 'contact@example.test', 'email');
  assert.doesNotMatch(JSON.stringify(privateText), /@/);
  assert.equal(history.read(privateText.people).q, 'contact@example.test');
  assert.equal(history.save({}, 'public', null).people, null);
  for (let i = 0; i < 20; i++) history.save(people, 'x', 'y');
  assert.equal(history.read(state.people), undefined);
});

test('versioned search sends filters in a request body and validates the authorized folder paths', async () => {
  const requests = [];
  const client = create(async (url, options) => {
    requests.push({ url, options });
    return { searchVersion: 1, items: [folder], usage: {} };
  });
  const signal = new AbortController().signal;
  const result = await client.list({ view: 'home', type: 'folder', paths: true, people: { from: 'ana@example.test' },
    title: 'Physics', after: 'page2', q: null }, signal);
  assert.equal(result.items[0].parentNames[0], 'Unit 3');
  assert.equal(requests[0].url, '/workspaces/class/files/search');
  assert.equal(requests[0].options.method, 'POST');
  assert.equal(requests[0].options.signal, signal);
  assert.deepEqual(requests[0].options.body, { version: 1, query: { view: 'home', type: 'folder', after: 'page2' },
    paths: true, people: { from: 'ana@example.test' }, recursive: false, starred: false, title: 'Physics' });
  await client.list({ view: 'my', q: 'ana@example.test' });
  assert.equal(requests[1].url, '/workspaces/class/files/search');
  await client.list({ view: 'home', q: 'physics' });
  assert.equal(requests[2].url, '/workspaces/class/files?view=home&q=physics');
  await assert.rejects(create(() => ({ searchVersion: 1, items: [{ ...folder, parentNames: [42] }], usage: {} }))
    .list({ paths: true }), /Invalid folder/);
});

test('KAN-58 a temporary storage failure keeps its retry status without broadening private search', async () => {
  const paths = [];
  const failure = Object.assign(Error('Temporary failure'), { status: 503, code: 'files_unavailable' });
  const client = create(async (url, options) => {
    paths.push([url, options.method]);
    throw failure;
  });
  await assert.rejects(client.list({ recursive: true, parentId: folder.id }), err => err === failure);
  assert.deepEqual(paths, [['/workspaces/class/files/search', 'POST']]);
});

test('a legacy server, unavailable route or unversioned response never falls back to a broader list', async () => {
  for (const failure of [{ status: 404 }, { status: 405 }, { status: 404, code: 'files_unavailable' }, null]) {
    const paths = [];
    const client = create(async url => {
      paths.push(url);
      if (failure) throw Object.assign(Error(), failure);
      return { items: [folder], usage: {} };
    });
    await assert.rejects(client.list({ recursive: true, parentId: folder.id }), { code: 'file_search_unavailable' });
    assert.deepEqual(paths, ['/workspaces/class/files/search']);
  }
});

test('Home maps typed operators to File and isolates private filters across browser sessions and actors', () => {
  const session = {};
  const history = scopedFileSearch(session, 'A');
  const entry = homeFileDestination('from:teacher@example.test type:pdf is:starred friction', history);
  assert.ok(!decodeURIComponent(entry.to).includes('teacher'));
  const query = new URL(entry.to, 'http://localhost').searchParams;
  assert.equal(query.get('type'), 'pdf');
  assert.equal(query.get('star'), '1');
  assert.equal(query.get('q'), 'friction');
  const key = query.get('people');
  assert.equal(scopedFileSearch(session, 'A').read(key).people.from, 'teacher@example.test');
  assert.equal(scopedFileSearch({}, 'A').read(key), undefined);
  assert.equal(scopedFileSearch(session, 'B').read(key), undefined);
  assert.equal(scopedFileSearch(session, 'A').read(key), undefined);
  assert.ok(homeFileDestination('from:invalid', history).issue);
  const literal = homeFileDestination('teacher@example.test', history);
  assert.doesNotMatch(decodeURIComponent(literal.to), /teacher|example|@/);
});

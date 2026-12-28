import assert from 'node:assert/strict';
import test from 'node:test';
import { createLearningLibrary } from '../src/services/learningLibrary.js';
import { createLearningClosure, listSavedLearning } from '../src/services/connectedLearning.js';

import { connectedSurfaceCopy } from '../src/lib/connectedSurfaceCopy.js';

test('lesson identity follows the interface language independently of the published title', () => {
  assert.equal(connectedSurfaceCopy('en')('Lesson'), 'Lesson');
  assert.equal(connectedSurfaceCopy('hi')('Lesson'), 'पाठ');
  assert.equal(connectedSurfaceCopy('bn')('Lesson'), 'পাঠ');
});

test('the saved-session refresh action follows the Student interface language', () => {
  assert.equal(connectedSurfaceCopy('hi')('Refresh sessions'),'सत्रों की सूची फिर देखें');
  assert.equal(connectedSurfaceCopy('bn')('Refresh sessions'),'সেশনের তালিকা আবার দেখুন');
});

const scope = { accountId: 'reader', workspaceId: 'personal', locale: 'hi' };
const profile = { id: 'reader', workspace_features: { published_library: true } };
const kinds = ['stage', 'board', 'grade', 'source', 'subject', 'book', 'chapter', 'topic'];
const path = kinds.map(kind => ({ kind, id: 'id-' + kind, title: 'Test ' + kind }));
const pub = { provider: 'Fixture publisher', sourceId: 'fixture', edition: 'Edition A', language: 'bn', revision: 'r1' };
const page = (i = -1) => ({ version: 1, uid: scope.accountId, workspaceId: scope.workspaceId, locale: scope.locale,
  node: path[i]?.id ?? null, after: null, trail: path.slice(0, i + 1), items: path.slice(i + 1, i + 2).map(item => item.kind === 'book' ? { ...item, publication: pub } : item), nextCursor: null,
  publication: i >= 5 ? pub : null });
const read = result => createLearningLibrary(() => scope.accountId, async url => url.startsWith('/auth/me') ? profile : result);

test('older profiles and ineligible accounts never query the proposed catalogue', async () => {
  for (const value of [undefined, false, 'true']) {
    const calls = [];
    const request = createLearningLibrary(() => scope.accountId, async (url, opts) => {
      calls.push(url);
      assert.equal(opts.accountId, scope.accountId);
      return { id: scope.accountId, workspace_features: { published_library: value } };
    });
    await assert.rejects(request(scope), error => error.code === 'library_unavailable');
    assert.deepEqual(calls, ['/auth/me?passive=1&libraryFeatures=1']);
  }
});

test('a published selection preserves ordering, edition and original language through its topic', async () => {
  let edition = null;
  for (let i = -1; i < path.length; i++) {
    const result = page(i);
    const resolved = await read(result)({ ...scope, node: result.node, edition });
    assert.deepEqual(resolved.trail, result.trail);
    if (resolved.items[0]?.kind === 'book') {
      assert.deepEqual(resolved.items[0].publication, pub);
      edition = resolved.items[0].editionKey;
      assert.match(edition, /^[a-f0-9]{64}$/);
    }
    assert.deepEqual(resolved.publication, result.publication);
  }
});

test('one board can offer both grade groupings and direct published sources', async () => {
  const board = { ...page(1), items: [path[2], path[3]] };
  assert.deepEqual((await read(board)({ ...scope, node: board.node })).items, board.items);
  await assert.rejects(read({ ...board, items: [path[2], path[4]] })({ ...scope, node: board.node }));
});

test('topic reading stays bound to the selected edition, cursor, account and source language', async () => {
  const bookList = await read(page(4))({...scope,node:path[4].id});
  const edition = bookList.items[0].editionKey;
  const topic = page(7), args = {...scope,node:topic.node,edition};
  const cursor = 'a'.repeat(64) + '.' + 'b'.repeat(64);
  const passage = {id:'1'.repeat(64),title:'পরীক্ষার ধারণা',language:'bn',sourceVersion:'1',text:'শুধু পরীক্ষার জন্য।',section:null};
  const reading = {after:null,next:cursor,passage};
  assert.deepEqual((await read({...topic,reading})(args)).reading,reading);
  await assert.rejects(read({...topic,publication:{...pub,version:'2'},reading})(args));
  for (const change of [{language:'hi'},{text:''},{sourceVersion:''},{section:7}]) {
    await assert.rejects(read({...topic,reading:{...reading,passage:{...passage,...change}}})(args));
  }
  await assert.rejects(read({...topic,reading})({...args,readingAfter:cursor}));
  await assert.rejects(read(topic)({...args,readingAfter:cursor}));
  await assert.rejects(read({...page(6),reading})({...args,node:path[6].id}));
  const next = {after:cursor,next:null,passage:null};
  const urls = [];
  const request = createLearningLibrary(()=>scope.accountId, async url=>{
    urls.push(url);
    return url.startsWith('/auth/me') ? profile : {...topic,reading:next};
  });
  assert.deepEqual((await request({...args,readingAfter:cursor})).reading,next);
  assert.equal(new URL(urls[1],'https://fixture.invalid').searchParams.get('readingAfter'),cursor);
  for(const locale of ['hi','bn']) assert.notEqual(connectedSurfaceCopy(locale)('Next passage'),'Next passage');
});

test('a selection pins the book, source, revision, edition, publisher and language through its descendants', async () => {
  const list = await read(page(4))({ ...scope, node: path[4].id });
  const edition = list.items[0].editionKey;
  for (const index of [5, 6, 7]) {
    for (const change of [{ revision: 'r2' }, { edition: 'B' }, { sourceId: 'changed' }, { provider: 'Other' }, { language: 'en' }]) {
      await assert.rejects(read({ ...page(index), publication: { ...pub, ...change } })({
        ...scope, node: path[index].id, edition,
      }), e => e.code === 'edition_changed');
    }
    await assert.rejects(read(page(index))({ ...scope, node: path[index].id }), e => e.code === 'edition_changed');
  }
  const topic = page(7);
  topic.trail = topic.trail.map(row => row.kind === 'book' ? { ...row, id: 'another-book' } : row);
  await assert.rejects(read(topic)({ ...scope, node: path[7].id, edition }), e => e.code === 'edition_changed');
});

test('an inconsistent page cannot show another account, book, language or unpublished detail', async () => {
  for (const bad of [{ uid: 'other' }, { workspaceId: 'other' }, { locale: 'en' }, { after: 'wrong' },
    { publication: null }, { trail: [path[0], path[5]] }, { items: [path[6], path[6]] }, { items: [path[7]] }]) {
    await assert.rejects(read({ ...page(5), ...bad })({ ...scope, node: path[5].id }), /verified/);
  }
});

test('denied or withdrawn selections and late replies cannot survive a change of account', async () => {
  for (const status of [401, 403, 404, 409, 410, 503]) {
    const request = createLearningLibrary(() => 'reader', async url => {
      if (url.startsWith('/auth/me')) return profile;
      throw Object.assign(new Error(), { status });
    });
    await assert.rejects(request(scope), e => e.status === status);
  }
  let uid = 'reader';
  const request = createLearningLibrary(() => uid, async url => {
    if (url.startsWith('/auth/me')) return profile;
    uid = 'other'; return page();
  });
  await assert.rejects(request(scope), e => e.status === 401);
});

test('saved source details and list reads reject a record from another workspace', async () => {
  const id = 'a75c9944-0c63-4422-96cd-7fa718929bce';
  const record = { version: 1, uid: 'reader', workspaceId: 'personal', sessionId: id, status: 'active',
    updatedAt: new Date().toISOString(), concept: { conceptId: 'geometry', provider: 'recorded', sourceVersion: '2', sourceId: 'geometry-book' } };
  const history = createLearningClosure(() => 'reader', async () => record);
  assert.equal((await history.source('reader', id, 'personal')).sourceVersion, '2');
  await assert.rejects(history.source('reader', id, 'other'), e => e.status === 403);
  await assert.rejects(listSavedLearning('reader', { workspaceId: 'other', request: async url => {
    assert.ok(url.includes('workspaceId=other'));
    return { version: 1, uid: 'reader', items: [record], nextCursor: null };
  } }), /invalid/);
});

test('a bounded catalog search resumes without showing unverified sources', async () => {
  const next='p!'+'a'.repeat(64);
  const pending={...page(),trail:[],items:[],checking:true,nextCursor:next};
  const partial=await read(pending)(scope);
  assert.deepEqual(partial,{trail:[],items:[],checking:true,next,publication:null});
  assert.deepEqual((await read({...page(),after:next})({...scope,after:next})).items,[path[0]]);
  for(const invalid of [{trail:[path[0]]},{items:[path[0]]},{publication:pub},{nextCursor:'id-book'},{checking:false}]) {
    await assert.rejects(read({...pending,...invalid})(scope),/verified/);
  }
});

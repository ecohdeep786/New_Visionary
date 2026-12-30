import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { appRoute, localApps } from '../../scripts/local-workspace-apps.mjs';
import { verifiedActor } from '../../scripts/local-files.identity.mjs';
import { backend, localFileMigrations, requireBackend } from '../../scripts/local-files.database.mjs';
import { localCollaboration } from '../../scripts/local-collaboration.mjs';
import { EventEmitter } from 'node:events';

const actor = { uid: 'author', workspaceId: 'test:author', canShare: true };

test('KAN-93 Computer File denies classroom-based minor sharing without changing simultaneous hosted checks', async () => {
  const { Prisma } = requireBackend('@prisma/client');
  const { adultFileSharingOnly, eligibleRecipient } = requireBackend('./dist/src/workspace-files/workspace-files.access.js');
  const eligibility = () => eligibleRecipient(Prisma.sql`source.uid`, Prisma.sql`target.uid`, Prisma.sql`FALSE`).sql;
  const local = adultFileSharingOnly(async () => {
    await Promise.resolve();
    return eligibility();
  });
  assert.match(eligibility(), /classroom_teacher_approvals/);
  const sql = await local;
  assert.doesNotMatch(sql, /classroom_teacher_approvals/);
  assert.match(sql, /enrollment\.revoked_at IS NULL\s+AND FALSE/);
  assert.match(eligibility(), /classroom_teacher_approvals/);
});

test('Computer File installs and upgrades stop before hosted assignment and career changes', () => {
  const { canonicalMigrations } = requireBackend('./dist/src/data/migration-registry.js');
  const versions = localFileMigrations().map(row => row.version);
  const hosted = canonicalMigrations(backend).map(row => row.version);
  assert.deepEqual(versions.slice(-4), [103, 104, 105, 106]);
  assert.deepEqual(versions, hosted.filter(version => version <= 106));
  assert.deepEqual(hosted.slice(versions.length, versions.length + 2), [107, 108]);
});
const route = (method, suffix) => appRoute({ method, url: '/api/workspaces/test%3Aauthor/apps/' + suffix });
const status = code => error => error?.getStatus?.() === code;

test('the adapter maps every current HTTP app controller route', () => {
  const source = readFileSync(new URL('../../upstream/backend/src/workspace-apps/workspace-apps.controller.ts', import.meta.url), 'utf8');
  const actions = [...source.matchAll(/@(Get|Patch|Put|Post|Delete)\('([^']+)'\)([^]*?)\n  }/g)];
  assert.ok(actions.length > 70);
  for (const [, verb, pattern, implementation] of actions) {
    const method = verb.toUpperCase();
    const suffix = pattern.replace(':app', 'documents').replace(/:\w+/g, 'sample');
    const result = route(method, suffix);
    const [, service, action] = /this\.(native|calendar|tasks|messages|meetings)\.(\w+)\(/.exec(implementation);
    assert.equal(result.service, service, suffix);
    assert.equal(result.action, action, suffix);
    assert.equal(result.workspace, actor.workspaceId);
    const keys = [...pattern.matchAll(/:(\w+)/g)].map(([, key]) => key === 'app' ? 'documents' : 'sample');
    if (implementation.includes('@Query()')) keys.push(Object.create(null));
    assert.deepEqual(result.args, keys, suffix);
  }
});

test('only fixed methods and routes are available with unambiguous parameters', () => {
  for (const [method, suffix] of [['POST', 'unknown/items'], ['PATCH', 'activity'], ['GET', 'admin'],
    ['DELETE', 'tasks/lists/1'], ['GET', 'items/abc/comments/extra']]) {
    assert.throws(() => route(method, suffix), status(404));
  }
  assert.throws(() => route('GET', 'items/a%2Fb'), status(400));
  assert.throws(() => route('GET', 'documents/items?q=1&q=2'), status(400));
  assert.throws(() => route('POST', 'documents/items?workspace=other'), status(400));
  assert.equal(route('GET', 'meetings/abc/signal?client=sample01').action, 'signalRead');
  assert.equal(route('POST', 'meetings/abc/signal').action, 'signalWrite');
  assert.equal(route('DELETE', 'trash?app=documents').args[0].app, 'documents');
  assert.deepEqual(route('POST', 'meetings/r/hands/u%3A1/lower').args, ['r','u:1']);
});

test('personal scope and write verification remain mandatory for the app adapter', () => {
  const req = {
    socket: { localAddress: '127.0.0.1', remoteAddress: '127.0.0.1' },
    headers: { host: 'student.localhost:5197', origin: 'http://student.localhost:5197', 'x-visionary-account': actor.uid },
  };
  const principal = { ...actor, isPersonal: true, role: 'student', csrfVerified: true };
  assert.equal(verifiedActor(req, principal, actor.workspaceId, true).canShare, false);
  assert.throws(() => verifiedActor(req, principal, 'test:other', true), status(403));
  assert.throws(() => verifiedActor(req, { ...principal, csrfVerified: false }, actor.workspaceId, true), status(403));
  assert.throws(() => verifiedActor(req, { ...principal, isPersonal: false }, actor.workspaceId, true), status(403));
});

test('native writes use the verified actor and the app authority without exposing credentials or unconfigured collaboration', async t => {
  const calls = [];
  const method = name => async (...args) => {
    calls.push([name, ...args]);
    return { item: { id: 'sample' }, capabilities: { share: true, edit: true, collab: true } };
  };
  const dispatch = localApps({
    nativeCreate: method('create'), nativeSave: method('save'), nativeRename: method('rename'),
    nativeTrash: method('trash'), nativeRestore: method('restore'),
  }, {}, {});
  t.after(() => dispatch.close());
  const body = { name: 'Practice' };
  const user = { ...actor, canShare: false, email: null };
  const owner = { uid: actor.uid, workspaceId: actor.workspaceId };
  const response = await dispatch(route('POST','documents/items'), user, body);
  assert.equal(response.capabilities.edit, true);
  assert.equal(response.capabilities.collab, false);
  assert.equal(response.capabilities.share, false);
  await dispatch(route('PUT', 'items/sample'), user, body);
  for (const action of ['rename','trash','restore']) await dispatch(route('POST', 'items/sample/' + action), user, body);
  assert.deepEqual(calls, [
    ['create', owner, 'documents', 'document', body],
    ...['save','rename','trash','restore'].map(name => [name, owner, 'sample', body]),
  ]);
});

test('peer signaling is available without a hosted relay and restricted to verified accounts', async t => {
  const dispatch = localApps({
    transaction: fn => fn({ $queryRaw: async () => [] }),
    requireWorkspaceRead: async () => {},
  }, {}, {});
  t.after(() => dispatch.close());
  const meetings = await dispatch(route('GET', 'meetings'), actor);
  assert.deepEqual(meetings.meetings, []);
  assert.equal(meetings.media.peerToPeer.available, true);
  assert.equal(meetings.media.peerToPeer.turn, false);
  assert.equal(meetings.features.signaling, true);
  const restricted = { ...actor, canShare: false };
  for (const [path, payload] of [['calendar/events', { attendeeEmails: ['example@test.invalid'] }],
    ['tasks', { assignedEmail: 'example@test.invalid' }], ['messages/conversations', {}], ['meetings', {}], ['meetings/abc/signal', {}], ['items/abc/collab-ticket', {}]]) {
    await assert.rejects(dispatch(route('POST', path), restricted, payload), status(403));
  }
});

test('expired socket tickets and mismatched users fail before database access', async t => {
  const { WorkspaceCollabHub } = requireBackend('./dist/src/workspace-apps/workspace-collab.hub.js');
  const hub = new WorkspaceCollabHub();
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  let verified = 0, accessed = 0;
  const sockets = localCollaboration(hub, { transaction() { accessed++; throw Error('Should not query a document.'); } });
  t.after(() => { sockets.stop(); hub.stop(); });
  const sessionId = 'b'.repeat(64);
  const itemId = '26b64154-46d6-4c54-bac2-0190079aaf2b';
  const issue = () => sockets.remember(hub.issueTicket({ ...actor, itemId, sessionId }), actor);
  async function attempt(ticket, remoteAddress = '127.0.0.1') {
    const req = {
      method: 'GET', url: ticket.path, socket: { remoteAddress, localAddress: '127.0.0.1' },
      headers: { origin: 'http://teacher.localhost:5198', host: 'teacher.localhost:5198',
        'sec-websocket-protocol': ticket.protocol + ', ticket.' + ticket.ticket },
    };
    const socket = Object.assign(new EventEmitter(), { pause() {}, destroy() { this.destroyed = true; } });
    await sockets.upgrade(req, socket, Buffer.alloc(0), sessionId, async () => { verified++; return { ...actor, uid: 'different' }; });
    assert.equal(socket.destroyed, true);
  }
  const ticket = issue();
  t.mock.timers.setTime(ticket.expiresAt + 100);
  await attempt(ticket);
  await attempt(issue(), '192.0.2.1');
  assert.equal(verified, 0);
  await attempt(issue());
  assert.equal(verified, 1);
  assert.equal(accessed, 0);
});

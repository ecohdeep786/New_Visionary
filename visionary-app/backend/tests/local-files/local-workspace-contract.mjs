// Run via Node's test runner against a disposable test cluster. The fixture
// creates a separate database, schema, roles and storage for each invocation.
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { createLocalFiles } from '../../scripts/local-files.mjs';
import { requireBackend } from '../../scripts/local-files.database.mjs';
const { WebSocket } = requireBackend('ws');

const person = role => {
  const uid = role + '-' + randomUUID();
  return { uid, role, sessionBinding: createHash('sha256').update(uid).digest('hex'), workspaceId: 'test:' + uid, ageBand: 'adult', emailVerified: true,
    email: uid + '@example.test', isPersonal: true, csrfVerified: true };
};
const plusHours = n => new Date(Date.now() + n * 3600000).toISOString();

export async function run({ databaseUrl, storageRoot }) {
  const url = new URL(databaseUrl);
  assert.ok(url.hostname === '127.0.0.1' && url.port && url.port !== '55479' &&
    /^\/visionary_data_test_file_local(?:_[a-f0-9]{8})?$/.test(url.pathname));
  const teacher = person('teacher'), student = person('student');
  const adapter = await createLocalFiles({ databaseUrl, storageRoot, workspaceApps: true });
  const second = await createLocalFiles({ databaseUrl, storageRoot, workspaceApps: true });
  let principal;
  const server = createServer((req, res) => {
    const endpoint = principal.uid === student.uid ? second : adapter;
    const dispatch = req.url.includes('/apps/') ? endpoint.handleApps : endpoint.handle;
    void dispatch(req, res, principal);
  });
  server.on('upgrade', (req, socket, head) => {
    // Synthetic browser sessions are private to this isolated fixture.
    const account = req.headers.cookie === 'teacher' ? teacher : student;
    const endpoint = account === teacher ? adapter : second;
    const binding = req.headers.cookie === 'invalid' ? 'e'.repeat(64) : account.sessionBinding;
    void endpoint.handleCollaboration(req, socket, head, binding, async () => account);
  });
  const passed = [], failed = [];
  async function check(name, work) {
    try { await work(); passed.push(name); }
    catch (cause) {
      const reason = cause?.name === 'RequestFailure' ? cause.message : cause?.code || cause?.name;
      failed.push(name + ': ' + reason);
    }
  }
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    async function send(user, path, fields, method = fields === undefined ? 'GET' : 'POST', expected = method === 'POST' ? 201 : 200) {
      principal = user;
      const binary = Buffer.isBuffer(fields);
      const response = await fetch(origin + '/api/workspaces/' + encodeURIComponent(user.workspaceId) + '/' + path, {
        method,
        headers: {
          'X-Visionary-Account': user.uid, Origin: origin,
          'Content-Type': binary ? 'application/octet-stream' : 'application/json',
        },
        body: fields === undefined || binary ? fields : JSON.stringify(path.startsWith('apps/classroom-documents/')
          ? fields : { version: 1, commandId: randomUUID(), ...fields }),
      });
      const data = response.headers.get('content-type')?.startsWith('application/json')
        ? await response.json() : Buffer.from(await response.arrayBuffer());
      if (response.status !== expected) throw Object.assign(
        Error(method + ' ' + path.split('?')[0] + ' ' + response.status + ' ' + (data.code || 'unexpected')), { name: 'RequestFailure' });
      return data;
    }
    const own = (...args) => send(teacher, ...args);
    const other = (...args) => send(student, ...args);
    const share = (id, capability) => own('files/items/' + id + '/shares', { email: student.email, capability });
    await check('verified File scope and rejected cross-account write', async () => {
      for (const user of [teacher, student]) {
        const page = await send(user, 'files?view=my&type=document');
        assert.equal(page.workspaceApps, true);
        assert.equal(page.storageLocation, 'computer');
      }
      await send({ ...student, csrfVerified: false }, 'apps/documents/items', { name: 'Rejected', content: null }, 'POST', 403);
    });
    await check('File upload and content', async () => {
      const bytes = Buffer.from('An experiment');
      const upload = await own('files/uploads', { name: 'notes.txt', parentId: null, targetItemId: null, declaredType: 'text/plain',
        declaredSize: bytes.length, expectedDigest: createHash('sha256').update(bytes).digest('hex') });
      const base = 'files/uploads/' + upload.uploadId;
      await own(base + '/parts/0', bytes, 'PUT');
      const result = await own(base + '/complete', {});
      assert.deepEqual(await own('files/items/' + result.item.id + '/content'), bytes);
      const activity = await own('files/activity');
      assert.ok(activity.items.some(row => row.item.id === result.item.id && row.kind === 'files.upload.complete'));
      const links = 'files/items/' + result.item.id + '/links';
      const { link } = await own(links, { capability: 'viewer', expiresInHours: 1 });
      const updated = await own(links + '/' + link.id, { capability: 'commenter', expiresAt: null,
        expectedCapability: 'viewer', expectedExpiresAt: link.expiresAt });
      assert.equal(updated.link.capability, 'commenter');
      await own(links + '/' + link.id + '/revoke', {});
    });
    for (const app of ['documents', 'sheets', 'slides', 'notes', 'forms', 'canvas', 'projects']) {
      await check(app + ' lifecycle', async () => {
        const item = await own('apps/' + app + '/items', { name: 'Sample', content: null });
        const base = 'apps/items/' + item.item.id;
        const saved = await own(base, { content: item.content, expectedRevision: item.revision }, 'PUT');
        assert.ok(saved.revision >= item.revision);
        await own(base + '/rename', { name: 'Revised' });
        const file = 'files/items/' + item.item.id;
        const previous = (await own(file)).item;
        assert.equal(previous.name, 'Revised');
        const rename = { name: 'From File', expectedUpdatedAt: previous.updatedAt, commandId: randomUUID() };
        await own(file + '/rename', rename);
        await own(file + '/rename', rename);
        await own(file + '/rename', { name: 'Stale', expectedUpdatedAt: '2000-01-01T00:00:00.000Z' }, 'POST', 409);
        const reopened = await own(base);
        assert.equal(reopened.item.name, 'From File');
        assert.equal(reopened.content.title, 'From File');
        assert.equal(reopened.revision, saved.revision);
        await own(base + '/trash', {});
        assert.ok((await own('apps/' + app + '/items?trash=1')).items.some(row => row.id === item.item.id && row.trashedAt));
        await own(base + '/restore', {});
        assert.equal((await own(base)).item.name, 'From File');
      });
    }
    await check('Documents sharing and edit authorization', async () => {
      const doc = await own('apps/documents/items', { name: 'Lesson', content: null });
      const id = doc.item.id, base = 'apps/items/' + id;
      await other(base, undefined, 'GET', 404);
      await share(id, 'viewer');
      assert.equal((await other(base)).capabilities.edit, false);
      await other('files/items/' + id + '/rename', { name: 'Denied' }, 'POST', 404);
      assert.equal((await own(base)).content.title, 'Lesson');
      await share(id, 'editor');
      const editable = await other(base);
      assert.equal(editable.capabilities.edit, true);
      await other(base, { content: editable.content, expectedRevision: editable.revision }, 'PUT');
      await other(base + '/comments', { body: 'Reviewed', kind: 'comment', blockId: null, parentId: null });
      assert.equal((await own(base + '/comments')).comments.length, 1);
    });
    await check('Live Classroom material follows only the reviewed tab and the currently authorized assignment', async () => {
      const assignmentId = randomUUID(), classId = randomUUID();
      const route = 'apps/classroom-documents/' + assignmentId;
      const materials = [];
      const draft = { revision: 1, materials: [] };
      let admitted = true;
      const session = (user, patch = {}) => ({ ...user, readAssignment: async id => {
        if (!admitted || id !== assignmentId) throw Object.assign(Error(), { status: 404 });
        return { uid: user.uid, workspaceId: user.workspaceId, version: 1, classroom: { classId }, assignmentId,
          role: user.role === 'teacher' ? 'teacher' : 'learner', published: { version: 1, assignmentId, materials },
          ...(user.role === 'teacher' && { draft }), ...patch };
      } });
      const tab = (id, text) => ({ id, title: 'Private ' + id,
        blocks: [{ id: 'block-' + id, type: 'paragraph', runs: [{ text }] }] });
      const content = (...tabs) => ({ title: 'Private title', tabs, activeTabId: tabs[0].id, blocks: tabs[0].blocks });
      const doc = await own('apps/documents/items', {
        name: 'Private title', content: content(tab('one', 'Private'), tab('two', 'First observation')),
      });
      const input = { documentId: doc.item.id, revision: doc.revision, tabIndex: 1 };
      await send(session(student), route, input, 'POST', 404);
      await send(session(teacher), route, { ...input, revision: doc.revision + 1 }, 'POST', 404);
      await send(session(teacher), route, { ...input, tabId: 'one' }, 'POST', 404);
      const { reference } = await send(session(teacher), route, input);
      const read = route + '/' + reference;
      const marker = { kind: 'note', title: 'Class topic', content: 'Visionary live document · ' + reference };
      draft.materials.push(marker);
      assert.equal((await send(session(teacher), read)).text, 'First observation');
      await send(session(student), read, undefined, 'GET', 404);
      materials.push(marker);
      assert.deepEqual(await send(session(student), read), { revision: doc.revision, text: 'First observation', omitted: false });
      await other('apps/items/' + doc.item.id, undefined, 'GET', 404);
      const saved = await own('apps/items/' + doc.item.id, {
        expectedRevision: doc.revision, content: content(tab('two', 'Second observation'), tab('one', 'Other private text')),
      }, 'PUT');
      assert.deepEqual(await send(session(student), read), { revision: saved.revision, text: 'Second observation', omitted: false });
      for (const patch of [{ uid: teacher.uid }, { workspaceId: teacher.workspaceId }, { draft }, { assignmentId: randomUUID() },
        { classroom: { classId: randomUUID() } }, { published: null }, { role: 'teacher' }]) {
        await send(session(student, patch), read, undefined, 'GET', 404);
      }
      await send(session({ ...student, ageBand: 'minor' }), read, undefined, 'GET', 403);
      await send(session(student), read, {}, 'DELETE', 404);
      await send(session(teacher), read, { reference: randomUUID() }, 'DELETE', 404);
      admitted = false;
      await send(session(student), read, undefined, 'GET', 404);
      admitted = true;
      await own('apps/items/' + doc.item.id + '/trash', {});
      await send(session(student), read, undefined, 'GET', 404);
      await own('apps/items/' + doc.item.id + '/restore', {});
      for (let i = 0; i < 2; i++) assert.deepEqual(await send(session(teacher), read, {}, 'DELETE'), { revoked: true });
      await send(session(student), read, undefined, 'GET', 404);
      await send(session(teacher), read, undefined, 'GET', 404);
    });
    await check('Live Documents across role sockets, session binding and revocation', async () => {
      const doc = await own('apps/documents/items', { name: 'Shared', content: null });
      assert.equal(doc.capabilities.collab, true);
      const id = doc.item.id, base = 'apps/items/' + id;
      const grant = (await share(id, 'editor')).shares[0];
      const ticket = () => other(base + '/collab-ticket', {});
      const clients = new Set();
      async function open(info, cookie = 'student', expectedOrigin = origin) {
        assert.match(info.path, /\/collab-computer$/);
        const ws = new WebSocket(origin.replace('http:', 'ws:') + info.path,
          [info.protocol, 'ticket.' + info.ticket], { origin: expectedOrigin, headers: { Cookie: cookie }, handshakeTimeout: 5000 });
        clients.add(ws);
        const [bytes] = await once(ws, 'message', { signal: AbortSignal.timeout(6000) });
        const ready = JSON.parse(bytes);
        assert.equal(ready.type, 'ready');
        assert.equal(ready.you.uid, student.uid);
        assert.equal(ready.canEdit, true);
        return ws;
      }
      const denied = promise => assert.rejects(promise, cause => cause?.code === 'ECONNRESET');
      try {
        await denied(open(await ticket(), 'invalid'));
        await denied(open(await ticket(), 'student', 'http://unrelated.invalid'));
        const valid = await ticket();
        const ws = await open(valid);
        await denied(open(valid));
        const next = once(ws, 'message', { signal: AbortSignal.timeout(5000) });
        await own(base + '/rename', { name: 'Live changes' });
        const event = JSON.parse((await next)[0]);
        assert.equal(event.type, 'document-changed');
        assert.equal(event.renamed, true);
        const stale = await ticket();
        await own('files/items/' + id + '/shares/' + grant.id + '/revoke', {});
        await denied(open(stale));
        const closed = once(ws, 'close', { signal: AbortSignal.timeout(5000) });
        let leaked = false;
        ws.once('message', () => { leaked = true; });
        await own(base + '/comments', { body: 'Private', kind: 'comment', blockId: null, parentId: null });
        assert.equal((await closed)[0], 4403);
        assert.equal(leaked, false);
      } finally {
        for (const ws of clients) ws.terminate();
      }
    });
    await check('Forms publish, student response, teacher review and CSV', async () => {
      const result = await own('apps/forms/items', { name: 'Review', content: {
        title: 'Review', description: '', published: false, allowMultiple: false, collectEmail: false, releaseFeedback: false,
        questions: [{ id: 'q1', type: 'short_text', title: 'Answer', required: true }],
      } });
      const id = result.item.id, base = 'apps/items/' + id;
      await share(id, 'viewer');
      await own(base + '/publish', { published: true });
      await other(base + '/responses', { answers: { q1: 'Optics' } });
      assert.equal((await own(base + '/responses')).responses.length, 1);
      assert.match((await own(base + '/export.csv')).toString(), /Optics/);
    });
    await check('Calendar invite, RSVP and calendar download', async () => {
      const event = await own('apps/calendar/events', { title: 'Optics', description: '', location: '', meetingUrl: '',
        startsAt: plusHours(24), endsAt: plusHours(25), allDay: false, timezone: 'UTC',
        recurrence: null, reminderMinutes: 15, attendeeEmails: [student.email], color: '#8b5cf6' });
      const suffix = '?start=' + plusHours(1) + '&end=' + plusHours(48);
      assert.ok((await other('apps/calendar/events' + suffix)).events.some(row => row.id === event.id));
      const updated = await other('apps/calendar/events/' + event.id + '/rsvp', { status: 'accepted' });
      assert.equal(updated.attendees[0].status, 'accepted');
      assert.match((await own('apps/calendar/export.ics' + suffix)).toString(), /BEGIN:VCALENDAR/);
    });
    await check('Tasks create and complete', async () => {
      const list = await own('apps/tasks/lists', { name: 'Preparation', color: '#34a853' });
      const task = await own('apps/tasks', { listItemId: list.id, title: 'Review', notes: '', dueAt: null, assignedEmail: null });
      await own('apps/tasks/' + task.id + '/complete', { completed: true });
      assert.ok((await own('apps/tasks?view=completed&listId=' + list.id)).tasks.some(row => row.id === task.id));
    });
    await check('Messages personal conversation and membership boundary', async () => {
      await own('apps/messages/conversations', { kind: 'direct', title: '', memberEmails: [student.email] }, 'POST', 409);
      const created = await own('apps/messages/conversations', { kind: 'group', title: 'Notes', memberEmails: [] });
      const base = 'apps/messages/conversations/' + created.conversation.id + '/messages';
      await own(base, { body: 'Prepare', replyToId: null, attachmentItemId: null });
      assert.ok((await own(base)).messages.some(row => row.body === 'Prepare'));
      await other(base, undefined, 'GET', 404);
    });
    await check('Meetings invite, join, admit and chat', async () => {
      const room = await own('apps/meetings', { title: 'Study', scheduledAt: plusHours(24), waitingRoom: true, inviteeEmails: [student.email] });
      const base = 'apps/meetings/' + room.id;
      assert.equal(room.media.peerToPeer.available, true);
      const stranger = person('student');
      await send(stranger, base + '/messages', { body: 'Stranger' }, 'POST', 404);
      await send(stranger, base + '/hand', { raised: true }, 'POST', 404);
      await other(base + '/join', { code: room.joinCode });
      const signal = base + '/signal';
      await other(signal + '?client=student1', undefined, 'GET', 409);
      await own(base + '/admit/' + student.uid, {});
      assert.equal((await other(base + '/messages', { body: 'Ready' })).body, 'Ready');
      const raised = await other(base + '/hand', { raised: true });
      assert.equal(raised.participants.find(row => row.uid === student.uid).handRaised, true);
      const started = await own(signal + '?client=teacher1');
      const peers = await other(signal + '?client=student1');
      assert.ok(peers.participants.some(p => p.client === 'teacher1'));
      await other(signal, { type: 'control', action: 'mute-all', client: 'student1' }, 'POST', 403);
      const delivered = await other(signal, { type: 'signal', client: 'student1', to: 'teacher1',
        data: { description: { type: 'offer', sdp: 'synthetic' } } }, 'POST', 200);
      assert.equal(delivered.ok, true);
      const messages = await own(signal + '?client=teacher1&since=' + started.cursor);
      assert.ok(messages.events.some(e => e.type === 'signal' && e.from === 'student1' && e.data.description.sdp === 'synthetic'));
      await own(base + '/end', {});
      await other(signal + '?client=student1', undefined, 'GET', 409);
    });
    await check('Activity across apps', async () => {
      const page = await own('apps/activity');
      assert.equal(page.workspaceApps, true);
      assert.ok(page.items.length > 0);
    });
    return { passed, failed };
  } finally {
    await new Promise(resolve => server.close(resolve));
    await Promise.all([adapter.close(), second.close()]);
  }
}

// Use a dedicated test admin on the test cluster, never the File installation.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { test } = await import('node:test');
  const { localFileFixture } = await import('./fixture.mjs');
  const { upgradeWorkspace } = await import('../../scripts/computer-workspace-upgrade.mjs');
  test('computer workspace HTTP and socket contracts for all twelve apps', async t => {
    const source = process.env.DATA_TEST_DATABASE_URL;
    assert.ok(source, 'Set DATA_TEST_DATABASE_URL for a disposable loopback test cluster.');
    const url = new URL(source);
    assert.ok(url.username === 'visionary_file_setup' && url.port !== '55479' &&
      url.hostname === '127.0.0.1' && url.pathname === '/visionary_data_test_kan42',
    'Use the test setup role on a separate loopback cluster.');
    const fixture = await localFileFixture();
    t.after(() => fixture.close());
    const setup = { adminUrl: fixture.setup.databaseUrl, ...fixture.config };
    const version = await upgradeWorkspace(setup);
    assert.equal(version.version, 106);
    assert.equal((await upgradeWorkspace(setup)).applied, 0);
    const result = await run(fixture.config);
    for (const name of result.passed) t.diagnostic(name);
    assert.deepEqual(result.failed, []);
    assert.equal(result.passed.length, 18);
  });
}

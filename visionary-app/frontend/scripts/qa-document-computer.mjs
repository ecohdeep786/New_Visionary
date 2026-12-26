// Disposable HTTP and WebSocket host for qa-document-sync.mjs --computer.
// Only identity and CSRF issuance are synthetic. File access, editor writes,
// revision checks, socket tickets and change events run on the actual adapter.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createLocalFiles } from '../../backend/scripts/local-files.mjs';
import { localFileFixture } from '../../backend/tests/local-files/fixture.mjs';
import { upgradeWorkspace } from '../../backend/scripts/computer-workspace-upgrade.mjs';

const token = () => randomBytes(32).toString('hex');
function profile(role, uid = role + '-' + randomUUID()) {
  const principal = {
    uid, role, workspaceId: 'test:' + uid, ageBand: 'adult', email: uid + '@example.test',
    isPersonal: true, emailVerified: true, sessionBinding: token(),
  };
  return { principal, session: token(), csrf: token(), sockets: new Set(), frames: [] };
}

export async function startDocumentComputer(content, { html, script }) {
  const admin = new URL(process.env.DATA_TEST_DATABASE_URL);
  assert.ok(process.env.NODE_ENV === 'test' && admin.username === 'visionary_file_setup' &&
    admin.hostname === '127.0.0.1' && admin.port && !['5432', '55479', '5197', '5198'].includes(admin.port) &&
    admin.pathname === '/visionary_data_test_kan42', 'Use a dedicated local test cluster with the test setup role.');
  const fixture = await localFileFixture();
  const desktop = profile('teacher'), phone = profile('student');
  const handoff = profile('teacher', desktop.principal.uid);
  const users = [desktop, phone, handoff];
  let origin;
  function identify(req) {
    if ('http://' + req.headers.host !== origin || req.socket.remoteAddress !== '127.0.0.1') return;
    const cookies = req.headers.cookie?.split(/;\s*/);
    return users.find(user => cookies?.includes('qa-session=' + user.session));
  }
  const server = createServer((req, res) => {
    const user = identify(req);
    if (!user) return res.writeHead(401).end();
    // A browser needs a real loopback navigation to establish the local
    // origin of subsequent WebSocket connections.
    if (req.method === 'GET' && req.url.startsWith('/dashboard/documents?')) {
      return res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
        .end(html.replace('data-role="teacher"', 'data-role="' + user.principal.role + '"'));
    }
    if (req.method === 'GET' && req.url === '/fixture.js') {
      return res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' }).end(script);
    }
    if (req.method === 'GET' && req.url === '/api/auth/csrf') {
      return res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ token: user.csrf }));
    }
    if (req.headers['x-visionary-workspace-storage'] !== 'computer') return res.writeHead(403).end();
    const dispatch = req.url.includes('/apps/') ? user.adapter.handleApps : user.adapter.handle;
    void dispatch(req, res, { ...user.principal, csrfVerified: req.headers['x-csrf-token'] === user.csrf });
  });
  server.on('upgrade', (req, socket, head) => {
    const user = identify(req);
    if (!user) return socket.destroy();
    user.sockets.add(socket);
    socket.once('close', () => user.sockets.delete(socket));
    void user.adapter.handleCollaboration(req, socket, head, user.principal.sessionBinding, async () => user.principal);
  });
  function disconnect(user) {
    for (const socket of user.sockets) socket.destroy();
  }
  async function close() {
    try {
      for (const user of users) disconnect(user);
      if (server.listening) {
        const stopped = once(server, 'close');
        server.close();
        server.closeAllConnections();
        await stopped;
      }
    } finally {
      try { await Promise.all(users.map(user => user.adapter?.close())); }
      finally { await fixture.close(); }
    }
  }
  async function request(user, path, fields, method = fields ? 'POST' : 'GET', expected = method === 'POST' ? 201 : 200) {
    const root = origin + '/api/workspaces/' + encodeURIComponent(user.principal.workspaceId) + '/';
    const response = await fetch(root + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: {
        Origin: origin, Cookie: 'qa-session=' + user.session, 'X-Visionary-Account': user.principal.uid,
        'X-CSRF-Token': user.csrf, 'X-Visionary-Workspace-Storage': 'computer', 'Content-Type': 'application/json',
      },
      body: fields && JSON.stringify({ version: 1, commandId: randomUUID(), ...fields }),
    });
    const data = await response.json();
    assert.equal(response.status, expected, method + ' ' + path + ' returned ' + response.status + ' ' + (data.code || ''));
    return data;
  }
  try {
    const version = await upgradeWorkspace({ adminUrl: fixture.setup.databaseUrl, ...fixture.config });
    assert.equal(version.version, 106);
    for (const user of users) user.adapter = await createLocalFiles({ ...fixture.config, workspaceApps: true });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = 'http://127.0.0.1:' + server.address().port;
    for (const user of users) {
      const listing = await request(user, 'files?view=my&type=document');
      assert.equal(listing.storageLocation, 'computer');
      assert.equal(listing.canShareLocally, true);
    }
    const doc = await request(desktop, 'apps/documents/items', { name: content.title, content });
    assert.equal(doc.capabilities.collab, true);
    const id = doc.item.id, item = 'apps/items/' + id, shares = 'files/items/' + id + '/shares';
    await request(phone, item, undefined, 'GET', 404);
    const grant = (await request(desktop, shares, { email: phone.principal.email, capability: 'editor' })).shares[0];
    assert.equal((await request(phone, item)).capabilities.edit, true);
    return {
      origin, id, close,
      async bind(page, name) {
        const user = { desktop, phone, handoff }[name];
        const { uid, workspaceId, role } = user.principal;
        await page.context().addCookies([
          { name: 'qa-session', value: user.session, httpOnly: true, sameSite: 'Strict', url: origin },
          { name: 'visionary-dev-apps', value: 'computer', sameSite: 'Strict', url: origin },
        ]);
        await page.addInitScript(value => { window.qa = value; }, {
          host: new URL(origin).host, account: { id: uid }, ctx: { personId: uid, workspaceId, role, locale: 'en' },
        });
        page.on('websocket', socket => {
          if (!socket.url().endsWith('/collab-computer')) return;
          socket.on('framereceived', ({ payload }) => {
            const { type, revision } = JSON.parse(payload);
            user.frames.push({ type, revision });
          });
        });
      },
      verifyConnections() {
        for (const user of [desktop, phone]) assert.ok(user.frames.some(frame => frame.type === 'ready'), 'Missing confirmed socket admission');
      },
      disconnectOwner: () => disconnect(desktop),
      async verifyConflict() {
        const latest = await request(desktop, item);
        assert.equal(latest.content.blocks[0].runs[0].text, 'Simultaneous phone edit');
        assert.equal(latest.revision, doc.revision + 4);
        const stale = await request(desktop, item, { content, expectedRevision: latest.revision - 1 }, 'PUT', 409);
        assert.equal(stale.code, 'revision_conflict');
        assert.deepEqual((await request(phone, item)).content, latest.content);
        assert.ok(desktop.frames.filter(frame => frame.type === 'ready').length >= 2, 'No socket reentry after disconnect');
        assert.ok(desktop.frames.some(frame => frame.type === 'document-changed' && frame.revision === doc.revision + 2));
        assert.ok(phone.frames.some(frame => frame.type === 'document-changed' && frame.revision === doc.revision + 1));
      },
      async revoke() {
        await request(desktop, shares + '/' + grant.id + '/revoke', {});
        await request(phone, item, undefined, 'GET', 404);
        // Trigger grant revalidation before publication to the connected peer.
        await request(desktop, item + '/comments', { kind: 'comment', body: 'Private review', blockId: null, parentId: null });
      },
      async verifyHandoff() {
        const current = await request(desktop, item);
        assert.equal(current.revision, doc.revision + 5);
        assert.equal(current.content.blocks[0].runs[0].text, 'Edited on second teacher device');
        assert.ok(handoff.frames.some(frame => frame.type === 'ready' && frame.revision === doc.revision + 4));
        assert.ok(phone.frames.some(frame => frame.type === 'document-changed' && frame.revision === current.revision));
        assert.ok(!phone.frames.some(frame => frame.type === 'comment-added'), 'A private review reached the removed editor');
      },
      async verifyPrivateCopy(copiedId) {
        assert.ok(copiedId && copiedId !== id);
        const copy = await request(desktop, 'apps/items/' + copiedId);
        assert.equal(copy.content.blocks[0].runs[0].text, 'Conflicting laptop draft');
        assert.equal(copy.item.shared, false);
        await request(phone, 'apps/items/' + copiedId, undefined, 'GET', 404);
        assert.equal((await request(desktop, item)).content.blocks[0].runs[0].text, 'Simultaneous phone edit');
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}

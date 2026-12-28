import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const backend = resolve(fileURLToPath(new URL('../../../upstream/backend/', import.meta.url)));
const req = createRequire(resolve(backend, 'package.json'));
const { WorkspaceCollabHub, collabProtocol } = req('./dist/src/workspace-apps/workspace-collab.hub.js');
const { DocumentCollabSocket } = req('./dist/src/workspace-apps/document-collab.socket.js');
const { WebSocket } = req('ws');

function waitMessage(client, predicate, timeout = 4000) {
  return new Promise((resolveMessage, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error('Timed out waiting for collaboration message.')); }, timeout);
    const onMessage = message => {
      if (!predicate(message)) return false;
      cleanup();
      resolveMessage(message);
      return true;
    };
    const onClose = () => { cleanup(); reject(new Error('Socket closed before expected message.')); };
    function cleanup() { clearTimeout(timer); client.listeners.delete(onMessage); client.closeListeners.delete(onClose); }
    for (const queued of client.queue.splice(0)) {
      if (predicate(queued)) { cleanup(); resolveMessage(queued); return; }
    }
    client.listeners.add(onMessage);
    client.closeListeners.add(onClose);
  });
}

function connect(url, origin, ticket, uid) {
  return new Promise((resolveClient, reject) => {
    const ws = new WebSocket(url, [collabProtocol, 'ticket.' + ticket], {
      headers: { Origin: origin, Cookie: `visionary-session=${uid}; visionary-device=device-${uid}` },
    });
    const client = { ws, queue: [], listeners: new Set(), closeListeners: new Set() };
    ws.on('message', data => {
      const parsed = JSON.parse(String(data));
      let consumed = false;
      for (const listener of [...client.listeners]) if (listener(parsed)) consumed = true;
      if (!consumed) client.queue.push(parsed);
    });
    ws.on('close', () => { for (const listener of client.closeListeners) listener(); });
    ws.once('open', () => resolveClient(client));
    ws.once('error', reject);
  });
}

test('document collaboration issues one-time tickets, broadcasts presence, cursors and document events over WebSocket', async () => {
  const server = createServer((_req, res) => { res.statusCode = 404; res.end(); });
  await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
  const port = server.address().port;
  const origin = `http://127.0.0.1:${port}`;
  const hub = new WorkspaceCollabHub();
  const accounts = {
    authenticate: async (session, device) => {
      const uid = session === 'friend' ? 'friend' : session === 'owner' ? 'owner' : '';
      if (!uid || device !== `device-${uid}`) throw new Error('signed out');
      return { uid, sessionId: device };
    },
    rateLimit: async () => {},
  };
  const config = { get: key => key === 'AUTH_PUBLIC_ORIGIN' ? origin : undefined };
  const itemId = randomUUID();
  let friendHasAccess = true;
  const authority = {
    transaction: async perform => perform({}),
    requireWorkspaceRead: async (tx, actor) => { tx.actor = actor; },
    requireNative: async (tx, _actor, id) => {
      assert.equal(id, itemId);
      if (tx.actor.uid === 'friend' && !friendHasAccess) throw Error('Grant expired.');
      return {
        access: { role: tx.actor.uid === 'owner' ? 'owner' : 'editor', item: { id, name: 'Shared document', current_revision: 7, trashed_at: null } },
        doc: { app: 'documents' },
      };
    },
  };
  const socket = new DocumentCollabSocket(accounts, config, hub, authority);
  socket.attach(server);
  const url = `ws://127.0.0.1:${port}/api/workspaces/ws-1/apps/items/${itemId}/collab`;
  let owner, friend;
  try {
    const ownerTicket = hub.issueTicket({ uid: 'owner', workspaceId: 'ws-1', itemId, sessionId: 'device-owner', displayName: 'Owner' });
    assert.equal(ownerTicket.protocol, collabProtocol);
    assert.match(ownerTicket.path, new RegExp(`/apps/items/${itemId}/collab$`));
    owner = await connect(url, origin, ownerTicket.ticket, 'owner');
    const ready = await waitMessage(owner, message => message.type === 'ready');
    assert.equal(ready.revision, 7);
    assert.equal(ready.canEdit, true);
    assert.equal(ready.you.displayName, 'Owner');
    assert.equal(ready.participants.length, 1);

    const reused = await connect(url, origin, ownerTicket.ticket, 'owner').then(() => 'connected', () => 'rejected');
    assert.equal(reused, 'rejected', 'tickets are one-time');

    const friendTicket = hub.issueTicket({ uid: 'friend', workspaceId: 'ws-1', itemId, sessionId: 'device-friend', displayName: 'Friend' });
    friend = await connect(url, origin, friendTicket.ticket, 'friend');
    const friendReady = await waitMessage(friend, message => message.type === 'ready');
    assert.equal(friendReady.participants.length, 2);
    assert.equal(friendReady.canEdit, true);
    const joined = await waitMessage(owner, message => message.type === 'presence' && message.participants.length === 2);
    assert.equal(joined.participants.some(row => row.uid === 'friend'), true);

    owner.ws.send(JSON.stringify({ type: 'presence', presence: { blockId: 'block-1', mode: 'editing', cursor: 4, selectionEnd: 9 } }));
    const presence = await waitMessage(friend, message => message.type === 'presence' && message.participants.some(row => row.uid === 'owner' && row.blockId === 'block-1'));
    const ownerPresence = presence.participants.find(row => row.uid === 'owner');
    assert.equal(ownerPresence.cursor, 4);
    assert.equal(ownerPresence.selectionEnd, 9);
    assert.equal(ownerPresence.mode, 'editing');

    owner.ws.send(JSON.stringify({ type: 'ping' }));
    assert.equal((await waitMessage(owner, message => message.type === 'pong')).type, 'pong');
    owner.ws.send(JSON.stringify({ type: 'sync' }));
    assert.equal((await waitMessage(owner, message => message.type === 'sync')).revision, 7);

    assert.equal(hub.publish(itemId, { type: 'document-changed', revision: 8, updatedBy: 'owner', app: 'documents' }), 2);
    const changed = await waitMessage(friend, message => message.type === 'document-changed');
    assert.equal(changed.revision, 8);
    assert.equal(changed.itemId, itemId);
    assert.ok(changed.at);

    // The recipient remains idle. A grant can expire without a client ping,
    // cursor update, refresh or any explicit revocation notification.
    friendHasAccess = false;
    const closed = new Promise(resolve => friend.ws.once('close', resolve));
    const forbidden = [];
    friend.ws.on('message', data => forbidden.push(JSON.parse(String(data))));
    hub.publish(itemId, { type: 'comment-added', comment: { body: 'Private after expiry' } });
    const left = await waitMessage(owner, message => message.type === 'presence' && message.participants.length === 1);
    assert.equal(await closed, 4403);
    assert.deepEqual(forbidden, []);
    assert.equal(left.participants[0].uid, 'owner');
    assert.equal(hub.connectionCount(itemId), 1);
  } finally {
    try { owner?.ws.close(); } catch { /* ignore */ }
    try { friend?.ws.close(); } catch { /* ignore */ }
    socket.stop();
    await new Promise(resolveClose => server.close(resolveClose));
  }
});

// A browser WebSocket cannot include the account/storage headers. Issue its
// one-use ticket over the normal, CSRF-protected apps transport instead. The
// browser supplies no UID. A fresh identity lookup must match the prior one.
import { requireBackend } from './local-files.database.mjs';
const { DocumentCollabConnection } = requireBackend('./dist/src/workspace-apps/document-collab.socket.js');
const { collabProtocol } = requireBackend('./dist/src/workspace-apps/workspace-collab.hub.js');
const endpoint = /^\/api\/workspaces\/([^/?#]+)\/apps\/items\/([a-f0-9-]{36})\/collab-computer$/;
const proof = /^ticket\.([a-zA-Z0-9_-]{43})$/;
export const validBinding = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

export function localCollaboration(hub, authority) {
  const connection = new DocumentCollabConnection(hub, authority);
  const pending = new Map();
  let admitting = 0;
  let stopped = false;
  function remember(ticket, user) {
    const now = Date.now();
    for (const [key, entry] of pending) if (entry.expiresAt <= now) pending.delete(key);
    if (pending.size >= 512 || stopped) throw Error('Collaboration unavailable.');
    pending.set(ticket.ticket, { uid: user.uid, expiresAt: ticket.expiresAt });
    return { ...ticket, path: ticket.path + '-computer' };
  }

  async function upgrade(request, socket, head, sessionId, verify) {
    const path = endpoint.exec(request.url);
    const protocols = String(request.headers['sec-websocket-protocol'] || '').split(',').map(part => part.trim());
    const token = protocols.length === 2 && protocols[0] === collabProtocol && proof.exec(protocols[1]);
    if (stopped || admitting >= 16 || !path || !token || !validBinding(sessionId) || head.length > 4096 ||
        request.method !== 'GET' || request.socket.remoteAddress !== '127.0.0.1' || request.socket.localAddress !== '127.0.0.1' ||
        !/^(?:student\.localhost:5197|teacher\.localhost:5198|127\.0\.0\.1:\d+)$/.test(request.headers.host) ||
        request.headers.origin !== 'http://' + request.headers.host || request.headers['sec-fetch-site'] === 'cross-site') {
      socket.destroy(); return;
    }
    const entry = pending.get(token[1]);
    pending.delete(token[1]);
    if (!entry) { socket.destroy(); return; }
    admitting++;
    socket.pause();
    const timeout = setTimeout(() => socket.destroy(), 8000);
    const failed = () => socket.destroy();
    socket.once('error', failed);
    try {
      const actor = { uid: entry.uid, workspaceId: decodeURIComponent(path[1]) };
      const itemId = path[2];
      const ticket = hub.consumeTicket(token[1], { ...actor, itemId, sessionId });
      if (!ticket) throw Error('Ticket expired.');
      const renew = async () => {
        const user = await verify(actor.uid, actor.workspaceId);
        if (stopped || user?.uid !== actor.uid || user?.workspaceId !== actor.workspaceId || user?.isPersonal !== true ||
            !['student', 'teacher'].includes(user.role) || user.ageBand !== 'adult' ||
            user.emailVerified !== true || !user.email) throw Error('Access changed.');
      };
      await renew();
      if (!socket.destroyed) await connection.open(request, socket, head, actor, itemId, ticket.displayName, renew);
    } catch { socket.destroy(); }
    finally {
      clearTimeout(timeout);
      socket.off('error', failed);
      admitting--;
    }
  }

  return { remember, upgrade, stop() {
    stopped = true;
    pending.clear();
    connection.stop();
  } };
}

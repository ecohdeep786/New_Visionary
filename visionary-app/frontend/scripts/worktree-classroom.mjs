import { resolve } from 'node:path';
import { normalizePath } from 'vite';
import { liveClassDetail, productHeaders, productPorts } from './worktree-rendering.mjs';

const target = /^\/api\/workspaces\/([^/?#]+)\/classes\/([a-f0-9-]{36})\/live-3d$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export function attachClassroom(server, host, hub, read = liveClassDetail) {
  if (![...productPorts.values()].includes(host)) throw Error('Unexpected classroom host.');
  const upgrade = (req, socket, head) => {
    const match = target.exec(req.url ?? '');
    if (!match) return;
    const headers = productHeaders(req, host);
    let workspace;
    try { workspace = decodeURIComponent(match[1]); }
    catch { return socket.destroy(); }
    const id = match[2];
    if (!headers?.cookie || req.method !== 'GET' || req.headers.origin !== 'http://' + host ||
        req.headers['sec-websocket-protocol'] !== 'visionary-classroom-3d-v1' || !uuid.test(id) ||
        !/^[A-Za-z0-9_:~-]{1,160}$/.test(workspace) || encodeURIComponent(workspace) !== match[1]) {
      return socket.destroy();
    }
    const path = '/api/workspaces/' + match[1] + '/classes/' + id;
    hub.accept(req, socket, head, id, async accountId => {
      let view;
      try { view = await read(path, accountId, headers); }
      catch (error) {
        if (error.status) throw error;
        throw Object.assign(Error('Classroom service unavailable.'), { status: 503 });
      }
      if (view?.version !== 1 || view.uid !== accountId || view.workspaceId !== workspace ||
          view.classroom?.classId !== id || view.classroom.archived ||
          !['teacher', 'learner'].includes(view.role)) throw Error('Classroom unavailable.');
      return view.role;
    });
  };
  server.on('upgrade', upgrade);
  server.once('close', () => server.off('upgrade', upgrade));
}

// Both loopback sites share one instance of the product's socket hub. Vite
// loads the backend TypeScript server-side so no build artifact can go stale.
export function worktreeClassroom() {
  let hub;
  return {
    plugin: host => ({
      name: 'visionary-classroom-live',
      async configureServer(server) {
        if (!server.httpServer || host !== productPorts.get(server.config.server.port)) return;
        if (!hub) {
          const file = resolve(server.config.root, '../backend/upstream/backend/src/classroom/classroom-live.hub.ts');
          const { ClassroomLiveHub } = await server.ssrLoadModule('/@fs/' + normalizePath(file));
          hub = new ClassroomLiveHub();
        }
        attachClassroom(server.httpServer, host, hub);
      },
    }),
    stop: () => hub?.stop(),
  };
}

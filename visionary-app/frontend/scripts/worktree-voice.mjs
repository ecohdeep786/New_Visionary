import { createHash } from 'node:crypto';

// Only the existing Guide and published lesson socket paths are eligible.
// The normal HTTPS /connect response and the upstream server's own single-use
// ticket check are both required. Never proxy Vite, classroom or file traffic.
const pathPattern = /^\/api\/workspaces\/((?:[A-Za-z0-9._-]|%3A){1,128})\/voice\/sessions\/(?:guide|lesson)-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const protocol = 'visionary.voice.v1';
const offered = /^visionary\.voice\.v1, *ticket\.[A-Za-z0-9_-]{43}$/;
const allowed = path => {
  const workspace = pathPattern.exec(path)?.[1];
  return workspace && workspace !== '.' && workspace !== '..';
};
const keyFor = (path, cookie) => createHash('sha256').update(path).update('\0').update(cookie).digest('hex');

export function attachWorktreeVoice(server, host, filter, open) {
  // This marker prevents arbitrary upgrades from starting a cloud request.
  // Never retain the ticket, cookies or transcript. The backend remains
  // responsible for authenticating the user, scope, device and consent.
  const issued = new Map();
  const pending = new Set();
  function remember(req, response, cookie) {
    if (req.method !== 'POST' || !req.url.endsWith('/connect') || !cookie ||
        ![200, 201].includes(response.statusCode) || !/^application\/json(?:;|$)/i.test(response.headers['content-type'])) return;
    const path = req.url.slice(0, -8);
    if (!allowed(path)) return;
    const now = Date.now();
    for (const [key, until] of issued) if (until <= now) issued.delete(key);
    if (issued.size < 32) issued.set(keyFor(path, cookie), now + 30000);
  }

  function upgrade(req, local, head) {
    const path = req.url ?? '';
    if (!path.startsWith('/api/workspaces/') || !path.includes('/voice/sessions/')) return;
    const { headers } = req;
    const verified = filter(req, host);
    const key = headers['sec-websocket-key'];
    const protocols = headers['sec-websocket-protocol'];
    if (!allowed(path) || !verified?.cookie || !verified.origin || req.method !== 'GET' ||
        headers.origin !== 'http://' + host || headers.upgrade?.toLowerCase() !== 'websocket' ||
        headers['sec-websocket-version'] !== '13' || typeof key !== 'string' || !/^[a-zA-Z0-9+/]{22}==$/.test(key) ||
        typeof protocols !== 'string' || !offered.test(protocols) || head.length || pending.size >= 16) return local.destroy();
    const marker = keyFor(path, verified.cookie);
    const expiry = issued.get(marker);
    issued.delete(marker);
    if (!expiry || expiry <= Date.now()) return local.destroy();

    local.pause();
    let request, remote, closed = false;
    const timer = setTimeout(close, 9500);
    function close() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      pending.delete(close);
      local.destroy();
      remote?.destroy();
      request?.destroy();
    }
    pending.add(close);
    local.once('error', close).once('close', close).once('end', close);
    const relay = async () => {
      request = await open(path, {
        origin: verified.origin, cookie: verified.cookie,
        ...(verified['user-agent'] && { 'user-agent': verified['user-agent'] }),
        connection: 'Upgrade', upgrade: 'websocket',
        'sec-websocket-version': '13', 'sec-websocket-key': key, 'sec-websocket-protocol': protocols,
      });
      request.once('error', close);
      if (closed || local.destroyed) { request.destroy(); return close(); }
      request.once('response', response => { response.destroy(); close(); });
      request.once('upgrade', (response, upstream, first) => {
        if (closed) return upstream.destroy();
        remote = upstream;
        remote.once('error', close).once('close', close).once('end', close);
        const h = response.headers;
        const accept = h['sec-websocket-accept'];
        if (response.statusCode !== 101 || h.upgrade?.toLowerCase() !== 'websocket' ||
            h['sec-websocket-protocol'] !== protocol || h['sec-websocket-extensions'] ||
            typeof accept !== 'string' || !/^[a-zA-Z0-9+/]{27}=$/.test(accept)) return close();
        clearTimeout(timer);
        // Only the protocol chosen by the product and its challenge response
        // reach the browser. Byte streams preserve ordering and backpressure.
        local.setNoDelay(true);
        remote.setNoDelay(true);
        local.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
          'Sec-WebSocket-Protocol: ' + protocol + '\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
        if (first.length) local.write(first);
        remote.pipe(local);
        local.pipe(remote);
      });
      request.end();
    };
    void relay().catch(close);
  }
  function detach() {
    server.off('upgrade', upgrade);
    for (const close of pending) close();
    issued.clear();
  }
  server.on('upgrade', upgrade);
  server.once('close', detach);
  return { remember, detach };
}

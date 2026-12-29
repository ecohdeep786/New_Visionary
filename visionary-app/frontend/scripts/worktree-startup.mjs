import { channel } from 'node:diagnostics_channel';
import { availableParallelism, constants, getPriority, setPriority } from 'node:os';
import { resolve } from 'node:path';

const { PRIORITY_NORMAL: normal, PRIORITY_ABOVE_NORMAL: foreground } = constants.priority;

function priorityChange(read, write) {
  return (pid, from, to) => {
    try {
      if (read(pid) !== from) return false;
      write(pid, to);
      return true;
    } catch { return false; } // Unsupported, denied or already exited.
  };
}

// The first visit may be long after startup. Share one deadline across
// both roles. A continuous stream of requests cannot renew it.
export function watchPairedRequests({
  platform = process.platform, cores = availableParallelism(),
  getPriority: read = getPriority, setPriority: write = setPriority,
  schedule = setTimeout, now = () => performance.now(),
} = {}) {
  if (platform !== 'win32' || cores > 2) return () => () => {};
  const change = priorityChange(read, write);
  let lastRequest = -Infinity, deadline;
  function restore() {
    if (!deadline) return;
    clearTimeout(deadline);
    deadline = undefined;
    change(0, foreground, normal);
  }
  return (server, host) => {
    function onRequest({ method, headers, url }) {
      const site = headers['sec-fetch-site'];
      if (method !== 'GET' || headers.host !== host || (site && site !== 'same-origin' && site !== 'none')) return;
      if (!/^\/(src|node_modules)\//.test(url) &&
          (!headers.accept?.includes('text/html') || /^\/api(?:[/?]|$)/.test(url))) return;
      const time = now();
      const idle = time - lastRequest;
      lastRequest = time;
      if (deadline || idle < 15000 || !change(0, normal, foreground)) return;
      // A full workspace navigation needs the same cold transform window
      // as startup. A standalone module or public page stays at ten seconds.
      const workspace = headers.accept?.includes('text/html') && /^\/dashboard(?:[/?]|$)/.test(url);
      deadline = schedule(restore, workspace ? 30000 : 10000);
      deadline.unref();
    }
    server.prependListener('request', onRequest);
    return () => {
      server.off('request', onRequest);
      restore();
    };
  };
}

// On two-core Windows desktops the compositor can starve both Vite and
// esbuild for minutes. Give just their initial compilation a short turn at
// the same priority. No process enumeration or permanent system settings.
export function beginPairedStartup({
  platform = process.platform, cores = availableParallelism(),
  compiler = resolve('node_modules/@esbuild/win32-' + process.arch + '/esbuild.exe'),
  children = channel('child_process'), schedule = setTimeout,
  getPriority: read = getPriority, setPriority: write = setPriority,
} = {}) {
  const idle = () => {};
  if (platform !== 'win32' || cores > 2) return idle;

  const change = priorityChange(read, write);
  if (!change(0, normal, foreground)) return idle;

  const services = new Set();
  let finished = false;
  function observe({ process: child }) {
    child?.once('spawn', () => {
      if (finished || child.spawnfile !== compiler || !child.pid ||
          !child.spawnargs?.[1]?.startsWith('--service=')) return;
      if (change(child.pid, normal, foreground)) services.add(child);
    });
  }
  function finish() {
    if (finished) return;
    finished = true;
    children.unsubscribe(observe);
    clearTimeout(deadline);
    for (const child of services) {
      if (child.exitCode === null && child.signalCode === null) change(child.pid, foreground, normal);
    }
    change(0, foreground, normal);
  }
  children.subscribe(observe);
  const deadline = schedule(finish, 30000);
  deadline.unref();
  return finish;
}

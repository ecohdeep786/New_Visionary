import { channel } from 'node:diagnostics_channel';
import { availableParallelism, constants, getPriority, setPriority } from 'node:os';
import { resolve } from 'node:path';

const { PRIORITY_NORMAL: normal, PRIORITY_ABOVE_NORMAL: foreground } = constants.priority;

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

  function change(pid, from, to) {
    try {
      if (read(pid) !== from) return false;
      write(pid, to);
      return true;
    } catch { return false; } // Unsupported, denied or already exited.
  }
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

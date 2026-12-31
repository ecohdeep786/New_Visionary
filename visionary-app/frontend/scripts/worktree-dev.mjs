// Both portals share one database target and the private development cloud services.
import { createServer, loadEnv } from 'vite';
import styleConfig from '../postcss.config.js';
import { pairedPostcss } from './worktree-styles.mjs';
import { beginPairedStartup, watchPairedRequests } from './worktree-startup.mjs';
import { productPorts, roleServerOptions, stagingEnvironment, startRoleServers, startupFailure } from './worktree-rendering.mjs';

import { compilePairedDatabase, startPairedDatabase, stopPairedDatabase } from './worktree-postgres.mjs';

const servers = [];
const detach = [];
let finishStartup;
async function close() {
  for (const remove of detach.splice(0)) remove();
  finishStartup?.();
  await Promise.allSettled(servers.splice(0).map(server => server.close()));
  stopPairedDatabase();
}

try {
  const settings = loadEnv('development', process.cwd(), 'VITE_FIREBASE_');
  const started = performance.now();
  await compilePairedDatabase();
  await startPairedDatabase();
  const environment = await stagingEnvironment(settings);
  const verified = performance.now();
  Object.assign(process.env, environment);
  finishStartup = beginPairedStartup();
  const postcss = pairedPostcss(process.cwd(), styleConfig);
  const pair = await startRoleServers(port => createServer({ ...roleServerOptions(port), css: { postcss } }));
  servers.push(...pair);
  const watch = watchPairedRequests();
  for (const server of servers) detach.push(watch(server.httpServer, productPorts.get(server.config.server.port)));
  console.log(`Development checks ${Math.round(verified - started)} ms, role servers ${Math.round(performance.now() - verified)} ms`);
  for (const host of productPorts.values()) console.log('http://' + host + '/dashboard/home');
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, async () => {
      await close();
      process.exitCode = 0;
    });
  }
} catch (error) {
  await close();
  console.error(startupFailure(error));
  process.exitCode = 1;
}

// Serve the UI only. Both roles use the same private development revision.
import { createServer, loadEnv } from 'vite';
import styleConfig from '../postcss.config.js';
import { pairedPostcss } from './worktree-styles.mjs';
import { beginPairedStartup } from './worktree-startup.mjs';
import { productPorts, roleServerOptions, stagingEnvironment, startRoleServers, startupFailure } from './worktree-rendering.mjs';

const servers = [];
let finishStartup;
async function close() {
  finishStartup?.();
  await Promise.allSettled(servers.splice(0).map(server => server.close()));
}

try {
  const settings = loadEnv('development', process.cwd(), 'VITE_FIREBASE_');
  const started = performance.now();
  const environment = await stagingEnvironment(settings);
  const verified = performance.now();
  Object.assign(process.env, environment);
  finishStartup = beginPairedStartup();
  const postcss = pairedPostcss(process.cwd(), styleConfig);
  const pair = await startRoleServers(port => createServer({ ...roleServerOptions(port), css: { postcss } }));
  servers.push(...pair);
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

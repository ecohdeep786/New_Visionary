// Serve the UI only. Both roles use the same private development revision.
import { createServer, loadEnv } from 'vite';
import { productPorts, stagingEnvironment, startRoleServers } from './worktree-rendering.mjs';

const servers = [];
async function close() {
  await Promise.allSettled(servers.splice(0).map(server => server.close()));
}

const problem = 'Cannot reach Visionary development. Check the network and run gcloud auth login with the development account.';
try {
  const settings = loadEnv('development', process.cwd(), 'VITE_FIREBASE_');
  const started = performance.now();
  const environment = await stagingEnvironment(settings);
  const verified = performance.now();
  Object.assign(process.env, environment);
  const pair = await startRoleServers(port => createServer({
    define: { 'import.meta.env.VITE_HOSTED_WORKTREE': JSON.stringify('true') },
    cacheDir: 'node_modules/.vite-' + port,
    server: { host: '127.0.0.1', port, strictPort: true, open: false },
  }));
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
  console.error(error?.name === 'WorktreeConfigError' ? error.message : problem);
  process.exitCode = 1;
}

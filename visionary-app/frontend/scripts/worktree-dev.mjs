// Serve the UI only. Both roles use the same private development revision.
import { createServer, loadEnv } from 'vite';
import { productPorts, stagingEnvironment } from './worktree-rendering.mjs';

const servers = [];
async function close() {
  await Promise.allSettled(servers.splice(0).map(server => server.close()));
}

let problem = 'Cannot reach Visionary development. Check the network and run gcloud auth login with the development account.';
try {
  const settings = loadEnv('development', process.cwd(), 'VITE_FIREBASE_');
  const environment = await stagingEnvironment(settings);
  Object.assign(process.env, environment);
  for (const [port, host] of productPorts) {
    problem = 'Cannot start ' + host + '. Check the worktree configuration and whether the port is already in use.';
    const server = await createServer({
      define: { 'import.meta.env.VITE_HOSTED_WORKTREE': JSON.stringify('true') },
      cacheDir: 'node_modules/.vite-' + port,
      server: { host: '127.0.0.1', port, strictPort: true, open: false },
    });
    servers.push(server);
    await server.listen();
  }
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

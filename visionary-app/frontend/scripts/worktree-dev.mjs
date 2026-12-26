// The ordinary local product uses the same development project on both ports.
// Dedicated test commands run their own fenced Vite servers.
import { createServer, loadEnv } from 'vite';
import { productPorts, stagingEnvironment } from './worktree-rendering.mjs';
import { worktreeClassroom } from './worktree-classroom.mjs';

const servers = [];
const live = worktreeClassroom();
async function close() {
  live.stop();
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
      plugins: [live.plugin(host)],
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

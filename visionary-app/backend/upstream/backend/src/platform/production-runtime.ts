import { isAbsolute } from 'node:path';
import type { Server } from 'node:http';

type Settings = { get(key: string): unknown };
const hostedRealms = {
  production: {
    projectId: 'visionary-research', origin: 'https://visionary.org.in',
    webDigest: '8109af28fae42dc8d7ddc7d241e6d2fcb5c6d5b9ce497b05cc49390b3cbb72e4',
  },
  staging: {
    projectId: 'visionary-product-dev-174851', origin: 'https://visionary-staging-911732943361.asia-south1.run.app',
    browserService: 'visionary-staging-browser',
    browserOrigin: 'https://visionary-staging-browser-911732943361.asia-south1.run.app',
    webDigest: '8b6ae842e1ff8b1b2e17cd7e16cc088ca73581e13ba8e2652874c87e825bcd17',
  },
};
/** Validate the server and the Firebase configuration compiled into the web image. */
export function productionRuntimeSettings(config: Settings, webRealm?: string) {
  const key = config.get('AUTH_RATE_LIMIT_KEY'), port = config.get('PORT') ?? '8080';
  const credential = config.get('GOOGLE_APPLICATION_CREDENTIALS');
  const kind = config.get('FIREBASE_PROJECT_KIND') ?? 'production';
  if (kind !== 'production' && kind !== 'staging') throw Error('Unknown hosted account realm.');
  const realm = hostedRealms[kind];
  const browserService = config.get('K_SERVICE') === hostedRealms.staging.browserService;
  if (browserService && kind !== 'staging') throw Error('The browser staging service requires the staging account realm.');
  const origin = browserService ? hostedRealms.staging.browserOrigin : realm.origin;
  const authDomain = realm.projectId + '.firebaseapp.com';
  if ((webRealm !== undefined && webRealm !== realm.webDigest) ||
      (kind === 'staging' && (!webRealm || credential || config.get('AUTH_TRUST_PROXY_HOPS') !== '1'))) {
    throw Error('Hosted web and server configuration do not match.');
  }
  if (config.get('NODE_ENV') !== 'production' || typeof key !== 'string' || key.length < 32 ||
      config.get('FIREBASE_PROJECT_ID') !== realm.projectId ||
      config.get('FIRESTORE_DATABASE_ID') !== 'default' || config.get('FIREBASE_AUTH_DOMAIN') !== authDomain ||
      config.get('AUTH_PUBLIC_ORIGIN') !== origin ||
      typeof port !== 'string' || !/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535 ||
      !['1', '2'].includes(String(config.get('AUTH_TRUST_PROXY_HOPS'))) ||
      (credential && (typeof credential !== 'string' || !isAbsolute(credential))) ||
      config.get('DATA_OVERVIEW_TEST_ENABLED') === 'true') throw Error('Production account configuration is incomplete.');
  for (const name of ['FIREBASE_AUTH_EMULATOR_HOST', 'FIRESTORE_EMULATOR_HOST', 'FIREBASE_STORAGE_EMULATOR_HOST', 'STORAGE_EMULATOR_HOST', 'PUBSUB_EMULATOR_HOST']) {
    if (config.get(name) || process.env[name]) throw Error('Production cannot use an emulator.');
  }
  return { port: Number(port) };
}

export function boundProductionHttp(server: Server) {
  server.headersTimeout = 15000;
  server.requestTimeout = 30000;
  server.keepAliveTimeout = 5000;
  server.maxRequestsPerSocket = 100;
  server.setTimeout(30000, socket => socket.destroy());
}

export function installProductionShutdown(server: Server, closeApplication: () => Promise<void>) {
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    const deadline = setTimeout(() => server.closeAllConnections(), 7500);
    try {
      // Finish active responses before Nest destroys their backing services.
      await new Promise<void>((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
      });
      await closeApplication();
    } catch {
      console.error('Product server could not shut down cleanly.');
      process.exitCode = 1;
    } finally {
      clearTimeout(deadline);
      process.off('SIGTERM', shutdown);
      process.off('SIGINT', shutdown);
    }
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

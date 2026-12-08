import type { ConfigService } from '@nestjs/config';
import { GoogleAuth } from 'google-auth-library';
import type { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import type { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { workspaceCloudSqlTarget } from '../workspaces/workspace-sql-target';

type Dependency = 'cloudSql' | 'firestore' | 'cloudStorage';
type Probe = (signal: AbortSignal) => Promise<void>;

// Coalesce monitoring requests. Keep slow SDK calls single-flight even after
// returning 503, so an outage cannot fill the workspace pool with probes.
export function createReadinessCheck(
  probes: Record<Dependency, Probe>,
  report: (unavailable: Dependency[]) => void,
  { timeoutMs = 4_000, reuseMs = 5_000 } = {},
) {
  let response: Promise<boolean> | undefined;
  let probing = false;
  let reuseUntil = 0;
  let previous: string | undefined;

  return () => {
    if (response && (probing || performance.now() < reuseUntil)) return response;
    probing = true;
    const controller = new AbortController();
    const names = Object.keys(probes) as Dependency[];
    const ready = new Set<Dependency>();
    const checks = Promise.all(names.map(async name => {
      try {
        await probes[name](controller.signal);
        ready.add(name);
      } catch {
        // Only the fixed dependency name leaves the probe.
      }
    })).then(() => { probing = false; });

    let timer: ReturnType<typeof setTimeout>;
    const deadline = new Promise<void>(resolve => {
      timer = setTimeout(() => {
        controller.abort();
        resolve();
      }, timeoutMs);
    });
    response = Promise.race([checks, deadline]).then(() => {
      clearTimeout(timer);
      reuseUntil = performance.now() + reuseMs;
      const unavailable = names.filter(name => !ready.has(name));
      const state = unavailable.join(',');
      if (state !== previous) {
        previous = state;
        try { report(unavailable); } catch { /* Logging cannot change readiness. */ }
      }
      return unavailable.length === 0;
    });
    return response;
  };
}

export async function checkCloudStorage(
  bucket: string,
  accessToken: () => Promise<string | null>,
  signal: AbortSignal,
  request: typeof fetch = fetch,
) {
  // This reserved key is outside the upload key format but inside the
  // runtime's existing object-read prefix. The probe never creates an object.
  const object = 'file-01/readiness';
  const url = new URL('https://storage.googleapis.com/storage/v1/b/' + bucket + '/o/' + encodeURIComponent(object));
  url.searchParams.set('fields', 'kind');
  const token = await accessToken();
  signal.throwIfAborted();
  if (!token) throw Error('Cloud Storage identity is unavailable.');
  const result = await request(url, {
    headers: { Authorization: 'Bearer ' + token },
    cache: 'no-store',
    redirect: 'error',
    signal,
  });
  if (result.ok || result.status === 404) {
    const body = await result.json();
    if (result.ok ? body.kind === 'storage#object' : (
      body.error?.code === 404 &&
      body.error?.message === `No such object: ${bucket}/${object}`
    )) return;
  } else {
    await result.body?.cancel();
  }
  throw Error('Cloud Storage is unavailable.');
}

export function productionReadiness(
  config: ConfigService,
  workspace: WorkspaceRuntimeConnection,
  accounts: FirebaseProductService,
) {
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/devstorage.read_only'] });
  return createReadinessCheck({
    async cloudSql() {
      const { client, identity } = workspace.connect();
      await client.$transaction(async tx => {
        await tx.$queryRaw`SELECT set_config('statement_timeout', '2500', true)`;
        await assertWorkspaceRuntimeIdentity(tx, identity);
      }, { maxWait: 1_500, timeout: 3_000 });
    },
    async firestore() {
      await accounts.getDatabase().doc('visionary_operational_checks/readiness').get();
    },
    async cloudStorage(signal) {
      const { project } = workspaceCloudSqlTarget(config);
      const bucket = config.get<string>('DATA_PROJECT_UPLOAD_BUCKET');
      if (bucket !== project + '-file-quarantine') throw Error('Cloud Storage binding is unavailable.');
      await checkCloudStorage(bucket, () => auth.getAccessToken(), signal);
    },
  }, unavailable => console.log(JSON.stringify({
    event: 'product.dependencies.readiness',
    status: unavailable.length ? 'unavailable' : 'ready',
    unavailable,
  })));
}

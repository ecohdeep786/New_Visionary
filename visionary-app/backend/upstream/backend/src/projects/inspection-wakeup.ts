import { GoogleAuth } from 'google-auth-library';
import type { CloudSqlTarget } from '../data/migration-identities';

/** Wake the queue without transmitting an upload ID, learner identity, bytes or execution overrides. */
export function inspectionWakeup(target: CloudSqlTarget, job: string | undefined) {
  const expected =
    target.environment === 'staging' ? 'visionary-dev-upload-worker' : 'visionary-upload-worker';
  if (job !== expected) throw Error('Invalid upload worker binding.');
  const url =
    'https://run.googleapis.com/v2/projects/' +
    target.project +
    '/locations/' +
    target.region +
    '/jobs/' +
    job +
    ':run';
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
  return async () => {
    const signal = AbortSignal.timeout(5000);
    let rejectTimeout: (() => void) | undefined;
    const timeout = new Promise<never>((_, reject) => {
      rejectTimeout = () => reject(Error('Upload worker invocation timed out.'));
      signal.addEventListener('abort', rejectTimeout, { once: true });
    });
    try {
      const token = await Promise.race([auth.getAccessToken(), timeout]);
      if (!token) throw Error('Upload worker identity unavailable.');
      const reply = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        signal,
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: '{}',
      });
      await reply.body?.cancel();
      if (!reply.ok) throw Error('Upload worker unavailable.');
    } finally {
      if (rejectTimeout) signal.removeEventListener('abort', rejectTimeout);
    }
  };
}

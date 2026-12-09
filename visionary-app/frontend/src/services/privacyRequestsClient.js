import { createAuthTransport } from '../api/firebase/authTransport.js';

const transport = createAuthTransport({ basePath: '/api' });
const idPattern = /^[a-f0-9]{64}$/;
const states = { export: ['queued', 'processing', 'ready', 'expired', 'failed'], deletion: ['awaiting_review'] };
const date = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const invalid = () => Object.assign(new Error('Your privacy request could not be confirmed.'), { status: 503 });
const path = '/account/privacy';
const verifyJob = (value, kind) => {
  if (value?.kind !== kind || !idPattern.test(value.id) || !states[kind].includes(value.state) ||
      !date(value.requestedAt) || !date(value.updatedAt) ||
      (value.state === 'ready' ? !date(value.downloadUntil) : value.downloadUntil !== null) ||
      (value.archiveVersion !== undefined && (kind !== 'export' || value.archiveVersion !== 2)) ||
      (value.failureReason !== undefined && (value.state !== 'failed' || value.failureReason !== 'size_limit'))) throw invalid();
  return { id: value.id, kind, state: value.state, requestedAt: value.requestedAt,
    updatedAt: value.updatedAt, downloadUntil: value.downloadUntil, archiveVersion: value.archiveVersion, failureReason: value.failureReason };
};

export const privacyRequestsKey = uid => ['account', uid, 'privacy-requests'];
export const privateExportFilename = 'visionary-saved-lessons.json';
export const privacyExportFilename = version => version === 2 ? 'visionary-saved-work.json' : privateExportFilename;

export function privacyRequestsClient(uid, currentAccount, request = transport) {
  const guard = () => {
    if (!uid || currentAccount() !== uid) throw Object.assign(new Error('The signed-in account changed.'), { status: 409 });
  };

  async function send(endpoint, options) {
    guard();
    const result = await request(path + endpoint, { accountId: uid, beforeSend: guard, ...options });
    guard();
    return result;
  }

  function verifyAccount(value) {
    if (value?.version !== 1 || value.uid !== uid) throw invalid();
    return value;
  }

  return {
    async status(signal) {
      const value = verifyAccount(await send('/requests?version=2', { signal }));
      return { exportJob: value.exportJob === null ? null : verifyJob(value.exportJob, 'export'),
        deletionJob: value.deletionJob === null ? null : verifyJob(value.deletionJob, 'deletion') };
    },
    async start(kind, commandId, signal) {
      const endpoint = kind === 'export' ? '/exports' : '/deletions';
      const value = verifyAccount(await send(endpoint, { method: 'POST', signal,
        body: { version: kind === 'export' ? 2 : 1, commandId, ...(kind === 'deletion' && { confirmation: 'DELETE' }) } }));
      return verifyJob(value.job, kind);
    },
    download(id, signal, archiveVersion = 1) {
      if (!idPattern.test(id)) throw invalid();
      return send('/exports/' + id + '/download', {
        signal,
        async readResponse(response) {
          const length = Number(response.headers.get('Content-Length'));
          if (response.headers.get('Content-Type')?.split(';')[0] !== 'application/json' ||
              response.headers.get('Content-Disposition') !== 'attachment; filename="' + privacyExportFilename(archiveVersion) + '"' ||
              !Number.isSafeInteger(length) || length < 1 || length > 8 * 1024 * 1024) throw invalid();
          const blob = await response.blob();
          if (blob.size !== length) throw invalid();
          return blob;
        },
      });
    },
  };
}

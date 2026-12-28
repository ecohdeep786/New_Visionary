import { createAuthTransport } from '../api/firebase/authTransport.js';

const transport = createAuthTransport({ basePath: '/api' });
const id = /^[0-9a-f]{64}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const scope = /^[A-Za-z0-9_-]{1,128}$/;
const states = ['queued','processing','ready','expired','failed'];
const date = value => typeof value === 'string' && value.length === 24 && Number.isFinite(Date.parse(value));
const failure = () => Object.assign(new Error('The report export could not be confirmed.'), { status: 503 });
export const organizationReportFilename = 'visionary-organization-report.json';
export const organizationExportKey = (uid, workspace, snapshotId, sourceRevision) =>
  ['account', uid, 'organization', workspace, 'report-export', snapshotId, sourceRevision];

export function organizationExportClient(uid, workspaceId, snapshotId, sourceRevision, currentAccount, request = transport) {
  const path = '/workspaces/' + encodeURIComponent(workspaceId) + '/organization/analytics/exports';
  const guard = () => {
    if (!scope.test(uid ?? '') || !scope.test(workspaceId ?? '') || currentAccount() !== uid) {
      throw Object.assign(new Error('The signed-in account changed.'), { status: 409 });
    }
    if (!uuid.test(snapshotId ?? '') || !id.test(sourceRevision ?? '')) throw failure();
  };
  async function send(suffix, options) {
    guard();
    const value = await request(path + suffix, { accountId: uid, beforeSend: guard, ...options });
    options?.signal?.throwIfAborted();
    guard();
    return value;
  }
  function account(reply) {
    if (reply?.version !== 1 || reply.uid !== uid || reply.workspaceId !== workspaceId) throw failure();
  }
  function job(value) {
    if (!id.test(value?.id ?? '') || value.snapshotId !== snapshotId || value.sourceRevision !== sourceRevision ||
        !states.includes(value.state) || !date(value.requestedAt) || !date(value.updatedAt) ||
        (value.state === 'ready' ? !date(value.downloadUntil) : value.downloadUntil !== null)) throw failure();
    return value;
  }
  return {
    async status(signal) {
      const reply = await send('?snapshotId=' + encodeURIComponent(snapshotId), { signal });
      account(reply);
      if (reply.snapshotId !== snapshotId || reply.sourceRevision !== sourceRevision) throw failure();
      return reply.job === null ? null : job(reply.job);
    },
    async start(commandId, signal) {
      const reply = await send('', { signal, method: 'POST', body: { version: 1, commandId, snapshotId } });
      account(reply);
      if (reply.commandId !== commandId || typeof reply.created !== 'boolean') throw failure();
      return job(reply.job);
    },
    download(jobId, signal) {
      if (!id.test(jobId ?? '')) throw failure();
      return send('/' + jobId + '/download', { signal, async readResponse(response) {
        const length = Number(response.headers.get('Content-Length'));
        if (response.headers.get('Content-Type')?.split(';')[0] !== 'application/json' ||
            response.headers.get('Content-Disposition') !== 'attachment; filename="' + organizationReportFilename + '"' ||
            !Number.isSafeInteger(length) || length < 1 || length > 65536) throw failure();
        const blob = await response.blob();
        if (blob.size !== length) throw failure();
        return blob;
      } });
    },
  };
}

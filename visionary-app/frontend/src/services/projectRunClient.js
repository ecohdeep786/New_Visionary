import { digest, range, time, uuid } from './projectChecks.js';

const states = ['queued', 'running', 'succeeded', 'failed', 'cancelled'];
const resultCodes = ['ok', 'cancelled', 'time_limit', 'program_error', 'preview_limit',
  'worker_error', 'source_unavailable', 'access_revoked', 'queue_expired'];
const encoder = new TextEncoder();
const unconfirmed = () => Object.assign(new Error('The Build run could not be confirmed.'), { status: 503 });
export const validRunId = uuid;
export const activeBuildRun = status => status === 'queued' || status === 'running';

function validRun(run, runId = run?.runId) {
  return validRunId(runId) && run?.runId === runId && range(run.projectRevision, 1, 2147483647) &&
    digest(run.sourceDigest) && digest(run.contentDigest) && states.includes(run.status) &&
    time(run.createdAt) && (run.startedAt === null || time(run.startedAt)) &&
    (activeBuildRun(run.status) ? run.finishedAt === null && run.resultCode === null
      : time(run.finishedAt) && resultCodes.includes(run.resultCode)) &&
    (run.status === 'succeeded' ? run.resultCode === 'ok' : run.resultCode !== 'ok') &&
    (run.status === 'cancelled') === (run.resultCode === 'cancelled') &&
    range(run.eventCursor, 1, 64) && typeof run.hasPreview === 'boolean' && (!run.hasPreview || run.status === 'succeeded');
}

export function projectRunClient(uid, workspaceId, projectPath, send) {
  const base = id => projectPath(id) + '/runs';
  const owned = (value, id) => value?.version === 1 && value.uid === uid && value.workspaceId === workspaceId && value.projectId === id;
  const scopedRun = (reply, id, runId) => owned(reply, id) && validRun(reply.run, runId);
  function checkId(runId) {
    if (!validRunId(runId)) throw Object.assign(new Error('Invalid Build run.'), { status: 404 });
  }
  return {
    async list(id, signal) {
      const reply = await send(base(id), { signal });
      if (!owned(reply, id) || typeof reply.ready !== 'boolean' || !Array.isArray(reply.items) || reply.items.length > 10 ||
          !reply.items.every(run => validRun(run)) || new Set(reply.items.map(run => run.runId)).size !== reply.items.length) throw unconfirmed();
      return { ready: reply.ready, items: reply.items };
    },
    async start(id, input) {
      const reply = await send(base(id), { method: 'POST', body: { version: 1, ...input } });
      if (!scopedRun(reply, id, input.runId) || reply.run.projectRevision !== input.projectRevision ||
          reply.run.sourceDigest !== input.sourceDigest) throw unconfirmed();
      return reply.run;
    },
    async events(id, runId, after = 0, signal) {
      checkId(runId);
      const reply = await send(base(id) + '/' + runId + '/events?after=' + String(after), { signal });
      if (!scopedRun(reply, id, runId) || !Array.isArray(reply.events) ||
          reply.events.length !== Math.min(16, reply.run.eventCursor - after) ||
          !reply.events.every((event, index) => event?.seq === after + index + 1 && time(event.createdAt) &&
            ['status', 'stdout', 'stderr'].includes(event.kind) && typeof event.message === 'string' &&
            encoder.encode(event.message).length <= 2048) ||
          reply.nextAfter !== after + reply.events.length || reply.nextAfter > reply.run.eventCursor ||
          reply.hasMore !== (reply.nextAfter < reply.run.eventCursor) || (reply.hasMore && !reply.events.length) ||
          (reply.run.hasPreview ? typeof reply.previewHtml !== 'string' || encoder.encode(reply.previewHtml).length > 32768
            : reply.previewHtml !== null)) throw unconfirmed();
      return { run: reply.run, previewHtml: reply.previewHtml, events: reply.events, nextAfter: reply.nextAfter, hasMore: reply.hasMore };
    },
    async cancel(id, runId) {
      checkId(runId);
      const reply = await send(base(id) + '/' + runId + '/cancel', { method: 'POST' });
      if (!scopedRun(reply, id, runId) || activeBuildRun(reply.run.status)) throw unconfirmed();
      return reply.run;
    },
  };
}

export async function preloadProjectRuns(client, id, runId, sequence = 1) {
  const list = await client.list(id);
  const selected = runId ?? list.items[0]?.runId;
  if (!selected) return { list, page: null };
  try {
    let page = await client.events(id, selected);
    const events = [...page.events];
    while (page.hasMore && page.nextAfter < sequence) {
      page = await client.events(id, selected, page.nextAfter);
      events.push(...page.events);
    }
    return { list, page: { ...page, events } };
  } catch (error) {
    return { list, page: null, error: [401, 403, 404].includes(error?.status) ? 'unavailable' : 'retry' };
  }
}

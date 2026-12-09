import { validRunId } from './projectRunClient.js';

export const projectActivityId = /^c[a-z0-9]{24}$/;
export const projectPositionSteps = ['editor', 'history', 'run'];
const unavailable = () => Object.assign(new Error('Your project position could not be confirmed.'), { status: 503 });
const projectFileId = /^file_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const bounded = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

function readTextSelection(value) {
  if (value === undefined) return undefined;
  const { field, start, end, direction, scrollTop } = value ?? {};
  if (!['title', 'body'].includes(field) || !['forward', 'backward', 'none'].includes(direction) ||
      !bounded(start, 0, end) || !bounded(end, start, field === 'title' ? 180 : 16384) || !bounded(scrollTop, 0, 10_000_000)) throw unavailable();
  return { field, start, end, direction, scrollTop };
}

export function sameProjectView(left, right) {
  if (!left || !right || left.step !== right.step || left.offset !== right.offset) return false;
  const run = left.run, otherRun = right.run;
  if (run !== otherRun && (!run || !otherRun || run.runId !== otherRun.runId ||
      run.revision !== otherRun.revision || run.sequence !== otherRun.sequence || run.offset !== otherRun.offset)) return false;
  const a = left.textSelection, b = right.textSelection;
  return a === b || Boolean(a && b && a.field === b.field && a.start === b.start && a.end === b.end &&
    a.direction === b.direction && a.scrollTop === b.scrollTop);
}

function draftContent(content) {
  if (!content || typeof content.title !== 'string' || content.title.length > 180 || typeof content.body !== 'string' ||
      new TextEncoder().encode(content.body).length > 16384 || !bounded(content.sourceRevision, 0, 2147483646)) throw unavailable();
  const { milestones, status, fileIds } = content;
  if (milestones !== undefined && (!Array.isArray(milestones) || milestones.length !== 3 || milestones.some(x => typeof x !== 'boolean'))) throw unavailable();
  if (status !== undefined && !['draft', 'in-progress', 'completed'].includes(status)) throw unavailable();
  if (fileIds !== undefined && (!Array.isArray(fileIds) || fileIds.length > 100 || new Set(fileIds).size !== fileIds.length ||
      fileIds.some(id => typeof id !== 'string' || !projectFileId.test(id)))) throw unavailable();
  return content;
}

export function projectPositionClient(workspaceId, accountId, send) {
  const root = '/workspaces/' + encodeURIComponent(workspaceId) + '/activities';
  function confirmed(reply, projectId, activityId) {
    const { activity, checkpoint, object, revision } = reply ?? {};
    if (reply?.version !== 1 || !projectActivityId.test(activity?.id ?? '') ||
        activityId && activity.id !== activityId ||
        activity.uid !== accountId || activity.workspaceId !== workspaceId || activity.objectId !== projectId ||
        activity.kind !== 'BUILD' || activity.objectType !== 'project' || object?.id !== projectId ||
        !['IN_PROGRESS', 'WAITING', 'COMPLETED', 'CANCELLED'].includes(activity.status) ||
        !Number.isSafeInteger(revision) || revision < 1 || activity.revision !== revision ||
        checkpoint?.activityId !== activity.id || checkpoint.id !== activity.lastCheckpointId ||
        checkpoint.revision !== revision || checkpoint.stepKey !== activity.currentStep ||
        !projectPositionSteps.includes(checkpoint.stepKey)) throw unavailable();
    const { anchor, scrollY } = checkpoint.position ?? {};
    const knownAnchor = checkpoint.stepKey === 'history' ? 'version-history' : checkpoint.stepKey === 'run' ? 'project-run' : 'project-editor';
    const offset = anchor === knownAnchor && Number.isFinite(scrollY) && scrollY >= 0 && scrollY <= 10_000_000 ? scrollY : 0;
    const draftRef = checkpoint.draftRef;
    if (draftRef != null && !projectActivityId.test(draftRef)) throw unavailable();
    const textSelection = readTextSelection(checkpoint.position?.textSelection);
    const run = checkpoint.position?.run;
    if (checkpoint.stepKey === 'run') {
      if (anchor !== knownAnchor || !validRunId(run?.runId) || !bounded(run.revision, 1, 2147483646) ||
          !bounded(run.sequence, 1, 64) || !bounded(run.offset, 0, 10_000)) throw unavailable();
    } else if (run !== undefined) throw unavailable();
    return { id: activity.id, revision, step: checkpoint.stepKey, offset, open: ['IN_PROGRESS', 'WAITING'].includes(activity.status),
      ...(textSelection && { textSelection }), ...(draftRef && { draftRef }),
      ...(run && { run: { runId: run.runId, revision: run.revision, sequence: run.sequence, offset: run.offset } }) };
  }

  const route = id => {
    if (!projectActivityId.test(id)) throw unavailable();
    return root + '/' + id;
  };

  async function read(projectId, activityId, signal) {
    if (!activityId) {
      const query = new URLSearchParams({ objectId: projectId, kind: 'BUILD', limit: '1' });
      const list = await send(root + '?' + query, { signal });
      if (list?.version !== 1 || !Array.isArray(list.items) || list.items.length > 1 || list.nextCursor !== null ||
          list.items.some(item => item.objectId !== projectId || !projectActivityId.test(item.id))) throw unavailable();
      if (!list.items.length) return null;
      activityId = list.items[0].id;
    }
    const position = confirmed(await send(route(activityId), { signal }), projectId, activityId);
    if (!position.draftRef) return position;
    const reply = await send(route(activityId) + '/drafts/' + position.draftRef, { signal });
    const draft = reply?.draft;
    if (reply?.version !== 1 || draft?.id !== position.draftRef || draft.activityId !== activityId ||
        draft.uid !== accountId || draft.workspaceId !== workspaceId || draft.kind !== 'BUILD' ||
        !bounded(draft.revision, 1, position.revision) || !/^[a-f0-9]{64}$/.test(draft.contentDigest ?? '')) throw unavailable();
    return { ...position, draft: draftContent(draft.content) };
  }

  const command = (objectId, commandId, expectedRevision, payload) => ({
    version: 1, commandId, expectedRevision, workspaceId, objectId, payload,
  });
  return {
    read,
    async ensure(projectId, commandId) {
      const reply = await send(root, { method: 'POST', body: command(projectId, commandId, 0, { kind: 'BUILD', objectType: 'project' }) });
      return confirmed(reply, projectId);
    },
    async save(projectId, current, change) {
      const { step, offset, textSelection, commandId, content, run } = change;
      const anchor = step === 'history' ? 'version-history' : step === 'run' ? 'project-run' : 'project-editor';
      const body = command(projectId, commandId, current.revision, {
        stepKey: step, position: { anchor, scrollY: offset, ...(textSelection && { textSelection }), ...(run && { run }) },
        ...(content && { content }),
      });
      const reply = await send(route(current.id) + (content ? '/drafts' : '/checkpoints'), { method: 'POST', body });
      const position = confirmed(reply, projectId, current.id);
      if (position.revision !== current.revision + 1 || !sameProjectView(position, change)) throw unavailable();
      const latest = await read(projectId, current.id);
      if (latest.revision !== position.revision) {
        throw Object.assign(new Error('This project position changed on another device.'), { status: 409 });
      }
      if (content && (!latest.draft || Object.keys(content).some(key => JSON.stringify(latest.draft[key]) !== JSON.stringify(content[key])))) throw unavailable();
      return latest;
    },
  };
}

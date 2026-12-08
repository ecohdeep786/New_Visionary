export const projectActivityId = /^c[a-z0-9]{24}$/;
export const projectPositionSteps = ['editor', 'history'];
const unavailable = () => Object.assign(new Error('Your project position could not be confirmed.'), { status: 503 });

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
    const knownAnchor = checkpoint.stepKey === 'history' ? 'version-history' : 'project-editor';
    const offset = anchor === knownAnchor && Number.isFinite(scrollY) && scrollY >= 0 && scrollY <= 10_000_000 ? scrollY : 0;
    return { id: activity.id, revision, step: checkpoint.stepKey, offset, open: ['IN_PROGRESS', 'WAITING'].includes(activity.status) };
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
    return confirmed(await send(route(activityId), { signal }), projectId, activityId);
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
      const { step, offset, commandId } = change;
      const body = command(projectId, commandId, current.revision, {
        stepKey: step, position: { anchor: step === 'history' ? 'version-history' : 'project-editor', scrollY: offset },
      });
      const reply = await send(route(current.id) + '/checkpoints', { method: 'POST', body });
      const position = confirmed(reply, projectId, current.id);
      if (position.revision !== current.revision + 1 || position.step !== step || position.offset !== offset) throw unavailable();
      const latest = await read(projectId, current.id);
      if (latest.revision !== position.revision) {
        throw Object.assign(new Error('This project position changed on another device.'), { status: 409 });
      }
      return latest;
    },
  };
}

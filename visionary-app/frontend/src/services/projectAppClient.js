import { validRunId } from './projectRunClient.js';

const marker = /^<!doctype html><!--visionary-build-app-v1:[a-zA-Z0-9_-]+-->/;
export const isInteractiveBuild = html => typeof html === 'string' && marker.test(html);

export function projectAppClient(uid, workspaceId, path, send) {
  function target(projectId, kind, id) {
    if (!validRunId(id) || !['runs', 'deployments'].includes(kind)) throw new Error('Invalid Build preview.');
    return path(projectId) + '/interactive/' + kind + '/' + id;
  }
  return {
    frame(projectId, kind, id, view) {
      return '/api' + target(projectId, kind, id) + '/frame?view=' + view;
    },
    async action(projectId, kind, id, command, signal) {
      const reply = await send(target(projectId, kind, id) + '/actions', { method: 'POST', body: { version: 1, ...command }, signal });
      if (reply?.version !== 1 || reply.uid !== uid || reply.workspaceId !== workspaceId || reply.projectId !== projectId ||
          reply.kind !== kind || reply.targetId !== id || reply.commandId !== command.commandId ||
          reply.revision !== command.expectedRevision + 1 || typeof reply.replayed !== 'boolean') {
        throw new Error('The Build action could not be confirmed.');
      }
      return reply;
    },
  };
}

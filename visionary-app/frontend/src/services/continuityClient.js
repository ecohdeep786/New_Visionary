import { createAuthTransport } from '../api/firebase/authTransport.js';
import { learningViews } from './learningResumeClient.js';
import { projectActivityId, projectPositionSteps } from './projectPositionClient.js';

const request = createAuthTransport({ basePath: '/api/workspaces' });
const workspaceReference = /^[A-Za-z0-9:._-]{1,128}$/;
const sessionReference = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const nodeReference = /^[A-Za-z0-9_:.~-]{1,600}$/;
const projectId = /^prj_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const validText = (value, maximum) => typeof value === 'string' && value.length <= maximum && value.trim().length > 0;
const unconfirmed = () => Object.assign(new Error('Your next activity could not be confirmed.'), { status: 503 });

function confirmedAction(reply, { accountId, workspaceId }) {
  const action = reply?.next;
  if (reply?.version !== 1 || reply.uid !== accountId || reply.workspaceId !== workspaceId ||
      reply.stale !== false || !Array.isArray(reply.secondary) || !action) throw unconfirmed();
  if (action.kind === 'FIRST_STEP') {
    if (action.activityId !== null || action.updatedAt !== null || action.route !== '/dashboard/learn') throw unconfirmed();
    return { kind: action.kind, route: action.route };
  }

  const { kind, activityId, title, subtitle, route, step, updatedAt } = action;
  if (!validText(title, 300) || typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt)) ||
      (typeof activityId !== 'string' && !(kind === 'BUILD' && activityId === null))) throw unconfirmed();
  if ((kind === 'LEARN' || kind === 'PRACTICE') && sessionReference.test(activityId) && learningViews.includes(step) &&
      route === '/dashboard/learn?' + new URLSearchParams({ session: activityId, step })) {
    return { kind, activityId, title, route, step };
  }
  const objectId = action.objectId;
  const projectRoute = activityId === null && step === 'editor' ? { artifact: objectId }
    : projectActivityId.test(activityId) && projectPositionSteps.includes(step) ? { artifact: objectId, activity: activityId, step } : null;
  if (kind === 'BUILD' && typeof objectId === 'string' && projectId.test(objectId) && projectRoute &&
      route === '/dashboard/build?' + new URLSearchParams(projectRoute)) {
    const target = action.targetWorkspaceId;
    if (target !== undefined && (typeof target !== 'string' || !workspaceReference.test(target) || target === workspaceId)) throw unconfirmed();
    return { kind, title, route, step, ...(target ? { targetWorkspaceId: target } : {}) };
  }
  if (kind === 'CURRICULUM' && nodeReference.test(activityId) && validText(subtitle, 3000) &&
      route === '/dashboard/learn?' + new URLSearchParams({ node: activityId })) {
    return { kind, title, subtitle, route, updatedAt };
  }
  if (kind === 'ASK' && sessionReference.test(activityId) && step === 'composer' &&
      route === '/dashboard/ask?' + new URLSearchParams({ conversation: activityId })) {
    return { kind, activityId, title, route, step };
  }
  throw unconfirmed();
}

export function continuityClient(scope, currentAccount, transport = request) {
  const { accountId, workspaceId } = scope;
  function verifyAccount() {
    if (!accountId || currentAccount() !== accountId) {
      throw Object.assign(new Error('The signed-in account changed.'), { status: 401 });
    }
  }
  return {
    async next(signal) {
      verifyAccount();
      if (typeof workspaceId !== 'string' || !workspaceReference.test(workspaceId)) throw unconfirmed();
      const reply = await transport('/' + encodeURIComponent(workspaceId) + '/continuity/next',
        { signal, accountId, beforeSend: verifyAccount });
      verifyAccount();
      return confirmedAction(reply, scope);
    },
  };
}

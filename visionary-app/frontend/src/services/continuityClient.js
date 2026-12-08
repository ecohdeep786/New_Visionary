import { createAuthTransport } from '../api/firebase/authTransport.js';
import { learningViews } from './learningResumeClient.js';
import { projectActivityId, projectPositionSteps } from './projectPositionClient.js';
import { classroomId, classroomLink, classroomRole, classroomSteps } from './classroomClient.js';
import { calendarDueDate } from './classroomAssessment.js';
import { careerSteps, careerURL } from './careerClient.js';

const request = createAuthTransport({ basePath: '/api/workspaces' });
const workspaceReference = /^[A-Za-z0-9:._-]{1,128}$/;
const sessionReference = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const nodeReference = /^[A-Za-z0-9_:.~-]{1,600}$/;
const projectId = /^prj_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const validText = (value, maximum) => typeof value === 'string' && value.length <= maximum && value.trim().length > 0;
const unconfirmed = () => Object.assign(new Error('Your next activity could not be confirmed.'), { status: 503 });
export const classroomHomeKinds = Object.freeze(['CLASSWORK', 'CLASSROOM_PREPARATION', 'CLASSROOM_REVIEW', 'CLASSROOM_ASSIGNMENT']);
export const supportsContinuityHome = role => Boolean(classroomRole(role));
const startRoutes = { student: '/dashboard/learn', teacher: '/dashboard/prepare', professional: '/dashboard/career' };

function workspaceTarget(action, workspaceId) {
  const target = action.targetWorkspaceId;
  if (target === undefined) return {};
  if (typeof target !== 'string' || !workspaceReference.test(target) || target === workspaceId) throw unconfirmed();
  return { targetWorkspaceId: target };
}

function classroomAction(action, scope) {
  const { kind, activityId, title, subtitle, route, step, updatedAt, classId, assignmentId, submissionId, queued, dueDate, dueSoon } = action;
  if (!classroomId(classId) || !classroomId(assignmentId) || !validText(subtitle, 100) ||
      (submissionId !== null && !classroomId(submissionId)) || activityId !== (submissionId ?? assignmentId)) throw unconfirmed();
  const role = classroomRole(scope.identity);
  const learner = kind === 'CLASSWORK' || kind === 'CLASSROOM_ASSIGNMENT';
  const review = kind === 'CLASSROOM_REVIEW';
  const expectedStep = review ? 'review' : kind === 'CLASSROOM_PREPARATION' ? 'prepare' : 'understand';
  if (role !== (learner ? 'learner' : 'teacher') || Boolean(submissionId) !== (review || kind === 'CLASSWORK') ||
      (kind === 'CLASSWORK' ? step !== 'study' && !classroomSteps.includes(step) : step !== expectedStep) ||
      (kind === 'CLASSROOM_ASSIGNMENT' && queued !== true) ||
      (dueDate !== undefined && (!learner || typeof dueDate !== 'string' || !calendarDueDate(dueDate))) ||
      (dueSoon !== undefined && (dueSoon !== true || kind !== 'CLASSROOM_ASSIGNMENT' || !dueDate)) ||
      (queued !== undefined && (queued !== true || (!review && kind !== 'CLASSROOM_ASSIGNMENT') || action.targetWorkspaceId !== undefined))) throw unconfirmed();
  const params = { assignment: assignmentId, ...(submissionId && { submission: submissionId }), step };
  const expected = review
    ? [classroomLink(classId, { tab: 'review', ...params }), classroomLink(classId, { tab: 'gradebook', ...params })]
    : [classroomLink(classId, params)];
  if (!expected.includes(route)) throw unconfirmed();
  return { kind, activityId, title, subtitle, route, step, updatedAt, ...(queued && { queued: true }),
    ...(dueDate && { dueDate }), ...(dueSoon && { dueSoon: true }), ...workspaceTarget(action, scope.workspaceId) };
}

function confirmedAction(action, scope) {
  if (!action) throw unconfirmed();
  if (action.kind === 'FIRST_STEP') {
    if (action.activityId !== null || action.updatedAt !== null || action.route !== startRoutes[scope.identity]) throw unconfirmed();
    return { kind: action.kind, route: action.route };
  }

  const { kind, activityId, title, subtitle, route, step, updatedAt } = action;
  if (!validText(title, 300) || typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt)) ||
      (typeof activityId !== 'string' && !(kind === 'BUILD' && activityId === null))) throw unconfirmed();
  if (classroomHomeKinds.includes(kind)) return classroomAction(action, scope);
  if ((kind === 'LEARN' || kind === 'PRACTICE') && sessionReference.test(activityId) && learningViews.includes(step) &&
      route === '/dashboard/learn?' + new URLSearchParams({ session: activityId, step })) {
    return { kind, activityId, title, route, step, updatedAt };
  }
  const objectId = action.objectId;
  const projectRoute = activityId === null && step === 'editor' ? { artifact: objectId }
    : projectActivityId.test(activityId) && projectPositionSteps.includes(step) ? { artifact: objectId, activity: activityId, step } : null;
  if (kind === 'BUILD' && typeof objectId === 'string' && projectId.test(objectId) && projectRoute &&
      route === '/dashboard/build?' + new URLSearchParams(projectRoute)) {
    return { kind, title, route, step, updatedAt, ...workspaceTarget(action, scope.workspaceId) };
  }
  if (kind === 'CURRICULUM' && nodeReference.test(activityId) && validText(subtitle, 3000) &&
      route === '/dashboard/learn?' + new URLSearchParams({ node: activityId })) {
    return { kind, title, subtitle, route, updatedAt };
  }
  if (kind === 'ASK' && sessionReference.test(activityId) && step === 'composer' &&
      route === '/dashboard/ask?' + new URLSearchParams({ conversation: activityId })) {
    return { kind, activityId, title, route, step, updatedAt };
  }
  if (kind === 'CAREER' && scope.identity === 'professional' && sessionReference.test(activityId) &&
      careerSteps.includes(step) && route === careerURL(activityId, step)) return { kind, activityId, title, route, step, updatedAt };
  throw unconfirmed();
}

function confirmedHome(reply, scope) {
  if (reply?.version !== 1 || reply.uid !== scope.accountId || reply.workspaceId !== scope.workspaceId ||
      reply.stale !== false || !Array.isArray(reply.secondary) || reply.secondary.length > 4) throw unconfirmed();
  const next = confirmedAction(reply.next, scope);
  const secondary = reply.secondary.map(item => {
    const action = confirmedAction(item, scope);
    if (!action.queued || action.route === next.route) throw unconfirmed();
    return action;
  });
  if (new Set(secondary.map(item => item.route)).size !== secondary.length) throw unconfirmed();
  const teaching = reply.teaching ?? null;
  if (teaching && (scope.identity !== 'teacher' || ![teaching.activeClasses, teaching.pendingReviews]
    .every(count => Number.isSafeInteger(count) && count >= 0))) throw unconfirmed();
  const career = reply.career === undefined ? null : confirmedAction(reply.career, scope);
  if (career && career.kind !== 'CAREER') throw unconfirmed();
  return { ...next, secondary, ...(career && { career }), teaching: teaching && { activeClasses: teaching.activeClasses, pendingReviews: teaching.pendingReviews } };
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
      return confirmedHome(reply, scope);
    },
  };
}

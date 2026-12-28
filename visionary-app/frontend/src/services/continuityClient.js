import { createAuthTransport } from '../api/firebase/authTransport.js';
import { learningViews } from './learningResumeClient.js';
import { projectActivityId, projectPositionSteps } from './projectPositionClient.js';
import { validRunId } from './projectRunClient.js';
import { classroomId, classroomLink, classroomRole, classroomSteps, preparationLink } from './classroomClient.js';
import { calendarDueDate } from './classroomAssessment.js';
import { careerSteps, careerURL } from './careerClient.js';
import { guardianRoute, guardianSections } from './guardianClient.js';

const request = createAuthTransport({ basePath: '/api/workspaces' });
const workspaceReference = /^[A-Za-z0-9:._-]{1,128}$/;
const sessionReference = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const nodeReference = /^[A-Za-z0-9_:.~-]{1,600}$/;
const projectId = /^prj_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const validText = (value, maximum) => typeof value === 'string' && value.length <= maximum && value.trim().length > 0;
const planKey = /^(classwork|review):[A-Za-z0-9:._~-]{1,600}$/;
const unconfirmed = () => Object.assign(new Error('Your next activity could not be confirmed.'), { status: 503 });
export const classroomHomeKinds = Object.freeze(['CLASSWORK', 'CLASSROOM_PREPARATION', 'CLASSROOM_REVIEW', 'CLASSROOM_ASSIGNMENT', 'TEACHING_PREPARATION']);
const startRoutes = {
  student: ['/dashboard/learn'], teacher: ['/dashboard/prepare'], professional: ['/dashboard/career'],
  parent: ['/dashboard/child', '/dashboard/workspaces'], organization: ['/dashboard/people', '/dashboard/workspaces'],
};
export const supportsContinuityHome = role => Object.hasOwn(startRoutes, role);
const organizationEditors = {
  cohort: '/dashboard/cohorts#cohort-editor-title',
  curriculum: '/dashboard/curriculum#assign-curriculum-title',
  seats: '/dashboard/subscription?section=seats#plan-seats',
};
const confirmedDate = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const guardianReference = value => typeof value === 'string' && sessionReference.test(value);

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
    ...(review && queued && { classId, assignmentId }),
    ...(dueDate && { dueDate }), ...(dueSoon && { dueSoon: true }), ...workspaceTarget(action, scope.workspaceId) };
}

// Home has a short sample of pending work. When several submissions
// share the same assignment, open its full queue without inferring a total.
export function homeReviewLinks(secondary = []) {
  const byAssignment = new Map();
  for (const item of secondary) {
    if (item.kind !== 'CLASSROOM_REVIEW') continue;
    if (!classroomId(item.classId) || !classroomId(item.assignmentId)) {
      byAssignment.set(item.route, item);
      continue;
    }
    const queue = classroomLink(item.classId, { tab: 'review', filterAssignment: item.assignmentId });
    const first = byAssignment.get(queue);
    byAssignment.set(queue, first ? { ...first, route: queue, grouped: true } : item);
  }
  return [...byAssignment.values()];
}

function confirmedAction(action, scope) {
  if (!action) throw unconfirmed();
  if (action.kind === 'FIRST_STEP') {
    if (action.activityId !== null || action.updatedAt !== null || action.targetWorkspaceId !== undefined ||
        !supportsContinuityHome(scope.identity) || !startRoutes[scope.identity].includes(action.route)) throw unconfirmed();
    return { kind: action.kind, route: action.route };
  }

  const { kind, activityId, title, subtitle, route, step, updatedAt } = action;
  if (scope.identity === 'parent') {
    const { linkId, questionId, period, saved } = action;
    if (kind !== 'FAMILY_REPORT' || !guardianReference(activityId) || !guardianReference(linkId) ||
        !validText(title, 240) || !guardianSections.includes(step) || typeof saved !== 'boolean' ||
        (questionId !== null && !guardianReference(questionId)) ||
        (!saved && (questionId !== null || step !== 'learning')) || !(saved && updatedAt === null || confirmedDate(updatedAt)) ||
        !period || !calendarDueDate(period.from) || !calendarDueDate(period.to) || period.from > period.to ||
        action.targetWorkspaceId !== undefined || route !== guardianRoute('reports', { child: linkId, period: activityId, section: step, question: questionId })) throw unconfirmed();
    return { kind, title, route, step, saved, period: { from: period.from, to: period.to }, updatedAt };
  }
  if (scope.identity === 'organization') {
    if (kind !== 'ORGANIZATION_DRAFT' || activityId !== null || !Object.hasOwn(organizationEditors, step) ||
        route !== organizationEditors[step] || !validText(title, 100) || (updatedAt !== null && !confirmedDate(updatedAt))) throw unconfirmed();
    return { kind, title, route, step, updatedAt, ...workspaceTarget(action, scope.workspaceId) };
  }
  if (!validText(title, 300) || !confirmedDate(updatedAt) ||
      (typeof activityId !== 'string' && !(kind === 'BUILD' && activityId === null))) throw unconfirmed();
  if (kind === 'TEACHING_PREPARATION') {
    if (scope.identity !== 'teacher' || !classroomId(activityId) || step !== 'prepare' ||
        action.targetWorkspaceId !== undefined || action.queued !== undefined || route !== preparationLink(activityId)) throw unconfirmed();
    return { kind, activityId, title, route, step, updatedAt };
  }
  if (classroomHomeKinds.includes(kind)) return classroomAction(action, scope);
  if ((kind === 'LEARN' || kind === 'PRACTICE') && sessionReference.test(activityId) && learningViews.includes(step) &&
      route === '/dashboard/learn?' + new URLSearchParams({ session: activityId, step })) {
    return { kind, activityId, title, route, step, updatedAt, ...workspaceTarget(action, scope.workspaceId) };
  }
  const objectId = action.objectId;
  const { runId, projectRevision } = action;
  if (kind === 'BUILD' && step === 'run' && (!validRunId(runId) || !Number.isSafeInteger(projectRevision) ||
      projectRevision < 1 || projectRevision >= 2147483647)) throw unconfirmed();
  const projectRoute = activityId === null && step === 'editor' ? { artifact: objectId }
    : projectActivityId.test(activityId) && projectPositionSteps.includes(step) ? { artifact: objectId, activity: activityId, step,
      ...(step === 'run' && { run: runId, revision: String(projectRevision) }) } : null;
  if (kind === 'BUILD' && typeof objectId === 'string' && projectId.test(objectId) && projectRoute &&
      route === '/dashboard/build?' + new URLSearchParams(projectRoute)) {
    return { kind, title, route, step, updatedAt, ...workspaceTarget(action, scope.workspaceId) };
  }
  if (kind === 'CURRICULUM' && nodeReference.test(activityId) && validText(subtitle, 3000) &&
      route === '/dashboard/learn?' + new URLSearchParams({ node: activityId })) {
    return { kind, activityId, title, subtitle, route, updatedAt, ...workspaceTarget(action, scope.workspaceId) };
  }
  if (kind === 'ASK' && sessionReference.test(activityId) && step === 'composer' &&
      route === '/dashboard/ask?' + new URLSearchParams({ conversation: activityId })) {
    return { kind, activityId, title, route, step, updatedAt, ...workspaceTarget(action, scope.workspaceId) };
  }
  const teachingGrowth = scope.identity === 'teacher';
  if (kind === 'CAREER' && (teachingGrowth || scope.identity === 'professional') && sessionReference.test(activityId) &&
      careerSteps.includes(step) && route === careerURL(activityId, step, teachingGrowth ? '/dashboard/growth' : '/dashboard/career')) {
    return { kind, activityId, title, route, step, updatedAt, ...workspaceTarget(action, scope.workspaceId) };
  }
  throw unconfirmed();
}

function withReminder(original, action, scope) {
  const reminder = original.reminder;
  if (reminder === undefined) return action;
  const { kind, activityId, targetWorkspaceId } = original;
  if (!['student', 'professional'].includes(scope.identity) || targetWorkspaceId || !reminder ||
      !calendarDueDate(reminder.day) || typeof reminder.stepKey !== 'string' || !planKey.test(reminder.stepKey) ||
      (kind === 'CLASSROOM_ASSIGNMENT' ? reminder.stepKey !== 'classwork:' + activityId
        : kind !== 'PRACTICE' || !reminder.stepKey.startsWith('review:'))) throw unconfirmed();
  return { ...action, reminder: { day: reminder.day, stepKey: reminder.stepKey } };
}

function confirmedHome(reply, scope) {
  if (reply?.version !== 1 || reply.uid !== scope.accountId || reply.workspaceId !== scope.workspaceId ||
      reply.stale !== false || !Array.isArray(reply.secondary) || reply.secondary.length > 4) throw unconfirmed();
  const next = withReminder(reply.next, confirmedAction(reply.next, scope), scope);
  const secondary = reply.secondary.map(item => {
    const action = withReminder(item, confirmedAction(item, scope), scope);
    if (!action.queued || action.route === next.route) throw unconfirmed();
    return action;
  });
  if (new Set(secondary.map(item => item.route)).size !== secondary.length) throw unconfirmed();
  const teaching = reply.teaching ?? null;
  if (teaching && (scope.identity !== 'teacher' || ![teaching.activeClasses, teaching.pendingReviews]
    .every(count => Number.isSafeInteger(count) && count >= 0))) throw unconfirmed();
  const career = reply.career === undefined ? null : confirmedAction(reply.career, scope);
  if (career && (career.kind !== 'CAREER' || career.targetWorkspaceId)) throw unconfirmed();
  const organization = reply.organization ?? null;
  if (organization !== null && (typeof organization !== 'object' || scope.identity !== 'organization' ||
      (organization.unread !== null && !(Number.isSafeInteger(organization.unread) && organization.unread >= 0)) ||
      (organization.seatPending !== null && typeof organization.seatPending !== 'boolean') ||
      (organization.unread === null && organization.seatPending === null))) throw unconfirmed();
  return { ...next, secondary, ...(career && { career }),
    teaching: teaching && { activeClasses: teaching.activeClasses, pendingReviews: teaching.pendingReviews },
    ...(organization && { organization: { unread: organization.unread, seatPending: organization.seatPending } }) };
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
    async defer(reminder, commandId) {
      verifyAccount();
      if (!['student', 'professional'].includes(scope.identity) || !workspaceReference.test(workspaceId) || !sessionReference.test(commandId) ||
          !calendarDueDate(reminder?.day) || typeof reminder?.stepKey !== 'string' || !planKey.test(reminder.stepKey)) throw unconfirmed();
      const { day, stepKey } = reminder;
      const receipt = await transport('/' + encodeURIComponent(workspaceId) + '/continuity/deferrals',
        { method: 'POST', body: { version: 1, commandId, day, stepKey }, accountId, beforeSend: verifyAccount });
      verifyAccount();
      if (receipt?.version !== 1 || receipt.uid !== accountId || receipt.workspaceId !== workspaceId ||
          receipt.commandId !== commandId || receipt.day !== day || receipt.stepKey !== stepKey || typeof receipt.replayed !== 'boolean') {
        throw unconfirmed();
      }
      return receipt;
    },
  };
}

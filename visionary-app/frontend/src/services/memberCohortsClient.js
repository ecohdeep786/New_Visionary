import { createAuthTransport } from '../api/firebase/authTransport.js';
import { classroomId, classroomRole } from './classroomClient.js';
import { confirmedAssignedCurriculum } from './classroomCurriculum.js';

const transport = createAuthTransport({ basePath: '/api' });
const id = value => classroomId(value) ? value : null;
const text = (value, limit) => typeof value === 'string' && value.trim() && Array.from(value).length <= limit;
const cohort = value => classroomId(value?.id) && text(value.name, 120);
const item = value => classroomId(value?.id) && text(value.title, 2000);
const validPage = (value, expected) => Array.isArray(value) && value.length <= 15 && value.every(expected);
const workspace = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const unavailable = () => Object.assign(new Error('This cohort is unavailable.'), { status: 404 });
const unconfirmed = () => Object.assign(new Error('Cohort records could not be confirmed.'), { status: 503 });
const paramsFor = selection => new URLSearchParams(Object.entries(selection).filter(([, value]) => value));

export function memberCohortsEnabled(account, workspace) {
  return Boolean(account?.account_features?.organization_curriculum && account.onboarding_complete &&
    classroomRole(account.identity) && workspace && !workspace.isPersonal && ['ADMIN','MEMBER'].includes(workspace.role));
}

export function memberCohortSelection(params) {
  const cohortId = id(params.get('cohortId'));
  return { cohortId, assignmentId: cohortId ? id(params.get('assignmentId')) : null, after: id(params.get('after')) };
}

export function memberCohortLink(selection = {}) {
  const params = paramsFor(selection);
  return '/dashboard/cohorts' + (params.size ? '?' + params.toString() : '');
}

export const memberCohortsKey = (uid, workspaceId, selection) =>
  ['account', uid, 'member-cohorts', workspaceId, selection.cohortId, selection.after, selection.assignmentId];

export function memberCohortsClient(uid, workspaceId, currentAccount, request = transport) {
  const guard = () => {
    if (!uid || currentAccount() !== uid || !workspace(workspaceId)) throw unavailable();
  };
  return {
    async list(selection, signal) {
      guard();
      const params = paramsFor(selection);
      const path = '/workspaces/' + encodeURIComponent(workspaceId) + '/cohorts' + (params.size ? '?' + params.toString() : '');
      const result = await request(path, { accountId: uid, beforeSend: guard, signal });
      signal?.throwIfAborted();
      guard();
      if (result?.version !== 1 || result.uid !== uid || result.workspaceId !== workspaceId ||
          !validPage(result.cohorts, cohort) || !validPage(result.items, item) ||
          (result.nextAfter !== null && !classroomId(result.nextAfter))) throw unconfirmed();
      if (selection.cohortId ? !cohort(result.cohort) || result.cohort.id !== selection.cohortId || result.cohorts.length > 0
        : result.cohort !== null || result.items.length > 0) throw unconfirmed();
      const selected = result.selected;
      if (selection.assignmentId ? !item(selected) || selected.id !== selection.assignmentId ||
        !selected.source || !confirmedAssignedCurriculum(selected.source) ||
        (selected.learn !== null && (!workspace(selected.learn?.workspaceId) || selected.learn.workspaceId === workspaceId ||
          selected.source.status !== 'ready' || selected.learn.topicId !== selected.source.reference.topicId))
        : selected !== null) throw unconfirmed();
      return result;
    },
  };
}

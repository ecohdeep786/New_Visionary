import { createAuthTransport } from '../api/firebase/authTransport.js';
import { confirmedAssignedCurriculum, confirmedPublishedCatalog, curriculumReference, sameCurriculum,
  publishedReleaseId, publishedTopicId, validCurriculumMaterial } from './classroomCurriculum.js';

const transport = createAuthTransport({ basePath: '/api' });
const workspace = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const opt = (value, test) => value === null || test(value);
const revision = value => Number.isSafeInteger(value) && value >= 0 && value <= 2147483647;
const positive = value => revision(value) && value > 0;
const date = value => typeof value === 'string' && value.length === 24 && Number.isFinite(Date.parse(value));
const text = (value, limit) => typeof value === 'string' && value.trim() && value.length <= limit;
const queryOk = value => typeof value === 'string' && value.length <= 100 && !/[\u0000-\u001f\u007f\p{Surrogate}]/u.test(value);
export const states = ['active', 'withdrawn', 'all'];
export const initialCatalogue = { releaseId: null, topicId: null, query: '', after: null };
export const initialCurriculumSelection = { view: null, targetAfter: null };
export const emptyCurriculumDraft = { cohortId: null, cohortRevision: null, reference: null };

export function organizationCurriculumSelection(params) {
  const [cohortId, assignmentId, after, status, release, topic, q, sourceAfter, targetAfter] =
    ['cohortId','assignmentId','after','status','release','topic','q','sourceAfter','targetAfter'].map(key => params.get(key));
  const releaseId = publishedReleaseId(release) ? release : null;
  const topicId = releaseId && publishedTopicId(topic) ? topic : null;
  const source = { releaseId, topicId, query: releaseId && !topicId && queryOk(q) ? q.trim() : '',
    after: !topicId && (releaseId ? publishedTopicId(sourceAfter) : publishedReleaseId(sourceAfter)) ? sourceAfter : null };
  const view = [cohortId, assignmentId, after, status, release, topic, q, sourceAfter].some(entry => entry !== null)
    ? { cohortId: uuid(cohortId) ? cohortId : null, assignmentId: uuid(assignmentId) ? assignmentId : null,
      after: uuid(after) ? after : null, status: states.includes(status) ? status : 'active', source } : null;
  return { view, targetAfter: uuid(targetAfter) ? targetAfter : null };
}

export function organizationCurriculumParams({ view, targetAfter }) {
  const params = new URLSearchParams();
  if (view) {
    params.set('status', view.status);
    const { releaseId, topicId, query, after: sourceAfter } = view.source;
    for (const [key, value] of Object.entries({ cohortId: view.cohortId, assignmentId: view.assignmentId, after: view.after,
      release: releaseId, topic: topicId, q: query, sourceAfter })) if (value) params.set(key, value);
  }
  if (targetAfter) params.set('targetAfter', targetAfter);
  return params;
}

export function organizationCurriculumLink(selection) {
  const params = organizationCurriculumParams(selection);
  return '/dashboard/curriculum' + (params.size ? '?' + params.toString() : '');
}

export const organizationCurriculumKey = (uid, id, selection) =>
  ['account', uid, 'organization', id, 'curriculum', organizationCurriculumParams(selection).toString()];

const cohort = value => uuid(value?.id) && text(value.name, 120) && positive(value.revision) && typeof value.archived === 'boolean';
export const validAssignmentDraft = value => !!value &&
  (value.cohortId === null ? value.cohortRevision === null : uuid(value.cohortId) && positive(value.cohortRevision)) &&
  opt(value.reference, curriculumReference);
const failure = () => Object.assign(new Error('Curriculum records could not be confirmed.'), { status: 503 });

function assignment(value) {
  return uuid(value?.id) && uuid(value.cohortId) && text(value.cohortName, 120) && positive(value.cohortRevision) &&
    typeof value.cohortArchived === 'boolean' && text(value.title, 2000) && positive(value.releaseRevision) &&
    curriculumReference(value.reference) && date(value.assignedAt) &&
    (value.withdrawnAt === null ? value.revision === 1 : value.revision === 2 && date(value.withdrawnAt));
}

function scopeValid(value) {
  const { draft, position, page, targets, selected, selectedCohort, draftSource, draftCohort } = value;
  return text(value.workspaceName, 180) && revision(value.viewRevision) && revision(draft?.revision) && validAssignmentDraft(draft.value) &&
    states.includes(position?.status) && opt(position.cohortId, uuid) && opt(position.assignmentId, uuid) && opt(position.after, uuid) &&
    typeof value.sourceReset === 'boolean' && confirmedPublishedCatalog(value.catalogue, position.source) &&
    typeof page?.pageReset === 'boolean' && Array.isArray(page.items) && page.items.length <= 15 && page.items.every(assignment) &&
    opt(page.next, uuid) && Array.isArray(targets?.items) && targets.items.length <= 15 && targets.items.every(item => cohort(item) && !item.archived) &&
    opt(targets.next, uuid) && opt(selectedCohort, cohort) && (selectedCohort?.id ?? null) === position.cohortId &&
    opt(draftCohort, cohort) && (draftCohort?.id ?? null) === draft.value.cohortId && opt(draftSource, material =>
      validCurriculumMaterial(material) && sameCurriculum(material.reference, draft.value.reference)) &&
    (selected?.id ?? null) === position.assignmentId && opt(selected, row => assignment(row) && row.source !== null &&
      confirmedAssignedCurriculum(row.source) && sameCurriculum(row.source.reference, row.reference));
}

export function organizationCurriculumClient(uid, workspaceId, currentAccount, request = transport) {
  const endpoint = '/workspaces/' + encodeURIComponent(workspaceId) + '/organization/curriculum';
  const guard = () => {
    if (!uid || !workspace(workspaceId) || currentAccount() !== uid) {
      throw Object.assign(new Error('The signed-in account changed.'), { status: 409 });
    }
  };
  async function send(path, signal, command) {
    guard();
    const value = await request(path, { accountId: uid, beforeSend: guard, signal,
      ...(command && { method: 'POST', body: { version: 1, ...command } }) });
    guard();
    if (value?.version !== 1 || value.workspaceId !== workspaceId || value.uid !== uid) throw failure();
    return value;
  }
  return {
    async list(selection, signal) {
      const params = organizationCurriculumParams(selection);
      const value = await send(endpoint + (params.size ? '?' + params.toString() : ''), signal);
      if (!scopeValid(value)) throw failure();
      return value;
    },
    async command(command, signal) {
      const value = await send(endpoint, signal, command);
      if (value.commandId !== command.commandId || value.action !== command.action || value.revision !== command.expectedRevision + 1 ||
          typeof value.replayed !== 'boolean' || (command.action === 'assign' ? !uuid(value.assignmentId) :
            value.assignmentId !== (command.assignmentId ?? null))) throw failure();
      return value;
    },
  };
}

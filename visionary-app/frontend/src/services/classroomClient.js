import { createAuthTransport } from '../api/firebase/authTransport.js';

const transport = createAuthTransport({ basePath: '/api' });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const classroomId = value => typeof value === 'string' && uuid.test(value);
export const classroomRole = role => role === 'teacher' ? 'teacher' : ['student', 'professional'].includes(role) ? 'learner' : null;
export const classroomSteps = Object.freeze(['understand', 'respond', 'review', 'revise']);
export const classroomStates = Object.freeze(['draft', 'submitted', 'returned', 'graded']);
const unconfirmed = () => Object.assign(new Error('The classroom response could not be confirmed.'), { status: 503 });
const unavailable = () => Object.assign(new Error('This classroom record is unavailable.'), { status: 404 });
const id = value => {
  if (!classroomId(value)) throw unavailable();
  return value;
};
const number = (value, minimum = 1) => Number.isSafeInteger(value) && value >= minimum;
const valid = (value, lower, upper) => typeof value === 'string' && value.length >= lower && value.length <= upper;
const date = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const cursor = value => value === null || classroomId(value);
const points = value => number(value, 0) && value <= 10000;

export function classroomLink(classId, params = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value));
  return '/dashboard/class/' + id(classId) + (query.size ? '?' + query : '');
}

export function classroomSelection(params) {
  return {
    tab: ['assignments', 'roster', 'gradebook'].includes(params.get('tab')) ? params.get('tab') : 'assignments',
    assignmentId: params.get('assignment'),
    submissionId: params.get('submission'),
  };
}

function classView(value, role) {
  return classroomId(value?.classId) && valid(value.name, 1, 100) && valid(value.subject, 0, 100) && date(value.createdAt) &&
    (role === 'teacher' ? classroomId(value.joinCode) : value.joinCode === undefined);
}

function published(value, target) {
  return value?.assignmentId === target && number(value.version) && number(value.draftRevision) && valid(value.title, 1, 180) &&
    valid(value.instructions, 1, 12000) && points(value.maxPoints) && value.maxPoints > 0 && date(value.publishedAt);
}

export function classroomClient(scope, active, currentAccount, request = transport) {
  const { personId, workspaceId, role: identity } = scope;
  const role = classroomRole(identity);
  const path = '/workspaces/' + encodeURIComponent(workspaceId);
  const owned = response => response?.version === 1 && response.uid === personId && response.workspaceId === workspaceId && response.role === role;
  function guard() {
    if (!role || !active() || currentAccount() !== personId) throw unavailable();
  }
  async function send(route, options) {
    guard();
    const result = await request(path + route, { ...options, accountId: personId, beforeSend: guard });
    guard();
    if (!owned(result)) throw unconfirmed();
    return result;
  }
  function query(after) {
    return after == null ? '' : '?after=' + id(after);
  }
  function page(reply, items, check) {
    if (!Array.isArray(items) || items.length > 20 || !items.every(check) || !cursor(reply.nextAfter)) throw unconfirmed();
    return reply;
  }
  async function write(route, command, target) {
    const receipt = await send(route, { method: 'POST', body: { version: 1, ...command } });
    if (receipt.commandId !== command.commandId || !classroomId(receipt.id) || (target && target !== receipt.id) ||
        (receipt.revision !== undefined && !number(receipt.revision)) ||
        (receipt.assignmentVersion !== undefined && !number(receipt.assignmentVersion))) throw unconfirmed();
    return receipt;
  }
  const classPath = classId => '/classes/' + id(classId);
  const assignmentPath = assignmentId => '/assignments/' + id(assignmentId);
  const workPath = submissionId => '/submissions/' + id(submissionId);
  return {
    async list(after, signal) {
      const reply = await send('/classes' + query(after), { signal });
      return page(reply, reply.items, item => classView(item, role));
    },
    async detail(classId, after, signal) {
      const reply = await send(classPath(classId) + query(after), { signal });
      if (!classView(reply.classroom, role) || reply.classroom.classId !== classId) throw unconfirmed();
      return page(reply, reply.assignments, item => classroomId(item?.assignmentId) && valid(item.title, 1, 180) &&
        (item.version === null ? role === 'teacher' : number(item.version)) && (role === 'teacher'
          ? typeof item.draftChanged === 'boolean' : cursor(item.submissionId) && (item.state === null || classroomStates.includes(item.state))));
    },
    async roster(classId, after, signal) {
      const reply = await send(classPath(classId) + '/roster' + query(after), { signal });
      if (role !== 'teacher' || reply.classId !== classId) throw unconfirmed();
      return page(reply, reply.items, item => classroomId(item?.enrollmentId) && valid(item.name, 1, 100) && date(item.joinedAt));
    },
    async gradebook(classId, after, signal) {
      const reply = await send(classPath(classId) + '/gradebook' + query(after), { signal });
      if (role !== 'teacher' || reply.classId !== classId) throw unconfirmed();
      return page(reply, reply.items, item => classroomId(item?.submissionId) && classroomId(item.assignmentId) &&
        ['submitted', 'returned', 'graded'].includes(item.state) && valid(item.learnerName, 1, 100) &&
        valid(item.title, 1, 180) && points(item.maxPoints) && (item.points === null || points(item.points) && item.points <= item.maxPoints));
    },
    async assignment(assignmentId, signal) {
      const reply = await send(assignmentPath(assignmentId), { signal });
      if (!classView(reply.classroom, role) || reply.assignmentId !== assignmentId ||
          (reply.published === null ? role !== 'teacher' : !published(reply.published, assignmentId)) ||
          (role === 'teacher' ? !number(reply.draft?.revision) || !valid(reply.draft.title, 1, 180) ||
            !valid(reply.draft.instructions, 0, 12000) || !points(reply.draft.maxPoints) || !reply.draft.maxPoints : reply.draft !== undefined))
        throw unconfirmed();
      return reply;
    },
    async submission(submissionId, signal) {
      const reply = await send(workPath(submissionId), { signal });
      const { submission, draft, reviewDraft, history, assignment } = reply;
      if (!classView(reply.classroom, role) || submission?.submissionId !== submissionId ||
          !classroomStates.includes(submission.state) || !number(submission.revision, 0) ||
          !classroomId(assignment?.assignmentId) || !published(assignment, assignment.assignmentId) ||
          !number(reply.currentAssignmentVersion, assignment.version) ||
          (role === 'teacher' ? draft !== null || !valid(reply.learnerName, 1, 100) : reviewDraft !== null || reply.learnerName !== null) ||
          (draft !== null && (!number(draft?.revision) || !valid(draft.answer, 0, 12000) || !classroomSteps.includes(draft.step) || !date(draft.updatedAt))) ||
          (reviewDraft !== null && (!number(reviewDraft?.revision, 0) || !valid(reviewDraft.feedback, 0, 6000) ||
            (reviewDraft.points !== null && (!points(reviewDraft.points) || reviewDraft.points > assignment.maxPoints)))) ||
          !Array.isArray(history) || history.length > 10 || !history.every(row =>
            number(row?.revision) && number(row.assignmentVersion) && valid(row.answer, 1, 12000) && date(row.submittedAt) &&
            (row.review === null || ['returned','graded'].includes(row.review?.decision) && valid(row.review.feedback, 0, 6000) &&
              (row.review.points === null || points(row.review.points)) && date(row.review.releasedAt)))) throw unconfirmed();
      return reply;
    },
    create: command => write('/classes', command),
    join: command => write('/classes/join', command),
    revoke: (classId, enrollmentId, command) => write(classPath(classId) + '/roster/' + id(enrollmentId) + '/revoke', command, enrollmentId),
    createAssignment: (classId, command) => write(classPath(classId) + '/assignments', command),
    saveAssignment: (assignmentId, command) => write(assignmentPath(assignmentId) + '/draft', command, assignmentId),
    publish: (assignmentId, command) => write(assignmentPath(assignmentId) + '/publish', command, assignmentId),
    start: (assignmentId, command) => write(assignmentPath(assignmentId) + '/submissions', command),
    saveWork: (submissionId, command) => write(workPath(submissionId) + '/draft', command, submissionId),
    adopt: (submissionId, command) => write(workPath(submissionId) + '/adopt', command, submissionId),
    submit: (submissionId, command) => write(workPath(submissionId) + '/revisions', command, submissionId),
    saveReview: (submissionId, command) => write(workPath(submissionId) + '/reviews', command, submissionId),
    returnWork: (submissionId, command) => write(workPath(submissionId) + '/return', command, submissionId),
    finalize: (submissionId, command) => write(workPath(submissionId) + '/finalize', command, submissionId),
  };
}

export async function loadClassroomPage(client, classId, selection, signal) {
  if (!classId) return { list: await client.list(null, signal) };
  const detail = await client.detail(classId, null, signal);
  const teacher = detail.role === 'teacher';
  const [roster, gradebook, assignment, submission] = await Promise.all([
    teacher && selection.tab === 'roster' && client.roster(classId, null, signal),
    teacher && selection.tab === 'gradebook' && client.gradebook(classId, null, signal),
    selection.assignmentId && !selection.submissionId && client.assignment(selection.assignmentId, signal),
    selection.submissionId && client.submission(selection.submissionId, signal),
  ]);
  if (assignment && assignment.classroom.classId !== classId || submission && (submission.classroom.classId !== classId ||
      selection.assignmentId && submission.assignment.assignmentId !== selection.assignmentId)) throw unavailable();
  return { detail, roster, gradebook, assignment, submission };
}

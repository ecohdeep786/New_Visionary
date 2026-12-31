import { createAuthTransport } from '../api/firebase/authTransport.js';
import { validClassCover } from '../lib/classCover.js';
import { confirmedAssignedCurriculum, confirmedCatalog, curriculumCatalogParams, curriculumReference, sameCurriculum } from './classroomCurriculum.js';
import { calendarDueDate, confirmedReleasedGrade, confirmedRubric, confirmedRubricScores } from './classroomAssessment.js';
import { validPlan } from './assignmentPlan.js';
import { validMaterials } from './assignmentMaterials.js';
import { validWrittenQuestions, validWrittenResponses, writtenQuestionValues } from './classroomWrittenQuestions.ts';

const transport = createAuthTransport({ basePath: '/api' });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const classCode = /^\d{8}$/;
const devices = ['laptop', 'tablet', 'phone', 'desktop'];
export const classroomId = value => typeof value === 'string' && uuid.test(value);
export const joinApprovalLimit = 500;
export const classroomCode = value => typeof value === 'string' && classCode.test(value);
export const classroomDevice = value => devices.includes(value);
export const classroomRole = role => role === 'teacher' ? 'teacher' : ['student', 'professional'].includes(role) ? 'learner' : null;
const preparationsRoute = '/classroom/preparations';
export const preparationLink = (lesson, after) => {
  const params = new URLSearchParams({ ...(lesson && { lesson }), ...(after && { lessonAfter: after }) });
  return '/dashboard/prepare' + (params.size ? '?' + params : '');
};
export const preparationSelection = params => ({
  lesson: params.get('lesson'),
  after: classroomId(params.get('lessonAfter')) ? params.get('lessonAfter') : null,
});
export const preparationListKey = (uid, workspace, after) => ['account', uid, 'classroom-preparations', workspace, after];
export const preparationKey = (uid, workspace, lesson) => ['account', uid, 'classroom-preparation', workspace, lesson];
export const classroomSteps = Object.freeze(['understand', 'respond', 'review', 'revise']);
export const classroomStates = Object.freeze(['draft', 'submitted', 'returned', 'graded']);
export const activeClasswork = item => (item.lifecycle === undefined ||
  (item.lifecycle?.released === true && item.lifecycle.state === 'open')) &&
  item.workMark !== 'excused' && item.state !== 'submitted' && item.state !== 'graded';
export const gradebookStatuses = Object.freeze(['all', 'submitted', 'returned', 'graded']);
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
const queueCursor = value => {
  if (typeof value !== 'string') return false;
  const [submission, revision, extra] = value.split('.');
  return extra === undefined && classroomId(submission) && /^[1-9]\d{0,9}$/.test(revision ?? '') &&
    Number(revision) <= 2147483646;
};
const points = value => number(value, 0) && value <= 10000;
const assignmentActions = new Map([['close', 'closed'], ['reopen', 'open'], ['archive', 'archived'], ['restore', 'closed']]);
function validLifecycle(value, hasVersion, role) {
  // Older servers do not advertise manual control. Never infer it from a due date.
  if (value === undefined) return true;
  return number(value?.revision, 0) && ['open', 'closed', 'archived'].includes(value.state) &&
    typeof value.released === 'boolean' && (value.released ? hasVersion : role === 'teacher' && value.state === 'open');
}

function validEditorPosition(position, text) {
  if (position === undefined || position === null) return true;
  return typeof position === 'object' && !Array.isArray(position) &&
    Object.keys(position).sort().join(',') === 'anchorOffset,direction,end,scrollTop,start' &&
    number(position.start, 0) && number(position.end, position.start) && position.end <= text.length &&
    ['forward', 'backward', 'none'].includes(position.direction) &&
    number(position.scrollTop, 0) && position.scrollTop <= 1000000 &&
    (position.anchorOffset === null || Number.isSafeInteger(position.anchorOffset) && Math.abs(position.anchorOffset) <= 1000000);
}

export function classroomEditorPosition(position) {
  if (!position) return null;
  const { start, end, direction, scrollTop, anchorOffset } = position;
  return { start, end, direction, scrollTop, anchorOffset };
}

function validResponsePosition(draft, checks) {
  const position = draft.responsePosition;
  if (position === undefined) return true;
  if (!position || typeof position !== 'object' || Array.isArray(position) || draft.editorPosition != null) return false;
  const { questionId, ...offsets } = position;
  return checks.some(check => check.id === questionId) &&
    validEditorPosition(offsets, draft.responses?.find(response => response.questionId === questionId)?.text ?? '');
}

export const selectedClassListLink = classId => '/dashboard/classes?selected=' + id(classId);

export function classroomLink(classId, params = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value));
  return '/dashboard/class/' + id(classId) + (query.size ? '?' + query : '');
}

export function classroomSelection(params) {
  const isStudy = params.get('step') === 'study';
  const tab = ['overview', 'assignments', 'review', 'roster', 'gradebook', 'library'].includes(params.get('tab')) ? params.get('tab') : 'assignments';
  return {
    tab,
    assignmentId: params.get('assignment'),
    submissionId: params.get('submission'),
    study: isStudy,
    studyVersion: isStudy ? params.get('studyVersion') : null,
    gradebookFilters: params.has('status') || params.has('filterAssignment')
      ? { status: params.get('status') ?? 'all', assignmentId: params.get('filterAssignment') } : null,
    reviewFilters: tab === 'review' ? { learnerId: params.get('learner'), assignmentId: params.get('filterAssignment'),
      after: params.get('after'), reviewed: params.get('reviewed') === '1' } : null,
  };
}

export const gradebookParams = filters => filters
  ? { status: filters.status, ...(filters.assignmentId && { filterAssignment: filters.assignmentId }) } : {};

export const reviewParams = filters => ({
  ...(filters?.reviewed && { reviewed: '1' }),
  ...(filters?.learnerId && { learner: filters.learnerId }),
  ...(filters?.assignmentId && { filterAssignment: filters.assignmentId }),
  ...(filters?.after && { after: filters.after }),
});

export const teachingInsightsAfter = params => params.get('after');

export const learnerDirectorySelection = params => ({
  classId: params.get('class'), query: (params.get('q') ?? '').trim(), after: params.get('after'),
});

export const learnerDirectoryParams = selection => ({
  ...(selection.classId && { class: selection.classId }),
  ...(selection.query && { q: selection.query }),
  ...(selection.after && { after: selection.after }),
});

function classView(value, role) {
  return classroomId(value?.classId) && valid(value.name, 1, 100) && valid(value.subject, 0, 100) && date(value.createdAt) &&
    (value.cover === undefined || validClassCover(value.cover)) &&
    valid(value.teacherName, 1, 100) && classroomDevice(value.teacherDevice) &&
    (role === 'teacher' ? (value.codeRevision === undefined ? classroomCode(value.joinCode)
      : number(value.codeRevision, 0) && (value.joinCode === null || classroomCode(value.joinCode)))
      : value.joinCode === undefined && value.codeRevision === undefined);
}

function pendingClassView(value) {
  return classView(value, 'learner') && value.state === 'pending' && date(value.requestedAt);
}

function published(value, target) {
  return value?.assignmentId === target && number(value.version) && number(value.draftRevision) && valid(value.title, 1, 180) &&
    valid(value.instructions, 1, 12000) && points(value.maxPoints) && value.maxPoints > 0 && date(value.publishedAt) &&
    confirmedAssignedCurriculum(value.curriculum) && calendarDueDate(value.dueDate) && confirmedRubric(value.rubric, value.maxPoints) &&
    validMaterials(value.materials ?? []) && validWrittenQuestions(value.checks ?? []);
}

const historySize = 10;
const onlyKeys = (value, keys) => Object.keys(value).every(key => keys.includes(key));
function validHistory(rows, assignment) {
  const checks = assignment.checks ?? [];
  return Array.isArray(rows) && rows.length <= historySize && rows.every(row =>
    number(row?.revision) && number(row.assignmentVersion) && date(row.submittedAt) &&
    (checks.length ? row.assignmentVersion === assignment.version && row.answer === '' && validWrittenResponses(row.responses, checks, true)
      : valid(row.answer, 1, 12000) && row.responses === undefined) &&
    (row.review === null || row.review && valid(row.review.feedback, 0, 6000) &&
      confirmedReleasedGrade(row.review) && date(row.review.releasedAt)));
}

// Older services omit the cursor. Once advertised, every page must join the preceding one without gaps.
function continuousHistory({ history, historyBeforeRevision }, assignment, first) {
  return history.length === Math.min(first, historySize) &&
    historyBeforeRevision === (first > historySize ? first - historySize + 1 : undefined) &&
    history.every((row, index) => row.revision === first - index && row.assignmentVersion === assignment.version &&
      onlyKeys(row, ['revision', 'assignmentVersion', 'answer', 'responses', 'submittedAt', 'review']) &&
      (row.review === null || (onlyKeys(row.review, ['decision', 'feedback', 'points', 'maxPoints', 'releasedAt', 'rubricScores']) &&
        row.review.rubricScores.every(score => onlyKeys(score, ['criterionId', 'label', 'maxPoints', 'points'])))));
}

// The other person can respond before our first read, or before a retry of the same command.
// Check the immutable attempt named by the receipt, then focus the current status.
export async function confirmedSubmissionChange(client, view, receipt, decision) {
  const { submission, assignment } = view;
  const revision = submission.revision + (decision === 'submitted' ? 1 : 0);
  if (receipt.id !== submission.submissionId || receipt.state !== decision || receipt.revision !== revision) throw unconfirmed();
  const current = await client.submission(submission.submissionId);
  const { state, revision: latest } = current.submission;
  if (latest < revision || current.classroom.classId !== view.classroom.classId ||
      current.assignment.assignmentId !== assignment.assignmentId || current.assignment.version !== assignment.version ||
      current.role !== view.role || current.uid !== view.uid || current.workspaceId !== view.workspaceId) throw unconfirmed();
  let rows = current.history;
  if (latest - revision >= historySize) {
    if (!current.historyBeforeRevision) throw Object.assign(new Error('Refresh to see newer work.'), { status: 409 });
    const before = revision + (latest - revision) % historySize + 1;
    rows = (await client.submissionHistory(current, before)).history;
  }
  const item = rows.find(row => row.revision === revision);
  const status = item?.review?.decision ?? 'submitted';
  if (item?.assignmentVersion !== assignment.version || (decision !== 'submitted' && status !== decision) ||
      (latest === revision ? status !== state : status !== 'returned')) throw unconfirmed();
  return { item, state };
}

const validChoices = value => Array.isArray(value) && value.length >= 2 && value.length <= 4;
const validPreference = value => gradebookStatuses.includes(value?.status) && cursor(value.assignmentId);

function confirmedQuestions(rows, draft) {
  if (!Array.isArray(rows) || rows.length > 8 || new Set(rows.map(row => row?.id)).size !== rows.length || !rows.every(row =>
    classroomId(row?.id) && valid(row.prompt, draft ? 0 : 1, 180) && validChoices(row.options) &&
    row.options.every(choice => valid(choice, draft ? 0 : 1, 100)) &&
    (draft ? valid(row.explanation, 0, 800) &&
      (row.answerIndex === null || number(row.answerIndex, 0) && row.answerIndex < row.options.length)
      : Object.keys(row).length === 3 && row.answerIndex === undefined && row.explanation === undefined))) throw unconfirmed();
  return rows;
}

function confirmedStudy(reply, submissionId, requested) {
  const { draft, questions, attempts, result } = reply;
  if (reply.role !== 'learner' || reply.submissionId !== submissionId || !classroomId(reply.classId) || !classroomId(reply.assignmentId) ||
      !number(reply.assignmentVersion) || !number(reply.activeVersion, reply.assignmentVersion) ||
      reply.historic !== (reply.assignmentVersion !== reply.activeVersion) ||
      (requested == null ? reply.historic : reply.assignmentVersion !== Number(requested)) ||
      !valid(reply.title, 1, 180) || !valid(reply.instructions, 1, 12000) || !confirmedAssignedCurriculum(reply.curriculum) ||
      typeof reply.askAvailable !== 'boolean' ||
      (reply.guideConversation !== null && (!reply.askAvailable || !classroomId(reply.guideConversation?.id) ||
        typeof reply.guideConversation.archived !== 'boolean')) ||
      !Array.isArray(reply.savedVersions) || reply.savedVersions.length > 14 ||
      !reply.savedVersions.every(version => number(version) && version <= reply.activeVersion) ||
      !reply.savedVersions.includes(reply.activeVersion) || !reply.savedVersions.includes(reply.assignmentVersion)) throw unconfirmed();
  confirmedQuestions(questions, false);
  const cast = (position, choice) => number(position, 0) &&
    number(choice, 0) && choice < (questions[position]?.options.length ?? 0);
  const checkAttempt = item => cast(item?.position, item?.choice) && number(item.round, 0) &&
    typeof item.correct === 'boolean' && date(item.attemptedAt);
  if (!number(draft?.revision, 0) || !number(draft.round, 0) || !valid(draft.question, 0, 8000) ||
      !validEditorPosition(draft.editorPosition, draft.question) ||
      !number(draft.position, 0) || draft.position >= Math.max(1, questions.length) ||
      (draft.choice !== null && !cast(draft.position, draft.choice)) ||
      (draft.mode !== 'question' && (draft.mode !== 'practice' || questions.length === 0)) ||
      (draft.revision === 0 ? draft.updatedAt !== null || reply.historic && !reply.guideConversation : !date(draft.updatedAt)) ||
      !Array.isArray(attempts) || attempts.length > 20 || !attempts.every(checkAttempt) ||
      (result !== null && (!checkAttempt(result) || result.position !== draft.position || result.round !== draft.round ||
        result.choice !== draft.choice || !valid(result.explanation, 0, 800)))) throw unconfirmed();
  return reply;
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
    async studio(classId, body, signal) {
      const result=await send(classPath(classId)+'/studio',{method:'POST',body:{version:1,...body},signal});
      if (result.classId!==classId || (!result.elsewhere && !result.left &&
          (!Array.isArray(result.calls) || (!result.file && !Array.isArray(result.files)) ||
          (role==='teacher' ? result.me!=='teacher' || !Array.isArray(result.students) || !Array.isArray(result.groups) :
          !classroomId(result.me) || result.students || result.groups)))) throw unconfirmed();
      return result;
    },
    async preparations(after, signal) {
      const reply = await send(preparationsRoute + query(after), { signal });
      if (role !== 'teacher') throw unconfirmed();
      return page(reply, reply.items, row => classroomId(row?.id) && valid(row.title, 1, 180) &&
        number(row.revision) && date(row.updatedAt));
    },
    async preparation(lesson, signal) {
      const reply = await send(preparationsRoute + '/' + id(lesson), { signal });
      const { draft, curriculum } = reply;
      const value = draft?.value;
      if (role !== 'teacher' || reply.id !== lesson || !number(draft?.revision) || !date(draft.updatedAt) ||
          !valid(value?.title, 1, 180) || !valid(value.instructions, 0, 12000) ||
          !validWrittenQuestions(value.checks ?? [], true) ||
          !validEditorPosition(value.editorPosition, value.instructions) || !confirmedAssignedCurriculum(curriculum) ||
          !sameCurriculum(value.curriculum, curriculum?.reference ?? null)) throw unconfirmed();
      const canonical = { title: value.title, instructions: value.instructions,
        curriculum: curriculumReference(value.curriculum), editorPosition: classroomEditorPosition(value.editorPosition),
        ...(value.checks?.length > 0 && { checks: writtenQuestionValues(value.checks) }) };
      return { ...reply, draft: { ...draft, value: canonical } };
    },
    createPreparation: command => write(preparationsRoute, command),
    savePreparation: (lesson, command) => write(preparationsRoute + '/' + id(lesson), command, lesson),
    assignPreparation: (lesson, command) => write(preparationsRoute + '/' + id(lesson) + '/assignment', command),
    async list(after, signal, archived = false) {
      const suffix = archived ? (after ? '&' : '?') + 'archived=true' : '';
      const reply = await send('/classes' + query(after) + suffix, { signal });
      const parsed = page(reply, reply.items, item => classView(item, role));
      if (role === 'teacher') {
        if (reply.pending !== undefined || (archived && !reply.classManagement) ||
            (reply.classManagement && (reply.archived !== archived || reply.items.some(row =>
              !number(row.managementRevision, 0) || typeof row.submissionAlerts !== 'boolean' || row.archived !== archived || (archived && row.joinCode !== null))))) throw unconfirmed();
        return parsed;
      }
      if (!Array.isArray(reply.pending) || reply.pending.length > 20 || !reply.pending.every(pendingClassView)) throw unconfirmed();
      return { ...parsed, pending: reply.pending };
    },
    async detail(classId, after, signal) {
      const reply = await send(classPath(classId) + query(after), { signal });
      if (!classView(reply.classroom, role) || reply.classroom.classId !== classId ||
          (role === 'teacher' ? !number(reply.learnerCount, 0) : reply.learnerCount !== undefined)) throw unconfirmed();
      return page(reply, reply.assignments, item => classroomId(item?.assignmentId) && valid(item.title, 1, 180) &&
        calendarDueDate(item.dueDate) && validLifecycle(item.lifecycle, item.version !== null, role) &&
        (item.version === null ? role === 'teacher' : number(item.version)) && (role === 'teacher'
          ? typeof item.draftChanged === 'boolean' : cursor(item.submissionId) && (item.state === null || classroomStates.includes(item.state))));
    },
    async roster(classId, after, signal) {
      const reply = await send(classPath(classId) + '/roster' + query(after), { signal });
      if (role !== 'teacher' || reply.classId !== classId) throw unconfirmed();
      return page(reply, reply.items, item => classroomId(item?.enrollmentId) && valid(item.name, 1, 100) &&
        classroomDevice(item.device) && date(item.joinedAt));
    },
    async fileAccess(classId, fileId, signal) {
      if (role !== 'teacher') throw unavailable();
      const rows = new Map();
      let after = null;
      do {
        signal.throwIfAborted();
        const params = new URLSearchParams({ file: id(fileId), ...(after && { after: id(after) }) });
        const reply = await send(classPath(classId) + '/roster?' + params, { signal });
        if (reply.classId !== classId || reply.fileId !== fileId) throw unconfirmed();
        page(reply, reply.items, item => classroomId(item?.enrollmentId) && valid(item.name, 1, 100) &&
          typeof item.canOpen === 'boolean');
        for (const item of reply.items) {
          if (rows.has(item.enrollmentId) || (after && item.enrollmentId <= after)) throw unconfirmed();
          rows.set(item.enrollmentId, item);
        }
        after = reply.nextAfter;
        if (after !== null && after !== reply.items.at(-1)?.enrollmentId) throw unconfirmed();
      } while (after);
      signal.throwIfAborted();
      return [...rows.values()];
    },
    async joinRequests(classId, after, signal) {
      const reply = await send(classPath(classId) + '/join-requests' + query(after), { signal });
      if (role !== 'teacher' || reply.classId !== classId) throw unconfirmed();
      return page(reply, reply.items, item => classroomId(item?.enrollmentId) && valid(item.name, 1, 100) &&
        classroomDevice(item.device) && date(item.requestedAt));
    },
    async insights(after, signal) {
      if (role !== 'teacher') throw unavailable();
      const reply = await send('/classroom/insights' + query(after), { signal });
      const totals = reply.totals;
      const counts = row => number(row?.learners, 0) && number(row?.assignments, 0) && number(row?.pendingReviews, 0);
      if (!number(totals?.classes, 0) || !counts(totals)) throw unconfirmed();
      return page(reply, reply.items, row => classroomId(row?.classId) && valid(row.name, 1, 100) &&
        valid(row.subject, 0, 100) && counts(row));
    },
    async learners(selection, signal) {
      if (role !== 'teacher') throw unavailable();
      const params = new URLSearchParams(learnerDirectoryParams(selection));
      const reply = await send('/learners' + (params.size ? '?' + params : ''), { signal });
      if (reply.classId !== selection.classId || reply.query !== selection.query ||
          (selection.classId ? !valid(reply.className, 1, 100) : reply.className !== null)) throw unconfirmed();
      return page(reply, reply.items, item => classroomId(item?.classId) &&
        (!selection.classId || item.classId === selection.classId && item.className === reply.className) &&
        classroomId(item.enrollmentId) && valid(item.className, 1, 100) && valid(item.name, 1, 100) && date(item.joinedAt));
    },
    async announcements(classId, after, signal) {
      const reply = await send(classPath(classId) + '/announcements' + query(after), { signal });
      if (reply.classId !== classId) throw unconfirmed();
      const result = page(reply, reply.items, post => classroomId(post?.id) && valid(post.message, 1, 1500) &&
        number(post.revision) && date(post.publishAt) && typeof post.scheduled === 'boolean' &&
        (role === 'teacher' || !post.scheduled) && Array.isArray(post.replies) && post.replies.length <= 24 &&
        post.replies.every(comment => classroomId(comment?.id) && valid(comment.message, 1, 500) &&
          date(comment.postedAt) && typeof comment.edited === 'boolean'));
      if (result.nextAfter && result.nextAfter !== result.items.at(-1)?.id) throw unconfirmed();
      return result;
    },
    async postAnnouncement(classId, command) {
      if (role !== 'teacher') throw unavailable();
      const receipt = await write(classPath(classId) + '/announcements', command);
      if (receipt.revision !== 1) throw unconfirmed();
      return receipt;
    },
    async changeAnnouncement(classId, postId, command) {
      if (role !== 'teacher') throw unavailable();
      const receipt = await write(classPath(classId) + '/announcements/' + id(postId), command, postId);
      if (receipt.revision !== command.expectedRevision + 1) throw unconfirmed();
      return receipt;
    },
    async comments(signal) {
      if (role !== 'teacher') throw unavailable();
      const reply = await send('/classroom/comments', { signal });
      if (!number(reply.revision, 0) || !Array.isArray(reply.comments) || reply.comments.length > 24 ||
        !reply.comments.every(comment => valid(comment, 1, 240) && comment.trim() === comment && !/[\p{Cc}\p{Cs}]/u.test(comment)) ||
        new Set(reply.comments).size !== reply.comments.length) throw unconfirmed();
      return reply;
    },
    async saveComments(command) {
      if (role !== 'teacher') throw unavailable();
      const receipt = await write('/classroom/comments', command, command.commandId);
      if (receipt.revision !== command.expectedRevision + 1) throw unconfirmed();
      return receipt;
    },
    async reviewQueue(classId, filters, signal) {
      if (role !== 'teacher' || filters.after && !queueCursor(filters.after)) throw unavailable();
      const params = new URLSearchParams(reviewParams(filters));
      const reply = await send(classPath(classId) + '/review-queue' + (params.size ? '?' + params : ''), { signal });
      if (reply.classId !== classId || (reply.reviewed ?? false) !== Boolean(filters.reviewed) ||
          (filters.learnerId ? reply.learner?.enrollmentId !== filters.learnerId || !valid(reply.learner?.name, 1, 100) : reply.learner !== null) ||
          (filters.assignmentId ? reply.assignment?.assignmentId !== filters.assignmentId || !valid(reply.assignment?.title, 1, 180) : reply.assignment !== null) ||
          !Array.isArray(reply.items) || reply.items.length > 20 || !reply.items.every(item => classroomId(item?.submissionId) &&
            classroomId(item.assignmentId) && classroomId(item.enrollmentId) && valid(item.learnerName, 1, 100) &&
            valid(item.title, 1, 180) && number(item.revision) && date(item.submittedAt) && typeof item.hasDraft === 'boolean' &&
            (filters.reviewed ? ['returned', 'graded'].includes(item.state) : item.state === 'submitted' ||
              (reply.reviewed === undefined && item.state === undefined)) &&
            (!filters.learnerId || item.enrollmentId === filters.learnerId) &&
            (!filters.assignmentId || item.assignmentId === filters.assignmentId))) throw unconfirmed();
      const last = reply.items.at(-1);
      if (reply.nextAfter !== null && (!queueCursor(reply.nextAfter) ||
          reply.nextAfter !== last?.submissionId + '.' + last?.revision)) throw unconfirmed();
      return reply;
    },
    async curriculumCatalog(selection, signal) {
      if (role !== 'teacher') throw unavailable();
      const params = curriculumCatalogParams(selection);
      const reply = await send('/classroom/library' + (params.size ? '?' + params : ''), { signal });
      if (!confirmedCatalog(reply, selection)) throw unconfirmed();
      return reply;
    },
    async classLibrary(classId, after, signal) {
      const reply = await send(classPath(classId) + '/library' + query(after), { signal });
      if (reply.classId !== classId) throw unconfirmed();
      return page(reply, reply.items, item => classroomId(item?.assignmentId) && valid(item.title, 1, 180) &&
        number(item.version) && cursor(item.submissionId) && (role !== 'teacher' || item.submissionId === null) &&
        item.curriculum != null && confirmedAssignedCurriculum(item.curriculum));
    },
    async gradebook(classId, after, signal, filters = null) {
      const params = new URLSearchParams({ ...(after && { after: id(after) }), ...gradebookParams(filters) });
      const reply = await send(classPath(classId) + '/gradebook' + (params.size ? '?' + params : ''), { signal });
      if (role !== 'teacher' || reply.classId !== classId || !validPreference(reply.filters) || !validPreference(reply.preference) ||
          !number(reply.preference.revision, 0) ||
          (reply.filters.assignmentId ? !valid(reply.filters.assignmentTitle, 1, 180) : reply.filters.assignmentTitle !== null) ||
          (filters && (reply.filters.status !== filters.status || reply.filters.assignmentId !== filters.assignmentId))) throw unconfirmed();
      return page(reply, reply.items, item => classroomId(item?.submissionId) && classroomId(item.assignmentId) &&
        ['submitted', 'returned', 'graded'].includes(item.state) && valid(item.learnerName, 1, 100) &&
        (reply.filters.status === 'all' || reply.filters.status === item.state) &&
        (reply.filters.assignmentId === null || reply.filters.assignmentId === item.assignmentId) &&
        valid(item.title, 1, 180) && points(item.maxPoints) && (item.points === null || points(item.points) && item.points <= item.maxPoints));
    },
    async assignment(assignmentId, signal) {
      const reply = await send(assignmentPath(assignmentId), { signal });
      if (!classView(reply.classroom, role) || reply.assignmentId !== assignmentId ||
          !validLifecycle(reply.lifecycle, Boolean(reply.published), role) ||
          (reply.published === null ? role !== 'teacher' : !published(reply.published, assignmentId)) ||
          (role === 'teacher' ? !number(reply.draft?.revision) || !valid(reply.draft.title, 1, 180) ||
            !valid(reply.draft.instructions, 0, 12000) || !points(reply.draft.maxPoints) || !reply.draft.maxPoints : reply.draft !== undefined))
        throw unconfirmed();
      if (role === 'teacher') {
        confirmedQuestions(reply.draft.practice, true);
        if ((reply.draft.plan !== undefined && !validPlan(reply.draft.plan, reply.draft.dueDate)) ||
            !validMaterials(reply.draft.materials ?? []) || !confirmedAssignedCurriculum(reply.draft.curriculum) || !calendarDueDate(reply.draft.dueDate) ||
            !confirmedRubric(reply.draft.rubric, reply.draft.maxPoints, true) ||
            !validWrittenQuestions(reply.draft.checks ?? [], true)) throw unconfirmed();
      }
      if (reply.published?.practice !== undefined) throw unconfirmed();
      return reply;
    },
    async study(submissionId, requested, signal) {
      if (role !== 'learner' || (requested != null && !/^[1-9]\d{0,9}$/.test(String(requested)))) throw unavailable();
      const query = requested == null ? '' : '?assignmentVersion=' + String(requested);
      return confirmedStudy(await send(workPath(submissionId) + '/study' + query, { signal }), submissionId, requested);
    },
    async submission(submissionId, signal, beforeVersion) {
      if (beforeVersion !== undefined && (role !== 'learner' || !number(beforeVersion, 2) || beforeVersion > 2147483646)) throw unavailable();
      const query = beforeVersion === undefined ? '' : '?beforeVersion=' + beforeVersion;
      const reply = await send(workPath(submissionId) + query, { signal });
      const { submission, draft, reviewDraft, history, assignment, earlierResponseDraft } = reply;
      const checks = assignment?.checks ?? [];
      if (!classView(reply.classroom, role) || submission?.submissionId !== submissionId ||
          !validLifecycle(reply.lifecycle, Boolean(assignment), role) ||
          !classroomStates.includes(submission.state) || !number(submission.revision, 0) ||
          !classroomId(assignment?.assignmentId) || !published(assignment, assignment.assignmentId) ||
          !number(reply.currentAssignmentVersion, assignment.version) ||
          (role === 'teacher'
            ? draft !== null || !valid(reply.learnerName, 1, 100) ||
              typeof reply.learnerPhoto !== 'string' || reply.learnerPhoto.length > 16000
            : reviewDraft !== null || reply.learnerName !== null || reply.learnerPhoto !== null) ||
          (earlierResponseDraft !== undefined && (role !== 'learner' || !number(earlierResponseDraft?.assignmentVersion) ||
            earlierResponseDraft.assignmentVersion >= (beforeVersion ?? assignment.version) || typeof earlierResponseDraft.hasEarlier !== 'boolean' ||
            !validWrittenQuestions(earlierResponseDraft.checks) || !validWrittenResponses(earlierResponseDraft.responses, earlierResponseDraft.checks))) ||
          (draft !== null && (!number(draft?.revision) || !valid(draft.answer, 0, 12000) || !classroomSteps.includes(draft.step) ||
            !validWrittenResponses(draft.responses ?? [], checks) ||
            !validEditorPosition(draft.editorPosition, draft.answer) || !validResponsePosition(draft, checks) || !date(draft.updatedAt))) ||
          (reviewDraft !== null && (!number(reviewDraft?.revision, 0) || !valid(reviewDraft.feedback, 0, 6000) ||
            !validEditorPosition(reviewDraft.editorPosition, reviewDraft.feedback) ||
            !confirmedRubricScores(reviewDraft.rubricScores, assignment.rubric) ||
            (assignment.rubric.length > 0 && reviewDraft.points !== null) ||
            (reviewDraft.points !== null && (!points(reviewDraft.points) || reviewDraft.points > assignment.maxPoints)))) ||
          !validHistory(history, assignment) || (reply.historyBeforeRevision !== undefined &&
            !continuousHistory(reply, assignment, submission.revision))) throw unconfirmed();
      return reply;
    },
    async submissionHistory(view, beforeRevision, signal) {
      if (!owned(view)) throw unavailable();
      const { submission, assignment, classroom, historyBeforeRevision } = view;
      const currentRevision = submission?.revision;
      if (!number(currentRevision, historySize + 1) || currentRevision > 2147483646 ||
          !classroomId(classroom?.classId) || !classroomId(assignment?.assignmentId) || !number(assignment.version) ||
          historyBeforeRevision !== currentRevision - historySize + 1 || !number(beforeRevision, 2) ||
          beforeRevision > historyBeforeRevision || (historyBeforeRevision - beforeRevision) % historySize !== 0) throw unavailable();
      const path = workPath(submission.submissionId) + '/history?beforeRevision=' + beforeRevision + '&currentRevision=' + currentRevision;
      const reply = await send(path, { signal });
      if (reply.classroomId !== classroom.classId || reply.submissionId !== submission.submissionId ||
          reply.assignmentId !== assignment.assignmentId || reply.assignmentVersion !== assignment.version ||
          reply.currentRevision !== currentRevision ||
          !onlyKeys(reply, ['version', 'uid', 'role', 'workspaceId', 'classroomId', 'assignmentId', 'assignmentVersion',
            'submissionId', 'currentRevision', 'history', 'historyBeforeRevision']) ||
          !validHistory(reply.history, assignment) || !continuousHistory(reply, assignment, beforeRevision - 1)) throw unconfirmed();
      return { history: reply.history, ...(reply.historyBeforeRevision && { historyBeforeRevision: reply.historyBeforeRevision }) };
    },
    create: command => write('/classes', command),
    async manage(classId, command) {
      const copy = command.action === 'copy';
      const receipt = await write(classPath(classId) + '/manage', command, copy ? undefined : classId);
      if (copy ? receipt.id === classId : receipt.revision !== command.expectedRevision + 1) throw unconfirmed();
      return receipt;
    },
    async changeCode(classId, command) {
      if (role !== 'teacher') throw unavailable();
      const receipt = await write(classPath(classId) + '/code', command, classId);
      if (receipt.revision !== command.expectedRevision + 1) throw unconfirmed();
      return receipt;
    },
    async updateCover(classId, command) {
      if (role !== 'teacher') throw unavailable();
      const receipt = await write(classPath(classId) + '/cover', command, classId);
      if (receipt.revision !== command.expectedRevision + 1) throw unconfirmed();
      return receipt;
    },
    join: command => write('/classes/join', command),
    async approveJoinRequests(classId, { commandId, enrollmentIds }) {
      if (role !== 'teacher' || !Array.isArray(enrollmentIds) || !enrollmentIds.length || enrollmentIds.length > joinApprovalLimit ||
          !enrollmentIds.every(classroomId) || new Set(enrollmentIds).size !== enrollmentIds.length) throw unavailable();
      const command = { commandId: id(commandId), enrollmentIds: Object.freeze([...enrollmentIds]) };
      const receipt = await write(classPath(classId) + '/join-requests', command, classId);
      if (receipt.state !== 'joined' || receipt.approved !== command.enrollmentIds.length) throw unconfirmed();
      return receipt;
    },
    revoke: (classId, enrollmentId, command) => write(classPath(classId) + '/roster/' + id(enrollmentId) + '/revoke', command, enrollmentId),
    createAssignment: (classId, command) => write(classPath(classId) + '/assignments', command),
    saveAssignment: (assignmentId, command) => write(assignmentPath(assignmentId) + '/draft', command, assignmentId),
    publish: (assignmentId, command) => write(assignmentPath(assignmentId) + '/publish', command, assignmentId),
    async changeAssignmentLifecycle(assignmentId, { commandId, action, expectedRevision, expectedVersion }) {
      if (role !== 'teacher' || !assignmentActions.has(action) || !classroomId(commandId) ||
          !number(expectedRevision, 0) || !number(expectedVersion)) throw unavailable();
      const reply = await send(assignmentPath(assignmentId) + '/lifecycle', {
        method: 'POST', body: { version: 1, commandId, action, expectedRevision, expectedVersion },
      });
      if (reply.assignmentId !== assignmentId || reply.commandId !== commandId ||
          reply.lifecycle?.released !== true || reply.lifecycle.state !== assignmentActions.get(action) ||
          !number(reply.lifecycle.revision) || reply.lifecycle.revision !== expectedRevision + 1) throw unconfirmed();
      return reply;
    },
    start: (assignmentId, command) => write(assignmentPath(assignmentId) + '/submissions', command),
    saveWork: (submissionId, command) => write(workPath(submissionId) + '/draft', command, submissionId),
    adopt: (submissionId, command) => write(workPath(submissionId) + '/adopt', command, submissionId),
    submit: (submissionId, command) => write(workPath(submissionId) + '/revisions', command, submissionId),
    saveReview: (submissionId, command) => write(workPath(submissionId) + '/reviews', command, submissionId),
    returnWork: (submissionId, command) => write(workPath(submissionId) + '/return', command, submissionId),
    finalize: (submissionId, command) => write(workPath(submissionId) + '/finalize', command, submissionId),
    async outstanding(assignmentId, after, signal) {
      const reply = await send(assignmentPath(assignmentId) + '/outstanding' + query(after), { signal });
      if (role !== 'teacher' || reply.assignmentId !== assignmentId) throw unconfirmed();
      return page(reply, reply.items, item => classroomId(item?.enrollmentId) && valid(item.name, 1, 100) &&
        [null, 'missing', 'excused'].includes(item.status) && number(item.revision, 0));
    },
    markWork: (assignmentId, command) => write(assignmentPath(assignmentId) + '/outstanding', command, assignmentId),
    saveGradebook: (classId, command) => write(classPath(classId) + '/gradebook/preferences', command, classId),
    saveStudy: (submissionId, command) => write(workPath(submissionId) + '/study', command, submissionId),
    answerStudy: (submissionId, command) => write(workPath(submissionId) + '/study/attempts', command, submissionId),
    retryStudy: (submissionId, command) => write(workPath(submissionId) + '/study/retry', command, submissionId),
    async openStudyGuide(submissionId, command) {
      if (role !== 'learner') throw unavailable();
      const receipt = await write(workPath(submissionId) + '/study/guide', command);
      if (receipt.assignmentVersion !== command.assignmentVersion) throw unconfirmed();
      return receipt;
    },
  };
}

export async function loadClassroomPage(client, classId, selection, signal) {
  if (!classId) return { list: await client.list(null, signal) };
  const detail = await client.detail(classId, null, signal);
  const teacher = detail.role === 'teacher';
  if (selection.study && (teacher || !selection.submissionId) || ['review', 'overview'].includes(selection.tab) && !teacher) throw unavailable();
  const [roster, gradebook, assignment, submission, study, library, queue, classes] = await Promise.all([
    teacher && selection.tab === 'roster' && client.roster(classId, null, signal),
    teacher && selection.tab === 'gradebook' && client.gradebook(classId, null, signal, selection.gradebookFilters),
    selection.assignmentId && !selection.submissionId && client.assignment(selection.assignmentId, signal),
    selection.submissionId && client.submission(selection.submissionId, signal),
    selection.study && client.study(selection.submissionId, selection.studyVersion, signal),
    selection.tab === 'library' && client.classLibrary(classId, null, signal),
    selection.tab === 'review' && client.reviewQueue(classId, selection.reviewFilters, signal),
    teacher && client.list(null, signal),
  ]);
  if (assignment && assignment.classroom.classId !== classId || submission && (submission.classroom.classId !== classId ||
      selection.assignmentId && submission.assignment.assignmentId !== selection.assignmentId)) throw unavailable();
  if (study && (study.classId !== classId || study.assignmentId !== submission?.assignment.assignmentId)) throw unavailable();
  const classOptions = classes ? classes.items.map(({ classId, name }) => ({ classId, name })) : [];
  return { detail, roster, gradebook, assignment, submission, study, library, queue, classOptions };
}

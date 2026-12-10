import { createAuthTransport } from '../api/firebase/authTransport.js';
import { confirmedAssignedCurriculum, confirmedCatalog, curriculumCatalogParams, curriculumReference, sameCurriculum } from './classroomCurriculum.js';
import { calendarDueDate, confirmedReleasedGrade, confirmedRubric, confirmedRubricScores } from './classroomAssessment.js';
import { validWrittenQuestions, validWrittenResponses, writtenQuestionValues } from './classroomWrittenQuestions.ts';

const transport = createAuthTransport({ basePath: '/api' });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const classroomId = value => typeof value === 'string' && uuid.test(value);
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

export function classroomLink(classId, params = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value));
  return '/dashboard/class/' + id(classId) + (query.size ? '?' + query : '');
}

export function classroomSelection(params) {
  const isStudy = params.get('step') === 'study';
  const tab = ['assignments', 'review', 'roster', 'gradebook', 'library'].includes(params.get('tab')) ? params.get('tab') : 'assignments';
  return {
    tab,
    assignmentId: params.get('assignment'),
    submissionId: params.get('submission'),
    study: isStudy,
    studyVersion: isStudy ? params.get('studyVersion') : null,
    gradebookFilters: params.has('status') || params.has('filterAssignment')
      ? { status: params.get('status') ?? 'all', assignmentId: params.get('filterAssignment') } : null,
    reviewFilters: tab === 'review' ? { learnerId: params.get('learner'), assignmentId: params.get('filterAssignment'),
      after: params.get('after') } : null,
  };
}

export const gradebookParams = filters => filters
  ? { status: filters.status, ...(filters.assignmentId && { filterAssignment: filters.assignmentId }) } : {};

export const reviewParams = filters => ({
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
    (role === 'teacher' ? classroomId(value.joinCode) : value.joinCode === undefined);
}

function published(value, target) {
  return value?.assignmentId === target && number(value.version) && number(value.draftRevision) && valid(value.title, 1, 180) &&
    valid(value.instructions, 1, 12000) && points(value.maxPoints) && value.maxPoints > 0 && date(value.publishedAt) &&
    confirmedAssignedCurriculum(value.curriculum) && calendarDueDate(value.dueDate) && confirmedRubric(value.rubric, value.maxPoints) &&
    validWrittenQuestions(value.checks ?? []);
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
    async list(after, signal) {
      const reply = await send('/classes' + query(after), { signal });
      return page(reply, reply.items, item => classView(item, role));
    },
    async detail(classId, after, signal) {
      const reply = await send(classPath(classId) + query(after), { signal });
      if (!classView(reply.classroom, role) || reply.classroom.classId !== classId ||
          (role === 'teacher' ? !number(reply.learnerCount, 0) : reply.learnerCount !== undefined)) throw unconfirmed();
      return page(reply, reply.assignments, item => classroomId(item?.assignmentId) && valid(item.title, 1, 180) &&
        calendarDueDate(item.dueDate) &&
        (item.version === null ? role === 'teacher' : number(item.version)) && (role === 'teacher'
          ? typeof item.draftChanged === 'boolean' : cursor(item.submissionId) && (item.state === null || classroomStates.includes(item.state))));
    },
    async roster(classId, after, signal) {
      const reply = await send(classPath(classId) + '/roster' + query(after), { signal });
      if (role !== 'teacher' || reply.classId !== classId) throw unconfirmed();
      return page(reply, reply.items, item => classroomId(item?.enrollmentId) && valid(item.name, 1, 100) && date(item.joinedAt));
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
    async reviewQueue(classId, filters, signal) {
      if (role !== 'teacher' || filters.after && !queueCursor(filters.after)) throw unavailable();
      const params = new URLSearchParams(reviewParams(filters));
      const reply = await send(classPath(classId) + '/review-queue' + (params.size ? '?' + params : ''), { signal });
      if (reply.classId !== classId ||
          (filters.learnerId ? reply.learner?.enrollmentId !== filters.learnerId || !valid(reply.learner?.name, 1, 100) : reply.learner !== null) ||
          (filters.assignmentId ? reply.assignment?.assignmentId !== filters.assignmentId || !valid(reply.assignment?.title, 1, 180) : reply.assignment !== null) ||
          !Array.isArray(reply.items) || reply.items.length > 20 || !reply.items.every(item => classroomId(item?.submissionId) &&
            classroomId(item.assignmentId) && classroomId(item.enrollmentId) && valid(item.learnerName, 1, 100) &&
            valid(item.title, 1, 180) && number(item.revision) && date(item.submittedAt) && typeof item.hasDraft === 'boolean' &&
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
          (reply.published === null ? role !== 'teacher' : !published(reply.published, assignmentId)) ||
          (role === 'teacher' ? !number(reply.draft?.revision) || !valid(reply.draft.title, 1, 180) ||
            !valid(reply.draft.instructions, 0, 12000) || !points(reply.draft.maxPoints) || !reply.draft.maxPoints : reply.draft !== undefined))
        throw unconfirmed();
      if (role === 'teacher') {
        confirmedQuestions(reply.draft.practice, true);
        if (!confirmedAssignedCurriculum(reply.draft.curriculum) || !calendarDueDate(reply.draft.dueDate) ||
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
          !classroomStates.includes(submission.state) || !number(submission.revision, 0) ||
          !classroomId(assignment?.assignmentId) || !published(assignment, assignment.assignmentId) ||
          !number(reply.currentAssignmentVersion, assignment.version) ||
          (role === 'teacher' ? draft !== null || !valid(reply.learnerName, 1, 100) : reviewDraft !== null || reply.learnerName !== null) ||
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
          !Array.isArray(history) || history.length > 10 || !history.every(row =>
            number(row?.revision) && number(row.assignmentVersion) && date(row.submittedAt) &&
            (checks.length ? row.assignmentVersion === assignment.version && row.answer === '' && validWrittenResponses(row.responses, checks, true)
              : valid(row.answer, 1, 12000) && row.responses === undefined) &&
            (row.review === null || row.review && valid(row.review.feedback, 0, 6000) &&
              confirmedReleasedGrade(row.review) && date(row.review.releasedAt)))) throw unconfirmed();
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
  if (selection.study && (teacher || !selection.submissionId) || selection.tab === 'review' && !teacher) throw unavailable();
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

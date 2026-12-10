import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { classroomAnswer, classroomId, preparationDraft, reviewDraft, writtenResponses } from '../classroom/classroom-contract';
import { earlierClassroomSubmission } from './classroom-submission-transfer.contract';
import { learningId } from '../learning/learning.contract';
import { seatRequestId, seatSubmission } from '../organization/seat-request.contract';
import { lessonRepresentation, resumeWorkspaceId } from '../learning/learning-resume.contract';
import { planDay, planStepKey, validPlanDay } from '../continuity/plan-deferrals.service';
import { stageTransferRecord } from './stage-transfer.contract';
import { mentorHistoryRecord, supportsMentorHistory } from './mentor-history.contract';
import { earlierCurriculumDraft, supportsCurriculumDrafts } from './curriculum-draft.contract';
import { earlierCareerDirection, supportsCareerDirections } from './career-direction-transfer.contract';

export const migrationBatchSize = 5;
export const migrationBatchLimit = 8;
const reference = /^[A-Za-z0-9:._~-]{1,180}$/;
const digest = /^sha256:[a-f0-9]{64}$/;
const roles = ['student', 'professional', 'teacher', 'organization'] as const;
const recordKinds = ['learningUnits', 'projectDrafts', 'guideConversations', 'classworkDrafts', 'classworkStudies', 'reviewDrafts',
  'seatRequests', 'preparationDrafts', 'planDeferrals', 'stageRecords', 'mentorRecords', 'curriculumDrafts', 'careerDirections', 'classworkSubmissions'] as const;
const migrationDomains = { learningUnits: 'legacy-learning-v1', projectDrafts: 'legacy-project-draft-v1',
  guideConversations: 'legacy-guide-v1', classworkDrafts: 'legacy-classwork-v1', classworkStudies: 'legacy-classwork-study-v1',
  reviewDrafts: 'legacy-teacher-review-v1', seatRequests: 'legacy-organization-seat-v1',
  preparationDrafts: 'legacy-teacher-preparation-v1', planDeferrals: 'legacy-plan-deferral-v1',
  stageRecords: 'legacy-learning-stage-v1', mentorRecords: 'legacy-mentor-history-v1', curriculumDrafts: 'legacy-curriculum-draft-v1',
  careerDirections: 'legacy-career-direction-v1', classworkSubmissions: 'legacy-classroom-submission-v1' } as const;
const projectStatuses = ['draft', 'in-progress', 'completed'] as const;
export const earlierProjectVersionLimit = 100;
const savedProjectTransferBytes = 192 * 1024;
export type MigrationKind = typeof recordKinds[number];
const stages = ['explain', 'check', 'practice', 'build', 'completed'] as const;
const locales = ['en', 'hi', 'bn'] as const;
type Role = typeof roles[number];

const invalid = () => new BadRequestException('This device transfer contains unsupported or invalid records.');
const fields = (input: unknown, required: string[], optional: string[] = []) => {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      required.some(key => !Object.prototype.hasOwnProperty.call(input, key)) ||
      Object.keys(input).some(key => !required.includes(key) && !optional.includes(key))) throw invalid();
  return input as Record<string, unknown>;
};
const id = (input: unknown, pattern = reference) => {
  if (typeof input !== 'string' || !pattern.test(input)) throw invalid();
  return input;
};
const integer = (input: unknown, min: number, max: number) => {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < min || input > max) throw invalid();
  return input;
};
const text = (input: unknown, limit: number) => {
  if (typeof input !== 'string' || !input.trim() || input.length > limit) throw invalid();
  return input;
};
const enumValue = <T extends string>(input: unknown, values: readonly T[]) => {
  const value = values.find(candidate => input === candidate);
  if (!value) throw invalid();
  return value;
};
const timestamp = (input: unknown) => {
  if (typeof input !== 'string' || input.length !== 24 || !Number.isFinite(Date.parse(input)) ||
      new Date(input).toISOString() !== input) throw invalid();
  return input;
};

export const migrationDigest = (input: unknown) => 'sha256:' + createHash('sha256').update(JSON.stringify(input)).digest('hex');
export function migrationObjectId(uid: string, sourceWorkspaceId: string, sourceId: string, kind: MigrationKind = 'learningUnits') {
  const value = migrationDigest([migrationDomains[kind], uid, sourceWorkspaceId, sourceId]).slice(7);
  const id = `${value.slice(0, 8)}-${value.slice(8, 12)}-4${value.slice(13, 16)}-8${value.slice(17, 20)}-${value.slice(20, 32)}`;
  return kind === 'projectDrafts' ? 'prj_' + id : id;
}

export function migrationManifestEntry(row: { batchIndex: number; digest: string; count: number; kind?: MigrationKind }) {
  const { batchIndex, digest, count, kind } = row;
  return { batchIndex, digest, count, ...(kind === undefined ? {} : { kind }) };
}

export function migrationStatusQuery(input: unknown) {
  const { workspaceId, sourceDigest } = fields(input, ['workspaceId'], ['sourceDigest']);
  return { workspaceId: id(workspaceId, resumeWorkspaceId),
    ...(sourceDigest === undefined ? {} : { sourceDigest: id(sourceDigest, digest) }) };
}

export function migrationProjectQuery(input: unknown) {
  const { workspaceId, artifacts } = fields(input, ['workspaceId', 'artifacts']);
  if (typeof artifacts !== 'string' || artifacts.length > 12 * 181) throw invalid();
  const artifactIds = artifacts.split(',').map(value => id(value));
  if (artifactIds.length > 12 || new Set(artifactIds).size !== artifactIds.length) throw invalid();
  return { workspaceId: id(workspaceId, resumeWorkspaceId), artifactIds };
}

export function migrationClassroomQuery(input: unknown) {
  const { workspaceId, assignments } = fields(input, ['workspaceId', 'assignments']);
  if (typeof assignments !== 'string' || assignments.length > 40 * 37) throw invalid();
  const assignmentIds = assignments.split(',').map(classroomId);
  if (assignmentIds.length > 40 || new Set(assignmentIds).size !== assignmentIds.length) throw invalid();
  return { workspaceId: id(workspaceId, resumeWorkspaceId), assignmentIds };
}

export function migrationReviewQuery(input: unknown) {
  const { workspaceId, submissions } = fields(input, ['workspaceId', 'submissions']);
  if (typeof submissions !== 'string' || submissions.length > 40 * 37) throw invalid();
  const submissionIds = submissions.split(',').map(classroomId);
  if (submissionIds.length > 40 || new Set(submissionIds).size !== submissionIds.length) throw invalid();
  return { workspaceId: id(workspaceId, resumeWorkspaceId), submissionIds };
}

export function migrationStudyQuery(input: unknown) {
  const { workspaceId, study, after } = fields(input, ['workspaceId'], ['study', 'after']);
  if (study !== undefined && after !== undefined) throw invalid();
  return { workspaceId: id(workspaceId, resumeWorkspaceId),
    study: study === undefined ? null : classroomId(study), after: after === undefined ? null : classroomId(after) };
}

export function migrationSession(input: unknown, uid: string, profileRole: string) {
  const value = fields(input, ['version', 'commandId', 'sourcePersonId', 'sourceDigest', 'targets', 'batches']);
  if (value.version !== 1 || value.sourcePersonId !== uid ||
      !Array.isArray(value.targets) || value.targets.length !== 1 ||
      !Array.isArray(value.batches) || !value.batches.length || value.batches.length > migrationBatchLimit) throw invalid();
  const target = fields(value.targets[0], ['sourceWorkspaceId', 'targetWorkspaceId', 'role']);
  const role: Role = enumValue(target.role, roles);
  if (role !== profileRole || target.sourceWorkspaceId !== uid + ':' + role) throw invalid();
  const mapping = { sourceWorkspaceId: id(target.sourceWorkspaceId), targetWorkspaceId: id(target.targetWorkspaceId, resumeWorkspaceId), role };
  const batches = value.batches.map((row, index) => {
    const entry = fields(row, ['batchIndex', 'digest', 'count'], ['kind']);
    if (entry.batchIndex !== index) throw invalid();
    const kind = entry.kind === undefined ? undefined : enumValue(entry.kind, recordKinds);
    const teacherDraft = kind === 'reviewDrafts' || kind === 'preparationDrafts';
    if (kind === 'careerDirections' ? !supportsCareerDirections(role) :
        kind === 'curriculumDrafts' ? !supportsCurriculumDrafts(role) : kind === 'mentorRecords' ? !supportsMentorHistory(role) :
        (role === 'teacher') !== teacherDraft || (role === 'organization') !== (kind === 'seatRequests')) throw invalid();
    const grouped = kind === undefined || kind === 'learningUnits' || kind === 'planDeferrals' ||
      kind === 'stageRecords' || kind === 'mentorRecords' || kind === 'curriculumDrafts';
    return migrationManifestEntry({ batchIndex: index, digest: id(entry.digest, digest),
      count: integer(entry.count, 1, grouped ? migrationBatchSize : 1), kind });
  });
  const sourceDigest = id(value.sourceDigest, digest);
  if (sourceDigest !== migrationDigest([1, uid, mapping, batches])) throw invalid();
  return { commandId: id(value.commandId, learningId), sourceDigest, ...mapping, batches };
}

function migrationLessonQuestion(input: unknown) {
  const question = fields(input, ['id', 'prompt', 'options']);
  if (!Array.isArray(question.options) || question.options.length < 2 || question.options.length > 8) throw invalid();
  return { id: id(question.id), prompt: text(question.prompt, 512),
    options: (question.options as unknown[]).map(option => text(option, 240)) };
}

export function migrationUnit(input: unknown) {
  const value = fields(input, ['id', 'conceptId', 'title', 'stage', 'locale', 'updatedAt', 'practiceRound'],
    ['explanation', 'source', 'question', 'selection', 'representation', 'earlierAttempts', 'connected', 'classroom']);
  const stage = enumValue(value.stage, stages);
  const source = value.source === undefined ? undefined : fields(value.source, ['provider', 'sourceId', 'version']);
  const link = value.connected === undefined ? undefined : fields(value.connected, ['sessionId', 'teachingRevision']);
  const classSource = value.classroom === undefined ? undefined : fields(value.classroom, ['id', 'subject']);
  if ((link || classSource) && !source) throw invalid();
  const classroom = classSource && { id: classroomId(classSource.id), subject: text(classSource.subject, 100) };
  const connected = link && { sessionId: id(link.sessionId, learningId),
    teachingRevision: integer(link.teachingRevision, 0, Number.MAX_SAFE_INTEGER - 1) };
  const savedQuestion = value.question === undefined ? undefined : migrationLessonQuestion(value.question);
  if (value.selection !== undefined && !savedQuestion) throw invalid();
  const selection = savedQuestion && value.selection !== undefined ? integer(value.selection, 0, savedQuestion.options.length - 1) : undefined;
  const representation = lessonRepresentation(value.representation);
  const attempts = value.earlierAttempts;
  if (attempts !== undefined && (stage !== 'completed' && !classroom ||
      !Array.isArray(attempts) || !attempts.length || attempts.length > 100)) throw invalid();
  const earlierAttempts = (attempts as unknown[] | undefined)?.map(input => {
    const row = fields(input, ['kind', 'at', 'question', 'selection'], ['locale']);
    const question = migrationLessonQuestion(row.question);
    return { kind: enumValue(row.kind, ['check', 'practice'] as const), at: timestamp(row.at), question,
      selection: integer(row.selection, 0, question.options.length - 1),
      ...(row.locale === undefined ? {} : { locale: enumValue(row.locale, locales) }) };
  });
  const unit = { id: id(value.id), conceptId: id(value.conceptId), title: text(value.title, 160),
    stage, locale: enumValue(value.locale, locales), updatedAt: timestamp(value.updatedAt),
    practiceRound: integer(value.practiceRound, 0, 99),
    ...(value.explanation === undefined ? {} : { explanation: text(value.explanation, 1800) }),
    ...(source === undefined ? {} : { source: { provider: text(source.provider, 160), sourceId: text(source.sourceId, 256), version: text(source.version, 160) } }),
    ...(savedQuestion ? { question: savedQuestion } : {}), ...(selection === undefined ? {} : { selection }),
    ...(representation ? { representation } : {}), ...(earlierAttempts && { earlierAttempts }),
    ...(connected && { connected }), ...(classroom && { classroom }) };
  if ((stage === 'completed' || connected || classroom) && Buffer.byteLength(JSON.stringify([unit]), 'utf8') > 16_000) throw invalid();
  return unit;
}

function projectDocument(input: unknown, requireTitle = false) {
  const { title, body, milestones, status } = fields(input, ['title', 'body', 'milestones', 'status']);
  if (typeof title !== 'string' || title.length > 180 || /[\u0000-\u001f\u007f]/.test(title) || requireTitle && !title.trim() ||
      typeof body !== 'string' || body.includes('\u0000') || Buffer.byteLength(body, 'utf8') > 16384 ||
      !Array.isArray(milestones) || milestones.length !== 3 || !milestones.every(value => typeof value === 'boolean')) throw invalid();
  return { title, body, milestones: milestones as boolean[], status: enumValue(status, projectStatuses) };
}

export function migrationProjectDraft(input: unknown): LegacyProjectDraft {
  const value = fields(input, ['id', 'artifactId', 'savedAt', 'originalTitle', 'base', 'draft'], ['history']);
  const sourceId = id(value.id);
  const artifactId = id(value.artifactId);
  const savedProject = sourceId === 'saved-project:' + artifactId;
  if (!savedProject && sourceId !== artifactId && !(
    sourceId.startsWith(artifactId + ':tab:') && learningId.test(sourceId.slice(artifactId.length + 5))
  )) throw invalid();
  const originalTitle = text(value.originalTitle, 180);
  if (/[\u0000-\u001f\u007f]/.test(originalTitle)) throw invalid();
  const sourceBase = value.base === null ? null : fields(value.base, ['savedAt', 'payload']);
  const base = sourceBase && { savedAt: timestamp(sourceBase.savedAt), payload: projectDocument(sourceBase.payload, true) };
  const savedAt = timestamp(value.savedAt);
  const draft = projectDocument(value.draft);
  if (!savedProject) {
    if (Object.hasOwn(value, 'history')) throw invalid();
    return { id: sourceId, artifactId, savedAt, originalTitle, base, draft };
  }
  if (!base || base.savedAt !== savedAt || JSON.stringify(draft) !== JSON.stringify(base.payload) ||
      /\p{Surrogate}/u.test(draft.title) || /\p{Surrogate}/u.test(draft.body) ||
      originalTitle !== base.payload.title || !Array.isArray(value.history) || value.history.length > earlierProjectVersionLimit) throw invalid();
  let previous: string | undefined;
  const history = value.history.map(input => {
    const { savedAt, body } = fields(input, ['savedAt', 'body']);
    const at = timestamp(savedAt);
    if (at > base.savedAt || previous && at < previous || typeof body !== 'string' ||
        /[\u0000\p{Surrogate}]/u.test(body) || Buffer.byteLength(body, 'utf8') > 16 * 1024) throw invalid();
    previous = at;
    return { savedAt: at, body };
  });
  const record = { id: sourceId, artifactId, savedAt, originalTitle, base, draft, history };
  if (Buffer.byteLength(JSON.stringify(record), 'utf8') > savedProjectTransferBytes) throw invalid();
  return record;
}

export const deviceGuideTurnLimit = 200;
const deviceGuideByteLimit = 192 * 1024;
const deviceText = (input: unknown, maxLength: number, maxBytes: number) => {
  if (typeof input !== 'string' || input.length > maxLength ||
      /[\u0000\p{Surrogate}]/u.test(input) || Buffer.byteLength(input, 'utf8') > maxBytes) throw invalid();
  return input;
};

export function migrationGuideConversation(input: unknown) {
  const value = fields(input, ['id', 'title', 'createdAt', 'updatedAt', 'draft', 'turns']);
  const title = deviceText(value.title, 180, 720);
  if (!title.trim() || /[\u0000-\u001f\u007f]/u.test(title) ||
      !Array.isArray(value.turns) || value.turns.length > deviceGuideTurnLimit) throw invalid();
  const createdAt = timestamp(value.createdAt);
  const updatedAt = timestamp(value.updatedAt);
  if (createdAt > updatedAt) throw invalid();
  const turns = value.turns.map(input => {
    const turn = fields(input, ['role', 'text', 'createdAt']);
    const text = deviceText(turn.text, 12000, 12000);
    if (!text.trim()) throw invalid();
    return { role: enumValue(turn.role, ['user', 'guide'] as const), text, createdAt: timestamp(turn.createdAt) };
  });
  const conversation = { id: id(value.id), title, createdAt, updatedAt, draft: deviceText(value.draft, 4000, 16000), turns };
  if (Buffer.byteLength(JSON.stringify(conversation), 'utf8') > deviceGuideByteLimit) throw invalid();
  return conversation;
}

export function migrationClassworkDraft(input: unknown) {
  const value = fields(input, ['id', 'classId', 'assignmentVersion', 'answer', 'step'], ['writtenSourceFingerprint', 'responses']);
  const draft = { id: classroomId(value.id), classId: classroomId(value.classId),
    assignmentVersion: integer(value.assignmentVersion, 1, 2147483646),
    answer: classroomAnswer(value.answer), step: enumValue(value.step, ['understand', 'respond', 'review'] as const) };
  if (!Object.hasOwn(value, 'writtenSourceFingerprint') && !Object.hasOwn(value, 'responses')) return draft;
  const writtenSourceFingerprint = id(value.writtenSourceFingerprint, digest);
  const responses = writtenResponses(value.responses);
  if (!responses.length || responses.some(response => !response.text.length)) throw invalid();
  return { ...draft, writtenSourceFingerprint, responses };
}

export function migrationClassworkStudy(input: unknown) {
  const value = fields(input, ['id', 'title', 'sourceFingerprint', 'question', 'position', 'round', 'questions', 'attempts']);
  const title = deviceText(value.title, 180, 720);
  if (!title.trim() || /[\u0000-\u001f\u007f]/u.test(title) || !Array.isArray(value.questions) || value.questions.length > 500 ||
      !Array.isArray(value.attempts) || value.attempts.length > 500) throw invalid();
  const questions = value.questions.map(input => {
    const item = fields(input, ['id', 'questionRevision', 'prompt', 'options']);
    if (!Array.isArray(item.options) || item.options.length < 2 || item.options.length > 12) throw invalid();
    return { id: id(item.id), questionRevision: id(item.questionRevision, /^[a-f0-9]{64}$/),
      prompt: deviceText(item.prompt, 3000, 12000), options: item.options.map(option => deviceText(option, 1000, 4000)) };
  });
  const round = integer(value.round, 0, 2147483646);
  const attempts = value.attempts.map(input => {
    const attempt = fields(input, ['questionIndex', 'round', 'selection', 'correct', 'at']);
    const questionIndex = integer(attempt.questionIndex, 0, questions.length - 1);
    if (typeof attempt.correct !== 'boolean') throw invalid();
    return { questionIndex, round: integer(attempt.round, 0, round),
      selection: integer(attempt.selection, 0, questions[questionIndex].options.length - 1),
      correct: attempt.correct, at: timestamp(attempt.at) };
  });
  if (new Set(attempts.map(attempt => attempt.questionIndex)).size !== questions.length) throw invalid();
  const study = { id: id(value.id), title, sourceFingerprint: id(value.sourceFingerprint, digest),
    question: deviceText(value.question, 2000, 8000), position: integer(value.position, 0, 2147483646), round, questions, attempts };
  if ((!study.question && !study.position && !round && !attempts.length) ||
      Buffer.byteLength(JSON.stringify(study), 'utf8') > deviceGuideByteLimit) throw invalid();
  return study;
}

function migrationTeacherReview(input: unknown, commandId: string) {
  const value = fields(input, ['id', 'classId', 'assignmentId', 'assignmentVersion', 'submissionRevision', 'feedback', 'points']);
  const { submissionRevision, feedback, points } = reviewDraft({
    version: 1, commandId, expectedRevision: 0, submissionRevision: value.submissionRevision, feedback: value.feedback, points: value.points,
  });
  if (!feedback.length && points === null) throw invalid();
  return { id: classroomId(value.id), classId: classroomId(value.classId), assignmentId: classroomId(value.assignmentId),
    assignmentVersion: integer(value.assignmentVersion, 1, 2147483646), submissionRevision, feedback, points };
}

export type LegacyTeacherReview = ReturnType<typeof migrationTeacherReview>;

function migrationPreparationDraft(input: unknown, commandId: string) {
  const value = fields(input, ['id', 'title', 'instructions'], ['checks']);
  const { title, instructions, checks } = preparationDraft({
    version: 1, commandId, title: value.title, instructions: value.instructions, curriculum: null, editorPosition: null,
    ...(Object.hasOwn(value, 'checks') && { checks: value.checks }),
  }, true);
  if (title !== value.title || checks && migrationDigest(checks) !== migrationDigest(value.checks)) throw invalid();
  return { id: id(value.id), title, instructions, ...(checks?.length && { checks }) };
}

export type LegacyPreparationDraft = ReturnType<typeof migrationPreparationDraft>;

export function migrationSeatRequest(input: unknown) {
  const value = fields(input, ['id', 'requestedBy', 'organizationEmail', 'seats', 'purpose', 'status', 'at', 'statusAt']);
  const organizationEmail = value.organizationEmail;
  if (typeof organizationEmail !== 'string' || organizationEmail.length > 254 ||
      !/^[^\s@]+@[^\s@]+$/.test(organizationEmail) || organizationEmail !== organizationEmail.toLowerCase()) throw invalid();
  const status = enumValue(value.status, ['pending', 'acknowledged', 'cancelled'] as const);
  const at = timestamp(value.at);
  const statusAt = value.statusAt === null ? null : timestamp(value.statusAt);
  if (status === 'pending' ? statusAt !== null : statusAt === null || statusAt < at) throw invalid();
  const seats = integer(value.seats, 1, 100000);
  const checked = seatSubmission({ seats: String(seats), purpose: value.purpose as string });
  if (checked.purpose !== value.purpose || /\p{Surrogate}/u.test(checked.purpose)) throw invalid();
  return { id: id(value.id, seatRequestId), requestedBy: id(value.requestedBy), organizationEmail,
    seats, purpose: checked.purpose, status, at, statusAt };
}

export type LegacySeatRequest = ReturnType<typeof migrationSeatRequest>;

export function migrationSeatQuery(input: unknown) {
  const { workspaceId, record, sources } = fields(input, ['workspaceId'], ['record', 'sources']);
  const workspace = id(workspaceId, resumeWorkspaceId);
  if (sources === undefined) return { workspaceId: workspace, id: id(record, seatRequestId) };
  if (record !== undefined || typeof sources !== 'string' || sources.length > 40 * 37) throw invalid();
  const sourceIds = sources.split(',').map(source => id(source, seatRequestId));
  if (sourceIds.length > 40 || new Set(sourceIds).size !== sourceIds.length) throw invalid();
  return { workspaceId: workspace, sourceIds };
}

function migrationPlanDeferral(input: unknown) {
  const { day, stepKey, id: sourceId } = fields(input, ['id', 'day', 'stepKey']);
  if (!validPlanDay(day) || day > planDay() || typeof stepKey !== 'string' || !planStepKey.test(stepKey) ||
      sourceId !== day + ':' + stepKey) throw invalid();
  return { id: day + ':' + stepKey, day, stepKey };
}

export function migrationBatch(input: unknown) {
  const value = fields(input, ['version', 'commandId', 'batchIndex', 'sourceDigest', 'sourceWorkspaceId', 'targetWorkspaceId', 'records']);
  if (value.version !== 1) throw invalid();
  const records = fields(value.records, [], [...recordKinds]);
  const batch = { commandId: id(value.commandId, learningId), batchIndex: integer(value.batchIndex, 0, migrationBatchLimit - 1),
    sourceDigest: id(value.sourceDigest, digest), sourceWorkspaceId: id(value.sourceWorkspaceId),
    targetWorkspaceId: id(value.targetWorkspaceId, resumeWorkspaceId) };
  if (Object.keys(records).length !== 1) throw invalid();
  if (Object.prototype.hasOwnProperty.call(records, 'projectDrafts')) {
    if (!Array.isArray(records.projectDrafts) || records.projectDrafts.length !== 1) throw invalid();
    return { ...batch, kind: 'projectDrafts' as const, projects: records.projectDrafts.map(migrationProjectDraft) };
  }
  if (Object.prototype.hasOwnProperty.call(records, 'guideConversations')) {
    if (!Array.isArray(records.guideConversations) || records.guideConversations.length !== 1) throw invalid();
    return { ...batch, kind: 'guideConversations' as const, conversations: records.guideConversations.map(migrationGuideConversation) };
  }
  if (Object.prototype.hasOwnProperty.call(records, 'classworkDrafts')) {
    if (!Array.isArray(records.classworkDrafts) || records.classworkDrafts.length !== 1) throw invalid();
    return { ...batch, kind: 'classworkDrafts' as const, classwork: records.classworkDrafts.map(migrationClassworkDraft) };
  }
  if (Object.prototype.hasOwnProperty.call(records, 'classworkStudies')) {
    if (!Array.isArray(records.classworkStudies) || records.classworkStudies.length !== 1) throw invalid();
    return { ...batch, kind: 'classworkStudies' as const, studies: [migrationClassworkStudy(records.classworkStudies[0])] };
  }
  if (Object.hasOwn(records, 'reviewDrafts')) {
    if (!Array.isArray(records.reviewDrafts) || records.reviewDrafts.length !== 1) throw invalid();
    return { ...batch, kind: 'reviewDrafts' as const, reviews: [migrationTeacherReview(records.reviewDrafts[0], batch.commandId)] };
  }
  if (Object.hasOwn(records, 'preparationDrafts')) {
    if (!Array.isArray(records.preparationDrafts) || records.preparationDrafts.length !== 1) throw invalid();
    return { ...batch, kind: 'preparationDrafts' as const, preparations: [migrationPreparationDraft(records.preparationDrafts[0], batch.commandId)] };
  }
  if (Object.hasOwn(records, 'seatRequests')) {
    if (!Array.isArray(records.seatRequests) || records.seatRequests.length !== 1) throw invalid();
    return { ...batch, kind: 'seatRequests' as const, seats: [migrationSeatRequest(records.seatRequests[0])] };
  }
  if (Object.hasOwn(records, 'planDeferrals')) {
    if (!Array.isArray(records.planDeferrals) || !records.planDeferrals.length || records.planDeferrals.length > migrationBatchSize) throw invalid();
    const deferrals = records.planDeferrals.map(migrationPlanDeferral);
    if (new Set(deferrals.map(row => row.id)).size !== deferrals.length) throw invalid();
    return { ...batch, kind: 'planDeferrals' as const, deferrals };
  }
  if (Object.hasOwn(records, 'stageRecords')) {
    if (!Array.isArray(records.stageRecords) || !records.stageRecords.length || records.stageRecords.length > migrationBatchSize) throw invalid();
    const stages = records.stageRecords.map(stageTransferRecord);
    if (new Set(stages.map(row => row.id)).size !== stages.length) throw invalid();
    return { ...batch, kind: 'stageRecords' as const, stages };
  }
  if (Object.hasOwn(records, 'mentorRecords')) {
    if (!Array.isArray(records.mentorRecords) || !records.mentorRecords.length || records.mentorRecords.length > migrationBatchSize) throw invalid();
    const history = records.mentorRecords.map(mentorHistoryRecord);
    if (new Set(history.map(row => row.id)).size !== history.length) throw invalid();
    return { ...batch, kind: 'mentorRecords' as const, history };
  }
  if (Object.hasOwn(records, 'curriculumDrafts')) {
    if (!Array.isArray(records.curriculumDrafts) || !records.curriculumDrafts.length ||
        records.curriculumDrafts.length > migrationBatchSize) throw invalid();
    const drafts = records.curriculumDrafts.map(earlierCurriculumDraft);
    if (new Set(drafts.map(draft => draft.id)).size !== drafts.length) throw invalid();
    return { ...batch, kind: 'curriculumDrafts' as const, drafts };
  }
  if (Object.hasOwn(records, 'careerDirections')) {
    if (!Array.isArray(records.careerDirections) || records.careerDirections.length !== 1) throw invalid();
    return { ...batch, kind: 'careerDirections' as const, directions: [earlierCareerDirection(records.careerDirections[0])] };
  }
  if (Object.hasOwn(records, 'classworkSubmissions')) {
    if (!Array.isArray(records.classworkSubmissions) || records.classworkSubmissions.length !== 1) throw invalid();
    return { ...batch, kind: 'classworkSubmissions' as const, submissions: [earlierClassroomSubmission(records.classworkSubmissions[0])] };
  }
  const { learningUnits } = records;
  if (!Array.isArray(learningUnits) || !learningUnits.length || learningUnits.length > migrationBatchSize) throw invalid();
  const units = learningUnits.map(migrationUnit);
  const linked = units.flatMap(unit => unit.connected ? [unit.connected.sessionId] : []);
  if (new Set(units.map(unit => unit.id)).size !== units.length || new Set(linked).size !== linked.length) throw invalid();
  return { ...batch, kind: 'learningUnits' as const, units };
}

export function migrationCommit(input: unknown) {
  const { version, commandId, sourceDigest } = fields(input, ['version', 'commandId', 'sourceDigest']);
  if (version !== 1) throw invalid();
  return { commandId: id(commandId, learningId), sourceDigest: id(sourceDigest, digest) };
}

export type LegacyLearningUnit = ReturnType<typeof migrationUnit>;
export type DeviceLessonClassroom = NonNullable<LegacyLearningUnit['classroom']>;
export type LegacyProjectDraft = {
  id: string;
  artifactId: string;
  savedAt: string;
  originalTitle: string;
  base: { savedAt: string; payload: ReturnType<typeof projectDocument> } | null;
  draft: ReturnType<typeof projectDocument>;
  history?: { savedAt: string; body: string }[];
};
export type LegacyGuideConversation = ReturnType<typeof migrationGuideConversation>;
export type LegacyClassworkDraft = ReturnType<typeof migrationClassworkDraft>;
export type LegacyClassworkStudy = ReturnType<typeof migrationClassworkStudy>;
export type LocalMigrationPlan = ReturnType<typeof migrationSession>;
export type LocalMigrationBatchCommand = ReturnType<typeof migrationBatch>;
export type LocalMigrationCommit = ReturnType<typeof migrationCommit>;

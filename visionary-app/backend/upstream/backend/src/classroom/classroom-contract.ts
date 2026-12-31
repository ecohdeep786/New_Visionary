import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';

export type ClassroomActor = { uid: string; workspaceId: string; role: 'teacher' | 'learner'; name: string; photo: string };
export type ClassroomDevice = 'laptop' | 'tablet' | 'phone' | 'desktop';
export const classroomDevices: readonly ClassroomDevice[] = ['laptop', 'tablet', 'phone', 'desktop'];
export type ClassroomStep = 'understand' | 'respond' | 'review' | 'revise';
export type PracticeQuestion = { id: string; prompt: string; options: string[]; answerIndex: number | null; explanation: string };
export type WrittenQuestion = { id: string; prompt: string };
export type WrittenResponse = { questionId: string; text: string };
export type CurriculumReference = { releaseId: string; topicId: string; digest: string };
export type RubricCriterion = { id: string; label: string; description: string; maxPoints: number };
export type RubricScore = { criterionId: string; points: number };
export type ClassroomEditorPosition = {
  start: number;
  end: number;
  direction: 'forward' | 'backward' | 'none';
  scrollTop: number;
  anchorOffset: number | null;
};
export type WrittenResponsePosition = ClassroomEditorPosition & { questionId: string };
export const gradebookStatuses = ['all', 'submitted', 'returned', 'graded'] as const;
type GradebookStatus = typeof gradebookStatuses[number];
export const classroomUnavailable = () => new NotFoundException({
  code: 'classroom_unavailable', message: 'This class or classroom record is unavailable.',
});
export const classroomConflict = (code: string, message: string) => new ConflictException({ code, message });
export const classroomRevisionConflict = () => classroomConflict('revision_conflict', 'This work changed on another device.');
const invalid = () => new BadRequestException('Invalid classroom request.');
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const steps: ClassroomStep[] = ['understand', 'respond', 'review', 'revise'];

export function classroomId(value: unknown) {
  if (typeof value !== 'string' || !uuid.test(value)) throw invalid();
  return value;
}

export function classroomWorkspace(value: unknown) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_:~-]{1,160}$/.test(value)) throw invalid();
  return value;
}

type ClassroomProfile = { onboarding_complete?: boolean; age_band?: string; identity?: string; full_name?: string;
  photo_url?: string; admission?: { status: string; classification: string | null } };

const classroomPhoto = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const classroomPhotoLimit = 16000;

export function classroomProfileRole(profile: ClassroomProfile): ClassroomActor['role'] | null {
  if (profile.onboarding_complete !== true) return null;
  if (profile.age_band !== 'adult') {
    return profile.identity === 'student' && profile.age_band === 'minor' && profile.admission?.status === 'admitted' &&
      profile.admission.classification === 'minor' ? 'learner' : null;
  }
  return profile.identity === 'teacher' ? 'teacher'
    : profile.identity === 'student' || profile.identity === 'professional' ? 'learner' : null;
}

export function classroomActor(uid: string, workspace: string, profile: ClassroomProfile): ClassroomActor | null {
  const role = classroomProfileRole(profile);
  if (!role) return null;
  const name = typeof profile.full_name === 'string'
    ? Array.from(profile.full_name.replace(/[\x00-\x1f\x7f\p{Surrogate}]/gu, '').trim()).slice(0, 100).join('') : '';
  const photo = typeof profile.photo_url === 'string' && profile.photo_url.length <= classroomPhotoLimit &&
    classroomPhoto.test(profile.photo_url) ? profile.photo_url : '';
  return { uid, workspaceId: classroomWorkspace(workspace), role, name: name || 'Learner', photo };
}

export function classroomPage(query: Record<string, unknown>) {
  if (Object.keys(query).some(key => key !== 'after')) throw invalid();
  return query.after === undefined ? null : classroomId(query.after);
}

function text(value: unknown, length: number, multiline: boolean, required = false) {
  if (typeof value !== 'string' || (multiline ? Buffer.byteLength(value) : value.length) > length ||
      (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(value) : /[\x00-\x1f\x7f]/u.test(value)) ||
      /[\p{Surrogate}]/u.test(value) || (required && !value.trim())) throw invalid();
  return multiline ? value : value.trim();
}

function integer(value: unknown, lower: number, upper = 2147483646) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < lower || value > upper) throw invalid();
  return value;
}

const releaseIdentifier = /^[a-z0-9][a-z0-9-]{0,179}$/;
const topicIdentifier = /^[A-Za-z0-9_.:~-]{1,600}$/;
function curriculumId(value: unknown, pattern: RegExp) {
  if (typeof value !== 'string' || !pattern.test(value)) throw invalid();
  return value;
}

export function curriculumReference(value: unknown): CurriculumReference | null {
  if (value === null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).sort().join(',') !== 'digest,releaseId,topicId') throw invalid();
  const row = value as Record<string, unknown>;
  return { releaseId: curriculumId(row.releaseId, releaseIdentifier), topicId: curriculumId(row.topicId, topicIdentifier),
    digest: curriculumId(row.digest, /^[a-f0-9]{64}$/) };
}

export function classroomCurriculumQuery(query: Record<string, unknown>) {
  const { release, topic, q, after } = query;
  if (Object.keys(query).some(key => !['release','topic','q','after'].includes(key)) ||
      topic !== undefined && (release === undefined || q !== undefined || after !== undefined) ||
      q !== undefined && release === undefined) throw invalid();
  return { releaseId: release === undefined ? null : curriculumId(release, releaseIdentifier),
    topicId: topic === undefined ? null : curriculumId(topic, topicIdentifier),
    query: q === undefined ? '' : text(q, 100, false),
    after: after === undefined ? null : curriculumId(after, release === undefined ? releaseIdentifier : topicIdentifier) };
}

function command(value: unknown, fields: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== fields.length + 2 ||
      !['version', 'commandId', ...fields].every(key => Object.prototype.hasOwnProperty.call(value, key))) throw invalid();
  const row = value as Record<string, unknown>;
  if (row.version !== 1) throw invalid();
  return { row, commandId: classroomId(row.commandId) };
}

function optionalFields(value: unknown, names: string[]) {
  return value !== null && typeof value === 'object'
    ? names.filter(name => Object.prototype.hasOwnProperty.call(value, name)) : [];
}

function editorPosition(value: unknown, textLength: number): ClassroomEditorPosition | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).sort().join(',') !== 'anchorOffset,direction,end,scrollTop,start') throw invalid();
  const { direction, start, end, scrollTop, anchorOffset } = value as Record<string, unknown>;
  if (direction !== 'forward' && direction !== 'backward' && direction !== 'none') throw invalid();
  const first = integer(start, 0, textLength);
  return { start: first, end: integer(end, first, textLength), direction, scrollTop: integer(scrollTop, 0, 1000000),
    anchorOffset: anchorOffset === null ? null : integer(anchorOffset, -1000000, 1000000) };
}

export function storedEditorPosition(request: ClassroomEditorPosition | null | undefined,
  nextText: string, priorText: string, prior: ClassroomEditorPosition | null) {
  const position = request === undefined && nextText === priorText ? prior : request;
  return position ? JSON.stringify(position) : null;
}

function calendarDate(value: unknown) {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) throw invalid();
  const date = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== value) throw invalid();
  return value;
}

function assignmentRubric(input: unknown): RubricCriterion[] {
  if (!Array.isArray(input) || input.length > 12) throw invalid();
  const rows = input.map(value => {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(value).sort().join(',') !== 'description,id,label,maxPoints') throw invalid();
    return { id: classroomId(value.id), label: text(value.label, 120, false),
      description: text(value.description, 800, true), maxPoints: integer(value.maxPoints, 1, 10000) };
  });
  if (new Set(rows.map(row => row.id)).size !== rows.length || Buffer.byteLength(JSON.stringify(rows)) > 12000) throw invalid();
  return rows;
}

export function completeRubric(rubric: RubricCriterion[], maxPoints: number) {
  return !rubric.length || rubric.every(criterion => criterion.label) &&
    new Set(rubric.map(criterion => criterion.label.toLowerCase())).size === rubric.length &&
    rubric.reduce((total, criterion) => total + criterion.maxPoints, 0) === maxPoints;
}

function assessmentScores(input: unknown): RubricScore[] {
  if (!Array.isArray(input) || input.length > 12) throw invalid();
  const rows = input.map(value => {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(value).sort().join(',') !== 'criterionId,points') throw invalid();
    return { criterionId: classroomId(value.criterionId), points: integer(value.points, 0, 10000) };
  });
  if (new Set(rows.map(row => row.criterionId)).size !== rows.length) throw invalid();
  return rows;
}

function practiceQuestions(input: unknown): PracticeQuestion[] {
  if (!Array.isArray(input) || input.length > 8) throw invalid();
  const rows = input.map(value => {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(value).sort().join(',') !== 'answerIndex,explanation,id,options,prompt' ||
        !Array.isArray(value.options) || value.options.length < 2 || value.options.length > 4) throw invalid();
    return { id: classroomId(value.id), prompt: text(value.prompt, 180, false),
      options: value.options.map((choice: unknown) => text(choice, 100, false)),
      answerIndex: value.answerIndex === null ? null : integer(value.answerIndex, 0, value.options.length - 1),
      explanation: text(value.explanation, 800, true) };
  });
  if (new Set(rows.map(row => row.id)).size !== rows.length || Buffer.byteLength(JSON.stringify(rows)) > 12000) throw invalid();
  return rows;
}

export function completePracticeQuestions(questions: PracticeQuestion[]) {
  return questions.every(question => question.prompt && question.answerIndex !== null && question.options.every(Boolean) &&
    new Set(question.options.map(option => option.toLowerCase())).size === question.options.length);
}

export function writtenQuestions(input: unknown): WrittenQuestion[] {
  if (!Array.isArray(input) || input.length > 10) throw invalid();
  const checks = input.map(row => {
    if (!row || Object.keys(row).sort().join(',') !== 'id,prompt') throw invalid();
    text(row.prompt, 500, false);
    return { id: classroomId(row.id), prompt: row.prompt as string };
  });
  if (new Set(checks.map(check => check.id)).size !== checks.length) throw invalid();
  return checks;
}

export function writtenResponses(input: unknown): WrittenResponse[] {
  if (!Array.isArray(input) || input.length > 10) throw invalid();
  const responses = input.map(row => {
    if (!row || Object.keys(row).sort().join(',') !== 'questionId,text') throw invalid();
    return { questionId: classroomId(row.questionId), text: text(row.text, 12000, true) };
  });
  if (new Set(responses.map(row => row.questionId)).size !== responses.length ||
      Buffer.byteLength(JSON.stringify(responses)) > 12000) throw invalid();
  return responses;
}

export function classroomVersion(value: unknown) {
  if (value === undefined) return null;
  if (typeof value !== 'string' || !/^[1-9]\d{0,9}$/.test(value)) throw invalid();
  return integer(Number(value), 1);
}

export function submissionHistoryQuery(query: Record<string, unknown>) {
  if (Object.keys(query).some(key => key !== 'beforeRevision' && key !== 'currentRevision')) throw invalid();
  const beforeRevision = classroomVersion(query.beforeRevision);
  const currentRevision = classroomVersion(query.currentRevision);
  if (beforeRevision === null || currentRevision === null || beforeRevision < 2 || beforeRevision > currentRevision) throw invalid();
  return { beforeRevision, currentRevision };
}

export function classroomStudyVersion(query: Record<string, unknown>) {
  if (Object.keys(query).some(key => key !== 'assignmentVersion')) throw invalid();
  return classroomVersion(query.assignmentVersion);
}

export function studyPosition(value: unknown) {
  const optional = optionalFields(value, ['editorPosition']);
  const { row, commandId } = command(value, ['assignmentVersion', 'expectedRevision', 'question', 'mode', 'position', 'choice', ...optional]);
  if (row.mode !== 'question' && row.mode !== 'practice') throw invalid();
  const question = text(row.question, 8000, true);
  return { commandId, assignmentVersion: integer(row.assignmentVersion, 1), expectedRevision: integer(row.expectedRevision, 0),
    question, mode: row.mode, position: integer(row.position, 0, 7),
    choice: row.choice === null ? null : integer(row.choice, 0, 3),
    ...(optional.length && { editorPosition: editorPosition(row.editorPosition, question.length) }) };
}

export function studyGuide(value: unknown) {
  const { row, commandId } = command(value, ['assignmentVersion', 'expectedRevision']);
  return { commandId, assignmentVersion: integer(row.assignmentVersion, 1), expectedRevision: integer(row.expectedRevision, 0) };
}

export function studyAttempt(value: unknown) {
  const { row, commandId } = command(value, ['assignmentVersion', 'expectedRevision', 'position', 'round']);
  return { commandId, assignmentVersion: integer(row.assignmentVersion, 1), expectedRevision: integer(row.expectedRevision, 1),
    position: integer(row.position, 0, 7), round: integer(row.round, 0) };
}

function gradebookStatus(value: unknown): GradebookStatus {
  if (!gradebookStatuses.includes(value as GradebookStatus)) throw invalid();
  return value as GradebookStatus;
}

export function gradebookQuery(query: Record<string, unknown>) {
  if (Object.keys(query).some(key => !['after', 'status', 'filterAssignment'].includes(key))) throw invalid();
  return { after: query.after === undefined ? null : classroomId(query.after),
    explicit: query.status !== undefined || query.filterAssignment !== undefined,
    status: query.status === undefined ? 'all' as const : gradebookStatus(query.status),
    assignmentId: query.filterAssignment === undefined ? null : classroomId(query.filterAssignment) };
}

export function learnerDirectoryQuery(query: Record<string, unknown>) {
  if (Object.keys(query).some(key => !['class', 'q', 'after'].includes(key))) throw invalid();
  return { classId: query.class === undefined ? null : classroomId(query.class),
    query: query.q === undefined ? '' : text(query.q, 100, false),
    after: query.after === undefined ? null : classroomId(query.after) };
}

function postText(value: unknown, max: number) {
  const message = text(value, max * 4, true, true).trim();
  if (message.length > max) throw invalid();
  return message;
}

export function newAnnouncement(value: unknown) {
  const { row, commandId } = command(value, ['message', 'publishAt']);
  const publishAt = row.publishAt;
  if (publishAt !== null && (typeof publishAt !== 'string' || !Number.isFinite(Date.parse(publishAt)) ||
      new Date(publishAt).toISOString() !== publishAt)) throw invalid();
  return { commandId, message: postText(row.message, 1500), publishAt: typeof publishAt === 'string' ? publishAt : null };
}

export function changeAnnouncement(value: unknown) {
  const { row, commandId } = command(value, ['action', 'expectedRevision', 'replyId', 'message']);
  const action = row.action;
  if (action !== 'remove' && action !== 'move' && action !== 'undoMove' &&
      action !== 'reply' && action !== 'editReply' && action !== 'removeReply') throw invalid();
  const existing = action === 'editReply' || action === 'removeReply';
  const writing = action === 'reply' || action === 'editReply';
  if ((!existing && row.replyId !== null) || (!writing && row.message !== null)) throw invalid();
  return { commandId, action, expectedRevision: integer(row.expectedRevision, 1),
    replyId: existing ? classroomId(row.replyId) : null, message: writing ? postText(row.message, 500) : null };
}

export function teacherComments(value: unknown) {
  const { row, commandId } = command(value, ['comments', 'expectedRevision']);
  if (!Array.isArray(row.comments) || row.comments.length > 24) throw invalid();
  const comments = row.comments.map(item => text(item, 240, false, true));
  if (new Set(comments).size !== comments.length) throw invalid();
  return { commandId, comments, expectedRevision: integer(row.expectedRevision, 0) };
}

export function reviewQueueQuery(query: Record<string, unknown>) {
  if (Object.keys(query).some(key => !['learner', 'filterAssignment', 'after', 'reviewed'].includes(key)) ||
      (query.reviewed !== undefined && query.reviewed !== '1')) throw invalid();
  let after: { submissionId: string; revision: number } | null = null;
  if (query.after !== undefined) {
    if (typeof query.after !== 'string') throw invalid();
    const [id, revision, extra] = query.after.split('.');
    if (extra !== undefined || !/^[1-9]\d{0,9}$/.test(revision ?? '')) throw invalid();
    after = { submissionId: classroomId(id), revision: integer(Number(revision), 1) };
  }
  return { reviewed: query.reviewed === '1', learnerId: query.learner === undefined ? null : classroomId(query.learner),
    assignmentId: query.filterAssignment === undefined ? null : classroomId(query.filterAssignment),
    after };
}

export function workMark(value: unknown) {
  const { commandId, row } = command(value, ['enrollmentId', 'expectedRevision', 'status']);
  if (row.status !== 'missing' && row.status !== 'excused' && row.status !== null) throw invalid();
  return { commandId, enrollmentId: classroomId(row.enrollmentId), expectedRevision: integer(row.expectedRevision, 0),
    status: row.status as 'missing' | 'excused' | null };
}

export function gradebookPreference(value: unknown) {
  const { row, commandId } = command(value, ['expectedRevision', 'status', 'assignmentId']);
  return { commandId, expectedRevision: integer(row.expectedRevision, 0),
    status: gradebookStatus(row.status), assignmentId: row.assignmentId === null ? null : classroomId(row.assignmentId) };
}

function classCode(value: unknown) {
  if (typeof value !== 'string' || !/^\d{8}$/.test(value.trim())) throw invalid();
  return value.trim();
}

function classroomDevice(value: unknown): ClassroomDevice {
  if (value === undefined) return 'laptop';
  if (typeof value !== 'string' || !classroomDevices.includes(value as ClassroomDevice)) throw invalid();
  return value as ClassroomDevice;
}

export function manageClassroom(value: unknown) {
  const { commandId, row } = command(value, ['action', 'expectedRevision', ...optionalFields(value, ['name', 'subject'])]);
  const { action } = row;
  const expectedRevision = integer(row.expectedRevision, 0);
  if (action === 'edit' || action === 'copy') {
    return { commandId, expectedRevision, action, name: text(row.name, 100, false, true), subject: text(row.subject, 100, false) } as const;
  }
  if ('name' in row || 'subject' in row || (action !== 'mute' && action !== 'unmute' && action !== 'first' && action !== 'last' && action !== 'trash' && action !== 'archive' && action !== 'restore')) throw invalid();
  return { commandId, expectedRevision, action } as const;
}

export function createClassroom(value: unknown) {
  const optional = optionalFields(value, ['device']);
  const { row, commandId } = command(value, ['name', 'subject', ...optional]);
  return { commandId, name: text(row.name, 100, false, true), subject: text(row.subject, 100, false),
    device: classroomDevice(row.device) };
}

// Only small JPEG crops. Canvas encoders may include an ICC color profile.
function coverPhoto(value: unknown) {
  if (value === undefined || value === '') return '';
  if (typeof value !== 'string' || value.length > 16000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) throw invalid();
  const bytes = Buffer.from(value.slice('data:image/jpeg;base64,'.length), 'base64');
  if (bytes.length < 20 || bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) throw invalid();
  let frame = false;
  for (let offset = 2; offset + 4 <= bytes.length;) {
    const marker = bytes.readUInt16BE(offset);
    const size = bytes.readUInt16BE(offset + 2);
    if (size < 2 || offset + size + 2 > bytes.length) throw invalid();
    if (marker === 0xffda && frame) return value;
    if (marker === 0xffc0 || marker === 0xffc2) {
      if (frame || size < 8) throw invalid();
      const height = bytes.readUInt16BE(offset + 5);
      const width = bytes.readUInt16BE(offset + 7);
      if (!width || !height || width > 250 || height > 315 || width * 126 !== height * 100) throw invalid();
      frame = true;
    } else if (marker === 0xffe2) {
      if (size > 4096 || bytes.toString('ascii', offset + 4, offset + 16) !== 'ICC_PROFILE\0') throw invalid();
    } else if (![0xffe0, 0xffdb, 0xffc4, 0xffdd, 0xffee].includes(marker)) throw invalid();
    offset += size + 2;
  }
  throw invalid();
}

export function classroomCover(value: unknown) {
  const { row, commandId } = command(value, ['design', 'tint', 'expectedRevision', ...optionalFields(value, ['photo'])]);
  const { design, tint } = row;
  if (typeof design !== 'string' || !['auto', 'book', 'physics', 'mathematics', 'biology', 'language', 'chemistry', 'history'].includes(design) ||
      typeof tint !== 'string' || !['auto', 'blue', 'purple', 'green', 'orange'].includes(tint)) throw invalid();
  return { commandId, design, tint, photo: coverPhoto(row.photo), expectedRevision: integer(row.expectedRevision, 0) };
}

export function classroomCodeChange(value: unknown) {
  const { row, commandId } = command(value, ['action', 'expectedRevision']);
  if (row.action !== 'reset' && row.action !== 'disable' && row.action !== 'enable') throw invalid();
  return { commandId, action: row.action, expectedRevision: integer(row.expectedRevision, 0) };
}

export function joinClassroom(value: unknown) {
  const optional = optionalFields(value, ['device']);
  const { row, commandId } = command(value, ['code', ...optional]);
  return { commandId, code: classCode(row.code), device: classroomDevice(row.device) };
}

export function joinApproval(value: unknown) {
  const { row, commandId } = command(value, ['enrollmentIds']);
  const { enrollmentIds } = row;
  // Keep even a multi-page review within the 24 KiB request limit.
  if (!Array.isArray(enrollmentIds) || !enrollmentIds.length || enrollmentIds.length > 500 ||
      new Set(enrollmentIds).size !== enrollmentIds.length) throw invalid();
  return { commandId, enrollmentIds: Object.freeze(enrollmentIds.map(classroomId).sort()) };
}

export function classroomReceipt(value: unknown) {
  const { commandId } = command(value, []);
  return { commandId };
}

export type AssignmentMaterial = { kind: 'link' | 'note' | 'file'; title: string; content: string };

// Never fetch third-party content. A link is opened explicitly by the recipient.
// Imported documents are stored and rendered as plain text, never as HTML.
export function assignmentMaterials(value: unknown): AssignmentMaterial[] {
  if (!Array.isArray(value) || value.length > 6) throw invalid();
  const rows = value.map((item): AssignmentMaterial => {
    if (!item || typeof item !== 'object' || Array.isArray(item) ||
        Object.keys(item).sort().join(',') !== 'content,kind,title') throw invalid();
    const title = text(item.title, 100, false, true);
    if (item.kind === 'note') return { kind: 'note', title, content: text(item.content, 12000, true, true) };
    // Only the immutable ID and a public classroom label. Never accept a URL,
    // a share token or an embedded copy for a restricted original.
    if (item.kind === 'file') return { kind: 'file', title, content: classroomId(item.content) };
    if (item.kind !== 'link') throw invalid();
    const content = text(item.content, 2048, false, true);
    let url: URL;
    try { url = new URL(content); } catch { throw invalid(); }
    if (url.protocol !== 'https:' || url.username || url.password || url.href !== content ||
        !url.hostname.includes('.') || /[\s\\]/u.test(content)) throw invalid();
    return { kind: 'link', title, content };
  });
  if (Buffer.byteLength(JSON.stringify(rows)) > 24000 || new Set(rows.map(row => row.content)).size !== rows.length) throw invalid();
  return rows;
}

export type AssignmentPlan = {
  recipients: string[]; topic: string; dueTime: string | null; releaseAt: string | null;
};

export function assignmentPlan(value: unknown): AssignmentPlan {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).sort().join(',') !== 'dueTime,recipients,releaseAt,topic') throw invalid();
  const { recipients, topic, dueTime, releaseAt } = value as Record<string, unknown>;
  if (!Array.isArray(recipients) || recipients.length > 200 || new Set(recipients).size !== recipients.length) throw invalid();
  const time = dueTime === null ? null : text(dueTime, 90, false, true);
  if (time !== null) {
    if (!/^([01]\d|2[0-3]):[0-5]\d [a-zA-Z_0-9+./-]+$/.test(time)) throw invalid();
    try { new Intl.DateTimeFormat('en', { timeZone: time.slice(6) }); } catch { throw invalid(); }
  }
  const release = releaseAt === null ? null : text(releaseAt, 24, false, true);
  if (release !== null && (!/^[1-9]\d{3}-/.test(release) || !Number.isFinite(Date.parse(release)) ||
      new Date(release).toISOString() !== release)) throw invalid();
  return { recipients: recipients.map(classroomId).sort(), topic: text(topic, 80, false), dueTime: time, releaseAt: release };
}

export function assignmentDraft(value: unknown, create = false) {
  const optional = optionalFields(value, ['practice', 'curriculum', 'dueDate', 'rubric', 'checks', 'materials', 'plan']);
  const fields = ['title', 'instructions', 'maxPoints', ...optional];
  const { row, commandId } = command(value, create ? fields : [...fields, 'expectedRevision']);
  return {
    commandId, title: text(row.title, 180, false, true), instructions: text(row.instructions, 12000, true),
    maxPoints: integer(row.maxPoints, 1, 10000), expectedRevision: create ? 0 : integer(row.expectedRevision, 1),
    ...(optional.includes('practice') && { practice: practiceQuestions(row.practice) }),
    ...(optional.includes('curriculum') && { curriculum: curriculumReference(row.curriculum) }),
    ...(optional.includes('plan') && { plan: assignmentPlan(row.plan) }),
    ...(optional.includes('materials') && { materials: assignmentMaterials(row.materials) }),
    ...(optional.includes('dueDate') && { dueDate: calendarDate(row.dueDate) }),
    ...(optional.includes('rubric') && { rubric: assignmentRubric(row.rubric) }),
    ...(optional.includes('checks') && { checks: writtenQuestions(row.checks) }),
  };
}

export function assignmentPublish(value: unknown) {
  const { row, commandId } = command(value, ['expectedRevision']);
  return { commandId, expectedRevision: integer(row.expectedRevision, 1) };
}

export function assignmentLifecycle(value: unknown) {
  const { row, commandId } = command(value, ['action', 'expectedRevision', 'expectedVersion']);
  const { action } = row;
  if (action !== 'close' && action !== 'archive' && action !== 'restore' && action !== 'reopen') throw invalid();
  return { commandId, action, expectedRevision: integer(row.expectedRevision, 0), expectedVersion: integer(row.expectedVersion, 1) } as const;
}

export function preparationDraft(value: unknown, create = false) {
  const optional = optionalFields(value, ['checks']);
  const fields = ['title', 'instructions', 'curriculum', 'editorPosition', ...optional];
  const { row, commandId } = command(value, create ? fields : [...fields, 'expectedRevision']);
  const instructions = text(row.instructions, 12000, true);
  return { commandId, expectedRevision: create ? 0 : integer(row.expectedRevision, 1),
    title: text(row.title, 180, false, true), instructions, curriculum: curriculumReference(row.curriculum),
    editorPosition: editorPosition(row.editorPosition, instructions.length) ?? null,
    ...(optional.includes('checks') && { checks: writtenQuestions(row.checks) }) };
}

export function preparationAssignment(value: unknown) {
  const { row, commandId } = command(value, ['classId', 'expectedRevision']);
  return { commandId, classId: classroomId(row.classId), expectedRevision: integer(row.expectedRevision, 1) };
}

export const classroomAnswer = (value: unknown) => text(value, 12000, true);

export function workDraft(value: unknown) {
  const optional = optionalFields(value, ['editorPosition', 'responses', 'responsePosition']);
  const { row, commandId } = command(value, ['expectedRevision', 'answer', 'step', ...optional]);
  if (!steps.includes(row.step as ClassroomStep)) throw invalid();
  const answer = classroomAnswer(row.answer);
  const responses = optional.includes('responses') ? writtenResponses(row.responses) : undefined;
  let responsePosition: WrittenResponsePosition | undefined;
  if (optional.includes('responsePosition')) {
    const value = row.responsePosition;
    if (!responses || optional.includes('editorPosition') || !value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
    const { questionId, ...offsets } = value as Record<string, unknown>;
    const question = classroomId(questionId);
    const position = editorPosition(offsets, responses.find(response => response.questionId === question)?.text.length ?? 0);
    if (!position) throw invalid();
    responsePosition = { questionId: question, ...position };
  }
  return { commandId, expectedRevision: integer(row.expectedRevision, 1), answer, step: row.step as ClassroomStep,
    ...(optional.includes('editorPosition') && { editorPosition: editorPosition(row.editorPosition, answer.length) }),
    ...(responses && { responses }), ...(responsePosition && { responsePosition }) };
}

export function reviewDraft(value: unknown) {
  const optional = optionalFields(value, ['rubricScores', 'editorPosition']);
  const { row, commandId } = command(value, ['submissionRevision', 'expectedRevision', 'feedback', 'points', ...optional]);
  const feedback = text(row.feedback, 6000, true);
  return { commandId, submissionRevision: integer(row.submissionRevision, 1), expectedRevision: integer(row.expectedRevision, 0),
    feedback, points: row.points === null ? null : integer(row.points, 0, 10000),
    ...(optional.includes('rubricScores') && { rubricScores: assessmentScores(row.rubricScores) }),
    ...(optional.includes('editorPosition') && { editorPosition: editorPosition(row.editorPosition, feedback.length) }) };
}

export function releaseReview(value: unknown) {
  const { row, commandId } = command(value, ['submissionRevision', 'expectedRevision']);
  return { commandId, submissionRevision: integer(row.submissionRevision, 1), expectedRevision: integer(row.expectedRevision, 1) };
}

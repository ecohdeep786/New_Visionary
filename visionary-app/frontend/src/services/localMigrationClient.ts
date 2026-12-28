import type { DeviceCareerDirectionReview, DeviceClassroomSubmissionReview, DeviceClassworkReview, DeviceClassworkStudyReview, DeviceCurriculumDraft, DeviceCurriculumReview, DeviceGuideReview, DeviceLessonReview, DeviceMentorRecord, DeviceMentorReview, DevicePlanDeferralReview, DevicePreparationReview, DeviceProjectReview, DeviceSeatRequestReview, DeviceStageRecord, DeviceStageReview, DeviceTeacherReview, EarlierClassroomStudy } from './localMigrationService.ts';
import { writtenResponseValues, type WrittenResponse } from './classroomWrittenQuestions.ts';
import type { TransferredClassroomSubmission } from './legacyClassroomSubmissions.ts';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const projectId = /^prj_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const digestFormat = /^sha256:[a-f0-9]{64}$/;
const encoder = new TextEncoder();
const unconfirmed = () => Object.assign(new Error('Your device transfer could not be confirmed.'), { status: 503 });
const id = (value: unknown, format: RegExp): value is string => typeof value === 'string' && format.test(value);
const date = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
const count = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 40;
const record = (value: unknown): Record<string, unknown> => {
 if (!value || typeof value !== 'object' || Array.isArray(value)) throw unconfirmed();
 return value as Record<string, unknown>;
};

async function digest(value: unknown) {
 const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(value)));
 return 'sha256:' + Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function commandId(scope: unknown[]) {
 const hex = (await digest(scope)).slice(7);
 return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

type ClassworkMatch = { id: string; classId: string; assignmentVersion: number; title: string; importedFingerprint?: string; writtenSourceFingerprint?: string };
type ClassworkRecord = Omit<DeviceClassworkReview['rows'][number], 'written'> & Pick<ClassworkMatch, 'classId' | 'assignmentVersion'> &
 { writtenSourceFingerprint?: string; responses?: WrittenResponse[] };
type MatchedClasswork = { sourceWorkspaceId: string; rows: ClassworkRecord[] };
type MatchedSubmissions = { sourceWorkspaceId: string; rows: TransferredClassroomSubmission[] };
type ClassworkLink = Pick<ClassworkMatch, 'classId'> & { assignmentId: string; submissionId: string };
type TeacherReviewRecord = DeviceTeacherReview['rows'][number] & Pick<ClassworkMatch, 'classId' | 'assignmentVersion'>;
type MatchedTeacherReviews = { sourceWorkspaceId: string; rows: TeacherReviewRecord[] };

type SeatRecord = DeviceSeatRequestReview['rows'][number];
type MatchedSeatRequests = { sourceWorkspaceId: string; rows: SeatRecord[] };
type TransferBatch = { kind: 'learningUnits'; rows: DeviceLessonReview['rows'] }
 | { kind: 'projectDrafts'; rows: DeviceProjectReview['rows'] }
 | { kind: 'guideConversations'; rows: DeviceGuideReview['rows'] }
 | { kind: 'classworkDrafts'; rows: ClassworkRecord[] }
 | { kind: 'classworkStudies'; rows: EarlierClassroomStudy[] }
 | { kind: 'classworkSubmissions'; rows: TransferredClassroomSubmission[] }
 | { kind: 'reviewDrafts'; rows: TeacherReviewRecord[] }
 | { kind: 'seatRequests'; rows: SeatRecord[] }
 | { kind: 'preparationDrafts'; rows: DevicePreparationReview['rows'] }
 | { kind: 'planDeferrals'; rows: DevicePlanDeferralReview['rows'] }
 | { kind: 'stageRecords'; rows: DeviceStageRecord[] }
 | { kind: 'mentorRecords'; rows: DeviceMentorRecord[] }
 | { kind: 'curriculumDrafts'; rows: DeviceCurriculumDraft[] }
 | { kind: 'careerDirections'; rows: DeviceCareerDirectionReview['rows'] };

export async function prepareDeviceTransfer(review: DeviceLessonReview | null, uid: string, targetWorkspaceId: string, role: string,
 projectReview?: DeviceProjectReview, guideReview?: DeviceGuideReview, classworkReview?: MatchedClasswork, studyReview?: DeviceClassworkStudyReview,
 teacherReview?: MatchedTeacherReviews, seatReview?: MatchedSeatRequests, preparationReview?: DevicePreparationReview,
 deferralReview?: DevicePlanDeferralReview, stageReview?: DeviceStageReview, mentorReview?: DeviceMentorReview, curriculumReview?: DeviceCurriculumReview,
 directionReview?: DeviceCareerDirectionReview, submissionReview?: MatchedSubmissions) {
 const sourceWorkspaceId = review?.sourceWorkspaceId ?? teacherReview?.sourceWorkspaceId ?? seatReview?.sourceWorkspaceId ?? preparationReview?.sourceWorkspaceId ??
   deferralReview?.sourceWorkspaceId ?? stageReview?.sourceWorkspaceId ?? mentorReview?.sourceWorkspaceId ?? curriculumReview?.sourceWorkspaceId ??
   directionReview?.sourceWorkspaceId ?? submissionReview?.sourceWorkspaceId;
 if (!sourceWorkspaceId) return null;
 const target = { sourceWorkspaceId, targetWorkspaceId, role };
 if ([projectReview, guideReview, classworkReview, studyReview, teacherReview, seatReview, preparationReview, deferralReview, stageReview,
   mentorReview, curriculumReview, directionReview, submissionReview].some(source => source && target.sourceWorkspaceId !== source.sourceWorkspaceId)) throw unconfirmed();
 const earlierLessons = review?.rows ?? [];
 const lessonBatches: DeviceLessonReview['rows'][] = [];
 for (const lesson of earlierLessons) {
   const batch = lessonBatches.at(-1);
   if (!batch || batch.length === 5 || encoder.encode(JSON.stringify([...batch, lesson])).length > 16_000) {
     if (lessonBatches.length === 8) break;
     lessonBatches.push([lesson]);
   } else batch.push(lesson);
 }
 const projects = projectReview?.rows.slice(0, 8 - lessonBatches.length) ?? [];
 const conversations = guideReview?.rows.slice(0, 8 - lessonBatches.length - projects.length) ?? [];
 const classwork = classworkReview?.rows.slice(0, 8 - lessonBatches.length - projects.length - conversations.length) ?? [];
 const studies = studyReview?.rows.slice(0, 8 - lessonBatches.length - projects.length - conversations.length - classwork.length) ?? [];
 const submissions = submissionReview?.rows.slice(0, 8 - lessonBatches.length - projects.length - conversations.length - classwork.length - studies.length) ?? [];
 const reviews = teacherReview?.rows.slice(0, 8) ?? [];
 const seats = seatReview?.rows.slice(0, 8) ?? [];
 const preparations = preparationReview?.rows.slice(0, 8 - reviews.length) ?? [];
 const available = 8 - lessonBatches.length - projects.length - conversations.length - classwork.length -
   studies.length - submissions.length - reviews.length - seats.length - preparations.length;
 const deferrals = deferralReview?.rows.slice(0, Math.max(0, available) * 5) ?? [];
 const stages = stageReview?.rows.slice(0, Math.max(0, available - Math.ceil(deferrals.length / 5)) * 5) ?? [];
 const mentor = mentorReview?.rows.slice(0, Math.max(0, available - Math.ceil(deferrals.length / 5) - Math.ceil(stages.length / 5)) * 5) ?? [];
 const curriculum = curriculumReview?.rows.slice(0, Math.max(0,
   available - Math.ceil(deferrals.length / 5) - Math.ceil(stages.length / 5) - Math.ceil(mentor.length / 5)) * 5) ?? [];
 const directions = directionReview?.rows.slice(0, Math.max(0,
   available - Math.ceil(deferrals.length / 5) - Math.ceil(stages.length / 5) - Math.ceil(mentor.length / 5) - Math.ceil(curriculum.length / 5))) ?? [];
 const batches: TransferBatch[] = [
   ...lessonBatches.map(rows => ({ kind: 'learningUnits' as const, rows })),
   ...projects.map(row => ({ kind: 'projectDrafts' as const, rows: [row] })),
   ...conversations.map(row => ({ kind: 'guideConversations' as const, rows: [row] })),
   ...classwork.map(row => ({ kind: 'classworkDrafts' as const, rows: [row] })),
   ...studies.map(row => ({ kind: 'classworkStudies' as const, rows: [row] })),
   ...submissions.map(row => ({ kind: 'classworkSubmissions' as const, rows: [row] })),
   ...reviews.map(row => ({ kind: 'reviewDrafts' as const, rows: [row] })),
   ...seats.map(row => ({ kind: 'seatRequests' as const, rows: [row] })),
   ...preparations.map(row => ({ kind: 'preparationDrafts' as const, rows: [row] })),
 ];
 for (let offset = 0; offset < deferrals.length; offset += 5) {
   batches.push({ kind: 'planDeferrals', rows: deferrals.slice(offset, offset + 5) });
 }
 for (let offset = 0; offset < stages.length; offset += 5) {
   batches.push({ kind: 'stageRecords', rows: stages.slice(offset, offset + 5) });
 }
 for (let offset = 0; offset < mentor.length; offset += 5) {
   batches.push({ kind: 'mentorRecords', rows: mentor.slice(offset, offset + 5) });
 }
 for (let offset = 0; offset < curriculum.length; offset += 5) {
   batches.push({ kind: 'curriculumDrafts', rows: curriculum.slice(offset, offset + 5) });
 }
 for (const direction of directions) batches.push({ kind: 'careerDirections', rows: [direction] });
 if (!batches.length) return null;
 const manifest = await Promise.all(batches.map(async ({ kind, rows }, batchIndex) => ({
   batchIndex, digest: await digest(rows), count: rows.length, ...(kind === 'learningUnits' ? {} : { kind }),
 })));
 const lessons = lessonBatches.flat();
 const fingerprints = new Map(await Promise.all(lessons.map(async lesson => [lesson.id, await digest(lesson)] as const)));
 const sourceDigest = await digest([1, uid, target, manifest]);
 return { target, sourceDigest, manifest, batches, lessons, projects, conversations, classwork, studies, reviews, seats, preparations,
   deferrals, stages, mentor, curriculum, directions, submissions, fingerprints,
   remainingLessons: earlierLessons.length - lessons.length, remainingProjects: (projectReview?.rows.length ?? 0) - projects.length,
   remainingConversations: (guideReview?.rows.length ?? 0) - conversations.length,
   remainingClasswork: (classworkReview?.rows.length ?? 0) - classwork.length,
   remainingStudies: (studyReview?.rows.length ?? 0) - studies.length,
   remainingSubmissions: (submissionReview?.rows.length ?? 0) - submissions.length,
   remainingReviews: (teacherReview?.rows.length ?? 0) - reviews.length,
   remainingSeats: (seatReview?.rows.length ?? 0) - seats.length,
   remainingPreparations: (preparationReview?.rows.length ?? 0) - preparations.length,
   remainingDeferrals: (deferralReview?.rows.length ?? 0) - deferrals.length,
   remainingStages: (stageReview?.rows.length ?? 0) - stages.length,
   remainingMentorRecords: (mentorReview?.rows.length ?? 0) - mentor.length,
   remainingCurriculumDrafts: (curriculumReview?.rows.length ?? 0) - curriculum.length,
   remainingDirections: (directionReview?.rows.length ?? 0) - directions.length };
}

type CurriculumSelection = { draft?: string; after?: string };
type CurriculumDraftView = DeviceCurriculumDraft & { revision: number; updatedAt: string };

export function curriculumDraftSelection(params: URLSearchParams): CurriculumSelection & { invalid: boolean } {
 const draft = params.get('draft') ?? undefined;
 const after = params.get('after') ?? undefined;
 return { draft, after, invalid: draft !== undefined && !id(draft, uuid) || after !== undefined && !id(after, uuid) ||
   draft !== undefined && after !== undefined || params.getAll('draft').length > 1 || params.getAll('after').length > 1 };
}

export function curriculumDraftLink({ draft, after }: CurriculumSelection = {}) {
 return '/dashboard/learn?' + new URLSearchParams({ view: 'earlier-outlines', ...(draft ? { draft } : after ? { after } : {}) });
}

function curriculumDraftView(input: unknown): CurriculumDraftView {
 const { id: draft, revision, updatedAt, selection: context, labels: titles, recordedAt, mappedConcept } = record(input);
 const { board, classLevel, subject } = record(context);
 const { chapter, topic, concept } = record(titles);
 const label = (value: unknown, limit: number): value is string =>
   typeof value === 'string' && Boolean(value.trim()) && value.length <= limit;
 if (!id(draft, uuid) || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1 ||
     !date(updatedAt) || !date(recordedAt) || !label(board, 100) || !label(classLevel, 100) || !label(subject, 100) ||
     !label(chapter, 120) || !label(topic, 120) || !label(concept, 120) ||
     mappedConcept !== undefined && !id(mappedConcept, /^[A-Za-z0-9:._~-]{1,180}$/)) throw unconfirmed();
 return { id: draft, revision, updatedAt, selection: { board, classLevel, subject }, labels: { chapter, topic, concept }, recordedAt,
   ...(typeof mappedConcept === 'string' && { mappedConcept }) };
}

const mentorKinds = ['evidence','event','memory'] as const;
type MentorKind = typeof mentorKinds[number];
type MentorSelection = { after?: string; kind?: MentorKind };
export function mentorHistorySelection(params: URLSearchParams): MentorSelection {
 const kind = mentorKinds.find(value => value === params.get('kind'));
 return { after: params.get('after') || undefined, kind };
}
export function mentorHistoryLink({ after, kind }: MentorSelection = {}) {
 return '/dashboard/personalization?' + new URLSearchParams({ view: 'earlier-mentor', ...(after ? { after } : {}), ...(kind ? { kind } : {}) });
}
function mentorSettingsView(input: unknown) {
 const { restoreEnabled, revision, memoryClearedAt } = record(input);
 if (typeof restoreEnabled !== 'boolean' || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0 ||
     memoryClearedAt !== null && !date(memoryClearedAt)) throw unconfirmed();
 return { restoreEnabled, revision, memoryClearedAt: memoryClearedAt as string | null };
}

export function earlierClassroomStudyLink({ study, after }: { study?: string; after?: string } = {}) {
 const params = new URLSearchParams({ view: 'earlier-study', ...(study ? { study } : after ? { after } : {}) });
 return '/dashboard/classes?' + params;
}

export function earlierClassroomStudySelection(params: URLSearchParams) {
 return { study: params.get('study') ?? undefined, after: params.get('after') ?? undefined };
}

type SubmissionSelection = { record?: string; after?: string };
export function earlierClassroomSubmissionLink({ record, after }: SubmissionSelection = {}) {
 return '/dashboard/classes?' + new URLSearchParams({ view: 'earlier-submissions', ...(record ? { record } : after ? { after } : {}) });
}

export function earlierClassroomSubmissionSelection(params: URLSearchParams): SubmissionSelection {
 return { record: params.get('record') ?? undefined, after: params.get('after') ?? undefined };
}

type SubmissionSummary = { id: string; title: string; importedAt: string; submittedOn: string };
type SavedClassroomSubmission = { id: string; title: string; importedAt: string; fingerprint: string; snapshot: TransferredClassroomSubmission;
 classroom: { id: string; name: string; submitted: { id: string; state: string } | null } | null };
type EarlierSubmissions = { item: SavedClassroomSubmission } | { items: SubmissionSummary[]; nextAfter: string | null };

type StudySummary = { id: string; title: string; attemptCount: number; importedAt: string };
type SavedStudy = { id: string; fingerprint: string; snapshot: EarlierClassroomStudy; importedAt: string };
type EarlierStudies = { item: SavedStudy } | { items: StudySummary[]; nextAfter: string | null };

type TransferPlan = NonNullable<Awaited<ReturnType<typeof prepareDeviceTransfer>>>;
type Transport = (path: string, options: { accountId: string; method?: 'POST'; body?: unknown; signal?: AbortSignal;
 beforeSend: () => void }) => Promise<unknown>;
type ReadLesson = (id: string, signal?: AbortSignal) => Promise<{
 session?: { id: string; status: string; phase: string; revision: number; concept: string; provider: string;
   sourceId: string; sourceVersion: string; criteriaVersion: string };
 question?: { checkId: string; prompt: string; options: string[] };
 imported?: { fingerprint: string; title: string; stage?: string; originalSessionId?: string };
 attachment?: { fingerprint: string; title: string };
 resume?: { revision: number } | null;
}>;

type DeviceLesson = DeviceLessonReview['rows'][number];
type ReadLessonClassroom = (classId: string, signal: AbortSignal) => Promise<{ classId: string; subject: string; name: string }>;
const transferReadDenied = (error: unknown) =>
 Boolean(error && typeof error === 'object' && 'status' in error && [403, 404, 409].includes(Number(error.status)));

async function matchesLinkedLesson(lesson: DeviceLesson, read: ReadLesson, signal: AbortSignal) {
 const { connected, source } = lesson;
 if (!connected || !source) return false;
 try {
   const saved = await read(connected.sessionId, signal);
   const { session, question } = saved;
   if (!session || saved.imported || session.id !== connected.sessionId || session.concept !== lesson.conceptId ||
       session.provider !== source.provider || session.sourceId !== source.sourceId || session.sourceVersion !== source.version ||
       session.criteriaVersion !== source.version || session.revision < connected.teachingRevision) return false;
   if (lesson.stage === 'completed') return true;
   if (saved.attachment?.fingerprint === await digest(lesson) && saved.resume) return true;
   if (saved.resume || session.status !== 'active' || session.revision !== connected.teachingRevision) return false;
   if (lesson.stage === 'explain') return session.phase === 'explain' && lesson.selection === undefined;
   if (lesson.stage === 'practice' || lesson.stage === 'build') return session.phase === 'check_passed' &&
     (lesson.stage === 'practice' || lesson.selection === undefined);
   return session.phase === 'check' && question?.checkId === lesson.question?.id && question?.prompt === lesson.question?.prompt &&
     Boolean(question && lesson.question && JSON.stringify(question.options) === JSON.stringify(lesson.question.options));
 } catch (error) {
   if (transferReadDenied(error)) return false;
   throw error;
 }
}

export async function reconcileDeviceLessons(source: DeviceLessonReview, read: ReadLesson, signal: AbortSignal,
 readClassroom?: ReadLessonClassroom) {
 const rows: DeviceLesson[] = [];
 const classrooms = new Map<string, string>();
 const classroomReads = new Map<string, Promise<Awaited<ReturnType<ReadLessonClassroom>> | null>>();

 async function review(lesson: DeviceLesson) {
   if (lesson.classroom) {
     if (!readClassroom) return null;
     const { id, subject } = lesson.classroom;
     const pending = classroomReads.get(id) ?? readClassroom(id, signal).catch(error => {
       if (transferReadDenied(error)) return null;
       throw error;
     });
     classroomReads.set(id, pending);
     const current = await pending;
     if (current?.classId !== id || current.subject !== subject) return null;
     classrooms.set(id, current.name);
   }
   return !lesson.connected || await matchesLinkedLesson(lesson, read, signal) ? lesson : null;
 }

 for (let start = 0; start < source.rows.length; start += 5) {
   const checked = await Promise.all(source.rows.slice(start, start + 5).map(review));
   signal.throwIfAborted();
   for (const lesson of checked) if (lesson) rows.push(lesson);
 }
 return { ...source, rows, classrooms, blocked: source.blocked + source.rows.length - rows.length };
}
type ProjectDocument = { title: string; body: string; milestones: boolean[]; status: string };
type ProjectVersion = { revisionNo: number; payload: (ProjectDocument & { deviceTextOnly?: never; deviceSavedAt?: string }) |
  { body: string; deviceTextOnly: true; deviceSavedAt: string } };
type ReadProject = (id: string, signal?: AbortSignal, through?: number) => Promise<{
 baseRevision: number;
 base: (ProjectDocument & { deviceSavedAt?: string }) | null;
 draft: (ProjectDocument & { sourceRevision: number }) | null;
 versions?: ProjectVersion[];
}>;
const documentMatches = (received: ProjectDocument | null, expected: ProjectDocument) => Boolean(received &&
  received.title === expected.title && received.body === expected.body && received.status === expected.status &&
  JSON.stringify(received.milestones) === JSON.stringify(expected.milestones));

type ReadClasswork = (submissionId: string, signal: AbortSignal) => Promise<{
 classroom: { classId: string };
 assignment: { assignmentId: string; version: number };
 submission: { submissionId: string; state: string; revision: number };
 draft: { answer: string; step: string; responses?: WrittenResponse[] } | null;
 reviewDraft?: { revision: number; feedback: string; points: number | null; rubricScores: unknown[]; editorPosition: unknown } | null;
}>;

type ReadPreparation = (lessonId: string, signal: AbortSignal) => Promise<{
 id: string;
 draft: { revision: number; value: { title: string; instructions: string; curriculum: unknown; editorPosition: unknown; checks?: unknown } };
}>;

type GuideSource = DeviceGuideReview['rows'][number];
type ReadGuide = (id: string, signal: AbortSignal, before: number | null) => Promise<{
 conversation: { title?: string; createdAt: string; updatedAt: string; archivedAt: string | null };
 draft: { text: string; revision: number } | null;
 turns: { sequence: number; role: string; text: string; createdAt: string; origin?: string }[];
 before: number | null;
}>;

async function verifyGuideCopy(source: GuideSource, id: string, reader: ReadGuide, signal: AbortSignal) {
 let before: number | null = null;
 let end = source.turns.length;
 do {
   const reply = await reader(id, signal, before);
   const { conversation, draft, turns } = reply;
   const start = end - turns.length;
   if (conversation.title !== source.title || conversation.createdAt !== source.createdAt ||
       conversation.updatedAt !== source.updatedAt || conversation.archivedAt ||
       (draft?.text ?? '') !== source.draft || (draft && draft.revision !== 1) ||
       start < 0 || reply.before !== (start > 0 ? start + 1 : null) || (reply.before !== null && !turns.length)) throw unconfirmed();
   if (turns.some((turn, index) => {
     const original = source.turns[start + index];
     return turn.sequence !== start + index + 1 || turn.origin !== 'device' ||
       turn.role !== original.role || turn.text !== original.text || turn.createdAt !== original.createdAt;
   })) throw unconfirmed();
   end = start;
   before = reply.before;
 } while (before !== null);
}

type StageDraftSource = Extract<DeviceStageRecord, { kind: 'draft' }>;
type StageFields = StageDraftSource['fields'];
type StageDraft = { id: string; base: StageDraftSource['base']; fields: StageFields; revision: number };
type StageHistory = Omit<Extract<DeviceStageRecord, { kind: 'transition' }>, 'kind' | 'evidence'> & { verification: 'unverified' };

function stageDraftView(value: unknown): StageDraft {
 const draft = record(value);
 const { base, fields } = draft;
 if (!id(draft.id, uuid) || typeof draft.revision !== 'number' || !Number.isSafeInteger(draft.revision) || draft.revision < 1 ||
     Object.values(record(fields)).length !== 6 || Object.values(record(base)).length !== 6 ||
     !['board', 'classLevel', 'institution', 'stage', 'exam', 'subjectsText'].every(key => typeof record(fields)[key] === 'string')) throw unconfirmed();
 return draft as StageDraft;
}

export function localMigrationClient(accountId: string, workspaceId: string, currentAccount: () => string | undefined, request: Transport) {
 const guard = () => {
   if (currentAccount() !== accountId) throw Object.assign(Error('The signed-in account changed.'), { status: 401 });
 };
 const send = async (path: string, signal?: AbortSignal, body?: unknown) => {
   guard();
   const result = await request(path, { accountId, beforeSend: guard, signal, ...(body === undefined ? {} : { method: 'POST', body }) });
   signal?.throwIfAborted();
   guard();
   const receipt = record(result);
   if (receipt.version !== 1 || receipt.uid !== accountId || receipt.workspaceId !== workspaceId) throw unconfirmed();
   return receipt;
 };
 const transfer = (input: unknown, expectedDigest?: string) => {
   const received = record(input);
   const counts = record(received.counts);
   const lessons = counts.learningUnits;
   const projects = counts.projectDrafts ?? 0;
   const conversations = counts.guideConversations ?? 0;
   const classwork = counts.classworkDrafts ?? 0;
   const studies = counts.classworkStudies ?? 0;
   const submissions = counts.classworkSubmissions ?? 0;
   const reviews = counts.reviewDrafts ?? 0;
   const seats = counts.seatRequests ?? 0;
   const preparations = counts.preparationDrafts ?? 0;
   const deferrals = counts.planDeferrals ?? 0;
   const stages = counts.stageRecords ?? 0;
   const mentor = counts.mentorRecords ?? 0;
   const curriculum = counts.curriculumDrafts ?? 0;
   const directions = counts.careerDirections ?? 0;
   if (received.version !== 1 || received.uid !== accountId || received.workspaceId !== workspaceId ||
       !id(received.migrationId, uuid) || !id(received.sourceDigest, digestFormat) ||
       expectedDigest && received.sourceDigest !== expectedDigest || !date(received.createdAt) ||
       !count(lessons) || !count(projects) || !count(conversations) || !count(classwork) || classwork > 8 ||
       !count(studies) || studies > 8 || !count(submissions) || submissions > 8 || !count(reviews) || reviews > 8 || !count(seats) || seats > 8 || !count(preparations) || preparations + reviews > 8 ||
       !count(deferrals) || !count(stages) || !count(mentor) || !count(curriculum) || !count(directions) || directions > 8) throw unconfirmed();
   const total = lessons + projects + conversations + classwork + studies + submissions + reviews + seats + preparations + deferrals + stages + mentor + curriculum + directions;
   if (total < 1 || total > 40) throw unconfirmed();
   if (received.status === 'complete') {
     if (!id(received.receiptDigest, digestFormat) || !date(received.completedAt)) throw unconfirmed();
   } else if (received.status !== 'in_progress') throw unconfirmed();
   const conversationId = received.conversationId;
   if (conversationId !== undefined && (received.status !== 'complete' || conversations !== 1 || !id(conversationId, uuid))) throw unconfirmed();
   const studyId = received.studyId;
   if (studyId !== undefined && (received.status !== 'complete' || studies !== 1 || !id(studyId, uuid))) throw unconfirmed();
   const preparationId = received.preparationId;
   if (preparationId !== undefined && (received.status !== 'complete' || preparations !== 1 || !id(preparationId, uuid))) throw unconfirmed();
   let review: ClassworkLink | undefined;
   if (received.review !== undefined) {
     const { classId, assignmentId, submissionId } = record(received.review);
     if (received.status !== 'complete' || reviews !== 1 || !id(classId, uuid) || !id(assignmentId, uuid) || !id(submissionId, uuid)) throw unconfirmed();
     review = { classId, assignmentId, submissionId };
   }
   return {
     migrationId: received.migrationId, sourceDigest: received.sourceDigest, status: received.status,
     count: total, lessons, projects, conversations, classwork, studies, submissions, reviews, seats, preparations, deferrals, stages, mentor, curriculum, directions,
     conversationId, studyId, review, preparationId,
     receiptDigest: received.receiptDigest as string | undefined,
   };
 };
 async function status(signal?: AbortSignal, sourceDigest?: string) {
   const params = new URLSearchParams({ workspaceId, ...(sourceDigest ? { sourceDigest } : {}) });
   const result = await send('/status?' + params, signal);
   const supported = result.supported as { projectDrafts?: boolean; savedProjects?: boolean; guideConversations?: boolean; classworkDrafts?: boolean; classworkStudies?: boolean; classworkSubmissions?: boolean;
     reviewDrafts?: boolean; seatRequests?: boolean; preparationDrafts?: boolean; planDeferrals?: boolean; stageRecords?: boolean; curriculumDrafts?: boolean; careerDirections?: boolean } | undefined;
   const currentPlanDay = result.currentPlanDay;
   if (supported?.planDeferrals === true && (typeof currentPlanDay !== 'string' ||
       !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(currentPlanDay) || !date(currentPlanDay) ||
       new Date(currentPlanDay).toISOString().slice(0, 10) !== currentPlanDay)) throw unconfirmed();
   return { current: result.transfer === null ? null : transfer(result.transfer, sourceDigest),
     projectDrafts: supported?.projectDrafts === true, savedProjects: supported?.savedProjects === true,
     guideConversations: supported?.guideConversations === true,
     classworkDrafts: supported?.classworkDrafts === true, classworkStudies: supported?.classworkStudies === true,
     classworkSubmissions: supported?.classworkSubmissions === true, copiedClassworkSubmissions: result.copiedClassworkSubmissions,
     reviewDrafts: supported?.reviewDrafts === true, seatRequests: supported?.seatRequests === true,
     preparationDrafts: supported?.preparationDrafts === true, planDeferrals: supported?.planDeferrals === true,
     currentPlanDay: typeof currentPlanDay === 'string' ? currentPlanDay : undefined,
     copiedPlanDeferrals: result.copiedPlanDeferrals, stageRecords: supported?.stageRecords === true, copiedStageRecords: result.copiedStageRecords,
     curriculumDrafts: supported?.curriculumDrafts === true, copiedCurriculumDrafts: result.copiedCurriculumDrafts,
     careerDirections: supported?.careerDirections === true, copiedCareerDirections: result.copiedCareerDirections,
     mentorSettings: result.mentorSettings === undefined ? undefined : mentorSettingsView(result.mentorSettings),
     mentorClassroomEvidence: result.mentorClassroomEvidence === true, copiedMentorRecords: result.copiedMentorRecords };
 }
 async function curriculumDrafts({ draft, after }: CurriculumSelection, signal?: AbortSignal) {
   const reply = await send('/curriculum-drafts?' + new URLSearchParams({ workspaceId, ...(draft ? { draft } : after ? { after } : {}) }), signal);
   if (draft) {
     const saved = curriculumDraftView(reply.draft);
     if (saved.id !== draft) throw unconfirmed();
     return { draft: saved };
   }
   if (!Array.isArray(reply.items) || reply.items.length > 20 || reply.after !== null && !id(reply.after, uuid)) throw unconfirmed();
   return { items: reply.items.map(curriculumDraftView), after: reply.after as string | null };
 }
 async function saveCurriculumDraft(draft: string, labels: DeviceCurriculumDraft['labels'], commandId: string, expectedRevision: number) {
   const reply = await send('/curriculum-drafts/labels', undefined, { version: 1, workspaceId, draft, labels, commandId, expectedRevision });
   const saved = curriculumDraftView(reply.draft);
   if (saved.id !== draft || saved.revision !== expectedRevision + 1) throw unconfirmed();
   return saved;
 }
 async function mentorHistory({ after, kind }: MentorSelection, signal?: AbortSignal) {
   const reply = await send('/mentor-history?' + new URLSearchParams({ workspaceId, ...(after ? { after } : {}), ...(kind ? { kind } : {}) }), signal);
   if (!Array.isArray(reply.records) || reply.records.length > 20 || reply.after !== null && !id(reply.after, uuid)) throw unconfirmed();
   const records = reply.records.map(input => {
     const row = record(input);
     const detail = record(row.detail);
     if (!id(row.id, uuid) || !mentorKinds.some(value => value === detail.kind) || kind && kind !== detail.kind ||
         !date(detail.at) || typeof detail.id !== 'string') throw unconfirmed();
     const classId = detail.kind === 'evidence' ? detail.classId : undefined;
     let classroom: { id: string; name: string } | null | undefined;
     if (classId !== undefined) {
       if (!id(classId, uuid)) throw unconfirmed();
       if (row.classroom === null) classroom = null;
       else {
         const match = record(row.classroom);
         if (match.id !== classId || typeof match.name !== 'string' || !match.name.trim() || match.name.length > 100) throw unconfirmed();
         classroom = { id: classId, name: match.name };
       }
     } else if (row.classroom !== undefined) throw unconfirmed();
     return { id: row.id, detail: detail as DeviceMentorRecord, classroom };
   });
   return { records, after: typeof reply.after === 'string' ? reply.after : null, settings: mentorSettingsView(reply.settings) };
 }
 async function saveMentorSettings({ version, commandId, expectedRevision, payload }: {
   version: 1; commandId: string; expectedRevision: number; payload: 'allow-restore' | 'stop-restore' | 'clear-memory';
 }) {
   const result = await send('/mentor-history/settings', undefined, { version, workspaceId, commandId, expectedRevision, action: payload });
   const settings = mentorSettingsView(result.settings);
   if (settings.revision !== expectedRevision + 1 || typeof result.replayed !== 'boolean') throw unconfirmed();
   return settings;
 }
 async function reconcileProjects(source: DeviceProjectReview, signal: AbortSignal) {
   const artifacts = [...new Set(source.rows.map(row => row.artifactId))];
   const claims = new Map<string, { earlierEditor: boolean; saved: { fingerprint: string; completed: boolean } | null }>();
   for (let start = 0; start < artifacts.length; start += 12) {
     const requested = new Set(artifacts.slice(start, start + 12));
     const result = await send('/project-preview?' + new URLSearchParams({ workspaceId, artifacts: [...requested].join(',') }), signal);
     if (!Array.isArray(result.projects) || result.projects.length !== requested.size) throw unconfirmed();
     for (const input of result.projects) {
       const match = record(input);
       const saved = match.saved === null ? null : record(match.saved);
       if (typeof match.id !== 'string' || !requested.delete(match.id) || typeof match.earlierEditor !== 'boolean' ||
           saved && (!id(saved.fingerprint, digestFormat) || typeof saved.completed !== 'boolean')) throw unconfirmed();
       claims.set(match.id, { earlierEditor: match.earlierEditor,
         saved: saved && { fingerprint: saved.fingerprint as string, completed: saved.completed as boolean } });
     }
   }
   const retained = new Set(source.retained);
   const rows = [];
   let blocked = source.blocked;
   for (const row of source.rows) {
     const claim = claims.get(row.artifactId);
     if (!claim) throw unconfirmed();
     if (row.history === undefined ? claim.saved !== null
       : claim.earlierEditor || claim.saved &&
         (claim.saved.fingerprint !== await digest(row) || claim.saved.completed && retained.has(row.id))) blocked++;
     else rows.push(row);
   }
   return { ...source, rows, blocked };
 }

 async function reconcileMentorClassrooms(source: DeviceMentorReview, enabled: boolean, signal: AbortSignal) {
   const classIds = [...new Set(source.rows.flatMap(row => row.kind === 'evidence' && row.classId ? [row.classId] : []))];
   const classrooms = new Map<string, string>();
   if (enabled) {
     for (let start = 0; start < classIds.length; start += 40) {
       const remaining = new Set(classIds.slice(start, start + 40));
       const params = new URLSearchParams({ workspaceId, classrooms: [...remaining].join(',') });
       const result = await send('/mentor-classroom-preview?' + params, signal);
       if (!Array.isArray(result.classrooms) || result.classrooms.length > remaining.size) throw unconfirmed();
       for (const input of result.classrooms) {
         const match = record(input);
         if (!id(match.id, uuid) || !remaining.delete(match.id) || typeof match.name !== 'string' ||
             !match.name.trim() || match.name.length > 100) throw unconfirmed();
         classrooms.set(match.id, match.name);
       }
     }
   }
   const rows = source.rows.filter(row => row.kind !== 'evidence' || !row.classId || classrooms.has(row.classId));
   return { ...source, rows, classrooms, retained: source.retained + source.rows.length - rows.length };
 }
 async function stageProfile(after?: string, signal?: AbortSignal) {
   const reply = await send('/stage-profile?' + new URLSearchParams({ workspaceId, ...(after ? { after } : {}) }), signal);
   if (!Array.isArray(reply.transitions) || reply.transitions.length > 20 || (reply.after !== null && !id(reply.after, uuid))) throw unconfirmed();
   const transitions = reply.transitions.map(value => {
     const transition = record(value);
     if (!id(transition.id, uuid) || transition.verification !== 'unverified' || !date(transition.notifiedAt) ||
         typeof transition.reason !== 'string' || typeof transition.state !== 'string' ||
         typeof record(transition.from).classLevel !== 'string' || typeof record(transition.to).classLevel !== 'string') throw unconfirmed();
     const classroom = transition.classroom;
     if (transition.trigger === 'teacher-promotion' && classroom === undefined ||
         transition.trigger !== 'teacher-promotion' && classroom !== undefined) throw unconfirmed();
     if (classroom != null) {
       const match = record(classroom);
       if (!id(match.id, uuid) || typeof match.name !== 'string' || !match.name.trim() || match.name.length > 100) throw unconfirmed();
     }
     return transition as StageHistory & { classroom?: { id: string; name: string } | null };
   });
   return { draft: reply.draft === null ? null : stageDraftView(reply.draft), transitions,
     after: typeof reply.after === 'string' ? reply.after : null };
 }
 async function reconcileStageClassrooms(source: DeviceStageReview, enabled: boolean, signal: AbortSignal) {
   const references = source.rows.flatMap(row => row.kind === 'transition' && row.promotion ? [{ id: row.id, promotion: row.promotion }] : []);
   const classrooms = new Map<string, string>();
   if (enabled) {
     for (let start = 0; start < references.length; start += 40) {
       const records = references.slice(start, start + 40);
       const remaining = new Map(records.map(row => [row.id, row.promotion.classId]));
       const reply = await send('/stage-profile/classroom-preview', signal, { version: 1, workspaceId, records });
       if (!Array.isArray(reply.matches) || reply.matches.length > remaining.size) throw unconfirmed();
       for (const input of reply.matches) {
         const { sourceId, classId, name } = record(input);
         if (!id(sourceId, uuid) || !id(classId, uuid) || remaining.get(sourceId) !== classId ||
             typeof name !== 'string' || !name.trim() || name.length > 100) throw unconfirmed();
         remaining.delete(sourceId);
         classrooms.set(sourceId, name);
       }
     }
   }
   const rows = source.rows.filter(row => row.kind !== 'transition' || !row.promotion || classrooms.has(row.id));
   return { ...source, rows, classrooms, blocked: source.blocked + source.rows.length - rows.length };
 }
 async function saveStageDraft(fields: StageFields, commandId: string, expectedRevision: number) {
   const reply = await send('/stage-profile/draft', undefined, { version: 1, workspaceId, commandId, expectedRevision, fields });
   return stageDraftView(reply.draft);
 }
 async function reconcileClassroomSubmissions(source: DeviceClassroomSubmissionReview, signal?: AbortSignal) {
   const rows: TransferredClassroomSubmission[] = [];
   const matches = new Map<string, string>();
   for (let offset = 0; offset < source.rows.length; offset += 20) {
     const batch = source.rows.slice(offset, offset + 20);
     const submissions = await Promise.all(batch.map(async row => ({ id: row.id, classId: row.classId,
       assignmentId: row.assignmentId, sourceFingerprint: await digest(row.source) })));
     const reply = await send('/classroom-submissions/preview', signal, { workspaceId, submissions });
     if (!Array.isArray(reply.matches) || reply.matches.length > batch.length) throw unconfirmed();
     for (const input of reply.matches) {
       const { id: sourceId, title, assignmentVersion } = record(input);
       if (!id(sourceId, uuid) || matches.has(sourceId) || typeof title !== 'string' || !title.trim() || title.length > 180 ||
           typeof assignmentVersion !== 'number' || !Number.isInteger(assignmentVersion) || assignmentVersion < 1 ||
           assignmentVersion > 2147483647) throw unconfirmed();
       const original = batch.find(row => row.id === sourceId);
       const reference = submissions.find(row => row.id === sourceId);
       if (!original || !reference) throw unconfirmed();
       rows.push({ ...reference, assignmentVersion, earlierStatus: original.earlierStatus, attempts: original.attempts });
       matches.set(sourceId, title);
     }
   }
   rows.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
   return { sourceWorkspaceId: source.sourceWorkspaceId, rows, matches,
     blocked: source.blocked + source.rows.length - rows.length };
 }
 async function earlierSubmissions({ record: sourceId, after }: SubmissionSelection = {}, signal?: AbortSignal): Promise<EarlierSubmissions> {
   const query = new URLSearchParams({ workspaceId, ...(sourceId ? { record: sourceId } : after ? { after } : {}) });
   const reply = await send('/classroom-submissions?' + query, signal);
   if (sourceId) {
     const item = record(reply.item);
     const { title, fingerprint, importedAt, snapshot } = item;
     if (!id(item.id, uuid) || item.id !== sourceId || typeof title !== 'string' || !title.trim() || title.length > 180 ||
         !id(fingerprint, digestFormat) || !date(importedAt) || await digest(record(snapshot)) !== fingerprint) throw unconfirmed();
     let classroom: SavedClassroomSubmission['classroom'] = null;
     if (item.classroom !== null) {
       const room = record(item.classroom);
       if (!id(room.id, uuid) || room.id !== record(snapshot).classId || typeof room.name !== 'string' || !room.name.trim()) throw unconfirmed();
       let submitted: NonNullable<SavedClassroomSubmission['classroom']>['submitted'] = null;
       if (room.submitted !== null) {
         const prior = record(room.submitted);
         if (!id(prior.id, uuid) || typeof prior.state !== 'string' || !['submitted', 'returned', 'graded'].includes(prior.state)) throw unconfirmed();
         submitted = { id: prior.id, state: prior.state };
       }
       classroom = { id: room.id, name: room.name, submitted };
     }
     signal?.throwIfAborted();
     guard();
     return { item: { id: item.id, title, fingerprint, importedAt, snapshot: snapshot as TransferredClassroomSubmission, classroom } };
   }
   const { items, nextAfter } = reply;
   if (!Array.isArray(items) || items.length > 20 || nextAfter !== null && !id(nextAfter, uuid)) throw unconfirmed();
   return { items: items.map(input => {
     const { id: objectId, title, importedAt, submittedOn } = record(input);
     if (!id(objectId, uuid) || typeof title !== 'string' || !title.trim() || title.length > 180 ||
         !date(importedAt) || !date(submittedOn)) throw unconfirmed();
     return { id: objectId, title, importedAt, submittedOn };
   }), nextAfter: nextAfter as string | null };
 }
 async function earlierStudies({ study, after }: { study?: string; after?: string } = {}, signal?: AbortSignal): Promise<EarlierStudies> {
   const params = new URLSearchParams({ workspaceId, ...(study === undefined ? {} : { study }), ...(after === undefined ? {} : { after }) });
   const reply = await send('/classroom-studies?' + params, signal);
   if (study !== undefined) {
     const { id: objectId, fingerprint, importedAt, snapshot } = record(reply.item);
     if (objectId !== study || !id(objectId, uuid) || !id(fingerprint, digestFormat) || !date(importedAt) ||
         await digest(record(snapshot)) !== fingerprint) throw unconfirmed();
     signal?.throwIfAborted();
     guard();
     // The server validates and projects the saved snapshot before hashing it.
     return { item: { id: objectId, fingerprint, importedAt, snapshot: snapshot as EarlierClassroomStudy } };
   }
   const { items, nextAfter } = reply;
   if (!Array.isArray(items) || items.length > 20 || nextAfter !== null && !id(nextAfter, uuid)) throw unconfirmed();
   return { items: items.map(input => {
     const { id: objectId, title, attemptCount, importedAt } = record(input);
     if (!id(objectId, uuid) || typeof title !== 'string' || !title.trim() || title.length > 180 ||
         typeof attemptCount !== 'number' || !Number.isInteger(attemptCount) || attemptCount < 0 || attemptCount > 500 ||
         !date(importedAt)) throw unconfirmed();
     return { id: objectId, title, attemptCount, importedAt };
   }), nextAfter: typeof nextAfter === 'string' ? nextAfter : null };
 }
 async function reconcileClasswork(source: DeviceClassworkReview, signal: AbortSignal) {
   const matches = new Map<string, ClassworkMatch>();
   const rows: ClassworkRecord[] = [];
   const pageSize = 40;
   for (let start = 0; start < source.rows.length; start += pageSize) {
     const candidates = source.rows.slice(start, start + pageSize);
     const ids = new Set(candidates.map(row => row.id));
     const params = new URLSearchParams({ workspaceId, assignments: [...ids].join(',') });
     const { matches: available } = await send('/classroom-preview?' + params, signal);
     if (!Array.isArray(available) || available.length > candidates.length) throw unconfirmed();
     for (const item of available) {
       const match = record(item);
       if (!id(match.id, uuid) || !id(match.classId, uuid) || !ids.delete(match.id) ||
           typeof match.assignmentVersion !== 'number' || !Number.isSafeInteger(match.assignmentVersion) ||
           match.assignmentVersion < 1 || match.assignmentVersion > 2147483646 ||
           typeof match.title !== 'string' || !match.title.trim() || match.title.length > 180 ||
           (match.writtenSourceFingerprint !== undefined && !id(match.writtenSourceFingerprint, digestFormat)) ||
           (match.importedFingerprint !== undefined && !id(match.importedFingerprint, digestFormat))) throw unconfirmed();
       matches.set(match.id, { id: match.id, classId: match.classId, assignmentVersion: match.assignmentVersion, title: match.title,
         ...(typeof match.writtenSourceFingerprint === 'string' && { writtenSourceFingerprint: match.writtenSourceFingerprint }),
         ...(typeof match.importedFingerprint === 'string' && { importedFingerprint: match.importedFingerprint }) });
     }
     for (const draft of candidates) {
       const match = matches.get(draft.id);
       if (!match) continue;
       const writtenSourceFingerprint = draft.written ? await digest(draft.written.source) : undefined;
       if (draft.written && writtenSourceFingerprint !== match.writtenSourceFingerprint) continue;
       const copy = { id: draft.id, classId: match.classId, assignmentVersion: match.assignmentVersion, answer: draft.answer, step: draft.step,
         ...(draft.written && { writtenSourceFingerprint, responses: draft.written.responses }) };
       if (!match.importedFingerprint || await digest(copy) === match.importedFingerprint) rows.push(copy);
     }
   }
   return { sourceWorkspaceId: source.sourceWorkspaceId, rows, matches, blocked: source.blocked + source.rows.length - rows.length };
 }
 async function reconcileTeacherReviews(source: DeviceTeacherReview, signal: AbortSignal) {
   const titles = new Map<string, string>();
   const rows: TeacherReviewRecord[] = [];
   for (let start = 0; start < source.rows.length; start += 40) {
     const page = source.rows.slice(start, start + 40);
     const candidates = new Map(page.map(row => [row.id, row]));
     const params = new URLSearchParams({ workspaceId, submissions: [...candidates.keys()].join(',') });
     const { matches } = await send('/teacher-review-preview?' + params, signal);
     if (!Array.isArray(matches) || matches.length > candidates.size) throw unconfirmed();
     const confirmed = new Map<string, TeacherReviewRecord>();
     for (const item of matches) {
       const { id: submissionId, classId, assignmentId, assignmentVersion, submissionRevision, title, maxPoints, usesRubric, importedFingerprint } = record(item);
       if (!id(submissionId, uuid) || !id(classId, uuid) || !id(assignmentId, uuid) || !candidates.has(submissionId) ||
           typeof assignmentVersion !== 'number' || !Number.isSafeInteger(assignmentVersion) || assignmentVersion < 1 ||
           typeof submissionRevision !== 'number' || !Number.isSafeInteger(submissionRevision) || submissionRevision < 1 ||
           typeof maxPoints !== 'number' || !Number.isSafeInteger(maxPoints) || maxPoints < 1 ||
           typeof usesRubric !== 'boolean' || typeof title !== 'string' || !title.trim() || title.length > 180 ||
           (importedFingerprint !== undefined && !id(importedFingerprint, digestFormat))) throw unconfirmed();
       const review = candidates.get(submissionId)!;
       candidates.delete(submissionId);
       if (review.assignmentId !== assignmentId || review.submissionRevision !== submissionRevision ||
           (review.points !== null && (usesRubric || review.points > maxPoints))) continue;
       const copy = { id: submissionId, classId, assignmentId, assignmentVersion,
         submissionRevision, feedback: review.feedback, points: review.points };
       if (importedFingerprint && await digest(copy) !== importedFingerprint) continue;
       confirmed.set(submissionId, copy);
       titles.set(submissionId, title);
     }
     for (const draft of page) {
       const copy = confirmed.get(draft.id);
       if (copy) rows.push(copy);
     }
   }
   return { sourceWorkspaceId: source.sourceWorkspaceId, rows, titles, blocked: source.blocked + source.rows.length - rows.length };
 }
 async function reconcileSeatRequests(source: DeviceSeatRequestReview, signal: AbortSignal) {
   const rows: SeatRecord[] = [];
   for (let start = 0; start < source.rows.length; start += 40) {
     const page = source.rows.slice(start, start + 40);
     const expected = new Set(page.map(row => row.id));
     const params = new URLSearchParams({ workspaceId, sources: [...expected].join(',') });
     const response = await send('/seat-requests?' + params, signal);
     if (!Array.isArray(response.matches) || response.matches.length > page.length) throw unconfirmed();
     const fingerprints = new Map<string, string>();
     for (const value of response.matches) {
       const { sourceId, fingerprint } = record(value);
       if (!id(sourceId, uuid) || !expected.has(sourceId) || fingerprints.has(sourceId) || !id(fingerprint, digestFormat)) throw unconfirmed();
       fingerprints.set(sourceId, fingerprint);
     }
     for (const request of page) {
       const saved = fingerprints.get(request.id);
       if (!saved || saved === await digest(request)) rows.push(request);
     }
   }
   return { sourceWorkspaceId: source.sourceWorkspaceId, rows, blocked: source.blocked + source.rows.length - rows.length };
 }

 async function move(plan: TransferPlan, readers: { lesson: ReadLesson; project: ReadProject; guide?: ReadGuide; classwork?: ReadClasswork; preparation?: ReadPreparation },
   onProgress: (confirmed: number) => void, signal: AbortSignal) {
   const { sourceDigest, target, lessons, projects, conversations, classwork, studies, submissions, reviews, seats, preparations, deferrals, stages, mentor,
     curriculum, directions, batches, manifest } = plan;
   if (target.targetWorkspaceId !== workspaceId || (conversations.length && !readers.guide) ||
       ((classwork.length || reviews.length) && !readers.classwork) || (preparations.length && !readers.preparation)) throw unconfirmed();
   const initial = await send('/sessions', signal, { version: 1, commandId: await commandId([sourceDigest, 'start']),
     sourcePersonId: accountId, sourceDigest, targets: [target], batches: manifest });
   const started = transfer(initial, sourceDigest);
   const { migrationId, count } = started;
   const completedReceiptDigest = started.status === 'complete' ? started.receiptDigest : undefined;
   if (started.lessons !== lessons.length || started.projects !== projects.length ||
       started.conversations !== conversations.length || started.classwork !== classwork.length ||
       started.studies !== studies.length || started.submissions !== submissions.length || started.reviews !== reviews.length || started.seats !== seats.length || started.preparations !== preparations.length ||
       started.deferrals !== deferrals.length || started.stages !== stages.length || started.mentor !== mentor.length ||
       started.curriculum !== curriculum.length || started.directions !== directions.length || initial.acceptedTargets !== 1 ||
       !Array.isArray(initial.blockers) || initial.blockers.length) throw unconfirmed();
   const base = '/' + migrationId;
   let done = 0;
   const seen = new Set<string>();
   const copiedProjects: string[] = [];
   const copiedConversations: string[] = [];
   const copiedClasswork: ClassworkLink[] = [];
   const copiedStudies: string[] = [];
   const copiedSubmissions = new Map<string, string>();
   const copiedPreparations: string[] = [];
   const copiedDeferrals = new Map<string, string>();
   const copiedStages = new Map<string, string>();
   const copiedMentor = new Map<string, string>();
   const copiedCurriculum = new Map<string, string>();
   const copiedDirections = new Map<string, string>();
   for (const [batchIndex, batch] of batches.entries()) {
     const { rows, kind } = batch;
     const response = await send(base + '/batches', signal, {
       version: 1, commandId: await commandId([sourceDigest, 'batch', batchIndex]), batchIndex, sourceDigest,
       sourceWorkspaceId: target.sourceWorkspaceId, targetWorkspaceId: workspaceId, records: { [kind]: rows },
     });
     const mapping = record(response.mapping);
     if (response.migrationId !== migrationId || response.sourceDigest !== sourceDigest ||
         response.batchIndex !== batchIndex || response.status !== 'applied' || typeof response.replayed !== 'boolean' ||
         record(response.counts)[kind] !== rows.length || Object.keys(mapping).length !== rows.length) throw unconfirmed();
     const targetId = (sourceId: string, format: RegExp) => {
       const target = Object.hasOwn(mapping, sourceId) ? mapping[sourceId] : null;
       if (!id(target, format) || seen.has(target)) throw unconfirmed();
       seen.add(target);
       return target;
     };
     if (batch.kind === 'learningUnits') {
       await Promise.all(batch.rows.map(async lesson => {
         const id = targetId(lesson.id, uuid);
         const restored = await readers.lesson(id, signal);
         guard();
         const attached = lesson.connected && lesson.stage !== 'completed';
         const proof = attached ? restored.attachment : restored.imported;
         if (proof?.fingerprint !== plan.fingerprints.get(lesson.id) || proof?.title !== lesson.title ||
             attached && (id !== lesson.connected?.sessionId || restored.session?.id !== id) ||
             lesson.stage === 'completed' && (restored.session?.status !== 'completed' ||
               restored.imported?.stage !== 'completed' || restored.imported.originalSessionId !== lesson.connected?.sessionId) ||
             !restored.resume || restored.resume.revision < 1) throw unconfirmed();
       }));
     } else if (batch.kind === 'guideConversations') {
       const conversation = batch.rows[0];
       const objectId = targetId(conversation.id, uuid);
       if (!readers.guide) throw unconfirmed();
       await verifyGuideCopy(conversation, objectId, readers.guide, signal);
       guard();
       copiedConversations.push(objectId);
     } else if (batch.kind === 'classworkDrafts') {
       const expected = batch.rows[0];
       const submissionId = targetId(expected.id, uuid);
       if (!readers.classwork) throw unconfirmed();
       const restored = await readers.classwork(submissionId, signal);
       guard();
       if (restored.classroom.classId !== expected.classId || restored.assignment.assignmentId !== expected.id ||
           restored.assignment.version !== expected.assignmentVersion || restored.submission.submissionId !== submissionId ||
           restored.submission.state !== 'draft' || restored.submission.revision !== 0 ||
           restored.draft?.answer !== expected.answer || restored.draft?.step !== expected.step ||
           JSON.stringify(writtenResponseValues(restored.draft.responses)) !== JSON.stringify(expected.responses ?? [])) throw unconfirmed();
       copiedClasswork.push({ classId: expected.classId, assignmentId: expected.id, submissionId });
     } else if (batch.kind === 'classworkStudies') {
       const expected = batch.rows[0];
       const objectId = targetId(expected.id, uuid);
       const restored = await earlierStudies({ study: objectId }, signal);
       if (!('item' in restored) || restored.item.fingerprint !== await digest(expected)) throw unconfirmed();
       guard();
       copiedStudies.push(objectId);
     } else if (batch.kind === 'classworkSubmissions') {
       const expected = batch.rows[0];
       copiedSubmissions.set(expected.id, targetId(expected.id, uuid));
     } else if (batch.kind === 'reviewDrafts') {
       const expected = batch.rows[0];
       const submissionId = targetId(expected.id, uuid);
       if (!readers.classwork || submissionId !== expected.id) throw unconfirmed();
       const restored = await readers.classwork(submissionId, signal);
       guard();
       const review = restored.reviewDraft;
       if (restored.classroom.classId !== expected.classId || restored.assignment.assignmentId !== expected.assignmentId ||
           restored.assignment.version !== expected.assignmentVersion || restored.submission.submissionId !== submissionId ||
           restored.submission.state !== 'submitted' || restored.submission.revision !== expected.submissionRevision ||
           review?.revision !== 1 || review.feedback !== expected.feedback || review.points !== expected.points ||
           review.rubricScores?.length !== 0 || review.editorPosition !== null) throw unconfirmed();
     } else if (batch.kind === 'preparationDrafts') {
       const expected = batch.rows[0];
       const objectId = targetId(expected.id, uuid);
       if (!readers.preparation) throw unconfirmed();
       const restored = await readers.preparation(objectId, signal);
       guard();
       const { revision, value } = restored.draft;
       // A completed transfer already confirmed the original revision. The owner may have since edited it.
       const editedAfterTransfer = completedReceiptDigest !== undefined && response.replayed === true && revision > 1;
       if (restored.id !== objectId || !editedAfterTransfer && (revision !== 1 || value.title !== expected.title || value.instructions !== expected.instructions ||
           value.curriculum !== null || value.editorPosition !== null ||
           JSON.stringify(value.checks ?? []) !== JSON.stringify(expected.checks ?? []))) throw unconfirmed();
       copiedPreparations.push(objectId);
     } else if (batch.kind === 'seatRequests') {
       const expected = batch.rows[0];
       const objectId = targetId(expected.id, uuid);
       const params = new URLSearchParams({ workspaceId, record: objectId });
       const restored = record((await send('/seat-requests?' + params, signal)).item);
       if (restored.id !== objectId || restored.fingerprint !== await digest(expected) ||
           restored.seats !== expected.seats || restored.purpose !== expected.purpose || restored.status !== expected.status ||
           restored.at !== expected.at || restored.statusAt !== expected.statusAt) throw unconfirmed();
       guard();
     } else if (batch.kind === 'planDeferrals') {
       for (const row of batch.rows) copiedDeferrals.set(row.id, targetId(row.id, uuid));
     } else if (batch.kind === 'stageRecords') {
       for (const row of batch.rows) copiedStages.set(row.id, targetId(row.id, uuid));
     } else if (batch.kind === 'mentorRecords') {
       for (const row of batch.rows) copiedMentor.set(row.id, targetId(row.id, uuid));
     } else if (batch.kind === 'curriculumDrafts') {
       for (const row of batch.rows) copiedCurriculum.set(row.id, targetId(row.id, uuid));
     } else if (batch.kind === 'careerDirections') {
       const direction = batch.rows[0];
       copiedDirections.set(direction.id, targetId(direction.id, uuid));
     } else {
       const project = batch.rows[0];
       const objectId = targetId(project.id, projectId);
       const baseRevision = project.base ? 1 + (project.history?.length ?? 0) : 0;
       const isSavedProject = project.history !== undefined;
       const restored = await readers.project(objectId, signal, isSavedProject ? baseRevision : undefined);
       guard();
       if (isSavedProject ? restored.baseRevision < baseRevision
         : restored.baseRevision !== baseRevision || restored.draft?.sourceRevision !== baseRevision || !documentMatches(restored.draft, project.draft)) throw unconfirmed();
       const savedVersion = isSavedProject ? restored.versions?.find(version => version.revisionNo === baseRevision)?.payload : null;
       const base = isSavedProject ? savedVersion && savedVersion.deviceTextOnly !== true ? savedVersion : null : restored.base;
       if (project.base ? !documentMatches(base, project.base.payload) || base?.deviceSavedAt !== project.base.savedAt : base !== null) throw unconfirmed();
       for (const [index, snapshot] of (project.history ?? []).entries()) {
         const version = restored.versions?.[index];
         if (version?.revisionNo !== index + 1 || version.payload.deviceTextOnly !== true ||
             version.payload.deviceSavedAt !== snapshot.savedAt || version.payload.body !== snapshot.body) throw unconfirmed();
       }
       copiedProjects.push(objectId);
     }
     done += rows.length;
     onProgress(done);
   }
   if (deferrals.length) {
     const { copiedPlanDeferrals } = await status(signal, sourceDigest);
     if (!Array.isArray(copiedPlanDeferrals) || copiedPlanDeferrals.length !== deferrals.length) throw unconfirmed();
     const copies = new Map(copiedPlanDeferrals.map(value => {
       const copy = record(value);
       return [copy.sourceId, copy];
     }));
     for (const expected of deferrals) {
       const saved = copies.get(expected.id);
       if (!saved || saved.id !== copiedDeferrals.get(expected.id) ||
           saved.day !== expected.day || saved.stepKey !== expected.stepKey) throw unconfirmed();
     }
   }
   if (stages.length) {
     const { copiedStageRecords } = await status(signal, sourceDigest);
     if (!Array.isArray(copiedStageRecords) || copiedStageRecords.length !== stages.length) throw unconfirmed();
     const copies = new Map(copiedStageRecords.map(value => {
       const copy = record(value);
       return [copy.sourceId, copy];
     }));
     for (const expected of stages) {
       const saved = copies.get(expected.id);
       if (!saved || saved.id !== copiedStages.get(expected.id) || saved.fingerprint !== await digest(expected)) throw unconfirmed();
     }
   }
   if (mentor.length) {
     const { copiedMentorRecords } = await status(signal, sourceDigest);
     if (!Array.isArray(copiedMentorRecords) || copiedMentorRecords.length !== mentor.length) throw unconfirmed();
     const copies = new Map(copiedMentorRecords.map(value => {
       const copy = record(value);
       return [copy.sourceId, copy];
     }));
     for (const expected of mentor) {
       const saved = copies.get(expected.id);
       if (!saved || saved.id !== copiedMentor.get(expected.id) || saved.fingerprint !== await digest(expected)) throw unconfirmed();
     }
   }
   if (curriculum.length) {
     const { copiedCurriculumDrafts } = await status(signal, sourceDigest);
     if (!Array.isArray(copiedCurriculumDrafts) || copiedCurriculumDrafts.length !== curriculum.length) throw unconfirmed();
     const copies = new Map(copiedCurriculumDrafts.map(value => {
       const copy = record(value);
       return [copy.sourceId, copy];
     }));
     for (const expected of curriculum) {
       const saved = copies.get(expected.id);
       if (!saved || saved.id !== copiedCurriculum.get(expected.id) || saved.fingerprint !== await digest(expected)) throw unconfirmed();
     }
   }
   if (directions.length) {
     const { copiedCareerDirections } = await status(signal, sourceDigest);
     if (!Array.isArray(copiedCareerDirections) || copiedCareerDirections.length !== directions.length) throw unconfirmed();
     const copies = new Map(copiedCareerDirections.map(value => {
       const copy = record(value);
       return [copy.sourceId, copy];
     }));
     for (const expected of directions) {
       const saved = copies.get(expected.id);
       if (!saved || saved.id !== copiedDirections.get(expected.id) || saved.fingerprint !== await digest(expected)) throw unconfirmed();
     }
   }
   const committed = await send(base + '/commit', signal, { version: 1, commandId: await commandId([sourceDigest, 'commit']), sourceDigest });
   const result = transfer(committed, sourceDigest);
   const { current: confirmed, copiedClassworkSubmissions } = await status(signal, sourceDigest);
   if (result.status !== 'complete' || result.migrationId !== migrationId || result.count !== count || confirmed?.status !== 'complete' ||
       confirmed.migrationId !== migrationId || confirmed.receiptDigest !== result.receiptDigest ||
       (completedReceiptDigest !== undefined && confirmed.receiptDigest !== completedReceiptDigest) ||
       confirmed.lessons !== lessons.length || confirmed.projects !== projects.length ||
       confirmed.conversations !== conversations.length || confirmed.classwork !== classwork.length ||
       confirmed.submissions !== submissions.length || confirmed.studies !== studies.length || studies.length === 1 && confirmed.studyId !== copiedStudies[0] ||
       confirmed.preparations !== preparations.length || preparations.length === 1 && confirmed.preparationId !== copiedPreparations[0] ||
       confirmed.seats !== seats.length || confirmed.deferrals !== deferrals.length || confirmed.stages !== stages.length ||
       confirmed.mentor !== mentor.length || confirmed.curriculum !== curriculum.length || confirmed.directions !== directions.length ||
       confirmed.reviews !== reviews.length || reviews.length === 1 && (confirmed.review?.submissionId !== reviews[0].id ||
         confirmed.review.assignmentId !== reviews[0].assignmentId || confirmed.review.classId !== reviews[0].classId)) throw unconfirmed();
   if (submissions.length) {
     if (!Array.isArray(copiedClassworkSubmissions) || copiedClassworkSubmissions.length !== submissions.length) throw unconfirmed();
     const copies = new Map(copiedClassworkSubmissions.map(value => {
       const copy = record(value);
       return [copy.sourceId, copy];
     }));
     for (const expected of submissions) {
       const saved = copies.get(expected.id);
       if (!saved || saved.id !== copiedSubmissions.get(expected.id) || saved.fingerprint !== await digest(expected)) throw unconfirmed();
     }
     guard();
   }
   return { ...confirmed, copiedProjects, copiedConversations, copiedClasswork, copiedStudies,
     copiedClassroomSubmissions: [...copiedSubmissions.values()],
     copiedCurriculumDrafts: [...copiedCurriculum.values()], copiedCareerDirections: [...copiedDirections.values()] };
 }
 return { status, reconcileProjects, reconcileClasswork, reconcileClassroomSubmissions, reconcileTeacherReviews, reconcileSeatRequests,
   earlierSubmissions, earlierStudies, stageProfile, saveStageDraft, reconcileStageClassrooms,
   mentorHistory, saveMentorSettings, reconcileMentorClassrooms, curriculumDrafts, saveCurriculumDraft, move };
}

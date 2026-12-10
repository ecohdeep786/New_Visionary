import type { Database } from '../domain/workspace.ts';
import { deviceCopyQuarantined, type DeviceCopyKind } from './legacyStorageGuard.ts';
import { legacyMentorRecord, type MentorRecordKind } from './legacyMentorRecords.ts';
import { curriculumGraphId, reviewCurriculumGraph, type DeviceCurriculumDraft } from './legacyCurriculumDrafts.ts';
import { validWrittenQuestions, validWrittenResponses, writtenQuestionValues } from './classroomWrittenQuestions.ts';
import { earlierAssignmentKey, earlierSubmissionKey, reviewLegacyClassroomSubmission, type ReviewedClassroomSubmission } from './legacyClassroomSubmissions.ts';
export type { DeviceCurriculumDraft } from './legacyCurriculumDrafts.ts';

function object(value: unknown): value is Record<string, unknown> { return Boolean(value && typeof value === 'object' && !Array.isArray(value)); }
function readWorkspaceDb(raw: string | null): Database {

 if (!raw) throw new Error('No local workspace is available for migration review.');
 try {
  const db: unknown = JSON.parse(raw);
  if (!object(db) || db.version !== 2 || !Array.isArray(db.people) || !Array.isArray(db.workspaces) || !object(db.data) || !Array.isArray(db.relationships)) throw Error();
  return db as unknown as Database;
 } catch { throw new Error('Local workspace records could not be read. No data was changed.'); }
}

function array(value: unknown, label: string): unknown[] {
 if (!Array.isArray(value)) throw new Error(`${label} records need review before migration. No data was changed.`);
 return value;
}

const learningKey = 'visionary_learning_pipeline_v1';
const workspaceKey = 'visionary_workspace_v2';
const projectEditorKey = 'visionary_artifact_editor_v1';
const tabId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const projectStatuses = ['draft', 'in-progress', 'completed'] as const;
const legacyReference = /^[A-Za-z0-9:._~-]{1,180}$/;
const legacyStages = ['explain', 'check', 'practice', 'build', 'completed'] as const;
const legacyLocales = ['en', 'hi', 'bn'] as const;
const boundedText = (value: unknown, length: number): value is string => typeof value === 'string' && Boolean(value.trim()) && value.length <= length;
const boundedInteger = (value: unknown, min: number, max: number): value is number =>
 typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

function reviewLessonQuestion(question: unknown) {
 if (!object(question) || typeof question.id !== 'string' || !legacyReference.test(question.id) ||
     !boundedText(question.prompt, 512) || !Array.isArray(question.options) || question.options.length < 2 ||
     question.options.length > 8 || !question.options.every(option => boundedText(option, 240))) return null;
 return { id: question.id, prompt: question.prompt, options: question.options as string[] };
}

function reviewEarlierLessonAttempts(raw: unknown) {
 if (raw === undefined) return [];
 if (!Array.isArray(raw) || raw.length > 100) return null;
 const attempts = [];
 for (const value of raw) {
   if (!object(value) || (value.kind !== 'check' && value.kind !== 'practice') || !savedDate(value.at)) return null;
   const question = reviewLessonQuestion(value.question);
   if (!question || !boundedInteger(value.selectedIndex, 0, question.options.length - 1) ||
       value.locale !== undefined && !legacyLocales.includes(value.locale as typeof legacyLocales[number])) return null;
   attempts.push({ kind: value.kind, at: value.at, question, selection: value.selectedIndex,
     ...(value.locale === undefined ? {} : { locale: value.locale }) });
 }
 return attempts;
}

function reviewLesson(value: unknown) {
 if (!object(value)) return null;
 const { id, conceptId, title, locale, stage, updatedAt, practiceRound, explanation } = value;
 if (typeof id !== 'string' || !legacyReference.test(id) || typeof conceptId !== 'string' || !legacyReference.test(conceptId) ||
     !boundedText(title, 160) || !legacyLocales.includes(locale as typeof legacyLocales[number]) ||
     !legacyStages.includes(stage as typeof legacyStages[number]) ||
     typeof updatedAt !== 'string' || updatedAt.length !== 24 || !Number.isFinite(Date.parse(updatedAt)) ||
     new Date(updatedAt).toISOString() !== updatedAt || !boundedInteger(practiceRound, 0, 99) ||
     explanation !== undefined && !boundedText(explanation, 1800)) return null;
 const historical = stage === 'completed';
 // A pending teaching command belongs to the earlier feature. It cannot be replayed from a transfer.
 if (value.pending || value.durableStart || value.durablePresent || value.durableAssess || value.durableCancel) return null;
 const classId = value.classId;
 if (classId !== undefined && (typeof classId !== 'string' || !tabId.test(classId))) return null;
 const durableId = value.durableSessionId;
 if (durableId !== undefined && (typeof durableId !== 'string' || !tabId.test(durableId) ||
     !boundedInteger(value.durableRevision, 0, Number.MAX_SAFE_INTEGER - 1))) return null;
 const connected = typeof durableId === 'string' ? { sessionId: durableId, teachingRevision: value.durableRevision as number } : undefined;
 if (!connected && Object.keys(value).some(key => key.startsWith('durable'))) return null;
 if (!historical && !connected && !classId && (value.answer || value.checkPassed || value.practicePassed || value.response || value.artifactId ||
     value.conversationId || value.attempts !== undefined && (!Array.isArray(value.attempts) || value.attempts.length > 0))) return null;
 if (!historical && classId && object(value.response) && value.response.status === 'blocked') return null;
 const earlierAttempts = historical || classId ? reviewEarlierLessonAttempts(value.attempts) : [];
 if (!earlierAttempts) return null;
 const question = value.question;
 const savedQuestion = question === undefined ? null : reviewLessonQuestion(question);
 if (question !== undefined && !savedQuestion) return null;
 const answer = value.answerDraft;
 if (answer !== undefined && (!savedQuestion || !object(answer) || answer.round !== practiceRound ||
     answer.questionVersion !== JSON.stringify(question) || !boundedInteger(answer.index, 0, savedQuestion.options.length - 1))) return null;
 const priorChoice = historical && savedQuestion && object(value.answer) && boundedInteger(value.answer.index, 0, savedQuestion.options.length - 1)
   ? value.answer.index : undefined;
 const selection = object(answer) ? answer.index as number : priorChoice;
 const view = value.representation;
 if (view !== undefined && (!object(view) || !['model', 'text'].includes(view.mode as string) || !boundedInteger(view.size, 1, 8) ||
     !boundedInteger(view.rotation, 0, 360) || view.point !== undefined && !boundedInteger(view.point, 0, 16))) return null;
 const representation = object(view) ? { mode: view.mode as string, size: view.size as number, rotation: view.rotation as number,
   ...(view.point === undefined ? {} : { point: view.point as number }) } : undefined;
 const context = value.sourceContext;
 const provenance = object(context) ? context.provenance : undefined;
 if (context !== undefined && (!object(provenance) || !boundedText(provenance.provider, 160) || !boundedText(provenance.sourceId, 256) ||
     !boundedText(provenance.version, 160))) return null;
 const source = object(provenance) ? { provider: provenance.provider as string, sourceId: provenance.sourceId as string, version: provenance.version as string } : undefined;
 const selectionContext = object(context) ? context.selection : undefined;
 const subject = object(selectionContext) ? selectionContext.subject : undefined;
 if (classId && (!source || !boundedText(subject, 100))) return null;
 const classroom = typeof classId === 'string' && typeof subject === 'string' ? { id: classId, subject } : undefined;
 if (connected && (!source || !historical && (value.durableCancelled === true ||
     stage === 'check' && savedQuestion?.id !== value.durableCheckId))) return null;
 const record = { id, conceptId, title, stage, locale, updatedAt, practiceRound,
   ...(explanation === undefined ? {} : { explanation }), ...(source ? { source } : {}),
   ...(savedQuestion ? { question: savedQuestion } : {}), ...(selection === undefined ? {} : { selection }),
   ...(representation ? { representation } : {}), ...(earlierAttempts.length ? { earlierAttempts } : {}),
   ...(connected ? { connected } : {}), ...(classroom ? { classroom } : {}) };
 return (historical || connected || classroom) && documentEncoder.encode(JSON.stringify([record])).length > 16_000 ? null : record;
}

function approvedDeviceWorkspace(uid: string, role: 'student' | 'professional' | 'teacher' | 'organization', kind: DeviceCopyKind, email?: string) {
 const sourceWorkspaceId = uid + ':' + role;
 const empty = { sourceWorkspaceId, blocked: 0, workspaceBytes: null, data: null };
 if (deviceCopyQuarantined(sourceWorkspaceId, kind)) return empty;
 const workspaceBytes = localStorage.getItem(workspaceKey);
 if (!workspaceBytes) return empty;
 const db = readWorkspaceDb(workspaceBytes);
 const owners = db.people.filter(person => person?.id === uid);
 const spaces = db.workspaces.filter(workspace => workspace?.id === sourceWorkspaceId);
 if (!owners.length && !spaces.some(workspace => workspace.personId === uid)) return empty;
 if (owners.length !== 1 || !Array.isArray(owners[0].roles) || !owners[0].roles.includes(role) ||
     spaces.length !== 1 || spaces[0].personId !== uid || spaces[0].role !== role || spaces[0].organizationId ||
     role === 'organization' && (!email || typeof owners[0].email !== 'string' || owners[0].email.toLowerCase() !== email)) {
   return { ...empty, blocked: 1 };
 }
 return { sourceWorkspaceId, blocked: 0, workspaceBytes,
   data: Object.hasOwn(db.data, sourceWorkspaceId) ? db.data[sourceWorkspaceId] : null };
}

const stageDraftKey = (workspaceId: string) => 'visionary_stage_editor_v1:' + workspaceId;
const stageHistoryKey = 'visionary_stage_transitions_v1';
const mentorKey = 'visionary_mentor_v1';
const mentorGroups = [['evidence', 'evidence'], ['event', 'events'], ['memory', 'memory']] as const;
const curriculumKey = 'visionary_content_v1';

function curriculumDeviceSpace(bytes: string, sourceWorkspaceId: string) {
 const source: unknown = JSON.parse(bytes);
 if (!object(source) || source.version !== 1 || !object(source.spaces)) throw Error();
 if (!Object.hasOwn(source.spaces, sourceWorkspaceId)) return null;
 const space = source.spaces[sourceWorkspaceId];
 if (!object(space) || !Array.isArray(space.graphs) || !Array.isArray(space.gaps) || !object(space.aliases) ||
     (space.issues !== undefined && !Array.isArray(space.issues))) throw Error();
 return { source, spaces: source.spaces, space, graphs: space.graphs, gaps: space.gaps, aliases: space.aliases };
}

export function reviewDeviceCurriculumDrafts(uid: string, role: 'student' | 'professional' | 'teacher') {
 const { sourceWorkspaceId, workspaceBytes, blocked } = approvedDeviceWorkspace(uid, role, 'curriculumDrafts');
 const review = { uid, sourceWorkspaceId, workspaceBytes, blocked, sourceBytes: null as string | null, rows: [] as DeviceCurriculumDraft[],
   caches: [] as number[], matched: new Map<string, number>() };
 if (!workspaceBytes) return review;
 review.sourceBytes = localStorage.getItem(curriculumKey);
 if (review.sourceBytes === null) return review;
 try {
   const stored = curriculumDeviceSpace(review.sourceBytes, sourceWorkspaceId);
   if (!stored) return review;
   const occurrences = new Map<unknown, number>();
   for (const graph of stored.graphs) {
     const id = curriculumGraphId(graph);
     occurrences.set(id, (occurrences.get(id) ?? 0) + 1);
   }
   for (const [index, graph] of stored.graphs.entries()) {
     const id = curriculumGraphId(graph);
     if (typeof id === 'string' && id.startsWith('provisional:') && occurrences.get(id) !== 1) {
       review.blocked++;
       continue;
     }
     const row = reviewCurriculumGraph(graph, uid, stored.gaps, stored.aliases);
     if (row === 'cache') review.caches.push(index);
     else if (row && occurrences.get(row.id) === 1) {
       review.rows.push(row);
       review.matched.set(row.id, index);
     } else review.blocked++;
   }
   const matchedAliases = new Set(review.rows.filter(row => row.mappedConcept).map(row => row.id + ':concept:1'));
   const retainedAliases = Object.keys(stored.aliases).filter(id => !matchedAliases.has(id)).length;
   review.blocked += retainedAliases + (Array.isArray(stored.space.issues) ? stored.space.issues.length : 0);
 } catch { review.blocked++; }
 return review;
}

export type DeviceCurriculumReview = ReturnType<typeof reviewDeviceCurriculumDrafts>;

export function currentDeviceCurriculumReview(review: DeviceCurriculumReview) {
 try {
   return Boolean(review.workspaceBytes && review.sourceBytes !== null &&
     !deviceCopyQuarantined(review.sourceWorkspaceId, 'curriculumDrafts') &&
     localStorage.getItem(workspaceKey) === review.workspaceBytes && localStorage.getItem(curriculumKey) === review.sourceBytes);
 } catch { return false; }
}

export function exportEarlierCurriculumBackup(review: DeviceCurriculumReview) {
 if (!currentDeviceCurriculumReview(review) || review.sourceBytes === null) throw Error('Review this device again before downloading.');
 const stored = curriculumDeviceSpace(review.sourceBytes, review.sourceWorkspaceId);
 if (!stored) throw Error('The earlier curriculum copy is unavailable.');
 const cached = new Set(review.caches);
 return { version: 1, graphs: stored.graphs.filter((_, index) => !cached.has(index)), aliases: stored.aliases,
   gaps: stored.gaps.filter(value => object(value) && value.user_id === review.uid), issues: stored.space.issues ?? [] };
}

export function removeConfirmedCurriculumDrafts(review: DeviceCurriculumReview, ids: readonly string[]) {
 if (!currentDeviceCurriculumReview(review) || review.sourceBytes === null) return false;
 const selected = new Set(ids);
 if (selected.size !== ids.length || !ids.every(id => review.matched.has(id))) return false;
 try {
   const previous = curriculumDeviceSpace(review.sourceBytes, review.sourceWorkspaceId);
   if (!previous) return false;
   const indexes = new Set([...review.caches, ...ids.map(id => review.matched.get(id))]);
   const removed = new Set([...indexes].map(index => index === undefined ? null : curriculumGraphId(previous.graphs[index])));
   const remaining = previous.graphs.filter((_, index) => !indexes.has(index));
   const remainingIds = new Set(remaining.map(curriculumGraphId));
   const gaps = previous.gaps.filter(value => !(object(value) && value.user_id === review.uid &&
     removed.has(value.syllabusId) && !remainingIds.has(value.syllabusId)));
   previous.space.graphs = remaining;
   previous.space.gaps = gaps;
   for (const row of review.rows) {
     if (row.mappedConcept && selected.has(row.id)) delete previous.aliases[row.id + ':concept:1'];
   }
   if (!remaining.length && !gaps.length && !Object.keys(previous.aliases).length &&
       (!Array.isArray(previous.space.issues) || !previous.space.issues.length) &&
       Object.keys(previous.space).every(key => ['graphs', 'gaps', 'aliases', 'issues'].includes(key))) {
     delete previous.spaces[review.sourceWorkspaceId];
   }
   if (Object.keys(previous.spaces).length) localStorage.setItem(curriculumKey, JSON.stringify(previous.source));
   else localStorage.removeItem(curriculumKey);
   return true;
 } catch { return false; }
}

function mentorSpace(bytes: string, owner: { uid: string; workspaceId: string; role: string }) {
 const source: unknown = JSON.parse(bytes);
 if (!object(source) || source.version !== 1 || !object(source.spaces)) throw Error();
 const space = source.spaces[owner.workspaceId];
 if (space === undefined) return null;
 if (!object(space) || space.owner !== owner.uid || space.role !== owner.role ||
     !Array.isArray(space.evidence) || !Array.isArray(space.events) || !Array.isArray(space.memory)) throw Error();
 return { source, spaces: source.spaces, space };
}

export type DeviceMentorRecord = ReturnType<typeof legacyMentorRecord>;

export function reviewDeviceMentorHistory(uid: string, role: 'student' | 'professional' | 'teacher', memoryClearedAt?: string | null) {
 const { sourceWorkspaceId, workspaceBytes, blocked } = approvedDeviceWorkspace(uid, role, 'mentorRecords');
 const owner = { uid, role, workspaceId: sourceWorkspaceId };
 const mentorBytes = workspaceBytes ? localStorage.getItem(mentorKey) : null;
 const rows: DeviceMentorRecord[] = [];
 let retained = blocked;
 const existing = mentorBytes ? mentorSpace(mentorBytes, owner) : null;
 if (existing) {
   const seen = new Set<string>();
   const deviceCutoff = existing.space.memoryDeletedAt;
   for (const [kind, key] of mentorGroups) {
     for (const raw of array(existing.space[key], 'Guide history')) {
       try {
         const row = legacyMentorRecord(raw, kind, owner);
         if (kind === 'memory' && (memoryClearedAt && row.at <= memoryClearedAt ||
             deviceCutoff !== undefined && (typeof deviceCutoff !== 'string' || !Number.isFinite(Date.parse(deviceCutoff)) || row.at <= deviceCutoff))) throw Error();
         if (seen.has(row.id)) throw Error();
         seen.add(row.id);
         rows.push(row);
       } catch { retained++; }
     }
   }
 }
 return { owner, sourceWorkspaceId, workspaceBytes, mentorBytes, rows, retained };
}

export type DeviceMentorReview = ReturnType<typeof reviewDeviceMentorHistory>;

export function currentDeviceMentorReview(review: DeviceMentorReview) {
 try {
   return Boolean(review.workspaceBytes && !deviceCopyQuarantined(review.sourceWorkspaceId, 'mentorRecords') &&
     review.workspaceBytes === localStorage.getItem(workspaceKey) && review.mentorBytes === localStorage.getItem(mentorKey));
 } catch { return false; }
}

export function exportEarlierMentorHistory(review: DeviceMentorReview) {
 if (!review.mentorBytes || !currentDeviceMentorReview(review)) throw Error('Review this device again before downloading.');
 return { version: 1, workspaceId: review.sourceWorkspaceId, history: mentorSpace(review.mentorBytes, review.owner)?.space ?? null };
}

export function removeConfirmedMentorRecords(review: DeviceMentorReview, transferredIds: readonly string[]) {
 if (!review.mentorBytes || !transferredIds.length || !currentDeviceMentorReview(review)) return false;
 const existing = mentorSpace(review.mentorBytes, review.owner);
 if (!existing) return false;
 const selected = new Set(transferredIds);
 const confirmed = new Map(review.rows.map(row => [row.id, JSON.stringify(row)]));
 const keep = (input: unknown, kind: MentorRecordKind) => {
   try {
     const row = legacyMentorRecord(input, kind, review.owner);
     if (selected.has(row.id) && confirmed.get(row.id) === JSON.stringify(row)) {
       selected.delete(row.id);
       return false;
     }
   } catch { /* Incompatible records stay available on the device. */ }
   return true;
 };
 for (const [kind, key] of mentorGroups) existing.space[key] = array(existing.space[key], 'Guide history').filter(row => keep(row, kind));
 if (selected.size) return false;
 if (mentorGroups.every(([, key]) => (existing.space[key] as unknown[]).length === 0)) delete existing.spaces[review.sourceWorkspaceId];
 try {
   if (Object.keys(existing.spaces).length) localStorage.setItem(mentorKey, JSON.stringify(existing.source));
   else localStorage.removeItem(mentorKey);
 } catch { return false; }
 return true;
}

function stageText(input: unknown, maximum: number) {
 if (typeof input !== 'string' || input.length > maximum || /[\u0000\ud800-\udfff]/u.test(input)) throw Error();
 return input;
}

function earlierStageProfile(input: unknown) {
 if (!object(input) || Object.keys(input).some(key => !['board', 'classLevel', 'institution', 'stage', 'exam', 'subjects'].includes(key))) throw Error();
 const subjects = input.subjects ?? [];
 if (!Array.isArray(subjects) || subjects.length > 50) throw Error();
 return { board: stageText(input.board ?? '', 100), classLevel: stageText(input.classLevel ?? '', 100),
   institution: stageText(input.institution ?? '', 100), stage: stageText(input.stage ?? '', 40), exam: stageText(input.exam ?? '', 60),
   subjects: subjects.map(subject => stageText(subject, 100)) };
}

function earlierStageDraft(input: unknown, uid: string) {
 if (!object(input) || input.version !== 1 || input.personId !== uid || !object(input.fields) || Object.keys(input.fields).length !== 6) throw Error();
 const base = earlierStageProfile(JSON.parse(stageText(input.base, 10_000)));
 const { board, classLevel, institution, stage, exam, subjectsText } = input.fields;
 const fields = { board: stageText(board, 100), classLevel: stageText(classLevel, 100), institution: stageText(institution, 100),
   stage: stageText(stage, 100), exam: stageText(exam, 100), subjectsText: stageText(subjectsText, 500) };
 return { kind: 'draft' as const, id: 'stage-profile', base, fields };
}

function earlierStageDate(input: unknown) {
 if (typeof input !== 'string' || input.length !== 24 || !Number.isFinite(Date.parse(input)) ||
     new Date(input).toISOString() !== input) throw Error();
 return input;
}

function earlierStageCount(input: unknown) {
 if (!boundedInteger(input, 0, 1_000_000)) throw Error();
 return input;
}

function earlierStagePromotion(scope: unknown, actor: unknown) {
 if (!object(scope) || Object.keys(scope).some(key => !['classId', 'organizationEmail'].includes(key)) ||
     typeof scope.classId !== 'string' || !tabId.test(scope.classId) ||
     typeof actor !== 'string' || !/^[A-Za-z0-9._:@+-]{1,128}$/.test(actor)) throw Error();
 if (scope.organizationEmail !== undefined && !stageText(scope.organizationEmail, 320).trim()) throw Error();
 return { classId: scope.classId, teacherUid: actor, organization: scope.organizationEmail !== undefined };
}

function earlierStageTransition(input: Record<string, unknown>, uid: string, role: 'student' | 'professional') {
 const { id, policy, state, actor, diff } = input;
 const trigger = input.trigger ?? null;
 const promotion = trigger === 'teacher-promotion' && role === 'student' ? earlierStagePromotion(input.classScope, actor) : undefined;
 if (typeof id !== 'string' || !tabId.test(id) ||
     (!promotion && (input.classScope !== undefined || (actor !== undefined && actor !== uid))) ||
     (policy !== 'AUTO' && policy !== 'CONFIRM') || typeof state !== 'string' ||
     !['notified', 'applied', 'postponed', 'undone', 'awaiting-confirm', 'suggested', 'superseded'].includes(state) ||
     (!promotion && trigger !== null && (typeof trigger !== 'string' || !['self-confirmation', 'user-declared', 'calendar', 'evidence'].includes(trigger))) ||
     !object(diff) || typeof diff.dueDatesRetained !== 'boolean') throw Error();
 const notifiedAt = earlierStageDate(input.notifiedAt);
 const appliedAt = input.appliedAt == null ? null : earlierStageDate(input.appliedAt);
 const postponedAt = input.postponedAt == null ? null : earlierStageDate(input.postponedAt);
 const postponedUntil = input.postponedUntil == null ? null : earlierStageDate(input.postponedUntil);
 const undoneAt = input.undoneAt == null ? null : earlierStageDate(input.undoneAt);
 if ([appliedAt, postponedAt, postponedUntil, undoneAt].some(at => at && at < notifiedAt) ||
     (state === 'applied' && !appliedAt) || (state === 'undone' && (!appliedAt || !undoneAt || undoneAt < appliedAt)) ||
     (state === 'postponed' && (!postponedAt || !postponedUntil || postponedUntil < postponedAt))) throw Error();
 const eventId = input.eventId == null ? null : stageText(input.eventId, 160);
 const reasons = input.boundaryReasons ?? [];
 if (!Array.isArray(reasons) || reasons.length > 8) throw Error();
 const boundaryReasons = reasons.map(reason => stageText(reason, 120));
 const laterWorkCount = input.laterWorkCount == null ? null : earlierStageCount(input.laterWorkCount);
 const evidence = { unitsKept: earlierStageCount(diff.unitsKept), planStepsKept: earlierStageCount(diff.planStepsKept),
   openClassworkKept: earlierStageCount(diff.openClassworkKept), dueDatesRetained: diff.dueDatesRetained };
 const from = earlierStageProfile(input.from);
 const to = earlierStageProfile(input.to);
 if (promotion && (policy !== 'AUTO' || (state !== 'applied' && state !== 'undone') || !/^\d{1,2}$/.test(to.classLevel) ||
     Number(to.classLevel) - Number(from.classLevel.match(/\d+/)?.[0]) !== 1)) throw Error();
 return { kind: 'transition' as const, id, from, to, policy,
   state, trigger, reason: stageText(input.reason, 200), evidence, notifiedAt, appliedAt, postponedAt, postponedUntil, undoneAt,
   eventId, boundaryReasons, laterWorkCount, ...(promotion && { promotion }) };
}

export type DeviceStageRecord = ReturnType<typeof earlierStageDraft> | ReturnType<typeof earlierStageTransition>;

export function reviewDeviceStageRecords(uid: string, role: 'student' | 'professional') {
 const { sourceWorkspaceId, workspaceBytes, blocked } = approvedDeviceWorkspace(uid, role, 'stageRecords');
 const review = { uid, sourceWorkspaceId, workspaceBytes, blocked, draftBytes: null as string | null,
   historyBytes: null as string | null, rows: [] as DeviceStageRecord[] };
 if (!workspaceBytes) return review;
 review.draftBytes = localStorage.getItem(stageDraftKey(sourceWorkspaceId));
 review.historyBytes = localStorage.getItem(stageHistoryKey);
 if (review.draftBytes !== null) {
   try { review.rows.push(earlierStageDraft(JSON.parse(review.draftBytes), uid)); }
   catch { review.blocked++; }
 }
 if (review.historyBytes !== null) {
   try {
     const history: unknown = JSON.parse(review.historyBytes);
     if (!object(history) || history.version !== 1 || !Array.isArray(history.transitions)) throw Error();
     const owned = history.transitions.filter(entry => object(entry) && entry.personId === uid) as Record<string, unknown>[];
     const occurrences = new Map<unknown, number>();
     for (const entry of owned) occurrences.set(entry.id, (occurrences.get(entry.id) ?? 0) + 1);
     for (const entry of owned) {
       try {
         if (occurrences.get(entry.id) !== 1) throw Error();
         review.rows.push(earlierStageTransition(entry, uid, role));
       } catch { review.blocked++; }
     }
   } catch { review.blocked++; }
 }
 return review;
}

export type DeviceStageReview = ReturnType<typeof reviewDeviceStageRecords>;

export function currentDeviceStageReview(review: DeviceStageReview) {
 try {
   return Boolean(review.workspaceBytes && !deviceCopyQuarantined(review.sourceWorkspaceId, 'stageRecords') &&
     localStorage.getItem(workspaceKey) === review.workspaceBytes &&
     localStorage.getItem(stageDraftKey(review.sourceWorkspaceId)) === review.draftBytes &&
     localStorage.getItem(stageHistoryKey) === review.historyBytes);
 } catch { return false; }
}

function recoverStageCopy(bytes: string | null): unknown {
 try { return bytes === null ? null : JSON.parse(bytes); } catch { return null; }
}

export function exportDeviceStageBackup(review: DeviceStageReview) {
 if (!currentDeviceStageReview(review)) throw Error('Review this device again before downloading.');
 const draft = recoverStageCopy(review.draftBytes);
 const history = recoverStageCopy(review.historyBytes);
 const transitions = object(history) && Array.isArray(history.transitions)
   ? history.transitions.filter(entry => object(entry) && entry.personId === review.uid) : [];
 return { ...(object(draft) && draft.personId === review.uid && { draft }), transitions };
}

export function removeConfirmedDeviceStages(review: DeviceStageReview, ids: readonly string[]) {
 if (!currentDeviceStageReview(review)) return false;
 const confirmed = new Set(ids);
 if (confirmed.size !== ids.length || !ids.every(id => review.rows.some(row => row.id === id))) return false;
 try {
   const draftKey = stageDraftKey(review.sourceWorkspaceId);
   if (review.historyBytes !== null && ids.some(id => id !== 'stage-profile')) {
     const history = JSON.parse(review.historyBytes) as { version: 1; transitions: unknown[] };
     const remaining = history.transitions.filter(entry => !(object(entry) && entry.personId === review.uid &&
       typeof entry.id === 'string' && confirmed.has(entry.id)));
     if (remaining.length) localStorage.setItem(stageHistoryKey, JSON.stringify({ ...history, transitions: remaining }));
     else localStorage.removeItem(stageHistoryKey);
   }
   if (confirmed.has('stage-profile')) localStorage.removeItem(draftKey);
   return true;
 } catch { return false; }
}

const planDeferralKey = 'visionary_daily_deferrals_v1';
const planReference = /^(classwork|review|unit|build):[A-Za-z0-9:._~-]{1,600}$/;

function earlierPlanDeferral(entry: unknown, sourceWorkspaceId: string, currentDay: string) {
 if (!object(entry) || entry.workspaceId !== sourceWorkspaceId || Object.keys(entry).length !== 3 ||
     typeof entry.day !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(entry.day) ||
     typeof entry.stepId !== 'string' || !planReference.test(entry.stepId)) return null;
 const date = new Date(entry.day + 'T00:00:00.000Z');
 if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== entry.day ||
     entry.day > currentDay) return null;
 return { id: entry.day + ':' + entry.stepId, day: entry.day, stepKey: entry.stepId };
}

export function reviewDevicePlanDeferrals(uid: string, role: 'student' | 'professional', currentDay: string) {
 const { sourceWorkspaceId, workspaceBytes, blocked } = approvedDeviceWorkspace(uid, role, 'planDeferrals');
 const result = { sourceWorkspaceId, currentDay, workspaceBytes, bytes: null as string | null, blocked,
   rows: [] as NonNullable<ReturnType<typeof earlierPlanDeferral>>[] };
 if (!workspaceBytes) return result;
 result.bytes = localStorage.getItem(planDeferralKey);
 if (result.bytes === null) return result;
 let contents: unknown;
 try { contents = JSON.parse(result.bytes); } catch { return { ...result, blocked: 1 }; }
 if (!object(contents) || contents.version !== 1 || !Array.isArray(contents.deferred)) return { ...result, blocked: 1 };
 const ids = new Set<string>();
 for (const entry of contents.deferred) {
   if (!object(entry) || entry.workspaceId !== sourceWorkspaceId) continue;
   const row = earlierPlanDeferral(entry, sourceWorkspaceId, currentDay);
   if (!row) result.blocked += 1;
   else if (!ids.has(row.id)) {
     ids.add(row.id);
     result.rows.push(row);
   }
 }
 result.rows.sort((left, right) => left.id.localeCompare(right.id));
 return result;
}

export type DevicePlanDeferralReview = ReturnType<typeof reviewDevicePlanDeferrals>;

export function currentDevicePlanDeferralReview(review: DevicePlanDeferralReview) {
 if (deviceCopyQuarantined(review.sourceWorkspaceId, 'planDeferrals')) return false;
 try {
   return review.workspaceBytes !== null && review.bytes !== null &&
     localStorage.getItem(workspaceKey) === review.workspaceBytes && localStorage.getItem(planDeferralKey) === review.bytes;
 } catch { return false; }
}

export function removeConfirmedDevicePlanDeferrals(review: DevicePlanDeferralReview, transferredIds: string[]) {
 if (!currentDevicePlanDeferralReview(review) ||
     !transferredIds.every(id => review.rows.some(row => row.id === id))) return false;
 try {
   const contents = JSON.parse(review.bytes!);
   const ids = new Set(transferredIds);
   contents.deferred = contents.deferred.filter((entry: unknown) => {
     const row = earlierPlanDeferral(entry, review.sourceWorkspaceId, review.currentDay);
     return !row || !ids.has(row.id);
   });
   if (contents.deferred.length) localStorage.setItem(planDeferralKey, JSON.stringify(contents));
   else localStorage.removeItem(planDeferralKey);
   return true;
 } catch { return false; }
}

/** Opened by explicit review after the server confirms the target workspace. */
export function reviewDeviceLessons(uid: string, role: 'student' | 'professional') {
 const { sourceWorkspaceId, workspaceBytes, blocked: ownerBlocked } = approvedDeviceWorkspace(uid, role, 'learningUnits');
 const empty = { sourceWorkspaceId, rows: [] as NonNullable<ReturnType<typeof reviewLesson>>[],
   blocked: ownerBlocked, backupCount: 0, workspaceBytes: null, learningBytes: null };
 if (!workspaceBytes) return empty;
 const learningBytes = localStorage.getItem(learningKey);
 if (!learningBytes) return empty;
 const saved = JSON.parse(learningBytes);
 if (!object(saved) || saved.version !== 1 || !object(saved.spaces)) throw new Error('Device lessons could not be read.');
 const space = Object.hasOwn(saved.spaces, sourceWorkspaceId) ? saved.spaces[sourceWorkspaceId] : undefined;
 if (space === undefined) return empty;
 if (!object(space) || !Array.isArray(space.units)) throw new Error('Device lessons could not be read.');
 const completed = space.earlierCompletedLessons ?? [];
 const connected = space.earlierConnectedLessons ?? [];
 if (!Array.isArray(completed) || !Array.isArray(connected)) throw new Error('Device lessons could not be read.');
 const ids = new Map<string, number>();
 const linked = new Map<string, number>();
 for (const row of space.units) {
   if (!object(row)) continue;
   if (typeof row.id === 'string') ids.set(row.id, (ids.get(row.id) || 0) + 1);
   if (typeof row.durableSessionId === 'string') linked.set(row.durableSessionId, (linked.get(row.durableSessionId) || 0) + 1);
 }
 const rows = space.units.map(reviewLesson).filter(row => row && ids.get(row.id) === 1 &&
   (!row.connected || linked.get(row.connected.sessionId) === 1)) as NonNullable<ReturnType<typeof reviewLesson>>[];
 return { sourceWorkspaceId, rows, blocked: space.units.length - rows.length, backupCount: completed.length + connected.length,
   workspaceBytes, learningBytes };
}

export type DeviceLessonReview = ReturnType<typeof reviewDeviceLessons>;

export function currentDeviceLessonReview(review: DeviceLessonReview) {
 if (deviceCopyQuarantined(review.sourceWorkspaceId, 'learningUnits')) return false;
 try {
   return review.learningBytes !== null && review.learningBytes === localStorage.getItem(learningKey) &&
     review.workspaceBytes === localStorage.getItem(workspaceKey);
 } catch {
   return false;
 }
}

export function exportEarlierDeviceLessons(review: DeviceLessonReview) {
 if (!review.learningBytes || !currentDeviceLessonReview(review)) throw Error('Review this device again before downloading.');
 const space = JSON.parse(review.learningBytes).spaces[review.sourceWorkspaceId];
 return { version: 1, lessons: space.units, earlierCompletedLessons: space.earlierCompletedLessons ?? [],
   earlierConnectedLessons: space.earlierConnectedLessons ?? [] };
}

/** Only the reviewed rows with a confirmed receipt are eligible for cleanup.
 * A mixed-account key keeps every other row and any workspace selection. */
export function removeConfirmedDeviceLessons(review: DeviceLessonReview, transferredIds: string[]) {
 if (!review.learningBytes || !currentDeviceLessonReview(review) ||
     transferredIds.some(id => !review.rows.some(row => row.id === id))) return false;
 try {
   const saved = JSON.parse(review.learningBytes);
   const space = saved.spaces[review.sourceWorkspaceId];
   const confirmed = new Set(transferredIds);
   const historical = new Set(review.rows.filter(row => row.stage === 'completed' && confirmed.has(row.id)).map(row => row.id));
   const backups = space.units.filter((row: { id?: string } | null) => historical.has(row?.id || ''));
   if (backups.length) space.earlierCompletedLessons = [...(space.earlierCompletedLessons ?? []), ...backups];
   const attached = new Set(review.rows.filter(row => (row.connected || row.classroom) && row.stage !== 'completed' && confirmed.has(row.id)).map(row => row.id));
   const earlier = space.units.filter((row: { id?: string } | null) => attached.has(row?.id || ''));
   if (earlier.length) space.earlierConnectedLessons = [...(space.earlierConnectedLessons ?? []), ...earlier];
   space.units = space.units.filter((row: { id?: string } | null) => !confirmed.has(row?.id || ''));
   if (!space.units.length && Object.keys(space).length === 1) delete saved.spaces[review.sourceWorkspaceId];
   if (Object.keys(saved.spaces).length) localStorage.setItem(learningKey, JSON.stringify(saved));
   else localStorage.removeItem(learningKey);
   return true;
 } catch {
   return false;
 }
}

const savedDate = (value: unknown): value is string => typeof value === 'string' && value.length === 24 &&
 Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const documentEncoder = new TextEncoder();
function projectDocument(record: Record<string, unknown>, requireTitle = false) {
 const { title, body, milestones, status } = record;
 if (typeof title !== 'string' || title.length > 180 || /[\u0000-\u001f\u007f]/.test(title) || requireTitle && !title.trim() ||
     typeof body !== 'string' || body.includes('\u0000') || documentEncoder.encode(body).length > 16384 ||
     !Array.isArray(milestones) || milestones.length !== 3 || !milestones.every(value => typeof value === 'boolean') ||
     !projectStatuses.includes(status as typeof projectStatuses[number])) return null;
 return { title, body, milestones: milestones as boolean[], status: status as typeof projectStatuses[number] };
}

function reviewProjectDraft(sourceId: string, raw: unknown, originals: Map<string, { title: string } | null>) {
 if (!legacyReference.test(sourceId) || !object(raw) || typeof raw.artifactId !== 'string' ||
     !legacyReference.test(raw.artifactId) || !savedDate(raw.savedAt)) return null;
 const original = originals.get(raw.artifactId);
 if (!original || !(sourceId === raw.artifactId ||
     sourceId.startsWith(raw.artifactId + ':tab:') && tabId.test(sourceId.slice(raw.artifactId.length + 5)))) return null;
 const draft = projectDocument(raw);
 if (!draft) return null;
 let base = null;
 let retain = raw.responses !== undefined && (!object(raw.responses) || Object.keys(raw.responses).length > 0);
 if (raw.baseRevision !== undefined) {
   if (typeof raw.baseRevision !== 'string' || raw.baseRevision.length > 160000) return null;
   let pair: unknown;
   try { pair = JSON.parse(raw.baseRevision); } catch { return null; }
   if (!Array.isArray(pair) || pair.length < 5 || pair.length > 7 || !savedDate(pair[0])) return null;
   const [savedAt, title, body, milestones, status, brief, rubric] = pair;
   const payload = projectDocument({ title, body, milestones, status }, true);
   if (!payload) return null;
   base = { savedAt, payload };
   retain ||= Boolean(brief || rubric);
 }
 retain ||= Object.keys(raw).some(key => !['artifactId','title','body','milestones','status','responses','savedAt','baseRevision'].includes(key));
 return { row: { id: sourceId, artifactId: raw.artifactId, savedAt: raw.savedAt, originalTitle: original.title, base, draft }, retain };
}

const savedProjectFields = new Set(['id', 'title', 'body', 'milestones', 'status', 'updatedAt', 'versions', 'visibility', 'sharedWith']);
const relatedProjectFields = ['journeyId', 'conceptId', 'learningSessionId', 'projectBrief', 'rubric', 'shares', 'parentSummaries', 'portfolioReviews'];
type ProjectSnapshot = { savedAt: string; body: string };
type DeviceProjectRow = NonNullable<ReturnType<typeof reviewProjectDraft>>['row'] & { history?: ProjectSnapshot[] };

function reviewSavedProject(artifact: Record<string, unknown>, artifactId: string) {
 const id = 'saved-project:' + artifactId;
 const savedAt = artifact.updatedAt;
 if (!legacyReference.test(id) || !savedDate(savedAt) || !Array.isArray(artifact.versions) || artifact.versions.length > 100 ||
     (artifact.visibility !== 'private' && artifact.visibility !== 'shared') || !Array.isArray(artifact.sharedWith) ||
     Object.keys(artifact).some(key => !savedProjectFields.has(key) && !relatedProjectFields.includes(key))) return null;
 const document = projectDocument(artifact, true);
 if (!document || /\p{Surrogate}/u.test(document.title) || /\p{Surrogate}/u.test(document.body)) return null;
 const history: ProjectSnapshot[] = [];
 let newest = savedAt;
 for (const version of artifact.versions) {
   if (!object(version) || Object.keys(version).length !== 2 || !savedDate(version.at) || version.at > newest ||
       typeof version.body !== 'string' || /[\u0000\p{Surrogate}]/u.test(version.body) ||
       documentEncoder.encode(version.body).length > 16 * 1024) return null;
   newest = version.at;
   history.push({ savedAt: version.at, body: version.body });
 }
 const row: DeviceProjectRow = { id, artifactId, savedAt, originalTitle: document.title,
   base: { savedAt, payload: document }, draft: document, history: history.reverse() };
 if (documentEncoder.encode(JSON.stringify(row)).length > 192 * 1024) return null;
 return { row, retain: artifact.visibility === 'shared' || artifact.sharedWith.length > 0 ||
   relatedProjectFields.some(key => Object.hasOwn(artifact, key)) };
}

function readProjectEditor(raw: string | null) {
 if (raw === null) return { version: 1, spaces: {} as Record<string, unknown> };
 const saved: unknown = JSON.parse(raw);
 if (!object(saved) || saved.version !== 1 || !object(saved.spaces)) throw Error('Earlier Build drafts could not be read.');
 return { ...saved, spaces: saved.spaces };
}

export function reviewDeviceProjects(uid: string, role: 'student' | 'professional', includeSaved = true) {
 const approved = approvedDeviceWorkspace(uid, role, 'projectDrafts');
 const { sourceWorkspaceId, workspaceBytes, data } = approved;
 const empty = { sourceWorkspaceId, rows: [] as DeviceProjectRow[], retained: [] as string[],
   artifacts: [] as unknown[], editors: {} as Record<string, unknown>,
   blocked: approved.blocked, workspaceBytes: null, projectBytes: null as string | null };
 if (!workspaceBytes) return empty;
 const projectBytes = localStorage.getItem(projectEditorKey);
 try {
   const saved = readProjectEditor(projectBytes);
   const room = Object.hasOwn(saved.spaces, sourceWorkspaceId) ? saved.spaces[sourceWorkspaceId] : {};
   if (!object(room) || data?.artifacts !== undefined && !Array.isArray(data.artifacts)) return { ...empty, blocked: 1 };
   const artifacts = Array.isArray(data?.artifacts) ? data.artifacts : [];
   const originals = new Map<string, { title: string } | null>();
   for (const row of artifacts) {
     if (!object(row) || typeof row.id !== 'string') continue;
     const owned = boundedText(row.title, 180) && !/[\u0000-\u001f\u007f]/.test(row.title) && !originals.has(row.id);
     originals.set(row.id, owned ? { title: row.title as string } : null);
   }
   const rows: DeviceProjectRow[] = [];
   const retained: string[] = [];
   const edited = new Set<string>();
   let blocked = 0;
   for (const [key, draft] of Object.entries(room)) {
     edited.add(key);
     const separator = key.lastIndexOf(':tab:');
     if (separator > 0 && tabId.test(key.slice(separator + 5))) edited.add(key.slice(0, separator));
     if (object(draft) && typeof draft.artifactId === 'string') edited.add(draft.artifactId);
     const result = reviewProjectDraft(key, draft, originals);
     if (result) {
       rows.push(result.row);
       if (result.retain) retained.push(key);
     } else blocked++;
   }
   for (const artifact of includeSaved ? artifacts : []) {
     if (object(artifact) && typeof artifact.id === 'string' && edited.has(artifact.id)) continue;
     const row = object(artifact) && typeof artifact.id === 'string' && originals.get(artifact.id)
       ? reviewSavedProject(artifact, artifact.id) : null;
     if (row) {
       rows.push(row.row);
       if (row.retain) retained.push(row.row.id);
     } else blocked++;
   }
   return { sourceWorkspaceId, rows, retained, artifacts, editors: room, blocked, workspaceBytes, projectBytes };
 } catch {
   return { ...empty, blocked: 1 };
 }
}

export type DeviceProjectReview = ReturnType<typeof reviewDeviceProjects>;

export function currentDeviceProjectReview(review: DeviceProjectReview) {
 if (deviceCopyQuarantined(review.sourceWorkspaceId, 'projectDrafts')) return false;
 try {
   return review.workspaceBytes !== null && review.projectBytes === localStorage.getItem(projectEditorKey) &&
     review.workspaceBytes === localStorage.getItem(workspaceKey);
 } catch {
   return false;
 }
}

export function exportEarlierDeviceProjects(review: DeviceProjectReview) {
 if (!currentDeviceProjectReview(review)) throw Error('Review this device again before downloading.');
 return { version: 1, projects: review.artifacts, drafts: review.editors };
}

export function removeConfirmedDeviceProjects(review: DeviceProjectReview, transferredIds: string[],
 guide?: { source: DeviceGuideReview; ids: string[] }) {
 if (!review.workspaceBytes || !currentDeviceProjectReview(review) ||
     guide && (guide.source.workspaceBytes !== review.workspaceBytes || guide.source.sourceWorkspaceId !== review.sourceWorkspaceId ||
       !currentDeviceGuideReview(guide.source))) return false;
 const rows = transferredIds.map(id => review.rows.find(row => row.id === id));
 if (rows.some(row => !row) || new Set(transferredIds).size !== transferredIds.length) return false;
 try {
   const confirmed = rows.filter(row => row && !review.retained.includes(row.id));
   const removed = new Set(confirmed.flatMap(row => row?.history === undefined ? [] : [row.artifactId]));
   const editorIds = confirmed.flatMap(row => row && row.history === undefined ? [row.id] : []);
   const db = removed.size || guide ? readWorkspaceDb(review.workspaceBytes) : null;
   if (db && removed.size) {
     const data = db.data[review.sourceWorkspaceId];
     if (!Array.isArray(data?.artifacts)) return false;
     const remaining = data.artifacts.filter(item => !removed.has(item?.id));
     if (data.artifacts.length - remaining.length !== removed.size) return false;
     data.artifacts = remaining;
   }
   if (db && guide && !removeReviewedGuideRows(db, guide.source, guide.ids)) return false;
   if (editorIds.length) {
     const saved = readProjectEditor(review.projectBytes);
     const room = saved.spaces[review.sourceWorkspaceId];
     if (!object(room) || !editorIds.every(id => Object.hasOwn(room, id))) return false;
     for (const id of editorIds) delete room[id];
     if (!Object.keys(room).length) delete saved.spaces[review.sourceWorkspaceId];
     if (Object.keys(saved.spaces).length) localStorage.setItem(projectEditorKey, JSON.stringify(saved));
     else localStorage.removeItem(projectEditorKey);
   }
   if (db) localStorage.setItem(workspaceKey, JSON.stringify(db));
   return true;
 } catch {
   return false;
 }
}


const deviceGuideFields = ['id', 'title', 'messages', 'draft', 'createdAt', 'updatedAt',
 'useForPersonalization', 'canvasPath', 'sessionId', 'ask'];
const guideTurnFields = ['id', 'role', 'blocks', 'at', 'status'];
const isoDate = (value: unknown): value is string => typeof value === 'string' && value.length === 24 &&
 Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const deviceGuideEncoder = new TextEncoder();
const deviceGuideText = (value: unknown, maxLength: number, maxBytes: number): value is string =>
 typeof value === 'string' && value.length <= maxLength && !/[\u0000\p{Surrogate}]/u.test(value) &&
 deviceGuideEncoder.encode(value).length <= maxBytes;

function reviewGuideConversation(value: unknown) {
 if (!object(value) || Object.keys(value).some(key => !deviceGuideFields.includes(key)) ||
     typeof value.id !== 'string' || !legacyReference.test(value.id) ||
     !deviceGuideText(value.title, 180, 720) || !value.title.trim() || /[\u0000-\u001f\u007f]/u.test(value.title) ||
     !deviceGuideText(value.draft, 4000, 16000) || !isoDate(value.updatedAt) ||
     value.createdAt !== undefined && !isoDate(value.createdAt) ||
     !Array.isArray(value.messages) || value.messages.length > 200) return null;
 const turns = [];
 const seen = new Set<string>();
 let retain = Boolean(value.canvasPath || value.sessionId || value.ask || value.useForPersonalization);
 for (const message of value.messages) {
   if (!object(message) || Object.keys(message).some(key => !guideTurnFields.includes(key)) ||
       typeof message.id !== 'string' || !legacyReference.test(message.id) || seen.has(message.id) ||
       (message.role !== 'user' && message.role !== 'guide') || !isoDate(message.at) ||
       !Array.isArray(message.blocks) || !message.blocks.length) return null;
   seen.add(message.id);
   const parts: string[] = [];
   for (const block of message.blocks) {
     if (!object(block)) return null;
     const content = block.type === 'text' ? block.text
       : (block.type === 'activity' || block.type === 'action') ? block.label : undefined;
     if (!deviceGuideText(content, 12000, 12000) || !content.trim()) return null;
     if (block.type !== 'text' || Object.keys(block).some(key => key !== 'type' && key !== 'text')) retain = true;
     parts.push(content);
   }
   const text = parts.join('\n\n');
   if (!deviceGuideText(text, 12000, 12000)) return null;
   if (message.status !== undefined) retain = true;
   turns.push({ role: message.role as 'user' | 'guide', text, createdAt: message.at });
 }
 const first = turns[0]?.createdAt;
 const createdAt = typeof value.createdAt === 'string' ? value.createdAt : first && first <= value.updatedAt ? first : value.updatedAt;
 if (createdAt > value.updatedAt) return null;
 const row = { id: value.id, title: value.title, createdAt, updatedAt: value.updatedAt, draft: value.draft, turns };
 if (deviceGuideEncoder.encode(JSON.stringify(row)).length > 192 * 1024) return null;
 return { row, retain };
}

export function reviewDeviceGuide(uid: string, role: 'student' | 'professional') {
 const { sourceWorkspaceId, workspaceBytes, data, blocked: ownerBlocked } = approvedDeviceWorkspace(uid, role, 'guideConversations');
 const empty = { sourceWorkspaceId, rows: [] as NonNullable<ReturnType<typeof reviewGuideConversation>>['row'][],
   retained: [] as string[], blocked: ownerBlocked, archived: 0, workspaceBytes: null as string | null };
 if (!workspaceBytes || !data || data.conversations === undefined) return empty;
 if (!Array.isArray(data.conversations)) return { ...empty, blocked: 1 };
 const seen = new Map<string, number>();
 for (const row of data.conversations) {
   if (object(row) && typeof row.id === 'string') seen.set(row.id, (seen.get(row.id) ?? 0) + 1);
 }
 const rows = [];
 const retained = [];
 let blocked = 0;
 const linked = new Set((Array.isArray(data.sessions) ? data.sessions : []).map(session => session?.conversationId));
 for (const row of data.conversations) {
   const result = reviewGuideConversation(row);
   if (!result || seen.get(result.row.id) !== 1) {
     blocked++;
     continue;
   }
   rows.push(result.row);
   if (result.retain || linked.has(result.row.id)) retained.push(result.row.id);
 }
 const archive = (data as unknown as Record<string, unknown>).guideConversationQuarantine;
 return { sourceWorkspaceId, rows, retained, blocked, archived: Array.isArray(archive) ? archive.length : 0, workspaceBytes };
}

export type DeviceGuideReview = ReturnType<typeof reviewDeviceGuide>;

export function currentDeviceGuideReview(review: DeviceGuideReview) {
 if (deviceCopyQuarantined(review.sourceWorkspaceId, 'guideConversations')) return false;
 try {
   return review.workspaceBytes !== null && review.workspaceBytes === localStorage.getItem(workspaceKey);
 } catch {
   return false;
 }
}

export function exportEarlierDeviceGuide(review: DeviceGuideReview) {
 if (!review.workspaceBytes || !currentDeviceGuideReview(review)) throw new Error('Review this device again before downloading.');
 const db = readWorkspaceDb(review.workspaceBytes);
 const room = db.data[review.sourceWorkspaceId] as unknown as Record<string, unknown>;
 const conversations = array(room.guideConversationQuarantine, 'Earlier conversation');
 return { version: 1, conversations };
}

const classworkSteps = ['understand', 'respond', 'review'] as const;
const classworkStorageKey = (uid: string) => 'visionary_classwork_drafts_v1:' + uid;


function earlierWrittenAssignment(value: unknown, answers: Record<string, unknown>) {
 if (!object(value)) return null;
 const { id: assignmentId, class_id: classId, title, description: instructions, checks } = value;
 const teacherUid = value.teacher_id ?? value.created_by_id;
 const maxPoints = value.points ?? 100;
 if (typeof classId !== 'string' || !tabId.test(classId) || !boundedText(teacherUid, 128) ||
     !boundedText(title, 180) || !boundedText(instructions, 12000) || documentEncoder.encode(instructions).length > 12000 ||
     !boundedInteger(maxPoints, 1, 10000) || !validWrittenQuestions(checks) || !checks.length) return null;
 if (value.source_revision !== undefined && value.source_revision !== JSON.stringify([
   value.source_version, title, instructions, checks, value.objective_snapshot ?? null, value.source_provenance ?? null,
 ])) return null;
 const ids = new Set(checks.map(check => check.id));
 if (Object.keys(answers).some(questionId => !ids.has(questionId) || typeof answers[questionId] !== 'string')) return null;
 const responses = checks.flatMap(check => Object.hasOwn(answers, check.id) && answers[check.id] !== ''
   ? [{ questionId: check.id, text: answers[check.id] }] : []);
 if (!validWrittenResponses(responses, checks) || !responses.length) return null;
 // Only the fingerprint of the earlier assignment travels with the owner's answers.
 return { source: [assignmentId, classId, teacherUid, title, instructions, maxPoints, checks.map(({ id, prompt }) => [id, prompt])], responses };
}

function reviewClassworkDraft(id: string, value: unknown, source: unknown) {
 if (!tabId.test(id) || !object(value) ||
     Object.keys(value).some(key => !['text', 'playerStage', 'answers', 'selfReview'].includes(key))) return null;
 if (value.selfReview !== undefined && (!object(value.selfReview) || Object.keys(value.selfReview).length)) return null;
 if (value.answers !== undefined && (!object(value.answers) || Object.values(value.answers).some(text => typeof text !== 'string'))) return null;
 const answer = value.text === undefined ? '' : value.text;
 if (typeof answer !== 'string' || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\p{Surrogate}]/u.test(answer) ||
     documentEncoder.encode(answer).length > 12000) return null;
 const step = value.playerStage === undefined ? 'understand' : classworkSteps.find(step => step === value.playerStage);
 if (!step) return null;
 if (object(value.answers) && Object.values(value.answers).some(text => text !== '')) {
   const written = earlierWrittenAssignment(source, value.answers);
   return written && { id, answer, step, written };
 }
 return answer.length || step !== 'understand' ? { id, answer, step } : null;
}

/** Read only the signed-in learner's old response key after explicit review. */
export function reviewDeviceClasswork(uid: string, role: 'student' | 'professional') {
 const { sourceWorkspaceId, workspaceBytes, blocked } = approvedDeviceWorkspace(uid, role, 'classworkDrafts');
 const empty = { sourceWorkspaceId, workspaceBytes, uid, classworkBytes: null as string | null,
   assignmentBytes: undefined as string | null | undefined, blocked,
   rows: [] as NonNullable<ReturnType<typeof reviewClassworkDraft>>[] };
 if (!workspaceBytes) return empty;
 const classworkBytes = localStorage.getItem(classworkStorageKey(uid));
 if (classworkBytes === null) return empty;
 let value: unknown;
 try { value = JSON.parse(classworkBytes); } catch { return { ...empty, classworkBytes, blocked: 1 }; }
 if (!object(value)) return { ...empty, classworkBytes, blocked: 1 };
 const writtenIds = new Set(Object.entries(value).filter(([id, draft]) => tabId.test(id) && object(draft) &&
   object(draft.answers) && Object.values(draft.answers).some(text => typeof text === 'string' && text.length)).map(([id]) => id));
 const assignmentBytes = writtenIds.size ? localStorage.getItem(earlierAssignmentKey) : undefined;
 const sources = new Map<string, unknown>();
 if (assignmentBytes) {
   let assignments: unknown;
   try { assignments = JSON.parse(assignmentBytes); } catch { /* Leave the written drafts in the backup. */ }
   if (Array.isArray(assignments)) for (const row of assignments) {
     if (!object(row) || typeof row.id !== 'string' || !writtenIds.has(row.id)) continue;
     sources.set(row.id, sources.has(row.id) ? null : row);
   }
 }
 const result = { ...empty, classworkBytes, assignmentBytes };
 for (const [id, draft] of Object.entries(value)) {
   const row = reviewClassworkDraft(id, draft, sources.get(id));
   if (row) result.rows.push(row);
   else result.blocked++;
 }
 return result;
}

export type DeviceClassworkReview = ReturnType<typeof reviewDeviceClasswork>;

export function currentDeviceClassworkReview(review: DeviceClassworkReview) {
 try {
   return review.workspaceBytes !== null && review.classworkBytes !== null &&
     localStorage.getItem(workspaceKey) === review.workspaceBytes && localStorage.getItem(classworkStorageKey(review.uid)) === review.classworkBytes &&
     (review.assignmentBytes === undefined || localStorage.getItem(earlierAssignmentKey) === review.assignmentBytes);
 } catch { return false; }
}

export function exportEarlierDeviceClasswork(review: DeviceClassworkReview) {
 if (!currentDeviceClassworkReview(review)) throw Error('These device records changed.');
 return review.classworkBytes!;
}

export function removeConfirmedDeviceClasswork(review: DeviceClassworkReview, transferredIds: string[]) {
 if (!currentDeviceClassworkReview(review) ||
     transferredIds.some(id => !review.rows.some(row => row.id === id))) return false;
 try {
   const remaining = JSON.parse(review.classworkBytes!);
   for (const id of transferredIds) delete remaining[id];
   const classworkKey = classworkStorageKey(review.uid);
   if (Object.keys(remaining).length) localStorage.setItem(classworkKey, JSON.stringify(remaining));
   else localStorage.removeItem(classworkKey);
   return true;
 } catch { return false; }
}


export function reviewDeviceClassroomSubmissions(uid: string, role: 'student' | 'professional') {
 const { sourceWorkspaceId, workspaceBytes, blocked } = approvedDeviceWorkspace(uid, role, 'classworkSubmissions');
 const review = { uid, role, sourceWorkspaceId, workspaceBytes, blocked, bytes: null as string | null,
   assignmentBytes: null as string | null, rows: [] as ReviewedClassroomSubmission[], originals: [] as Record<string, unknown>[] };
 if (!workspaceBytes) return review;
 review.bytes = localStorage.getItem(earlierSubmissionKey);
 if (review.bytes === null) return review;
 let submissions: unknown;
 try { submissions = JSON.parse(review.bytes); } catch { return { ...review, blocked: 1 }; }
 if (!Array.isArray(submissions)) return { ...review, blocked: 1 };
 review.originals = submissions.filter(row => object(row) && row.student_id === uid);
 if (!review.originals.length) return review;

 review.assignmentBytes = localStorage.getItem(earlierAssignmentKey);
 let assignments: unknown;
 try { assignments = JSON.parse(review.assignmentBytes ?? '[]'); } catch { assignments = []; }
 const assignmentById = new Map<string, unknown>();
 if (Array.isArray(assignments)) {
   for (const row of assignments) if (object(row) && typeof row.id === 'string') {
     assignmentById.set(row.id, assignmentById.has(row.id) ? null : row);
   }
 }
 const byAssignment = new Map<unknown, number>();
 const byId = new Map<unknown, number>();
 for (const row of review.originals) {
   byAssignment.set(row.assignment_id, (byAssignment.get(row.assignment_id) ?? 0) + 1);
   byId.set(row.id, (byId.get(row.id) ?? 0) + 1);
 }
 for (const row of review.originals) {
   const source = typeof row.assignment_id === 'string' ? assignmentById.get(row.assignment_id) : null;
   const item = byAssignment.get(row.assignment_id) === 1 && byId.get(row.id) === 1 && reviewLegacyClassroomSubmission(row, source);
   if (item) review.rows.push(item);
   else review.blocked++;
 }
 review.rows.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
 return review;
}

export type DeviceClassroomSubmissionReview = ReturnType<typeof reviewDeviceClassroomSubmissions>;

export function currentDeviceClassroomSubmissions(review: DeviceClassroomSubmissionReview) {
 try {
   return !deviceCopyQuarantined(review.sourceWorkspaceId, 'classworkSubmissions') &&
     review.workspaceBytes !== null && review.bytes !== null && localStorage.getItem(workspaceKey) === review.workspaceBytes &&
     localStorage.getItem(earlierSubmissionKey) === review.bytes && localStorage.getItem(earlierAssignmentKey) === review.assignmentBytes;
 } catch { return false; }
}

export function exportDeviceClassroomSubmissions(review: DeviceClassroomSubmissionReview) {
 if (!currentDeviceClassroomSubmissions(review)) throw Error('Review this device again before downloading.');
 return { version: 1, submissions: review.originals };
}

export function removeConfirmedDeviceClassroomSubmissions(review: DeviceClassroomSubmissionReview, ids: string[]) {
 if (!ids.length || new Set(ids).size !== ids.length || !ids.every(id => review.rows.some(row => row.id === id))) return false;
 try {
   if (!approvedDeviceWorkspace(review.uid, review.role, 'classworkSubmissions').workspaceBytes ||
       localStorage.getItem(earlierAssignmentKey) !== review.assignmentBytes) return false;
   const current: unknown = JSON.parse(localStorage.getItem(earlierSubmissionKey) ?? 'null');
   if (!Array.isArray(current)) return false;
   const safeIds = new Set(ids.filter(id => !review.rows.find(row => row.id === id)?.retain));
   for (const id of safeIds) {
     const saved = review.originals.find(row => row.id === id);
     const actual = current.filter(row => object(row) && row.id === id && row.student_id === review.uid);
     if (!saved || actual.length !== 1 || JSON.stringify(actual[0]) !== JSON.stringify(saved)) return false;
   }
   if (!safeIds.size) return true;
   const rest = current.filter(row => !object(row) || row.student_id !== review.uid || typeof row.id !== 'string' || !safeIds.has(row.id));
   if (rest.length) localStorage.setItem(earlierSubmissionKey, JSON.stringify(rest));
   else localStorage.removeItem(earlierSubmissionKey);
   return true;
 } catch { return false; }
}

const reviewDraftPrefix = 'visionary_review_drafts_v1:';
const reviewKeyPrefix = (sourceWorkspaceId: string) => reviewDraftPrefix + sourceWorkspaceId + ':';

function deviceReviewDraft(id: string, assignmentId: string, value: unknown) {
 if (!tabId.test(id) || !tabId.test(assignmentId) || !object(value) ||
     Object.keys(value).some(key => !['attempt', 'grade', 'feedback', 'criterionFeedback', 'reviewRevision'].includes(key)) ||
     !boundedInteger(value.attempt, 1, 2147483646) || typeof value.grade !== 'string' ||
     value.reviewRevision !== undefined && typeof value.reviewRevision !== 'string') return null;
 if (value.criterionFeedback !== undefined && (!object(value.criterionFeedback) || Object.keys(value.criterionFeedback).length)) return null;
 const { grade, feedback } = value;
 if (grade !== '' && !/^(0|[1-9][0-9]{0,4})$/.test(grade) || typeof feedback !== 'string' ||
     /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\p{Surrogate}]/u.test(feedback) || documentEncoder.encode(feedback).length > 6000) return null;
 const points = grade === '' ? null : Number(grade);
 if (points !== null && points > 10000 || points === null && !feedback.length) return null;
 return { id, assignmentId, submissionRevision: value.attempt, feedback, points };
}

export function reviewDeviceTeacherDrafts(uid: string) {
 const { sourceWorkspaceId, workspaceBytes, blocked } = approvedDeviceWorkspace(uid, 'teacher', 'reviewDrafts');
 const result = { sourceWorkspaceId, workspaceBytes, blocked, copies: new Map<string, string>(),
   rows: [] as NonNullable<ReturnType<typeof deviceReviewDraft>>[] };
 if (!workspaceBytes) return result;
 const prefix = reviewKeyPrefix(sourceWorkspaceId);
 const seen = new Set<string>();
 const duplicates = new Set<string>();
 for (let index = 0; index < localStorage.length; index++) {
   const key = localStorage.key(index);
   if (!key?.startsWith(prefix)) continue;
   const raw = localStorage.getItem(key);
   if (raw === null) continue;
   result.copies.set(key, raw);
   let drafts: unknown;
   try { drafts = JSON.parse(raw); } catch { result.blocked++; continue; }
   if (!object(drafts)) { result.blocked++; continue; }
   for (const [id, source] of Object.entries(drafts)) {
     if (seen.has(id)) duplicates.add(id);
     seen.add(id);
     const row = deviceReviewDraft(id, key.slice(prefix.length), source);
     if (row) result.rows.push(row);
     else result.blocked++;
   }
 }
 const unique = result.rows.filter(row => !duplicates.has(row.id)).sort((first, second) => first.id < second.id ? -1 : 1);
 return { ...result, rows: unique, blocked: result.blocked + result.rows.length - unique.length };
}

export type DeviceTeacherReview = ReturnType<typeof reviewDeviceTeacherDrafts>;

const resourceEditorKey = 'visionary_resource_editor_v1';
const lessonDraftFields = new Set(['id', 'kind', 'title', 'body', 'status', 'audience', 'updatedAt', 'checks', 'objectiveSnapshot']);

function readResourceEditor(bytes: string) {
 const store: unknown = JSON.parse(bytes);
 if (!object(store) || store.version !== 1 || !object(store.spaces)) throw Error('Earlier lesson drafts could not be read.');
 return { ...store, spaces: store.spaces };
}

function privateLessonDocument(draft: Record<string, unknown>, allowReviewed = false) {
 return draft.kind === 'lesson' && (draft.status === 'draft' || allowReviewed && draft.status === 'reviewed') &&
   draft.audience === 'Personal' &&
   Object.keys(draft).every(key => lessonDraftFields.has(key)) &&
   (draft.checks === undefined || validWrittenQuestions(draft.checks, true)) && draft.objectiveSnapshot == null;
}

function preparationRecord(id: string, draft: Record<string, unknown>) {
 const { title, body, checks } = draft;
 if (!boundedText(title, 180) || title.trim() !== title || /[\x00-\x1f\x7f\p{Surrogate}]/u.test(title) ||
     typeof body !== 'string' || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\p{Surrogate}]/u.test(body) ||
     documentEncoder.encode(body).length > 12000) return null;
 return { id, title, instructions: body,
   ...(validWrittenQuestions(checks, true) && checks.length > 0 && { checks: writtenQuestionValues(checks) }) };
}

function earlierPreparation(id: string, baseKey: string, value: unknown, originals: Map<string, Record<string, unknown> | null>) {
 if (!legacyReference.test(id) || !object(value) || Object.keys(value).some(key => !['draft', 'baseRevision', 'savedAt'].includes(key)) ||
     !legacyTimestamp(value.savedAt) || !object(value.draft) || !privateLessonDocument(value.draft)) return null;
 const resourceId = value.draft.id;
 if (baseKey === 'new:lesson') {
   if (resourceId !== undefined || value.baseRevision !== undefined) return null;
 } else {
   if (resourceId !== baseKey || baseKey.startsWith('new:')) return null;
   const original = originals.get(baseKey);
   if (!original || !privateLessonDocument(original)) return null;
   const revision = JSON.stringify([original.updatedAt, original.title, original.body, original.status,
     original.audience, original.checks, original.members, original.classIds, original.objectiveSnapshot]);
   if (value.baseRevision !== revision) return null;
 }
 return preparationRecord(id, value.draft);
}

export function reviewDevicePreparationDrafts(uid: string) {
 const { sourceWorkspaceId, workspaceBytes, data, blocked } = approvedDeviceWorkspace(uid, 'teacher', 'preparationDrafts');
 const result = { sourceWorkspaceId, workspaceBytes, blocked, bytes: null as string | null,
   archive: new Map<string, unknown>(), savedCopies: [] as Record<string, unknown>[],
   savedIds: new Map<string, string>(), rows: [] as NonNullable<ReturnType<typeof preparationRecord>>[] };
 if (!workspaceBytes) return result;
 result.bytes = localStorage.getItem(resourceEditorKey);
 const spaces = result.bytes === null ? {} : readResourceEditor(result.bytes).spaces;
 const slots = Object.hasOwn(spaces, sourceWorkspaceId) ? spaces[sourceWorkspaceId] : {};
 if (!object(slots)) throw Error('Earlier lesson drafts could not be read.');
 const resources = data && Array.isArray(data.resources) ? data.resources : [];
 const originals = new Map<string, Record<string, unknown> | null>();
 for (const item of resources) {
   if (object(item) && typeof item.id === 'string') originals.set(item.id, originals.has(item.id) ? null : item);
 }
 const editedResources = new Set<string>();
 for (const [id, value] of Object.entries(slots)) {
   const separator = id.lastIndexOf(':tab:');
   const baseKey = separator >= 0 ? id.slice(0, separator) : id;
   editedResources.add(baseKey);
   if (baseKey !== 'new:lesson' && !(object(value) && object(value.draft) && value.draft.kind === 'lesson')) continue;
   result.archive.set(id, value);
   const row = separator < 0 || tabId.test(id.slice(separator + 5)) ? earlierPreparation(id, baseKey, value, originals) : null;
   if (row) result.rows.push(row);
   else result.blocked++;
 }
 for (const item of resources) {
   if (!object(item) || item.kind !== 'lesson' || item.audience !== 'Personal') continue;
   result.savedCopies.push(item);
   const id = item.id;
   if (typeof id !== 'string' || !tabId.test(id) || originals.get(id) !== item || editedResources.has(id) ||
       Object.hasOwn(slots, 'saved-lesson:' + id) || !legacyTimestamp(item.updatedAt) || !privateLessonDocument(item, true)) {
     result.blocked++;
     continue;
   }
   const row = preparationRecord('saved-lesson:' + id, item);
   if (row) {
     result.savedIds.set(row.id, id);
     result.rows.push(row);
   } else result.blocked++;
 }
 result.rows.sort((a, b) => a.id < b.id ? -1 : 1);
 return result;
}

export type DevicePreparationReview = ReturnType<typeof reviewDevicePreparationDrafts>;

export function currentDevicePreparationReview(review: DevicePreparationReview) {
 if (deviceCopyQuarantined(review.sourceWorkspaceId, 'preparationDrafts')) return false;
 try {
   return review.workspaceBytes !== null &&
     localStorage.getItem(workspaceKey) === review.workspaceBytes && localStorage.getItem(resourceEditorKey) === review.bytes;
 } catch { return false; }
}

export function exportEarlierPreparationDrafts(review: DevicePreparationReview) {
 if (!currentDevicePreparationReview(review)) throw Error('Review this device again before downloading.');
 return { version: 1, drafts: Object.fromEntries(review.archive),
   ...(review.savedCopies.length > 0 && { resources: review.savedCopies }) };
}

export function removeConfirmedPreparationDrafts(review: DevicePreparationReview, ids: string[]) {
 const confirmed = new Set(ids);
 if (!review.workspaceBytes || !currentDevicePreparationReview(review) || !confirmed.size || confirmed.size !== ids.length ||
     !ids.every(id => review.rows.some(row => row.id === id))) return false;
 try {
   const savedIds = new Set(ids.map(id => review.savedIds.get(id)).filter((id): id is string => id !== undefined));
   const editorIds = ids.filter(id => !review.savedIds.has(id));
   let updatedWorkspace: Database | undefined;
   if (savedIds.size) {
     updatedWorkspace = readWorkspaceDb(review.workspaceBytes);
     const data = updatedWorkspace.data[review.sourceWorkspaceId];
     if (!Array.isArray(data?.resources)) return false;
     const keep = data.resources.filter(item => !savedIds.has(item?.id));
     if (data.resources.length - keep.length !== savedIds.size) return false;
     data.resources = keep;
   }
   if (editorIds.length) {
     if (review.bytes === null) return false;
     const store = readResourceEditor(review.bytes);
     const slots = store.spaces[review.sourceWorkspaceId];
     if (!object(slots) || !editorIds.every(id => Object.hasOwn(slots, id))) return false;
     for (const id of editorIds) delete slots[id];
     if (!Object.keys(slots).length) delete store.spaces[review.sourceWorkspaceId];
     if (Object.keys(store.spaces).length) localStorage.setItem(resourceEditorKey, JSON.stringify(store));
     else localStorage.removeItem(resourceEditorKey);
   }
   if (updatedWorkspace) localStorage.setItem(workspaceKey, JSON.stringify(updatedWorkspace));
   return true;
 } catch { return false; }
}

const goalResourceFields = ['id', 'kind', 'title', 'body', 'status', 'audience', 'updatedAt', 'conceptId'];

function privateGoalResource(value: unknown): value is Record<string, unknown> & { id: string; updatedAt: string } {
 return object(value) && typeof value.id === 'string' && tabId.test(value.id) &&
   value.kind === 'goal' && (value.status === 'draft' || value.status === 'reviewed') && value.audience === 'Personal' &&
   legacyTimestamp(value.updatedAt) && Object.keys(value).every(key => goalResourceFields.includes(key));
}

function savedDirectionText(row: Record<string, unknown>, savedAt: string) {
 const allowed = (value: unknown, maximum: number): value is string => typeof value === 'string' &&
   value.length <= maximum && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Surrogate}]/u.test(value);
 if (!allowed(row.title, 160) || !allowed(row.body, 6000) ||
     row.conceptId !== undefined && (!allowed(row.conceptId, 256) ||
       documentEncoder.encode(row.conceptId).length > 256)) return null;
 return { title: row.title, outcome: row.body, savedAt, ...(row.conceptId ? { conceptId: row.conceptId } : {}),
   ...(row.status === 'draft' || row.status === 'reviewed' ? { status: row.status } : {}) };
}

type DirectionText = NonNullable<ReturnType<typeof savedDirectionText>>;
type DirectionRecord = { id: string; base: DirectionText | null; draft: DirectionText };

export function reviewDeviceCareerDirections(uid: string, role: 'professional' | 'teacher') {
 const { sourceWorkspaceId, workspaceBytes, data, blocked } = approvedDeviceWorkspace(uid, role, 'careerDirections');
 const review = { uid, role, sourceWorkspaceId, workspaceBytes, blocked, bytes: null as string | null,
   slots: new Map<string, unknown>(), resources: [] as unknown[], rows: [] as DirectionRecord[],
   cleanup: new Map<string, { baseId?: string; slot?: string }>() };
 if (!workspaceBytes) return review;
 review.bytes = localStorage.getItem(resourceEditorKey);
 const spaces = review.bytes === null ? {} : readResourceEditor(review.bytes).spaces;
 const slots = Object.hasOwn(spaces, sourceWorkspaceId) ? spaces[sourceWorkspaceId] : {};
 if (!object(slots)) throw Error('Earlier goal drafts could not be read.');
 const originals = new Map<string, Record<string, unknown> | null>();
 if (Array.isArray(data?.resources)) {
   for (const item of data.resources) {
     if (object(item) && item.kind === 'goal') review.resources.push(item);
     if (object(item) && typeof item.id === 'string') originals.set(item.id, originals.has(item.id) ? null : item);
   }
 }
 const createKey = role === 'teacher' ? 'new:goal' : 'new:career-direction';
 const related = new Map<string, number>();
 const candidates = [];
 for (const [slot, entry] of Object.entries(slots)) {
   const separator = slot.lastIndexOf(':tab:');
   const key = separator < 0 ? slot : slot.slice(0, separator);
   const draft = object(entry) && object(entry.draft) ? entry.draft : null;
   const recognized = key === createKey || role === 'teacher' && tabId.test(key) &&
     (draft?.kind === 'goal' || originals.get(key)?.kind === 'goal');
   if (!recognized) continue;
   review.slots.set(slot, entry);
   const baseId = key !== createKey ? key : typeof draft?.id === 'string' ? draft.id : undefined;
   if (baseId) related.set(baseId, (related.get(baseId) ?? 0) + 1);
   const original = baseId ? originals.get(baseId) : null;
   const base = privateGoalResource(original) ? savedDirectionText(original, original.updatedAt) : null;
   if (!object(entry) || !draft || !legacyTimestamp(entry.savedAt) ||
       Object.keys(entry).some(field => !['draft', 'baseRevision', 'savedAt'].includes(field)) ||
       separator >= 0 && !tabId.test(slot.slice(separator + 5)) ||
       Object.keys(draft).some(field => !goalResourceFields.includes(field)) ||
       role === 'teacher' && (draft.kind !== 'goal' || draft.audience !== 'Personal' || (draft.status !== 'draft' && draft.status !== 'reviewed')) ||
       baseId !== draft.id || baseId && (!base || !base.title.trim())) {
     review.blocked++;
     continue;
   }
   const baseRevision = role === 'professional' ? JSON.stringify(original ?? null)
     : original ? JSON.stringify([original.updatedAt, original.title, original.body, original.status, original.audience,
       original.checks, original.members, original.classIds, original.objectiveSnapshot]) : undefined;
   const text = savedDirectionText(draft, entry.savedAt);
   if (!text || entry.baseRevision !== baseRevision || !base && !text.title.trim() && !text.outcome.trim() && !text.conceptId) {
     review.blocked++;
     continue;
   }
   const row = { id: baseId ? 'saved-goal:' + baseId : slot, base, draft: text };
   candidates.push({ row, baseId, slot });
 }
 for (const value of review.resources) {
   if (object(value) && typeof value.id === 'string' && related.has(value.id)) continue;
   if (!privateGoalResource(value) || originals.get(value.id) !== value) {
     review.blocked++;
     continue;
   }
   const base = savedDirectionText(value, value.updatedAt);
   if (!base?.title.trim()) {
     review.blocked++;
     continue;
   }
   candidates.push({ row: { id: 'saved-goal:' + value.id, base, draft: base }, baseId: value.id });
 }
 const counts = new Map<string, number>();
 for (const { row } of candidates) counts.set(row.id, (counts.get(row.id) ?? 0) + 1);
 for (const { row, baseId, slot } of candidates) {
   if (baseId && (related.get(baseId) ?? 0) > 1 || counts.get(row.id) !== 1 ||
       documentEncoder.encode(JSON.stringify(row)).length > 48000) {
     review.blocked++;
     continue;
   }
   review.rows.push(row);
   review.cleanup.set(row.id, { baseId, slot });
 }
 review.rows.sort((a, b) => a.id < b.id ? -1 : 1);
 return review;
}

export type DeviceCareerDirectionReview = ReturnType<typeof reviewDeviceCareerDirections>;

export function currentDeviceCareerDirectionReview(review: DeviceCareerDirectionReview) {
 if (deviceCopyQuarantined(review.sourceWorkspaceId, 'careerDirections')) return false;
 try {
   return review.workspaceBytes !== null && localStorage.getItem(workspaceKey) === review.workspaceBytes &&
     localStorage.getItem(resourceEditorKey) === review.bytes;
 } catch { return false; }
}

export function exportEarlierCareerDirections(review: DeviceCareerDirectionReview) {
 if (!currentDeviceCareerDirectionReview(review)) throw Error('Review this device again before downloading.');
 return { version: 1, drafts: Object.fromEntries(review.slots), resources: review.resources };
}

export function removeConfirmedCareerDirections(review: DeviceCareerDirectionReview, ids: string[]) {
 if (!review.workspaceBytes || !ids.length || new Set(ids).size !== ids.length || ids.some(id => !review.cleanup.has(id))) return false;
 try {
   const entries = ids.map(id => review.cleanup.get(id)!);
   const bases = new Set(entries.flatMap(entry => entry.baseId ? [entry.baseId] : []));
   const editorIds = entries.flatMap(entry => entry.slot ? [entry.slot] : []);
   const actual = approvedDeviceWorkspace(review.uid, review.role, 'careerDirections');
   if (!actual.workspaceBytes || actual.sourceWorkspaceId !== review.sourceWorkspaceId) return false;
   // A transfer can also confirm a lesson or project in these same storage keys.
   const workspace = readWorkspaceDb(actual.workspaceBytes);
   const owner = workspace.data[review.sourceWorkspaceId];
   if (bases.size) {
     if (!Array.isArray(owner?.resources)) return false;
     for (const id of bases) {
       const current = owner.resources.filter(row => row.id === id);
       const earlier = review.resources.find(row => object(row) && row.id === id);
       if (current.length !== 1 || JSON.stringify(current[0]) !== JSON.stringify(earlier)) return false;
     }
     owner.resources = owner.resources.filter(row => !bases.has(row.id));
   }
   if (editorIds.length) {
     const bytes = localStorage.getItem(resourceEditorKey);
     if (bytes === null) return false;
     const store = readResourceEditor(bytes);
     const slots = store.spaces[review.sourceWorkspaceId];
     if (!object(slots) || !editorIds.every(slot => Object.hasOwn(slots, slot) &&
         JSON.stringify(slots[slot]) === JSON.stringify(review.slots.get(slot)))) return false;
     for (const slot of editorIds) delete slots[slot];
     if (!Object.keys(slots).length) delete store.spaces[review.sourceWorkspaceId];
     if (Object.keys(store.spaces).length) localStorage.setItem(resourceEditorKey, JSON.stringify(store));
     else localStorage.removeItem(resourceEditorKey);
   }
   if (bases.size) localStorage.setItem(workspaceKey, JSON.stringify(workspace));
   return true;
 } catch { return false; }
}

const seatKey = 'visionary_organization_billing_v1';
const earlierSeatStates = ['pending', 'acknowledged', 'cancelled'] as const;

const legacyTimestamp = (value: unknown): value is string => typeof value === 'string' && value.length === 24 &&
 Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;

function earlierSeatRow(row: Record<string, unknown>, uid: string, email: string) {
 const { id, seats, purpose, at, updatedAt, updatedBy } = row;
 const status = earlierSeatStates.find(state => state === row.status);
 const fields = ['id', 'requestedBy', 'organizationEmail', 'seats', 'purpose', 'status', 'at', 'updatedAt', 'updatedBy'];
 if (Object.keys(row).some(key => !fields.includes(key))) return null;
 if (typeof id !== 'string' || !tabId.test(id) || !boundedInteger(seats, 1, 100000) ||
     !boundedText(purpose, 1000) || purpose !== purpose.trim() ||
     /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Surrogate}]/u.test(purpose) ||
     !status || !legacyTimestamp(at)) return null;
 if (status === 'pending' ? updatedAt !== undefined || updatedBy !== undefined
     : !legacyTimestamp(updatedAt) || updatedAt < at || updatedBy !== uid) return null;
 return { id, requestedBy: uid, organizationEmail: email, seats, purpose, status, at,
   statusAt: status === 'pending' ? null : updatedAt as string };
}

const belongsToSeatOwner = (row: unknown, uid: string, email: string): row is Record<string, unknown> =>
 object(row) && row.requestedBy === uid && typeof row.organizationEmail === 'string' && row.organizationEmail.toLowerCase() === email;

export function reviewDeviceSeatRequests(uid: string, accountEmail?: string) {
 const email = accountEmail?.toLowerCase() ?? '';
 const { sourceWorkspaceId, workspaceBytes, blocked } = approvedDeviceWorkspace(uid, 'organization', 'seatRequests', email);
 const result = { sourceWorkspaceId, workspaceBytes, blocked, uid, email, bytes: null as string | null,
   rows: [] as NonNullable<ReturnType<typeof earlierSeatRow>>[], archive: [] as Record<string, unknown>[] };
 if (!workspaceBytes) return result;
 const bytes = localStorage.getItem(seatKey);
 if (!bytes) return result;
 const raw = array(JSON.parse(bytes), 'Earlier seat request');
 result.bytes = bytes;
 result.archive = raw.filter(row => belongsToSeatOwner(row, uid, email));
 const counts = new Map<unknown, number>();
 for (const row of result.archive) counts.set(row.id, (counts.get(row.id) ?? 0) + 1);
 for (const row of result.archive) {
   const request = earlierSeatRow(row, uid, email);
   if (request && counts.get(row.id) === 1) result.rows.push(request);
   else result.blocked++;
 }
 return result;
}

export type DeviceSeatRequestReview = ReturnType<typeof reviewDeviceSeatRequests>;

export function currentDeviceSeatReview(review: DeviceSeatRequestReview) {
 if (deviceCopyQuarantined(review.sourceWorkspaceId, 'seatRequests')) return false;
 try {
   return review.workspaceBytes !== null && review.bytes !== null &&
     localStorage.getItem(workspaceKey) === review.workspaceBytes && localStorage.getItem(seatKey) === review.bytes;
 } catch { return false; }
}

export function exportEarlierSeatRequests(review: DeviceSeatRequestReview) {
 if (!currentDeviceSeatReview(review)) throw new Error('Review this device again before downloading.');
 return { version: 1, requests: review.archive };
}

export function removeConfirmedDeviceSeatRequests(review: DeviceSeatRequestReview, sourceIds: string[]) {
 if (!currentDeviceSeatReview(review)) return false;
 const confirmed = new Set(sourceIds);
 if (!confirmed.size || confirmed.size !== sourceIds.length ||
     !sourceIds.every(id => review.rows.some(row => row.id === id))) return false;
 try {
   const rows = array(JSON.parse(review.bytes!), 'Earlier seat request');
   const remaining = rows.filter(row => !belongsToSeatOwner(row, review.uid, review.email) ||
     typeof row.id !== 'string' || !confirmed.has(row.id));
   if (rows.length - remaining.length !== confirmed.size) return false;
   if (remaining.length) localStorage.setItem(seatKey, JSON.stringify(remaining));
   else localStorage.removeItem(seatKey);
   return true;
 } catch { return false; }
}

export function currentDeviceTeacherReview(review: DeviceTeacherReview) {
 if (deviceCopyQuarantined(review.sourceWorkspaceId, 'reviewDrafts')) return false;
 try {
   return review.workspaceBytes !== null && localStorage.getItem(workspaceKey) === review.workspaceBytes &&
     [...review.copies].every(([key, raw]) => localStorage.getItem(key) === raw);
 } catch { return false; }
}

export function exportEarlierTeacherReviews(review: DeviceTeacherReview) {
 if (!currentDeviceTeacherReview(review)) throw Error('Review this device again before downloading.');
 return { version: 1, drafts: Object.fromEntries(review.copies) };
}

export function removeConfirmedTeacherReviews(review: DeviceTeacherReview, transferredIds: string[]) {
 const transferred = new Set(transferredIds);
 if (!currentDeviceTeacherReview(review) || transferred.size !== transferredIds.length ||
     transferredIds.some(id => !review.rows.some(row => row.id === id))) return false;
 try {
   const updated = new Map<string, Record<string, unknown>>();
   for (const row of review.rows) {
     if (!transferred.has(row.id)) continue;
     const key = reviewKeyPrefix(review.sourceWorkspaceId) + row.assignmentId;
     const drafts = updated.get(key) ?? JSON.parse(review.copies.get(key)!);
     delete drafts[row.id];
     updated.set(key, drafts);
   }
   for (const [reviewKey, drafts] of updated) {
     if (Object.keys(drafts).length) localStorage.setItem(reviewKey, JSON.stringify(drafts));
     else localStorage.removeItem(reviewKey);
   }
   return true;
 } catch { return false; }
}

const studyStorageKey = (uid: string) => 'visionary_classwork_study_v1:' + uid;
const studyText = (value: unknown, max: number): value is string =>
 typeof value === 'string' && value.length <= max && !/[\u0000\p{Surrogate}]/u.test(value);

async function reviewClassworkStudy(id: string, value: unknown) {
 if (!legacyReference.test(id) || !object(value) ||
     Object.keys(value).some(key => !['sourceRevision', 'questionDraft', 'position', 'round', 'attempts'].includes(key))) return null;
 const { sourceRevision, questionDraft, position, round, attempts } = value;
 if (typeof sourceRevision !== 'string' || !studyText(questionDraft, 2000) ||
     !boundedInteger(position, 0, 2147483646) || !boundedInteger(round, 0, 2147483646) ||
     !Array.isArray(attempts) || attempts.length > 500 || (!questionDraft && !position && !round && !attempts.length)) return null;
 let source: unknown;
 try { source = JSON.parse(sourceRevision); } catch { return null; }
 const title: unknown = Array.isArray(source) ? source[1] : null;
 if (!studyText(title, 180) || !title.trim() || /[\u0000-\u001f\u007f]/u.test(title)) return null;

 const questions: { id: string; questionRevision: string; prompt: string; options: string[] }[] = [];
 const questionIndices = new Map<string, number>();
 const history: { questionIndex: number; round: number; selection: number; correct: boolean; at: string }[] = [];
 for (const attempt of attempts as unknown[]) {
   if (!object(attempt) || !object(attempt.question) ||
       Object.keys(attempt).some(key => !['question', 'questionRevision', 'round', 'index', 'correct', 'at'].includes(key)) ||
       Object.keys(attempt.question).some(key => !['id', 'prompt', 'options'].includes(key))) return null;
   const { id: questionId, prompt, options } = attempt.question;
   const { questionRevision, round: attemptRound, index, correct, at } = attempt;
   if (typeof questionId !== 'string' || !legacyReference.test(questionId) ||
       typeof questionRevision !== 'string' || !/^[a-f0-9]{64}$/.test(questionRevision) ||
       !studyText(prompt, 3000) || !Array.isArray(options) || options.length < 2 || options.length > 12 ||
       !options.every((option): option is string => studyText(option, 1000)) ||
       !boundedInteger(attemptRound, 0, round) || !boundedInteger(index, 0, options.length - 1) ||
       typeof correct !== 'boolean' || typeof at !== 'string' || at.length !== 24 ||
       !Number.isFinite(Date.parse(at)) || new Date(at).toISOString() !== at) return null;

   const question = { id: questionId, questionRevision, prompt, options };
   const key = JSON.stringify(question);
   let questionIndex = questionIndices.get(key);
   if (questionIndex === undefined) {
     questionIndex = questions.length;
     questionIndices.set(key, questionIndex);
     questions.push(question);
   }
   history.push({ questionIndex, round: attemptRound, selection: index, correct, at });
 }
 // The old source includes material authored by the class. Persist only its title and fingerprint.
 const bytes = await crypto.subtle.digest('SHA-256', documentEncoder.encode(sourceRevision));
 const sourceFingerprint = 'sha256:' + Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
 const snapshot = { id, title, sourceFingerprint, question: questionDraft, position, round, questions, attempts: history };
 return documentEncoder.encode(JSON.stringify(snapshot)).length <= 192 * 1024 ? snapshot : null;
}

/** Read the selected personal workspace after its owner asks to review earlier copies. */
export async function reviewDeviceClassworkStudies(uid: string, role: 'student' | 'professional') {
 const { sourceWorkspaceId, workspaceBytes, blocked } = approvedDeviceWorkspace(uid, role, 'classworkStudies');
 const result = { sourceWorkspaceId, workspaceBytes, uid, studyBytes: null as string | null, blocked,
   rows: [] as NonNullable<Awaited<ReturnType<typeof reviewClassworkStudy>>>[] };
 if (!workspaceBytes) return result;
 result.studyBytes = localStorage.getItem(studyStorageKey(uid));
 if (result.studyBytes === null) return result;
 let value: unknown;
 try { value = JSON.parse(result.studyBytes); } catch { return { ...result, blocked: 1 }; }
 if (!object(value)) return { ...result, blocked: 1 };
 if (!Object.hasOwn(value, sourceWorkspaceId)) return result;
 const selected = value[sourceWorkspaceId];
 if (!object(selected)) return { ...result, blocked: 1 };
 for (const [id, entry] of Object.entries(selected)) {
   const snapshot = await reviewClassworkStudy(id, entry);
   if (snapshot) result.rows.push(snapshot);
   else result.blocked++;
 }
 return result;
}

export type DeviceClassworkStudyReview = Awaited<ReturnType<typeof reviewDeviceClassworkStudies>>;
export type EarlierClassroomStudy = DeviceClassworkStudyReview['rows'][number];

export function currentDeviceClassworkStudyReview(review: DeviceClassworkStudyReview) {
 try {
   return review.workspaceBytes !== null && review.studyBytes !== null &&
     localStorage.getItem(workspaceKey) === review.workspaceBytes && localStorage.getItem(studyStorageKey(review.uid)) === review.studyBytes;
 } catch { return false; }
}

export function exportEarlierDeviceClassworkStudies(review: DeviceClassworkStudyReview) {
 if (!currentDeviceClassworkStudyReview(review)) throw Error('These earlier studies changed.');
 let originals: unknown;
 try { originals = JSON.parse(review.studyBytes!); } catch { return review.studyBytes!; }
 return object(originals) ? JSON.stringify({ [review.sourceWorkspaceId]: originals[review.sourceWorkspaceId] }) : review.studyBytes!;
}

export function removeConfirmedDeviceClassworkStudies(review: DeviceClassworkStudyReview, transferredIds: string[]) {
 if (!currentDeviceClassworkStudyReview(review) ||
     transferredIds.some(id => !review.rows.some(row => row.id === id))) return false;
 try {
   const remaining = JSON.parse(review.studyBytes!);
   const selected = remaining[review.sourceWorkspaceId];
   for (const id of transferredIds) delete selected[id];
   if (!Object.keys(selected).length) delete remaining[review.sourceWorkspaceId];
   const studyKey = studyStorageKey(review.uid);
   if (Object.keys(remaining).length) localStorage.setItem(studyKey, JSON.stringify(remaining));
   else localStorage.removeItem(studyKey);
   return true;
 } catch { return false; }
}

function removeReviewedGuideRows(db: Database, review: DeviceGuideReview, transferredIds: string[]) {
 if (transferredIds.some(id => !review.rows.some(row => row.id === id))) return false;
 const removed = new Set(transferredIds);
 const retained = new Set(review.retained);
 const room = db.data[review.sourceWorkspaceId] as unknown as Record<string, unknown>;
 const conversations = array(room.conversations, 'Conversation');
 const previous = room.guideConversationQuarantine;
 if (previous !== undefined && !Array.isArray(previous)) return false;
 const copied = conversations.filter(row => object(row) && typeof row.id === 'string' && removed.has(row.id) && retained.has(row.id));
 if (copied.length) room.guideConversationQuarantine = [...(Array.isArray(previous) ? previous : []), ...copied];
 room.conversations = conversations.filter(row => !object(row) || typeof row.id !== 'string' || !removed.has(row.id));
 if (typeof room.activeConversationId === 'string' && removed.has(room.activeConversationId)) delete room.activeConversationId;
 return true;
}

export function removeConfirmedDeviceGuide(review: DeviceGuideReview, transferredIds: string[]) {
 if (!review.workspaceBytes || !currentDeviceGuideReview(review)) return false;
 try {
   const db = readWorkspaceDb(review.workspaceBytes);
   if (!removeReviewedGuideRows(db, review, transferredIds)) return false;
   localStorage.setItem(workspaceKey, JSON.stringify(db));
   return true;
 } catch {
   return false;
 }
}

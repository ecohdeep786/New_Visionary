import type { Database, RequestContext, Role, WorkspaceData } from '../domain/workspace.ts';
import { workspaceIdentity } from './workspaceService.ts';
import { inspectAuxiliaryOwnership, type AuxiliaryOwnershipReview } from './localAuxiliaryReview.ts';

interface ContentSpace { graphs: { syllabus: { status: string }; concepts: { status: string }[] }[]; aliases: Record<string, string>; gaps: unknown[] }
interface LearningSpace { units: unknown[] }
interface MentorSpace { owner: string; role: Role; evidence: unknown[]; events: unknown[]; memory: unknown[] }
interface ScopedStore<T> { version: number; spaces: Record<string, T> }
export interface LocalMigrationCounts {
 conversations: number; sessions: number; artifacts: number; resources: number;
 contentGraphs: number; provisionalConcepts: number; conceptAliases: number; dataGaps: number;
 learningUnits: number; evidence: number; events: number; memoryEntries: number;
}
export interface LocalWorkspaceMigrationPreview {
 sourceWorkspaceId: string; role: Role; counts: LocalMigrationCounts;
}
export interface LocalMigrationPreview {
 sourcePersonId: string; workspaces: LocalWorkspaceMigrationPreview[];
 connectedWorkspacesNeedingReview: number; unassignedStoreSpaces: number;
 relationshipsNeedingReconsent: number; blockers: string[];
 additionalStoresNeedingReview: string[];
 auxiliaryOwnership: AuxiliaryOwnershipReview[];
 readyForOwnerMapping: boolean; transferPerformed: false;
}
export interface ProposedTargetWorkspace { sourceWorkspaceId: string; targetWorkspaceId: string; role: Role }
export interface LocalMigrationMappingPlan {
 sourcePersonId: string; proposedTargetPersonId: string;
 workspaces: { sourceWorkspaceId: string; proposedTargetWorkspaceId: string; role: Role; counts: LocalMigrationCounts }[];
 requiresServerVerification: true; requiresUserConfirmation: true; transferPerformed: false;
}

function object(value: unknown): value is Record<string, unknown> { return Boolean(value && typeof value === 'object' && !Array.isArray(value)); }
function readWorkspaceDb(raw = localStorage.getItem('visionary_workspace_v2')): Database {

 if (!raw) throw new Error('No local workspace is available for migration review.');
 try {
  const db: unknown = JSON.parse(raw);
  if (!object(db) || db.version !== 2 || !Array.isArray(db.people) || !Array.isArray(db.workspaces) || !object(db.data) || !Array.isArray(db.relationships)) throw Error();
  return db as unknown as Database;
 } catch { throw new Error('Local workspace records could not be read. No data was changed.'); }
}
function readScopedStore<T>(key: string, version: number): ScopedStore<T> {
 const raw = localStorage.getItem(key);
 if (!raw) return { version, spaces: {} };
 try {
  const value: unknown = JSON.parse(raw);
  if (!object(value) || value.version !== version || !object(value.spaces)) throw Error();
  return value as unknown as ScopedStore<T>;
 } catch { throw new Error(`Local ${key} records need review before migration. No data was changed.`); }
}
function array(value: unknown, label: string): unknown[] {
 if (!Array.isArray(value)) throw new Error(`${label} records need review before migration. No data was changed.`);
 return value;
}
function counts(data: WorkspaceData, content?: ContentSpace, learning?: LearningSpace, mentor?: MentorSpace): LocalMigrationCounts {
 const graphs = content ? array(content.graphs, 'Curriculum') as ContentSpace['graphs'] : [];
 if (content && (!object(content.aliases) || !Array.isArray(content.gaps))) throw new Error('Curriculum records need review before migration. No data was changed.');
 if (learning) array(learning.units, 'Learning activity');
 if (mentor) { array(mentor.evidence, 'Evidence'); array(mentor.events, 'Interaction event'); array(mentor.memory, 'Memory'); }
 return {
  conversations: array(data.conversations, 'Conversation').length, sessions: array(data.sessions, 'Session').length,
  artifacts: array(data.artifacts, 'Project').length, resources: array(data.resources, 'Resource').length,
  contentGraphs: graphs.length,
  provisionalConcepts: graphs.reduce((sum, graph) => {
   if (!object(graph) || !Array.isArray(graph.concepts)) throw new Error('Curriculum records need review before migration. No data was changed.');
   return sum + graph.concepts.filter(concept => concept.status === 'provisional').length;
  }, 0),
  conceptAliases: content ? Object.keys(content.aliases).length : 0, dataGaps: content?.gaps.length ?? 0,
  learningUnits: learning?.units.length ?? 0, evidence: mentor?.evidence.length ?? 0,
  events: mentor?.events.length ?? 0, memoryEntries: mentor?.memory.length ?? 0,
 };
}

/** Read-only preview. It never exports, uploads, deletes, or assigns an unowned record. */
export function inspectLocalMigration(ctx: RequestContext): LocalMigrationPreview {
 if (ctx.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
 workspaceIdentity(ctx);
 const db = readWorkspaceDb();
 const content = readScopedStore<ContentSpace>('visionary_content_v1', 1);
 const learning = readScopedStore<LearningSpace>('visionary_learning_pipeline_v1', 1);
 const mentor = readScopedStore<MentorSpace>('visionary_mentor_v1', 1);
 const workspaceIds = new Set<string>();
 const duplicateWorkspaceIds = new Set<string>();
 for (const workspace of db.workspaces) {
  if (workspaceIds.has(workspace.id)) duplicateWorkspaceIds.add(workspace.id);
  workspaceIds.add(workspace.id);
 }
 const knownWorkspaceIds = new Set(db.workspaces.map(workspace => workspace.id));
 const unassignedStoreSpaces = new Set([
  ...Object.keys(content.spaces), ...Object.keys(learning.spaces), ...Object.keys(mentor.spaces),
 ].filter(id => !knownWorkspaceIds.has(id))).size;
 const workspaces: LocalWorkspaceMigrationPreview[] = [];
 let connectedWorkspacesNeedingReview = 0;
 const blockers: string[] = [];
 const auxiliaryOwnership = inspectAuxiliaryOwnership(ctx, db);
 const additionalStoresNeedingReview = auxiliaryOwnership.filter(row => row.requiresReview).map(row => row.label);
 if(additionalStoresNeedingReview.length)blockers.push('Additional local stores require their own ownership and version review before mapping. Core workspace counts do not include these records.');
 for (const workspace of db.workspaces.filter(item => item.personId === ctx.personId)) {
  if (duplicateWorkspaceIds.has(workspace.id)) { blockers.push('A workspace identifier has conflicting owners and must be reviewed.'); continue; }
  // Organization membership is separate from personal ownership; it must be reviewed by the server.
  if (workspace.organizationId) { connectedWorkspacesNeedingReview++; continue; }
  const data = db.data[workspace.id];
  if (!data) { blockers.push('An owned workspace has no saved data.'); continue; }
  const state = mentor.spaces[workspace.id];
  if (state && (state.owner !== ctx.personId || state.role !== workspace.role)) {
   blockers.push('Learning evidence ownership does not match an owned workspace.');
   continue;
  }
  workspaces.push({ sourceWorkspaceId: workspace.id, role: workspace.role, counts: counts(data, content.spaces[workspace.id], learning.spaces[workspace.id], state) });
 }
 if (unassignedStoreSpaces) blockers.push('Some local activity has no known workspace owner and must not be assigned automatically.');
 if (connectedWorkspacesNeedingReview) blockers.push('Connected organization workspaces require renewed membership review.');
 if (ctx.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
 return {
  sourcePersonId: ctx.personId, workspaces, connectedWorkspacesNeedingReview, unassignedStoreSpaces,
  relationshipsNeedingReconsent: db.relationships.filter(row => row.from === ctx.personId || row.to === ctx.personId).length,
  additionalStoresNeedingReview, auxiliaryOwnership, blockers, readyForOwnerMapping: blockers.length === 0, transferPerformed: false,
 };
}

/** Validates a proposed mapping only. Neither local identity nor a caller-provided target proves server ownership. */
export function planLocalMigrationMapping(ctx: RequestContext, proposedTargetPersonId: string, proposed: ProposedTargetWorkspace[]): LocalMigrationMappingPlan {
 const preview = inspectLocalMigration(ctx);
 if (!preview.readyForOwnerMapping) throw new Error('Review the unresolved local records before mapping workspaces. No data was changed.');
 if (typeof proposedTargetPersonId !== 'string' || !proposedTargetPersonId.trim() || !Array.isArray(proposed) || proposed.length !== preview.workspaces.length) {
  throw new Error('Map every owned personal workspace to one target workspace. No data was changed.');
 }
 const source = new Map(preview.workspaces.map(item => [item.sourceWorkspaceId, item]));
 const seenSource = new Set<string>();
 const seenTarget = new Set<string>();
 const workspaces = proposed.map(item => {
  const own = item && source.get(item.sourceWorkspaceId);
  if (!own || own.role !== item.role || typeof item.targetWorkspaceId !== 'string' || !item.targetWorkspaceId.trim() || seenSource.has(item.sourceWorkspaceId) || seenTarget.has(item.targetWorkspaceId)) {
   throw new Error('Workspace mapping has a missing, duplicate, or cross-role target. No data was changed.');
  }
  seenSource.add(item.sourceWorkspaceId);
  seenTarget.add(item.targetWorkspaceId);
  return { sourceWorkspaceId: own.sourceWorkspaceId, proposedTargetWorkspaceId: item.targetWorkspaceId, role: own.role, counts: own.counts };
 });
 if (seenSource.size !== source.size) throw new Error('Every owned workspace needs an explicit target. No data was changed.');
 return { sourcePersonId: ctx.personId, proposedTargetPersonId: proposedTargetPersonId.trim(), workspaces,
  requiresServerVerification: true, requiresUserConfirmation: true, transferPerformed: false };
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

function reviewLesson(value: unknown) {
 if (!object(value)) return null;
 const { id, conceptId, title, locale, stage, updatedAt, practiceRound, explanation } = value;
 if (typeof id !== 'string' || !legacyReference.test(id) || typeof conceptId !== 'string' || !legacyReference.test(conceptId) ||
     !boundedText(title, 160) || !legacyLocales.includes(locale as typeof legacyLocales[number]) ||
     !legacyStages.includes(stage as typeof legacyStages[number]) ||
     typeof updatedAt !== 'string' || updatedAt.length !== 24 || !Number.isFinite(Date.parse(updatedAt)) ||
     new Date(updatedAt).toISOString() !== updatedAt || !boundedInteger(practiceRound, 0, 99) ||
     explanation !== undefined && !boundedText(explanation, 1800)) return null;
 // Preserve the original for reconciliation if it contains submitted work,
 // a separate reference or an in-flight command.
 if (value.answer || value.checkPassed || value.practicePassed || value.pending || value.response || value.classId || value.artifactId ||
     value.conversationId || Object.keys(value).some(key => key.startsWith('durable')) ||
     (value.attempts !== undefined && (!Array.isArray(value.attempts) || value.attempts.length > 0))) return null;
 const question = value.question;
 if (question !== undefined && (!object(question) || typeof question.id !== 'string' || !legacyReference.test(question.id) ||
     !boundedText(question.prompt, 512) || !Array.isArray(question.options) || question.options.length < 2 ||
     question.options.length > 8 || !question.options.every(option => boundedText(option, 240)))) return null;
 const savedQuestion = object(question) ? { id: question.id as string, prompt: question.prompt as string, options: question.options as string[] } : undefined;
 const answer = value.answerDraft;
 if (answer !== undefined && (!savedQuestion || !object(answer) || answer.round !== practiceRound ||
     answer.questionVersion !== JSON.stringify(question) || !boundedInteger(answer.index, 0, savedQuestion.options.length - 1))) return null;
 const selection = object(answer) ? answer.index as number : undefined;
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
 return { id, conceptId, title, stage, locale, updatedAt, practiceRound,
   ...(explanation === undefined ? {} : { explanation }), ...(source ? { source } : {}),
   ...(savedQuestion ? { question: savedQuestion } : {}), ...(selection === undefined ? {} : { selection }),
   ...(representation ? { representation } : {}) };
}

function approvedDeviceWorkspace(uid: string, role: 'student' | 'professional') {
 const sourceWorkspaceId = uid + ':' + role;
 const empty = { sourceWorkspaceId, blocked: 0, workspaceBytes: null, data: null };
 const workspaceBytes = localStorage.getItem(workspaceKey);
 if (!workspaceBytes) return empty;
 const db = readWorkspaceDb(workspaceBytes);
 const owners = db.people.filter(person => person?.id === uid);
 const spaces = db.workspaces.filter(workspace => workspace?.id === sourceWorkspaceId);
 if (!owners.length && !spaces.some(workspace => workspace.personId === uid)) return empty;
 if (owners.length !== 1 || !Array.isArray(owners[0].roles) || !owners[0].roles.includes(role) ||
     spaces.length !== 1 || spaces[0].personId !== uid || spaces[0].role !== role || spaces[0].organizationId) {
   return { ...empty, blocked: 1 };
 }
 return { sourceWorkspaceId, blocked: 0, workspaceBytes,
   data: Object.hasOwn(db.data, sourceWorkspaceId) ? db.data[sourceWorkspaceId] : null };
}

/** Opened by explicit review after the server confirms the target workspace. */
export function reviewDeviceLessons(uid: string, role: 'student' | 'professional') {
 const { sourceWorkspaceId, workspaceBytes, blocked: ownerBlocked } = approvedDeviceWorkspace(uid, role);
 const empty = { sourceWorkspaceId, rows: [] as NonNullable<ReturnType<typeof reviewLesson>>[],
   blocked: ownerBlocked, workspaceBytes: null, learningBytes: null };
 if (!workspaceBytes) return empty;
 const learningBytes = localStorage.getItem(learningKey);
 if (!learningBytes) return empty;
 const saved = JSON.parse(learningBytes);
 if (!object(saved) || saved.version !== 1 || !object(saved.spaces)) throw new Error('Device lessons could not be read.');
 const space = Object.hasOwn(saved.spaces, sourceWorkspaceId) ? saved.spaces[sourceWorkspaceId] : undefined;
 if (space === undefined) return empty;
 if (!object(space) || !Array.isArray(space.units)) throw new Error('Device lessons could not be read.');
 const seen = new Map<string, number>();
 for (const row of space.units) {
   if (object(row) && typeof row.id === 'string') seen.set(row.id, (seen.get(row.id) || 0) + 1);
 }
 const rows = [];
 let blocked = 0;
 for (const raw of space.units) {
   const row = reviewLesson(raw);
   if (row && seen.get(row.id) === 1) rows.push(row);
   else blocked++;
 }
 return { sourceWorkspaceId, rows, blocked, workspaceBytes, learningBytes };
}

export type DeviceLessonReview = ReturnType<typeof reviewDeviceLessons>;

export function currentDeviceLessonReview(review: DeviceLessonReview) {
 try {
   return review.learningBytes !== null && review.learningBytes === localStorage.getItem(learningKey) &&
     review.workspaceBytes === localStorage.getItem(workspaceKey);
 } catch {
   return false;
 }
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

export function reviewDeviceProjects(uid: string, role: 'student' | 'professional') {
 const approved = approvedDeviceWorkspace(uid, role);
 const { sourceWorkspaceId, workspaceBytes, data } = approved;
 const empty = { sourceWorkspaceId, rows: [] as NonNullable<ReturnType<typeof reviewProjectDraft>>['row'][],
   retained: [] as string[], blocked: approved.blocked, workspaceBytes: null, projectBytes: null };
 if (!workspaceBytes) return empty;
 const projectBytes = localStorage.getItem(projectEditorKey);
 if (!projectBytes) return empty;
 try {
   const saved: unknown = JSON.parse(projectBytes);
   if (!object(saved) || saved.version !== 1 || !object(saved.spaces)) return { ...empty, blocked: 1 };
   const room = Object.hasOwn(saved.spaces, sourceWorkspaceId) ? saved.spaces[sourceWorkspaceId] : undefined;
   if (room === undefined) return empty;
   if (!object(room) || !Array.isArray(data?.artifacts)) return { ...empty, blocked: 1 };
   const originals = new Map<string, { title: string } | null>();
   for (const row of data.artifacts) {
     if (!object(row) || typeof row.id !== 'string') continue;
     const owned = boundedText(row.title, 180) && !/[\u0000-\u001f\u007f]/.test(row.title) && !originals.has(row.id);
     originals.set(row.id, owned ? { title: row.title as string } : null);
   }
   const rows = [];
   const retained = [];
   let blocked = 0;
   for (const [key, draft] of Object.entries(room)) {
     const result = reviewProjectDraft(key, draft, originals);
     if (result) {
       rows.push(result.row);
       if (result.retain) retained.push(key);
     } else blocked++;
   }
   return { sourceWorkspaceId, rows, retained, blocked, workspaceBytes, projectBytes };
 } catch {
   return { ...empty, blocked: 1 };
 }
}

export type DeviceProjectReview = ReturnType<typeof reviewDeviceProjects>;

export function currentDeviceProjectReview(review: DeviceProjectReview) {
 try {
   return review.projectBytes !== null && review.projectBytes === localStorage.getItem(projectEditorKey) &&
     review.workspaceBytes === localStorage.getItem(workspaceKey);
 } catch {
   return false;
 }
}

export function removeConfirmedDeviceProjects(review: DeviceProjectReview, transferredIds: string[]) {
 if (!review.projectBytes || !currentDeviceProjectReview(review) ||
     transferredIds.some(id => !review.rows.some(row => row.id === id))) return false;
 try {
   const saved = JSON.parse(review.projectBytes);
   const room = saved.spaces[review.sourceWorkspaceId];
   for (const id of transferredIds) {
     if (!review.retained.includes(id)) delete room[id];
   }
   if (!Object.keys(room).length) delete saved.spaces[review.sourceWorkspaceId];
   if (Object.keys(saved.spaces).length) localStorage.setItem(projectEditorKey, JSON.stringify(saved));
   else localStorage.removeItem(projectEditorKey);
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
 const { sourceWorkspaceId, workspaceBytes, data, blocked: ownerBlocked } = approvedDeviceWorkspace(uid, role);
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

export function removeConfirmedDeviceGuide(review: DeviceGuideReview, transferredIds: string[]) {
 if (!review.workspaceBytes || !currentDeviceGuideReview(review) ||
     transferredIds.some(id => !review.rows.some(row => row.id === id))) return false;
 try {
   const removed = new Set(transferredIds);
   const retained = new Set(review.retained);
   const db = readWorkspaceDb(review.workspaceBytes);
   const room = db.data[review.sourceWorkspaceId] as unknown as Record<string, unknown>;
   const conversations = array(room.conversations, 'Conversation');
   const previous = room.guideConversationQuarantine;
   if (previous !== undefined && !Array.isArray(previous)) return false;
   const copied = conversations.filter(row => object(row) && typeof row.id === 'string' && removed.has(row.id) && retained.has(row.id));
   if (copied.length) room.guideConversationQuarantine = [...(Array.isArray(previous) ? previous : []), ...copied];
   room.conversations = conversations.filter(row => !object(row) || typeof row.id !== 'string' || !removed.has(row.id));
   if (typeof room.activeConversationId === 'string' && removed.has(room.activeConversationId)) delete room.activeConversationId;
   localStorage.setItem(workspaceKey, JSON.stringify(db));
   return true;
 } catch {
   return false;
 }
}

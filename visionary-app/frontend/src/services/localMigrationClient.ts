import type { DeviceGuideReview, DeviceLessonReview, DeviceProjectReview } from './localMigrationService.ts';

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

type TransferBatch = { kind: 'learningUnits'; rows: DeviceLessonReview['rows'] }
 | { kind: 'projectDrafts'; rows: DeviceProjectReview['rows'] }
 | { kind: 'guideConversations'; rows: DeviceGuideReview['rows'] };

export async function prepareDeviceTransfer(review: DeviceLessonReview, uid: string, targetWorkspaceId: string, role: string,
 projectReview?: DeviceProjectReview, guideReview?: DeviceGuideReview) {
 const target = { sourceWorkspaceId: review.sourceWorkspaceId, targetWorkspaceId, role };
 if ([projectReview, guideReview].some(source => source && target.sourceWorkspaceId !== source.sourceWorkspaceId)) throw unconfirmed();
 const lessonBatches: DeviceLessonReview['rows'][] = [];
 for (const lesson of review.rows) {
   const batch = lessonBatches.at(-1);
   if (!batch || batch.length === 5 || encoder.encode(JSON.stringify([...batch, lesson])).length > 16_000) {
     if (lessonBatches.length === 8) break;
     lessonBatches.push([lesson]);
   } else batch.push(lesson);
 }
 const projects = projectReview?.rows.slice(0, 8 - lessonBatches.length) ?? [];
 const conversations = guideReview?.rows.slice(0, 8 - lessonBatches.length - projects.length) ?? [];
 const batches: TransferBatch[] = [
   ...lessonBatches.map(rows => ({ kind: 'learningUnits' as const, rows })),
   ...projects.map(row => ({ kind: 'projectDrafts' as const, rows: [row] })),
   ...conversations.map(row => ({ kind: 'guideConversations' as const, rows: [row] })),
 ];
 if (!batches.length) return null;
 const manifest = await Promise.all(batches.map(async ({ kind, rows }, batchIndex) => ({
   batchIndex, digest: await digest(rows), count: rows.length, ...(kind === 'learningUnits' ? {} : { kind }),
 })));
 const lessons = lessonBatches.flat();
 const fingerprints = new Map(await Promise.all(lessons.map(async lesson => [lesson.id, await digest(lesson)] as const)));
 const sourceDigest = await digest([1, uid, target, manifest]);
 return { target, sourceDigest, manifest, batches, lessons, projects, conversations, fingerprints,
   remainingLessons: review.rows.length - lessons.length, remainingProjects: (projectReview?.rows.length ?? 0) - projects.length,
   remainingConversations: (guideReview?.rows.length ?? 0) - conversations.length };
}

type TransferPlan = NonNullable<Awaited<ReturnType<typeof prepareDeviceTransfer>>>;
type Transport = (path: string, options: { accountId: string; method?: 'POST'; body?: unknown; signal?: AbortSignal;
 beforeSend: () => void }) => Promise<unknown>;
type ReadLesson = (id: string, signal?: AbortSignal) => Promise<{
 imported?: { fingerprint: string; title: string };
 resume?: { revision: number } | null;
}>;
type ProjectDocument = { title: string; body: string; milestones: boolean[]; status: string };
type ReadProject = (id: string, signal?: AbortSignal) => Promise<{
 baseRevision: number;
 base: (ProjectDocument & { deviceSavedAt?: string }) | null;
 draft: (ProjectDocument & { sourceRevision: number }) | null;
}>;
const documentMatches = (received: ProjectDocument | null, expected: ProjectDocument) => Boolean(received &&
  received.title === expected.title && received.body === expected.body && received.status === expected.status &&
  JSON.stringify(received.milestones) === JSON.stringify(expected.milestones));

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
   if (received.version !== 1 || received.uid !== accountId || received.workspaceId !== workspaceId ||
       !id(received.migrationId, uuid) || !id(received.sourceDigest, digestFormat) ||
       expectedDigest && received.sourceDigest !== expectedDigest || !date(received.createdAt) ||
       !count(lessons) || !count(projects) || !count(conversations) ||
       lessons + projects + conversations < 1 || lessons + projects + conversations > 40) throw unconfirmed();
   if (received.status === 'complete') {
     if (!id(received.receiptDigest, digestFormat) || !date(received.completedAt)) throw unconfirmed();
   } else if (received.status !== 'in_progress') throw unconfirmed();
   const conversationId = received.conversationId;
   if (conversationId !== undefined && (received.status !== 'complete' || conversations !== 1 || !id(conversationId, uuid))) throw unconfirmed();
   return {
     migrationId: received.migrationId, sourceDigest: received.sourceDigest, status: received.status,
     count: lessons + projects + conversations, lessons, projects, conversations, conversationId,
     receiptDigest: received.receiptDigest as string | undefined,
   };
 };
 async function status(signal?: AbortSignal, sourceDigest?: string) {
   const params = new URLSearchParams({ workspaceId, ...(sourceDigest ? { sourceDigest } : {}) });
   const result = await send('/status?' + params, signal);
   const supported = result.supported as { projectDrafts?: boolean; guideConversations?: boolean } | undefined;
   return { current: result.transfer === null ? null : transfer(result.transfer, sourceDigest),
     projectDrafts: supported?.projectDrafts === true, guideConversations: supported?.guideConversations === true };
 }
 async function move(plan: TransferPlan, readers: { lesson: ReadLesson; project: ReadProject; guide?: ReadGuide },
   onProgress: (confirmed: number) => void, signal: AbortSignal) {
   const { sourceDigest, target, lessons, projects, conversations, batches, manifest } = plan;
   if (target.targetWorkspaceId !== workspaceId || (conversations.length && !readers.guide)) throw unconfirmed();
   const initial = await send('/sessions', signal, { version: 1, commandId: await commandId([sourceDigest, 'start']),
     sourcePersonId: accountId, sourceDigest, targets: [target], batches: manifest });
   const started = transfer(initial, sourceDigest);
   const { migrationId, count } = started;
   if (started.lessons !== lessons.length || started.projects !== projects.length ||
       started.conversations !== conversations.length || initial.acceptedTargets !== 1 ||
       !Array.isArray(initial.blockers) || initial.blockers.length) throw unconfirmed();
   const base = '/' + migrationId;
   let done = 0;
   const seen = new Set<string>();
   const copiedProjects: string[] = [];
   const copiedConversations: string[] = [];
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
         const restored = await readers.lesson(targetId(lesson.id, uuid), signal);
         guard();
         if (restored.imported?.fingerprint !== plan.fingerprints.get(lesson.id) || restored.imported?.title !== lesson.title ||
             !restored.resume || restored.resume.revision < 1) throw unconfirmed();
       }));
     } else if (batch.kind === 'guideConversations') {
       const conversation = batch.rows[0];
       const objectId = targetId(conversation.id, uuid);
       if (!readers.guide) throw unconfirmed();
       await verifyGuideCopy(conversation, objectId, readers.guide, signal);
       guard();
       copiedConversations.push(objectId);
     } else {
       const project = batch.rows[0];
       const objectId = targetId(project.id, projectId);
       const restored = await readers.project(objectId, signal);
       guard();
       if (restored.baseRevision !== (project.base ? 1 : 0) || restored.draft?.sourceRevision !== restored.baseRevision ||
           !documentMatches(restored.draft, project.draft) ||
           (project.base ? !documentMatches(restored.base, project.base.payload) || restored.base?.deviceSavedAt !== project.base.savedAt
             : restored.base !== null)) throw unconfirmed();
       copiedProjects.push(objectId);
     }
     done += rows.length;
     onProgress(done);
   }
   const committed = await send(base + '/commit', signal, { version: 1, commandId: await commandId([sourceDigest, 'commit']), sourceDigest });
   const result = transfer(committed, sourceDigest);
   const { current: confirmed } = await status(signal, sourceDigest);
   if (result.status !== 'complete' || result.migrationId !== migrationId || result.count !== count || confirmed?.status !== 'complete' ||
       confirmed.migrationId !== migrationId || confirmed.receiptDigest !== result.receiptDigest ||
       confirmed.lessons !== lessons.length || confirmed.projects !== projects.length ||
       confirmed.conversations !== conversations.length) throw unconfirmed();
   return { ...confirmed, copiedProjects, copiedConversations };
 }
 return { status, move };
}

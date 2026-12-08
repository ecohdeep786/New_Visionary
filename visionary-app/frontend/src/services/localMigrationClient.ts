import type { DeviceLessonReview } from './localMigrationService.ts';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const digestFormat = /^sha256:[a-f0-9]{64}$/;
const encoder = new TextEncoder();
const unconfirmed = () => Object.assign(new Error('Your device transfer could not be confirmed.'), { status: 503 });
const id = (value: unknown, format: RegExp): value is string => typeof value === 'string' && format.test(value);
const date = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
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

export async function prepareDeviceTransfer(review: DeviceLessonReview, uid: string, targetWorkspaceId: string, role: string) {
 const target = { sourceWorkspaceId: review.sourceWorkspaceId, targetWorkspaceId, role };
 const batches: DeviceLessonReview['rows'][] = [];
 for (const lesson of review.rows) {
   const batch = batches.at(-1);
   if (!batch || batch.length === 5 || encoder.encode(JSON.stringify([...batch, lesson])).length > 16_000) {
     if (batches.length === 8) break;
     batches.push([lesson]);
   } else batch.push(lesson);
 }
 if (!batches.length) return null;
 const manifest = await Promise.all(batches.map(async (units, batchIndex) => ({
   batchIndex, digest: await digest(units), count: units.length,
 })));
 const lessons = batches.flat();
 const fingerprints = new Map(await Promise.all(lessons.map(async lesson => [lesson.id, await digest(lesson)] as const)));
 const sourceDigest = await digest([1, uid, target, manifest]);
 return { target, sourceDigest, manifest, batches, lessons, fingerprints, remaining: review.rows.length - lessons.length };
}

type TransferPlan = NonNullable<Awaited<ReturnType<typeof prepareDeviceTransfer>>>;
type Transport = (path: string, options: { accountId: string; method?: 'POST'; body?: unknown; signal?: AbortSignal;
 beforeSend: () => void }) => Promise<unknown>;
type ReadLesson = (id: string, signal?: AbortSignal) => Promise<{
 imported?: { fingerprint: string; title: string };
 resume?: { revision: number } | null;
}>;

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
   const count = record(received.counts).learningUnits;
   if (received.version !== 1 || received.uid !== accountId || received.workspaceId !== workspaceId ||
       !id(received.migrationId, uuid) || !id(received.sourceDigest, digestFormat) ||
       expectedDigest && received.sourceDigest !== expectedDigest || !date(received.createdAt) ||
       typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 40) throw unconfirmed();
   if (received.status === 'complete') {
     if (!id(received.receiptDigest, digestFormat) || !date(received.completedAt)) throw unconfirmed();
   } else if (received.status !== 'in_progress') throw unconfirmed();
   return {
     migrationId: received.migrationId, sourceDigest: received.sourceDigest, status: received.status,
     count, receiptDigest: received.receiptDigest as string | undefined,
   };
 };
 async function status(signal?: AbortSignal, sourceDigest?: string) {
   const params = new URLSearchParams({ workspaceId, ...(sourceDigest ? { sourceDigest } : {}) });
   const result = await send('/status?' + params, signal);
   return result.transfer === null ? null : transfer(result.transfer, sourceDigest);
 }
 async function move(plan: TransferPlan, readLesson: ReadLesson, onProgress: (confirmed: number) => void, signal: AbortSignal) {
   const { sourceDigest, target, lessons, batches, manifest } = plan;
   if (target.targetWorkspaceId !== workspaceId) throw unconfirmed();
   const initial = await send('/sessions', signal, { version: 1, commandId: await commandId([sourceDigest, 'start']),
     sourcePersonId: accountId, sourceDigest, targets: [target], batches: manifest });
   const { migrationId, count } = transfer(initial, sourceDigest);
   if (count !== lessons.length || initial.acceptedTargets !== 1 ||
       !Array.isArray(initial.blockers) || initial.blockers.length) throw unconfirmed();
   const base = '/' + migrationId;
   let done = 0;
   const seen = new Set<string>();
   for (const [batchIndex, learningUnits] of batches.entries()) {
     const response = await send(base + '/batches', signal, {
       version: 1, commandId: await commandId([sourceDigest, 'batch', batchIndex]), batchIndex, sourceDigest,
       sourceWorkspaceId: target.sourceWorkspaceId, targetWorkspaceId: workspaceId, records: { learningUnits },
     });
     const mapping = record(response.mapping);
     if (response.migrationId !== migrationId || response.sourceDigest !== sourceDigest ||
         response.batchIndex !== batchIndex || response.status !== 'applied' || typeof response.replayed !== 'boolean' ||
         record(response.counts).learningUnits !== learningUnits.length || Object.keys(mapping).length !== learningUnits.length) throw unconfirmed();
     const reads = learningUnits.map(async lesson => {
       const targetId = Object.hasOwn(mapping, lesson.id) ? mapping[lesson.id] : null;
       if (!id(targetId, uuid) || seen.has(targetId)) throw unconfirmed();
       seen.add(targetId);
       const restored = await readLesson(targetId, signal);
       guard();
       if (restored.imported?.fingerprint !== plan.fingerprints.get(lesson.id) || restored.imported?.title !== lesson.title ||
           !restored.resume || restored.resume.revision < 1) throw unconfirmed();
     });
     await Promise.all(reads);
     done += learningUnits.length;
     onProgress(done);
   }
   const committed = await send(base + '/commit', signal, { version: 1, commandId: await commandId([sourceDigest, 'commit']), sourceDigest });
   const result = transfer(committed, sourceDigest);
   const confirmed = await status(signal, sourceDigest);
   if (result.status !== 'complete' || result.migrationId !== migrationId || result.count !== count || confirmed?.status !== 'complete' ||
       confirmed.migrationId !== migrationId || confirmed.receiptDigest !== result.receiptDigest || confirmed.count !== count) throw unconfirmed();
   return confirmed;
 }
 return { status, move };
}

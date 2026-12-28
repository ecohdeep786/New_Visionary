const reference = /^[A-Za-z0-9:._~-]{1,170}$/;
const opaque = /^ref-[a-f0-9]{16}$/;
const classroomId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const apps = ['LEARN', 'ASK', 'PRACTICE', 'BUILD', 'COMMUNITY'] as const;
const actions = ['view', 'start', 'request', 'response', 'answer', 'save', 'complete', 'resume', 'delete_memory', 'remove', 'report'] as const;
const locales = ['en', 'hi', 'bn'] as const;
export type MentorRecordKind = 'evidence' | 'event' | 'memory';

function fields(input: unknown, allowed: readonly string[]) {
 if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.includes(key))) throw Error();
 return input as Record<string, unknown>;
}
function id(value: unknown, pattern: RegExp) {
 if (typeof value !== 'string' || !pattern.test(value)) throw Error();
 return value;
}
function option<T extends string>(value: unknown, values: readonly T[]) {
 const allowed = values.find(candidate => candidate === value);
 if (!allowed) throw Error();
 return allowed;
}
function number(value: unknown, limit: number) {
 if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > limit) throw Error();
 return value;
}
function date(value: unknown) {
 if (typeof value !== 'string' || value.length !== 24 || !Number.isFinite(Date.parse(value)) ||
     new Date(value).toISOString() !== value) throw Error();
 return value;
}
function label(value: unknown) {
 if (value == null) return null;
 if (typeof value !== 'string' || value.length > 100 || /[\u0000-\u001f\ud800-\udfff]/u.test(value)) throw Error();
 return value;
}
// The earlier store used this projection for its pseudonymous event IDs.
// Ownership also requires the explicit person and workspace mapping.
function opaqueId(value: string) {
 let a = 2166136261, b = 3339675911;
 for (const char of value) {
   const code = char.codePointAt(0)!;
   a = Math.imul(a ^ code, 16777619);
   b = Math.imul(b ^ code, 2246822519);
 }
 return 'ref-' + (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

export function legacyMentorRecord(input: unknown, kind: MentorRecordKind, owner: { uid: string; workspaceId: string; role: string }) {
 if (kind === 'evidence') {
   const row = fields(input, ['id','at','conceptId','sessionId','kind','correct','total','verified','language','board','classLevel','classId']);
   const total = number(row.total, 1_000_000);
   if (typeof row.verified !== 'boolean') throw Error();
   return { id: 'evidence:' + id(row.id, reference), kind, at: date(row.at), conceptId: id(row.conceptId, reference),
     sessionId: id(row.sessionId, reference), outcome: option(row.kind, ['check','practice','application'] as const),
     correct: number(row.correct, total), total, verifiedOnDevice: row.verified,
     locale: row.language == null ? null : option(row.language, locales), board: label(row.board), classLevel: label(row.classLevel),
     ...(row.classId != null && { classId: id(row.classId, classroomId) }) };
 }
 if (kind === 'memory') {
   const row = fields(input, ['id','at','app','action','conceptId']);
   const action = option(row.action, actions);
   if (action === 'delete_memory') throw Error();
   return { id: 'memory:' + id(row.id, opaque), kind, at: date(row.at), app: option(row.app, apps), action,
     conceptId: row.conceptId == null ? null : id(row.conceptId, reference) };
 }
 const row = fields(input, ['id','timestamp','user_id','workspace_id','role','app','action','session_id','concept_id','input_type','language',
   'pedagogy_used','verification_result','latency','board','class','exam','prompt_version','intent','response_status']);
 if (row.user_id !== opaqueId(owner.uid) || row.workspace_id !== opaqueId(owner.workspaceId) || row.role !== owner.role ||
     row.latency !== null && (typeof row.latency !== 'number' || !Number.isFinite(row.latency) || row.latency < 0)) throw Error();
 return { id: 'event:' + id(row.id, opaque), kind, at: date(row.timestamp), app: option(row.app, apps), action: option(row.action, actions),
   sessionId: row.session_id === null ? null : id(row.session_id, opaque), conceptId: row.concept_id === null ? null : id(row.concept_id, opaque),
   inputType: option(row.input_type, ['text','selection','voice','system'] as const), locale: option(row.language, locales),
   pedagogy: row.pedagogy_used === null ? null : option(row.pedagogy_used, ['explanation','retrieval','practice','application','reflection'] as const),
   verification: option(row.verification_result, ['correct','incorrect','unverified','not_applicable'] as const), latency: row.latency as number | null,
   board: row.board == null ? null : id(row.board, opaque), classLevel: row.class == null ? null : id(row.class, opaque),
   exam: row.exam == null ? null : id(row.exam, opaque), promptVersion: row.prompt_version == null ? null : id(row.prompt_version, opaque),
   intent: row.intent == null ? null : option(row.intent, ['understand','solve','check','plan','build'] as const),
   responseStatus: row.response_status == null ? null : option(row.response_status, ['ready','not_connected','blocked','error'] as const) };
}

import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { FirebaseAdminService } from '../auth/firebase/firebase-admin.service';
import { incomingWorkspaceFiles } from '../workspace-files/workspace-files.access';
import { WorkspaceAppsAuthority, sha, type Actor, type Tx } from './workspace-apps.authority';
import {
  appConflict, appName, appText, invalidAppRequest, iso, parseCommandFlexible, parseDate, resourceMissing, validDateOnly,
} from './workspace-apps.contract';

type TaskRow = {
  id: string; list_item_id: string; workspace_id: string; parent_id: string | null; title: string; notes: string;
  due_at: Date | null; priority: number; starred: boolean; labels: any; assigned_uid: string | null; assigned_email: string | null;
  completed_at: Date | null; completed_by: string | null; recurrence: string | null; position: number;
  created_by: string; updated_by: string; created_at: Date; updated_at: Date; deleted_at: Date | null;
  all_day?: boolean; attachments?: any; starred_at?: Date | null;
};
type ListRow = { id: string; name: string; workspace_id: string; capability: string; shared: boolean; content?: unknown; revision?: number };
type TaskAttachment = { itemId: string; name: string; mimeType: string; kind?: string; sizeBytes?: number };
type RepeatEndType = 'never' | 'on' | 'after';
type ParsedRecurrence = { base: string; endType: RepeatEndType; endDate: string | null; endCount: number | null; left: number | null };
type TaskSchema = { allDay: boolean; attachments: boolean; starredAt: boolean };
const RECURRENCES = ['daily', 'weekly', 'monthly', 'yearly'];
const REPEAT_END_TYPES = ['never', 'on', 'after'];
const UUID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function normalizeLabels(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw invalidAppRequest('Choose valid labels.');
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') throw invalidAppRequest('Choose valid labels.');
    const label = item.trim().replace(/^#/, '').slice(0, 30);
    if (!label || out.includes(label)) continue;
    if (out.length >= 10) throw invalidAppRequest('Use up to 10 labels.');
    out.push(label);
  }
  return out;
}
function taskLabels(value: unknown): string[] {
  return Array.isArray(value) ? value.filter(item => typeof item === 'string').map(String) : [];
}
function parseRecurrenceRule(raw: unknown): ParsedRecurrence | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const parts = String(raw).split(':');
  const base = parts.shift() || '';
  if (!RECURRENCES.includes(base)) return null;
  let endType: RepeatEndType = 'never';
  let endDate: string | null = null;
  let endCount: number | null = null;
  let left: number | null = null;
  for (const part of parts) {
    const split = part.split('=');
    if (split.length !== 2) continue;
    const [key, value] = split;
    if (key === 'until' && validDateOnly(value)) { endType = 'on'; endDate = value; }
    if (key === 'count') {
      const count = Number(value);
      if (Number.isInteger(count) && count >= 1 && count <= 999) { endCount = count; left = count; }
    }
    if (key === 'left' && endCount !== null) {
      const remaining = Number(value);
      if (Number.isInteger(remaining) && remaining >= 1 && remaining <= endCount) left = remaining;
    }
  }
  if (endCount !== null) endType = 'after';
  return { base, endType, endDate, endCount, left };
}
function encodeRecurrenceRule(meta: ParsedRecurrence | null): string | null {
  if (!meta) return null;
  if (!RECURRENCES.includes(meta.base)) throw invalidAppRequest('Choose a valid repeat rule.');
  if (meta.endType === 'on' && meta.endDate) return `${meta.base}:until=${meta.endDate}`;
  if (meta.endType === 'after' && meta.endCount) {
    const left = meta.left && meta.left >= 1 && meta.left <= meta.endCount ? meta.left : meta.endCount;
    return `${meta.base}:count=${meta.endCount}:left=${left}`;
  }
  return meta.base;
}
function buildRecurrenceValue(input: Record<string, any>, existing: ParsedRecurrence | null): string | null {
  let base: string | null = existing?.base || null;
  let start: ParsedRecurrence | null = existing;
  if (Object.prototype.hasOwnProperty.call(input, 'recurrence')) {
    const raw = input.recurrence;
    if (raw === null || raw === undefined || raw === '' || raw === 'none') {
      base = null;
      start = null;
    } else {
      const parsed = parseRecurrenceRule(raw);
      if (!parsed) throw invalidAppRequest('Choose a valid repeat rule.');
      base = parsed.base;
      if (String(raw).includes(':')) start = parsed;
    }
  }
  let endType: RepeatEndType = start?.endType || 'never';
  let endDate: string | null = start?.endDate || null;
  let endCount: number | null = start?.endCount || null;
  let left: number | null = start?.left ?? endCount;
  const hasType = Object.prototype.hasOwnProperty.call(input, 'repeatEndType') && input.repeatEndType !== undefined;
  const hasDate = Object.prototype.hasOwnProperty.call(input, 'repeatEndDate') && input.repeatEndDate !== undefined;
  const hasCount = Object.prototype.hasOwnProperty.call(input, 'repeatEndCount') && input.repeatEndCount !== undefined;
  if (hasType) {
    const requested = input.repeatEndType === null || input.repeatEndType === '' ? 'never' : String(input.repeatEndType);
    if (!REPEAT_END_TYPES.includes(requested)) throw invalidAppRequest('Choose a valid repeat end.');
    if (requested === 'never') {
      endType = 'never'; endDate = null; endCount = null; left = null;
    } else if (requested === 'on') {
      const dateValue = hasDate ? input.repeatEndDate : (endType === 'on' ? endDate : null);
      if (!validDateOnly(dateValue)) throw invalidAppRequest('Choose a valid repeat end date.');
      endType = 'on'; endDate = String(dateValue); endCount = null; left = null;
    } else {
      const rawCount = hasCount ? input.repeatEndCount : (endType === 'after' ? endCount : null);
      const count = Number(rawCount);
      if (!Number.isInteger(count) || count < 1 || count > 999) throw invalidAppRequest('Choose how many occurrences.');
      endType = 'after'; endDate = null; endCount = count;
      left = hasCount ? count : (start?.endType === 'after' ? (start.left ?? count) : count);
    }
  } else if (hasDate) {
    if (input.repeatEndDate === null || input.repeatEndDate === '') {
      if (endType === 'on') { endType = 'never'; endDate = null; }
    } else if (validDateOnly(input.repeatEndDate)) {
      endType = 'on'; endDate = String(input.repeatEndDate); endCount = null; left = null;
    } else throw invalidAppRequest('Choose a valid repeat end date.');
  } else if (hasCount) {
    if (input.repeatEndCount === null || input.repeatEndCount === '') {
      if (endType === 'after') { endType = 'never'; endCount = null; left = null; }
    } else {
      const count = Number(input.repeatEndCount);
      if (!Number.isInteger(count) || count < 1 || count > 999) throw invalidAppRequest('Choose how many occurrences.');
      endType = 'after'; endDate = null; endCount = count; left = count;
    }
  }
  if (!base) {
    if (endType !== 'never') throw invalidAppRequest('Choose a repeat rule first.');
    return null;
  }
  if (endType === 'on' && !validDateOnly(endDate)) throw invalidAppRequest('Choose a valid repeat end date.');
  if (endType === 'after') {
    if (!endCount || endCount < 1 || endCount > 999) throw invalidAppRequest('Choose how many occurrences.');
    if (!left || left < 1 || left > endCount) left = endCount;
  }
  return encodeRecurrenceRule({ base, endType, endDate, endCount, left });
}
function normalizeStoredAttachments(value: unknown): TaskAttachment[] {
  let parsed = value;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch { parsed = []; }
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap(entry => {
    if (!entry || typeof entry !== 'object') return [];
    const itemId = typeof (entry as any).itemId === 'string' ? (entry as any).itemId : '';
    const name = typeof (entry as any).name === 'string' ? (entry as any).name : '';
    if (!UUID_PATTERN.test(itemId) || !name) return [];
    const mimeType = typeof (entry as any).mimeType === 'string' ? (entry as any).mimeType : '';
    const kind = typeof (entry as any).kind === 'string' ? (entry as any).kind : '';
    const rawSize = Number((entry as any).sizeBytes);
    const sizeBytes = Number.isSafeInteger(rawSize) && rawSize > 0 ? rawSize : undefined;
    return [{ itemId, name, mimeType, ...(kind ? { kind } : {}), ...(sizeBytes !== undefined ? { sizeBytes } : {}) }];
  }).slice(0, 20);
}
function mapTask(row: TaskRow, extras: { canEdit?: boolean; canComplete?: boolean } = {}) {
  const repeat = parseRecurrenceRule(row.recurrence);
  const attachments = normalizeStoredAttachments((row as any).attachments);
  return {
    id: row.id, listItemId: row.list_item_id, workspaceId: row.workspace_id, parentId: row.parent_id || null,
    title: row.title, notes: row.notes, dueAt: iso(row.due_at), priority: row.priority,
    starred: Boolean(row.starred), starredAt: iso((row as any).starred_at), labels: taskLabels(row.labels),
    assignedUid: row.assigned_uid || null, assignedEmail: row.assigned_email || null,
    completedAt: iso(row.completed_at), completedBy: row.completed_by || null,
    recurrence: repeat?.base || null, repeatEndType: repeat?.endType || 'never', repeatEndDate: repeat?.endDate || null,
    repeatEndCount: repeat?.endCount || null, allDay: Boolean((row as any).all_day), attachments,
    position: row.position, createdBy: row.created_by, updatedBy: row.updated_by,
    createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
    canEdit: extras.canEdit !== false, canComplete: extras.canComplete !== false,
  };
}
function nextDue(due: Date, recurrence: string) {
  const next = new Date(due.getTime());
  if (recurrence === 'daily') next.setUTCDate(next.getUTCDate() + 1);
  else if (recurrence === 'weekly') next.setUTCDate(next.getUTCDate() + 7);
  else if (recurrence === 'yearly') next.setUTCFullYear(next.getUTCFullYear() + 1);
  else next.setUTCMonth(next.getUTCMonth() + 1);
  return next;
}

@Injectable()
export class WorkspaceTasksService {
  private schemaCache?: TaskSchema;
  constructor(private readonly authority: WorkspaceAppsAuthority, private readonly admin: FirebaseAdminService) {}

  private async taskSchema(tx: Tx): Promise<TaskSchema> {
    if (this.schemaCache) return this.schemaCache;
    const columns = await tx.$queryRaw<{ column_name: string }[]>`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'workspace_tasks'`;
    const names = new Set(columns.map(row => row.column_name));
    const schema = { allDay: names.has('all_day'), attachments: names.has('attachments'), starredAt: names.has('starred_at') };
    this.schemaCache = schema;
    return schema;
  }

  private async writeTaskExtras(tx: Tx, taskId: string, extras: {
    allDay?: boolean; attachments?: TaskAttachment[]; starredAt?: Date | null;
  }, schema: TaskSchema) {
    if (schema.allDay && extras.allDay !== undefined) {
      await tx.$executeRaw`UPDATE workspace_tasks SET all_day = ${extras.allDay} WHERE id = ${taskId}::uuid`;
    }
    if (schema.attachments && extras.attachments !== undefined) {
      await tx.$executeRaw`UPDATE workspace_tasks SET attachments = ${JSON.stringify(extras.attachments)}::jsonb WHERE id = ${taskId}::uuid`;
    }
    if (schema.starredAt && extras.starredAt !== undefined) {
      await tx.$executeRaw`UPDATE workspace_tasks SET starred_at = ${extras.starredAt} WHERE id = ${taskId}::uuid`;
    }
  }

  private async resolveAttachments(tx: Tx, actor: Actor, value: unknown): Promise<TaskAttachment[]> {
    if (!Array.isArray(value)) throw invalidAppRequest('Choose valid attachments.');
    if (value.length > 20) throw invalidAppRequest('Use up to 20 attachments.');
    const ids: string[] = [];
    for (const entry of value) {
      const rawId = typeof entry === 'string' ? entry : (entry && typeof entry === 'object' ? (entry as any).itemId : null);
      const itemId = typeof rawId === 'string' ? rawId : '';
      if (!UUID_PATTERN.test(itemId)) throw invalidAppRequest('Choose valid attachments.');
      if (!ids.includes(itemId)) ids.push(itemId);
    }
    if (!ids.length) return [];
    const rows = await tx.$queryRaw<{ id: string; name: string; mime_type: string | null; kind: string; size_bytes: number | null }[]>`
      WITH incoming AS (${incomingWorkspaceFiles(Prisma.sql`${actor.uid}`, Prisma.sql`${actor.workspaceId}`)})
      SELECT i.id, i.name, i.mime_type, i.kind, i.size_bytes
      FROM workspace_items i LEFT JOIN incoming g ON g.item_id = i.id
      WHERE i.id = ANY(${ids}::uuid[]) AND i.trashed_at IS NULL AND i.kind <> 'shortcut'
        AND (i.workspace_id = ${actor.workspaceId} OR g.item_id IS NOT NULL)`;
    const byId = new Map(rows.map(row => [row.id, row]));
    return ids.map(id => {
      const item = byId.get(id);
      if (!item || !['file', 'document', 'note', 'sheet', 'slide', 'form', 'canvas', 'project', 'tasklist'].includes(item.kind)) {
        throw invalidAppRequest('Choose an available workspace item.');
      }
      return {
        itemId: item.id, name: item.name, mimeType: item.mime_type || '', kind: item.kind,
        ...(Number.isSafeInteger(Number(item.size_bytes)) && Number(item.size_bytes) > 0 ? { sizeBytes: Number(item.size_bytes) } : {}),
      };
    });
  }

  private async findTaskList(tx: Tx, listId: string) {
    const [row] = await tx.$queryRaw<{ id: string; name: string; workspace_id: string; trashed_at: Date | null; content: any }[]>`
      SELECT i.id, i.name, i.workspace_id, i.trashed_at, d.content
      FROM workspace_items i JOIN workspace_native_documents d ON d.item_id = i.id AND d.app = 'tasks'
      WHERE i.id = ${listId}::uuid AND i.kind = 'tasklist'`;
    return row || null;
  }

  private async updateTaskList(tx: Tx, actor: Actor, listId: string, command: { version: 1; commandId: string } & Record<string, any>) {
    const keys = Object.keys(command).filter(key => !['version', 'commandId'].includes(key));
    if (!keys.length || keys.some(key => !['title', 'position'].includes(key))) throw invalidAppRequest();
    const existing = await this.findTaskList(tx, listId);
    if (!existing) throw resourceMissing();
    await this.listAccess(tx, actor, listId);
    const payloadDigest = sha(['tasks.list.update', listId, command.title ?? null, command.position ?? null]);
    const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.tasks.list.update', payloadDigest);
    if (replay) return replay;
    const name = command.title === undefined ? existing.name : appName(command.title, 100);
    let position: number | undefined;
    if (command.position !== undefined) {
      position = Number(command.position);
      if (!Number.isSafeInteger(position) || position < -100000 || position > 100000) throw invalidAppRequest();
    }
    let content: Record<string, any> = {};
    try { content = existing.content && typeof existing.content === 'object' ? existing.content : JSON.parse(String(existing.content || '{}')); }
    catch { content = {}; }
    if (!content || typeof content !== 'object' || Array.isArray(content)) content = {};
    const nextContent = {
      ...content,
      ...(command.title !== undefined ? { title: name } : {}),
      ...(position !== undefined ? { position } : {}),
    };
    if (command.title !== undefined) {
      await tx.$executeRaw`
        UPDATE workspace_items SET name = ${name}, updated_by = ${actor.uid}, updated_at = clock_timestamp()
        WHERE id = ${listId}::uuid`;
    }
    await tx.$executeRaw`
      UPDATE workspace_native_documents SET content = ${JSON.stringify(nextContent)}::jsonb,
        updated_by = ${actor.uid}, updated_at = clock_timestamp() WHERE item_id = ${listId}::uuid`;
    const result = { id: listId, name, ...(position !== undefined ? { position } : {}), updated: true };
    await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.tasks.list.update', payloadDigest, result);
    return result;
  }

  private async trashTaskList(tx: Tx, actor: Actor, listId: string, command: { version: 1; commandId: string }) {
    await this.authority.lockWorkspaceWrite(tx, actor);
    const existing = await this.findTaskList(tx, listId);
    if (!existing || existing.trashed_at) throw resourceMissing();
    if (existing.workspace_id !== actor.workspaceId) throw resourceMissing();
    const payloadDigest = sha(['tasks.list.trash', listId]);
    const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.tasks.list.trash', payloadDigest);
    if (replay) return replay;
    const [defaultRow] = await tx.$queryRaw<{ id: string }[]>`
      SELECT i.id FROM workspace_items i JOIN workspace_native_documents d ON d.item_id = i.id AND d.app = 'tasks'
      WHERE i.workspace_id = ${actor.workspaceId} AND i.kind = 'tasklist' AND i.trashed_at IS NULL
      ORDER BY i.created_at ASC, i.id ASC LIMIT 1`;
    if (defaultRow && defaultRow.id === listId) throw appConflict('default_list_locked', 'The default list can’t be deleted.');
    await tx.$executeRaw`
      UPDATE workspace_items SET trashed_at = clock_timestamp(), trashed_by = ${actor.uid}, trash_token = ${randomUUID()}::uuid,
        updated_by = ${actor.uid}, updated_at = clock_timestamp() WHERE id = ${listId}::uuid`;
    const result = { id: listId, deleted: true, listDeleted: true };
    await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.tasks.list.trash', payloadDigest, result);
    return result;
  }

  private async restoreTaskList(tx: Tx, actor: Actor, listId: string, command: { version: 1; commandId: string }) {
    const existing = await this.findTaskList(tx, listId);
    if (!existing) throw resourceMissing();
    const access = await this.authority.requireItem(tx, actor, listId, true);
    if (!access.workspaceAccess || access.item.workspace_id !== actor.workspaceId
      || !(access.role === 'owner' || access.role === 'editor')) throw resourceMissing();
    const payloadDigest = sha(['tasks.list.restore', listId]);
    const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.tasks.list.restore', payloadDigest);
    if (replay) return replay;
    let restoredIds: string[] = [];
    if (existing.trashed_at) {
      await tx.$executeRaw`
        UPDATE workspace_items SET trashed_at = NULL, trashed_by = NULL, trash_token = NULL,
          updated_by = ${actor.uid}, updated_at = clock_timestamp() WHERE id = ${listId}::uuid`;
      restoredIds = [listId];
    }
    const result = { task: null, restoredIds, list: { id: listId, name: existing.name } };
    await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.tasks.list.restore', payloadDigest, result);
    return result;
  }

  private async listAccess(tx: Tx, actor: Actor, listId: string) {
    // Assignment does not bypass a revocation or turn a reader into an editor.
    const access = await this.authority.lockItemForEdit(tx, actor, listId);
    if (access.item.kind !== 'tasklist') throw resourceMissing();
    return access;
  }

  private async lockTaskForEdit(tx: Tx, actor: Actor, taskId: string) {
    // Lock the File grant before the task row, in the same order as a deletion.
    const [task] = await tx.$queryRaw<{ list_item_id: string }[]>`
      SELECT list_item_id FROM workspace_tasks WHERE id = ${taskId}::uuid AND deleted_at IS NULL`;
    if (!task) throw resourceMissing();
    const list = await this.listAccess(tx, actor, task.list_item_id);
    const [current] = await tx.$queryRaw<TaskRow[]>`
      SELECT * FROM workspace_tasks WHERE id = ${taskId}::uuid AND list_item_id = ${list.item.id}::uuid
        AND workspace_id = ${list.item.workspace_id} AND deleted_at IS NULL FOR UPDATE`;
    if (!current) throw resourceMissing();
    return current;
  }

  private async listRows(tx: Tx, actor: Actor, defaultId?: string) {
    const membership = await this.authority.requireWorkspaceRead(tx, actor);
    const rows = await tx.$queryRaw<ListRow[]>`
      WITH incoming AS (${incomingWorkspaceFiles(Prisma.sql`${actor.uid}`, Prisma.sql`${actor.workspaceId}`)})
      SELECT i.id, i.name, i.workspace_id, i.current_revision AS revision, d.content, COALESCE(g.capability, ${membership.role}) AS capability
      FROM workspace_items i JOIN workspace_native_documents d ON d.item_id = i.id AND d.app = 'tasks'
      LEFT JOIN incoming g ON g.item_id = i.id
      WHERE i.kind = 'tasklist' AND i.trashed_at IS NULL
        AND (i.workspace_id = ${actor.workspaceId} OR g.item_id IS NOT NULL)
      ORDER BY i.created_at ASC, i.id ASC LIMIT 80`;
    const mapped = rows.map((row, index) => {
      let content: Record<string, unknown> = {};
      try { content = row.content && typeof row.content === 'object' ? row.content as Record<string, unknown> : JSON.parse(String(row.content || '{}')); }
      catch { content = {}; }
      const color = /^#[0-9a-f]{6}$/i.test(String(content.color || '')) ? String(content.color) : '#0071e3';
      const stored = typeof content.position === 'number' ? content.position : Number.NaN;
      const position = Number.isFinite(stored) ? stored : index;
      return {
        id: row.id, name: row.name, workspaceId: row.workspace_id, capability: row.capability,
        shared: row.workspace_id !== actor.workspaceId, color, position,
        revision: Number(row.revision) || 1, isDefault: Boolean(defaultId && row.id === defaultId),
        _index: index,
      };
    });
    mapped.sort((left, right) => (left.position - right.position) || (left._index - right._index));
    return mapped.map(({ _index, ...list }) => list);
  }

  private async ensureDefaultList(tx: Tx, actor: Actor) {
    const [existing] = await tx.$queryRaw<{ id: string }[]>`
      SELECT i.id FROM workspace_items i JOIN workspace_native_documents d ON d.item_id = i.id AND d.app = 'tasks'
      WHERE i.workspace_id = ${actor.workspaceId} AND i.kind = 'tasklist' AND i.trashed_at IS NULL ORDER BY i.created_at ASC, i.id ASC LIMIT 1`;
    if (existing) return existing.id;
    const created = await this.authority.createNativeItem(tx, actor, { app: 'tasks', kind: 'tasklist', name: 'My Tasks', content: { color: '#0071e3', position: 0 } });
    return created.id;
  }

  async lists(actor: Actor) {
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const schema = await this.taskSchema(tx);
      const defaultId = await this.ensureDefaultList(tx, actor);
      const lists = await this.listRows(tx, actor, defaultId);
      const counts = await tx.$queryRaw<{ list_item_id: string; open_count: number }[]>`
        SELECT t.list_item_id, count(*)::int AS open_count FROM workspace_tasks t
        WHERE t.deleted_at IS NULL AND t.completed_at IS NULL AND t.list_item_id IN (${Prisma.join(lists.length ? lists.map(l => Prisma.sql`${l.id}::uuid`) : [Prisma.sql`'00000000-0000-0000-0000-000000000000'::uuid`])})
        GROUP BY t.list_item_id`;
      const countMap = new Map(counts.map(row => [row.list_item_id, row.open_count]));
      return {
        lists: lists.map(list => ({ ...list, openCount: countMap.get(list.id) || 0 })),
        capabilities: {
          repeatEnds: true, moveToList: true, restore: true, listOrder: true,
          allDay: schema.allDay, attachments: schema.attachments, starredAt: schema.starredAt,
        },
      };
    });
  }

  async createList(actor: Actor, input: unknown) {
    const command = parseCommandFlexible(input, ['name', 'color'] as const, ['name']);
    const name = appName(command.name, 100);
    const color = /^#[0-9a-f]{6}$/i.test(String(command.color || '')) ? String(command.color) : '#0071e3';
    const payloadDigest = sha(['tasks.list.create', name, color]);
    return this.authority.transaction(async tx => {
      await this.authority.lockWorkspaceWrite(tx, actor);
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.tasks.list.create', payloadDigest);
      if (replay) return replay;
      const created = await this.authority.createNativeItem(tx, actor, { app: 'tasks', kind: 'tasklist', name, content: { color } });
      const result = { id: created.id, name, color, workspaceId: actor.workspaceId, capability: 'owner', shared: false, openCount: 0, position: null, revision: 1, isDefault: false };
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.tasks.list.create', payloadDigest, result);
      return result;
    });
  }

  private async resolveEmail(actor: Actor, emailValue: unknown) {
    if (emailValue === null || emailValue === undefined || emailValue === '') return { uid: null as string | null, email: null as string | null };
    const email = String(emailValue).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw invalidAppRequest('Enter a valid email address.');
    try {
      const user = await this.admin.getAuth().getUserByEmail(email);
      if (!user?.uid || !user.email || !user.emailVerified) throw Error();
      return { uid: user.uid, email: user.email.toLowerCase() };
    } catch { throw new NotFoundException({ code: 'recipient_unavailable', message: 'No verified Visionary account matches that email.' }); }
  }

  async tasks(actor: Actor, rawQuery: Record<string, unknown>) {
    const listId = typeof rawQuery.listId === 'string' && rawQuery.listId ? rawQuery.listId : null;
    const view = ['all', 'today', 'upcoming', 'assigned', 'completed', 'starred'].includes(String(rawQuery.view)) ? String(rawQuery.view) : 'all';
    const q = typeof rawQuery.q === 'string' ? rawQuery.q.trim().slice(0, 100) : '';
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      await this.ensureDefaultList(tx, actor);
      const rows = await tx.$queryRaw<(TaskRow & { can_edit: boolean })[]>`
        WITH incoming AS (${incomingWorkspaceFiles(Prisma.sql`${actor.uid}`, Prisma.sql`${actor.workspaceId}`)})
        SELECT t.*, (li.workspace_id = ${actor.workspaceId} OR g.capability = 'editor') AS can_edit
        FROM workspace_tasks t JOIN workspace_items li ON li.id = t.list_item_id AND li.trashed_at IS NULL
        LEFT JOIN incoming g ON g.item_id = li.id
        WHERE t.deleted_at IS NULL AND (li.workspace_id = ${actor.workspaceId} OR g.item_id IS NOT NULL)
        ORDER BY t.position ASC, t.created_at ASC LIMIT 1200`;
      const now = new Date();
      const startToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      const endToday = new Date(startToday.getTime() + 86400000);
      const ids = new Set(rows.map(row => row.id));
      let top = rows.filter(row => !row.parent_id || !ids.has(row.parent_id));
      if (listId) top = top.filter(row => row.list_item_id === listId);
      if (q) {
        const lower = q.toLowerCase();
        const childTitles = new Map<string, string>();
        for (const row of rows) {
          const parentId = row.parent_id;
          if (!parentId) continue;
          childTitles.set(parentId, `${childTitles.get(parentId) || ''} ${row.title}`.slice(0, 1000));
        }
        top = top.filter(row => row.title.toLowerCase().includes(lower) || row.notes.toLowerCase().includes(lower)
          || taskLabels(row.labels).join(' ').toLowerCase().includes(lower)
          || (childTitles.get(row.id) || '').toLowerCase().includes(lower));
      }
      if (view === 'completed') top = top.filter(row => row.completed_at);
      else top = top.filter(row => !row.completed_at);
      if (view === 'today') top = top.filter(row => row.due_at && row.due_at >= startToday && row.due_at < endToday);
      else if (view === 'upcoming') top = top.filter(row => row.due_at && row.due_at >= startToday);
      else if (view === 'assigned') top = top.filter(row => row.assigned_uid === actor.uid);
      else if (view === 'starred') top = top.filter(row => row.starred);
      const topIds = new Set(top.map(row => row.id));
      const selected = rows.filter(row => topIds.has(row.id) || (row.parent_id && topIds.has(row.parent_id)));
      const tasks = selected.map(row => mapTask(row, { canEdit: row.can_edit, canComplete: row.can_edit }));
      return { view, listId, tasks };
    });
  }

  async createTask(actor: Actor, input: unknown) {
    const command = parseCommandFlexible(input, [
      'listItemId', 'title', 'notes', 'dueAt', 'priority', 'starred', 'labels', 'assignedEmail', 'parentId',
      'recurrence', 'repeatEndType', 'repeatEndDate', 'repeatEndCount', 'allDay', 'attachments',
    ] as const, ['listItemId', 'title']);
    const title = appName(command.title, 200);
    const notes = appText(command.notes, 4000, true);
    const dueAt = parseDate(command.dueAt);
    const priority = command.priority === undefined ? 4 : Number(command.priority);
    if (![1, 2, 3, 4].includes(priority)) throw invalidAppRequest('Choose a valid priority.');
    if (command.starred !== undefined && typeof command.starred !== 'boolean') throw invalidAppRequest('Check the task star.');
    const starred = command.starred === true;
    const labels = normalizeLabels(command.labels);
    const recurrence = buildRecurrenceValue(command, null);
    if (command.allDay !== undefined && typeof command.allDay !== 'boolean') throw invalidAppRequest('Check the all-day setting.');
    const assignee = await this.resolveEmail(actor, command.assignedEmail);
    const rawAttachments = command.attachments === undefined ? [] : (Array.isArray(command.attachments) ? command.attachments : null);
    if (rawAttachments === null) throw invalidAppRequest('Choose valid attachments.');
    const payloadDigest = sha(['tasks.create', command.listItemId, title, notes, dueAt?.toISOString() || null, priority, starred, labels, assignee.uid, command.parentId || null, recurrence, command.allDay === true, rawAttachments]);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const schema = await this.taskSchema(tx);
      if (command.allDay !== undefined && !schema.allDay) throw appConflict('task_feature_unavailable', 'All-day tasks are not available yet.');
      if (command.attachments !== undefined && !schema.attachments) throw appConflict('task_feature_unavailable', 'Task attachments are not available yet.');
      const listAccess = await this.listAccess(tx, actor, String(command.listItemId));
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.tasks.create', payloadDigest);
      if (replay) return replay;
      if (assignee.uid && !(await this.authority.isWorkspaceMember(tx, assignee.uid, listAccess.item.workspace_id)) && assignee.uid !== actor.uid) {
        throw appConflict('assignee_unavailable', 'That account is not a member of this workspace.');
      }
      let parentId: string | null = null;
      if (command.parentId) {
        parentId = String(command.parentId);
        const [parent] = await tx.$queryRaw<{ list_item_id: string; recurrence: string | null; parent_id: string | null }[]>`
          SELECT list_item_id, recurrence, parent_id FROM workspace_tasks WHERE id = ${parentId}::uuid AND deleted_at IS NULL`;
        if (!parent || parent.list_item_id !== listAccess.item.id) throw invalidAppRequest('Choose a parent task in this list.');
        if (parent.parent_id) throw invalidAppRequest('Choose a top-level task in this list.');
        if (parseRecurrenceRule(parent.recurrence)) throw invalidAppRequest("Tasks with subtasks can't repeat.");
      }
      const attachments = command.attachments === undefined ? [] : await this.resolveAttachments(tx, actor, command.attachments);
      const [maxRow] = await tx.$queryRaw<{ pos: number }[]>`
        SELECT COALESCE(max(position), 0)::int AS pos FROM workspace_tasks WHERE list_item_id = ${listAccess.item.id}::uuid AND deleted_at IS NULL`;
      const id = randomUUID();
      await tx.$executeRaw`
        INSERT INTO workspace_tasks(id, list_item_id, workspace_id, parent_id, title, notes, due_at, priority, starred, labels, assigned_uid, assigned_email, recurrence, position, created_by, updated_by)
        VALUES (${id}::uuid, ${listAccess.item.id}::uuid, ${listAccess.item.workspace_id}, ${parentId}::uuid, ${title}, ${notes}, ${dueAt}, ${priority},
          ${starred}, ${JSON.stringify(labels)}::jsonb, ${assignee.uid}, ${assignee.email}, ${recurrence}, ${(maxRow?.pos || 0) + 1}, ${actor.uid}, ${actor.uid})`;
      await this.writeTaskExtras(tx, id, {
        allDay: command.allDay === true,
        attachments: command.attachments === undefined ? undefined : attachments,
        starredAt: starred ? new Date() : undefined,
      }, schema);
      const [row] = await tx.$queryRaw<TaskRow[]>`SELECT * FROM workspace_tasks WHERE id = ${id}::uuid`;
      const result = mapTask(row);
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.tasks.create', payloadDigest, result);
      return result;
    });
  }

  async updateTask(actor: Actor, taskIdValue: string, input: unknown) {
    const taskId = String(taskIdValue || '');
    if (!/^[a-f0-9-]{36}$/i.test(taskId)) throw resourceMissing();
    const command = parseCommandFlexible(input, [
      'title', 'notes', 'dueAt', 'priority', 'starred', 'labels', 'assignedEmail', 'parentId', 'recurrence', 'position',
      'listItemId', 'restore', 'repeatEndType', 'repeatEndDate', 'repeatEndCount', 'allDay', 'attachments',
    ] as const);
    if (command.restore !== undefined) {
      if (command.restore !== true) throw invalidAppRequest();
      const extra = Object.keys(command).filter(key => !['version', 'commandId', 'restore'].includes(key));
      if (extra.length) throw invalidAppRequest();
      return this.restoreTask(actor, taskId, command);
    }
    if (command.allDay !== undefined && typeof command.allDay !== 'boolean') throw invalidAppRequest('Check the all-day setting.');
    if (command.attachments !== undefined && !Array.isArray(command.attachments)) throw invalidAppRequest('Choose valid attachments.');
    if (command.listItemId !== undefined && !UUID_PATTERN.test(String(command.listItemId || ''))) throw invalidAppRequest('Choose a valid list.');
    const assignee = command.assignedEmail === undefined ? undefined : await this.resolveEmail(actor, command.assignedEmail);
    return this.authority.transaction(async tx => {
      const maybeList = await this.findTaskList(tx, taskId);
      if (maybeList) return this.updateTaskList(tx, actor, taskId, command);
      const existing = await this.lockTaskForEdit(tx, actor, taskId);
      const schema = await this.taskSchema(tx);
      if (command.allDay !== undefined && !schema.allDay) throw appConflict('task_feature_unavailable', 'All-day tasks are not available yet.');
      if (command.attachments !== undefined && !schema.attachments) throw appConflict('task_feature_unavailable', 'Task attachments are not available yet.');
      const payloadDigest = sha(['tasks.update', taskId, command]);
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.tasks.update', payloadDigest);
      if (replay) return replay;
      const title = command.title === undefined ? existing.title : appName(command.title, 200);
      const notes = command.notes === undefined ? existing.notes : appText(command.notes, 4000, true);
      const dueAt = command.dueAt === undefined ? existing.due_at : parseDate(command.dueAt);
      const priority = command.priority === undefined ? existing.priority : Number(command.priority);
      if (![1, 2, 3, 4].includes(priority)) throw invalidAppRequest('Choose a valid priority.');
      if (command.starred !== undefined && typeof command.starred !== 'boolean') throw invalidAppRequest('Check the task star.');
      const starred = command.starred === undefined ? Boolean(existing.starred) : command.starred;
      const labels = command.labels === undefined ? taskLabels(existing.labels) : normalizeLabels(command.labels);
      const previousRepeat = parseRecurrenceRule(existing.recurrence);
      const recurrence = buildRecurrenceValue(command, previousRepeat);
      if (assignee?.uid && !(await this.authority.isWorkspaceMember(tx, assignee.uid, existing.workspace_id)) && assignee.uid !== actor.uid) {
        throw appConflict('assignee_unavailable', 'That account is not a member of this workspace.');
      }
      const targetListId = command.listItemId === undefined ? existing.list_item_id : String(command.listItemId);
      const movingList = targetListId !== existing.list_item_id;
      let targetAccess: { item: { id: string; workspace_id: string } } | null = null;
      if (movingList) {
        targetAccess = await this.listAccess(tx, actor, targetListId);
        if (command.parentId !== undefined && command.parentId) throw invalidAppRequest('Choose a top-level task in this list.');
      }
      let parentId = command.parentId === undefined ? existing.parent_id : (command.parentId ? String(command.parentId) : null);
      if (movingList) {
        parentId = null;
      } else if (parentId) {
        if (parentId === taskId) throw invalidAppRequest('A task cannot be its own parent.');
        const [parent] = await tx.$queryRaw<{ list_item_id: string; parent_id: string | null }[]>`
          SELECT list_item_id, parent_id FROM workspace_tasks WHERE id = ${parentId}::uuid AND deleted_at IS NULL`;
        if (!parent || parent.list_item_id !== existing.list_item_id || parent.parent_id) throw invalidAppRequest('Choose a top-level task in this list.');
      }
      if (recurrence) {
        const [children] = await tx.$queryRaw<{ has_child: boolean }[]>`
          SELECT EXISTS (SELECT 1 FROM workspace_tasks WHERE parent_id = ${taskId}::uuid AND deleted_at IS NULL) AS has_child`;
        if (parentId || children?.has_child) throw invalidAppRequest("Tasks with subtasks can't repeat.");
      }
      if (command.position !== undefined) {
        if (!movingList) {
          const position = command.position === undefined ? existing.position : Number(command.position);
          if (!Number.isSafeInteger(position) || position < 0 || position > 100000) throw invalidAppRequest();
        }
      }
      const nextAssignedUid = assignee === undefined ? existing.assigned_uid : assignee.uid;
      const nextAssignedEmail = assignee === undefined ? existing.assigned_email : assignee.email;
      let position = command.position === undefined ? existing.position : Number(command.position);
      if (!Number.isSafeInteger(position) || position < 0 || position > 100000) throw invalidAppRequest();
      const attachments = command.attachments === undefined ? undefined : await this.resolveAttachments(tx, actor, command.attachments);
      const allDay = command.allDay === undefined ? Boolean((existing as any).all_day) : command.allDay;
      let nextTopPosition: number | null = null;
      let childUpdates: { id: string; position: number }[] = [];
      if (movingList && targetAccess) {
        const [maxRow] = await tx.$queryRaw<{ pos: number }[]>`
          SELECT COALESCE(max(position), 0)::int AS pos FROM workspace_tasks WHERE list_item_id = ${targetAccess.item.id}::uuid AND deleted_at IS NULL`;
        let cursor = (maxRow?.pos || 0) + 1;
        nextTopPosition = cursor;
        if (!existing.parent_id) {
          const descendants = await tx.$queryRaw<{ id: string }[]>`
            WITH RECURSIVE subtree AS (
              SELECT id, position, created_at FROM workspace_tasks WHERE parent_id = ${taskId}::uuid AND deleted_at IS NULL
              UNION ALL SELECT c.id, c.position, c.created_at FROM workspace_tasks c JOIN subtree s ON c.parent_id = s.id WHERE c.deleted_at IS NULL
            ) SELECT id FROM subtree ORDER BY position ASC, created_at ASC`;
          childUpdates = descendants.map(row => ({ id: row.id, position: ++cursor }));
        }
      }
      const nextPosition = movingList ? nextTopPosition! : position;
      const nextListId = movingList && targetAccess ? targetAccess.item.id : existing.list_item_id;
      const nextWorkspaceId = movingList && targetAccess ? targetAccess.item.workspace_id : existing.workspace_id;
      await tx.$executeRaw`
        UPDATE workspace_tasks SET title=${title}, notes=${notes}, due_at=${dueAt}, priority=${priority},
          starred=${starred}, labels=${JSON.stringify(labels)}::jsonb,
          assigned_uid=${nextAssignedUid}, assigned_email=${nextAssignedEmail}, parent_id=${parentId}::uuid,
          recurrence=${recurrence}, position=${nextPosition}, list_item_id=${nextListId}::uuid, workspace_id=${nextWorkspaceId},
          updated_by=${actor.uid}, updated_at=clock_timestamp()
        WHERE id = ${taskId}::uuid`;
      for (const child of childUpdates) {
        await tx.$executeRaw`
          UPDATE workspace_tasks SET list_item_id = ${nextListId}::uuid, workspace_id = ${nextWorkspaceId},
            position = ${child.position}, updated_by = ${actor.uid}, updated_at = clock_timestamp()
          WHERE id = ${child.id}::uuid`;
      }
      const starredAtValue = command.starred === undefined ? undefined
        : (starred ? (existing.starred && (existing as any).starred_at ? (existing as any).starred_at : new Date()) : null);
      await this.writeTaskExtras(tx, taskId, { allDay, attachments, starredAt: starredAtValue }, schema);
      const [row] = await tx.$queryRaw<TaskRow[]>`SELECT * FROM workspace_tasks WHERE id = ${taskId}::uuid`;
      const result = mapTask(row, { canEdit: true, canComplete: true });
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.tasks.update', payloadDigest, result);
      return result;
    });
  }

  private async restoreTask(actor: Actor, taskId: string, command: { version: 1; commandId: string }) {
    const payloadDigest = sha(['tasks.restore', taskId]);
    return this.authority.transaction(async tx => {
      const [initial] = await tx.$queryRaw<TaskRow[]>`SELECT * FROM workspace_tasks WHERE id = ${taskId}::uuid`;
      if (!initial) {
        const maybeList = await this.findTaskList(tx, taskId);
        if (maybeList) return this.restoreTaskList(tx, actor, taskId, command);
        throw resourceMissing();
      }
      await this.listAccess(tx, actor, initial.list_item_id);
      const [current] = await tx.$queryRaw<TaskRow[]>`SELECT * FROM workspace_tasks WHERE id = ${taskId}::uuid FOR UPDATE`;
      if (!current) throw resourceMissing();
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.tasks.restore', payloadDigest);
      if (replay) return replay;
      let restoredIds: string[] = [];
      if (current.deleted_at) {
        const deletedAt = current.deleted_at;
        const restored = await tx.$queryRaw<{ id: string }[]>`
          WITH RECURSIVE subtree AS (
            SELECT id FROM workspace_tasks WHERE id = ${taskId}::uuid AND deleted_at = ${deletedAt}
            UNION ALL SELECT c.id FROM workspace_tasks c JOIN subtree s ON c.parent_id = s.id WHERE c.deleted_at = ${deletedAt}
          ) UPDATE workspace_tasks SET deleted_at = NULL, updated_by = ${actor.uid}, updated_at = clock_timestamp()
            WHERE id IN (SELECT id FROM subtree) RETURNING id`;
        restoredIds = restored.map(row => row.id);
      }
      const [row] = await tx.$queryRaw<TaskRow[]>`SELECT * FROM workspace_tasks WHERE id = ${taskId}::uuid`;
      const result = { task: mapTask(row, { canEdit: true, canComplete: true }), restoredIds };
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.tasks.restore', payloadDigest, result);
      return result;
    });
  }

  async completeTask(actor: Actor, taskIdValue: string, input: unknown) {
    const taskId = String(taskIdValue || '');
    if (!/^[a-f0-9-]{36}$/i.test(taskId)) throw resourceMissing();
    const command = parseCommandFlexible(input, ['completed'] as const, ['completed']);
    if (typeof command.completed !== 'boolean') throw invalidAppRequest();
    const payloadDigest = sha(['tasks.complete', taskId, command.completed]);
    return this.authority.transaction(async tx => {
      const existing = await this.lockTaskForEdit(tx, actor, taskId);
      const schema = await this.taskSchema(tx);
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.tasks.complete', payloadDigest);
      if (replay) return replay;
      let nextTask: any = null;
      if (command.completed) {
        if (!existing.completed_at) {
          await tx.$executeRaw`
            UPDATE workspace_tasks SET completed_at = clock_timestamp(), completed_by = ${actor.uid}, updated_by = ${actor.uid}, updated_at = clock_timestamp()
            WHERE id = ${taskId}::uuid`;
          const repeat = parseRecurrenceRule(existing.recurrence);
          if (repeat && existing.due_at && !existing.parent_id) {
            const nextWhen = nextDue(existing.due_at, repeat.base);
            let shouldCreate = true;
            let nextLeft: number | null = null;
            if (repeat.endType === 'on' && repeat.endDate) {
              const end = new Date(`${repeat.endDate}T23:59:59.999Z`);
              if (nextWhen.getTime() > end.getTime()) shouldCreate = false;
            } else if (repeat.endType === 'after' && repeat.endCount) {
              const left = repeat.left ?? repeat.endCount;
              if (left <= 1) shouldCreate = false;
              else nextLeft = left - 1;
            }
            if (shouldCreate) {
              const nextRecurrence = encodeRecurrenceRule({ ...repeat, left: repeat.endType === 'after' ? nextLeft : null });
              const nextId = randomUUID();
              const [maxRow] = await tx.$queryRaw<{ pos: number }[]>`
                SELECT COALESCE(max(position), 0)::int AS pos FROM workspace_tasks WHERE list_item_id = ${existing.list_item_id}::uuid AND deleted_at IS NULL`;
              await tx.$executeRaw`
                INSERT INTO workspace_tasks(id, list_item_id, workspace_id, title, notes, due_at, priority, starred, labels, assigned_uid, assigned_email, recurrence, position, created_by, updated_by)
                VALUES (${nextId}::uuid, ${existing.list_item_id}::uuid, ${existing.workspace_id}, ${existing.title}, ${existing.notes}, ${nextWhen},
                  ${existing.priority}, ${Boolean(existing.starred)}, ${JSON.stringify(taskLabels(existing.labels))}::jsonb, ${existing.assigned_uid}, ${existing.assigned_email}, ${nextRecurrence}, ${(maxRow?.pos || 0) + 1}, ${actor.uid}, ${actor.uid})`;
              await this.writeTaskExtras(tx, nextId, {
                allDay: Boolean((existing as any).all_day),
                attachments: normalizeStoredAttachments((existing as any).attachments),
                starredAt: existing.starred ? new Date() : null,
              }, schema);
              const [created] = await tx.$queryRaw<TaskRow[]>`SELECT * FROM workspace_tasks WHERE id = ${nextId}::uuid`;
              nextTask = mapTask(created);
            }
          }
        }
      } else {
        await tx.$executeRaw`
          UPDATE workspace_tasks SET completed_at = NULL, completed_by = NULL, updated_by = ${actor.uid}, updated_at = clock_timestamp()
          WHERE id = ${taskId}::uuid`;
      }
      const [row] = await tx.$queryRaw<TaskRow[]>`SELECT * FROM workspace_tasks WHERE id = ${taskId}::uuid`;
      const result = { task: mapTask(row, { canEdit: true, canComplete: true }), nextTask };
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.tasks.complete', payloadDigest, result);
      return result;
    });
  }

  async deleteTask(actor: Actor, taskIdValue: string, input: unknown) {
    const taskId = String(taskIdValue || '');
    if (!/^[a-f0-9-]{36}$/i.test(taskId)) throw resourceMissing();
    const command = parseCommandFlexible(input, [] as const);
    const payloadDigest = sha(['tasks.delete', taskId]);
    return this.authority.transaction(async tx => {
      const maybeList = await this.findTaskList(tx, taskId);
      if (maybeList) return this.trashTaskList(tx, actor, taskId, command);
      await this.lockTaskForEdit(tx, actor, taskId);
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.tasks.delete', payloadDigest);
      if (replay) return replay;
      const deletedAt = new Date();
      const deletedIds = await tx.$queryRaw<{ id: string }[]>`
        WITH RECURSIVE subtree AS (
          SELECT id FROM workspace_tasks WHERE id = ${taskId}::uuid
          UNION ALL SELECT c.id FROM workspace_tasks c JOIN subtree s ON c.parent_id = s.id
        )
        UPDATE workspace_tasks SET deleted_at = ${deletedAt}, updated_by = ${actor.uid}, updated_at = ${deletedAt}
        WHERE id IN (SELECT id FROM subtree) RETURNING id`;
      const result = { id: taskId, deleted: true, deletedIds: deletedIds.map(row => row.id), deletedAt: deletedAt.toISOString() };
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.tasks.delete', payloadDigest, result);
      return result;
    });
  }
}

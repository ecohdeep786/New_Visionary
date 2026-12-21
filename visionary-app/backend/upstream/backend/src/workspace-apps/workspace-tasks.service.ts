import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { FirebaseAdminService } from '../auth/firebase/firebase-admin.service';
import { WorkspaceAppsAuthority, sha, type Actor, type Tx } from './workspace-apps.authority';
import {
  appConflict, appName, appText, invalidAppRequest, iso, isoRequired, parseCommandFlexible, parseDate, resourceMissing,
} from './workspace-apps.contract';

type TaskRow = {
  id: string; list_item_id: string; workspace_id: string; parent_id: string | null; title: string; notes: string;
  due_at: Date | null; priority: number; starred: boolean; labels: any; assigned_uid: string | null; assigned_email: string | null;
  completed_at: Date | null; completed_by: string | null; recurrence: string | null; position: number;
  created_by: string; updated_by: string; created_at: Date; updated_at: Date; deleted_at: Date | null;
};
type ListRow = { id: string; name: string; workspace_id: string; capability: string; shared: boolean };
const RECURRENCES = ['daily', 'weekly', 'monthly', 'yearly'];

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
function mapTask(row: TaskRow, extras: { canEdit?: boolean; canComplete?: boolean } = {}) {
  return {
    id: row.id, listItemId: row.list_item_id, workspaceId: row.workspace_id, parentId: row.parent_id || null,
    title: row.title, notes: row.notes, dueAt: iso(row.due_at), priority: row.priority,
    starred: Boolean(row.starred), labels: taskLabels(row.labels),
    assignedUid: row.assigned_uid || null, assignedEmail: row.assigned_email || null,
    completedAt: iso(row.completed_at), completedBy: row.completed_by || null, recurrence: row.recurrence || null,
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
  constructor(private readonly authority: WorkspaceAppsAuthority, private readonly admin: FirebaseAdminService) {}

  private async listAccess(tx: Tx, actor: Actor, listId: string) {
    const access = await this.authority.accessToItem(tx, actor.uid, listId);
    if (!access || access.item.kind !== 'tasklist' || access.item.trashed_at) throw resourceMissing();
    if (access.workspaceAccess && access.item.workspace_id !== actor.workspaceId) throw resourceMissing();
    return access;
  }

  private async listRows(tx: Tx, actor: Actor) {
    const rows = await tx.$queryRaw<ListRow[]>`
      SELECT i.id, i.name, i.workspace_id,
        CASE WHEN i.workspace_id = ${actor.workspaceId} THEN 'owner'
          ELSE COALESCE((
            SELECT CASE WHEN bool_or(s.capability = 'editor') THEN 'editor' ELSE 'viewer' END
            FROM workspace_item_shares s LEFT JOIN workspace_item_links l ON l.id = s.link_id
            WHERE s.item_id = i.id AND s.recipient_uid = ${actor.uid} AND s.revoked_at IS NULL
              AND (s.link_id IS NULL OR (l.revoked_at IS NULL AND (l.expires_at IS NULL OR l.expires_at > clock_timestamp())))
          ), 'viewer') END AS capability
      FROM workspace_items i JOIN workspace_native_documents d ON d.item_id = i.id AND d.app = 'tasks'
      WHERE i.kind = 'tasklist' AND i.trashed_at IS NULL AND (
        i.workspace_id = ${actor.workspaceId}
        OR EXISTS (
          SELECT 1 FROM workspace_item_shares s LEFT JOIN workspace_item_links l ON l.id = s.link_id
          WHERE s.item_id = i.id AND s.recipient_uid = ${actor.uid} AND s.revoked_at IS NULL
            AND (s.link_id IS NULL OR (l.revoked_at IS NULL AND (l.expires_at IS NULL OR l.expires_at > clock_timestamp())))
        )
      ) ORDER BY i.created_at ASC LIMIT 80`;
    return rows.map(row => ({ id: row.id, name: row.name, workspaceId: row.workspace_id, capability: row.capability, shared: row.workspace_id !== actor.workspaceId }));
  }

  private async ensureDefaultList(tx: Tx, actor: Actor) {
    const [existing] = await tx.$queryRaw<{ id: string }[]>`
      SELECT i.id FROM workspace_items i JOIN workspace_native_documents d ON d.item_id = i.id AND d.app = 'tasks'
      WHERE i.workspace_id = ${actor.workspaceId} AND i.kind = 'tasklist' AND i.trashed_at IS NULL ORDER BY i.created_at ASC LIMIT 1`;
    if (existing) return existing.id;
    const created = await this.authority.createNativeItem(tx, actor, { app: 'tasks', kind: 'tasklist', name: 'My tasks', content: { color: '#0071e3' } });
    return created.id;
  }

  async lists(actor: Actor) {
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      await this.ensureDefaultList(tx, actor);
      const lists = await this.listRows(tx, actor);
      const counts = await tx.$queryRaw<{ list_item_id: string; open_count: number }[]>`
        SELECT t.list_item_id, count(*)::int AS open_count FROM workspace_tasks t
        WHERE t.deleted_at IS NULL AND t.completed_at IS NULL AND t.list_item_id IN (${Prisma.join(lists.length ? lists.map(l => Prisma.sql`${l.id}::uuid`) : [Prisma.sql`'00000000-0000-0000-0000-000000000000'::uuid`])})
        GROUP BY t.list_item_id`;
      const countMap = new Map(counts.map(row => [row.list_item_id, row.open_count]));
      return { lists: lists.map(list => ({ ...list, openCount: countMap.get(list.id) || 0 })) };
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
      const result = { id: created.id, name, color, workspaceId: actor.workspaceId, capability: 'owner', shared: false, openCount: 0 };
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
      const rows = await tx.$queryRaw<TaskRow[]>`
        SELECT t.* FROM workspace_tasks t JOIN workspace_items li ON li.id = t.list_item_id AND li.trashed_at IS NULL
        WHERE t.deleted_at IS NULL AND (
          li.workspace_id = ${actor.workspaceId}
          OR t.assigned_uid = ${actor.uid}
          OR EXISTS (
            SELECT 1 FROM workspace_item_shares s LEFT JOIN workspace_item_links l ON l.id = s.link_id
            WHERE s.item_id = li.id AND s.recipient_uid = ${actor.uid} AND s.revoked_at IS NULL
              AND (s.link_id IS NULL OR (l.revoked_at IS NULL AND (l.expires_at IS NULL OR l.expires_at > clock_timestamp())))
          )
        )
        ORDER BY t.position ASC, t.created_at ASC LIMIT 1200`;
      const now = new Date();
      const startToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      const endToday = new Date(startToday.getTime() + 86400000);
      const ids = new Set(rows.map(row => row.id));
      let top = rows.filter(row => !row.parent_id || !ids.has(row.parent_id));
      if (listId) top = top.filter(row => row.list_item_id === listId);
      if (q) { const lower = q.toLowerCase(); top = top.filter(row => row.title.toLowerCase().includes(lower) || row.notes.toLowerCase().includes(lower) || taskLabels(row.labels).join(' ').toLowerCase().includes(lower)); }
      if (view === 'completed') top = top.filter(row => row.completed_at);
      else top = top.filter(row => !row.completed_at);
      if (view === 'today') top = top.filter(row => row.due_at && row.due_at >= startToday && row.due_at < endToday);
      else if (view === 'upcoming') top = top.filter(row => row.due_at && row.due_at >= startToday);
      else if (view === 'assigned') top = top.filter(row => row.assigned_uid === actor.uid);
      else if (view === 'starred') top = top.filter(row => row.starred);
      const topIds = new Set(top.map(row => row.id));
      const selected = rows.filter(row => topIds.has(row.id) || (row.parent_id && topIds.has(row.parent_id)));
      const listCaps = new Map((await this.listRows(tx, actor)).map(list => [list.id, list.capability]));
      const tasks = selected.map(row => {
        const cap = listCaps.get(row.list_item_id) || (row.assigned_uid === actor.uid ? 'viewer' : 'viewer');
        const canEdit = cap !== 'viewer';
        return mapTask(row, { canEdit, canComplete: canEdit || row.assigned_uid === actor.uid });
      });
      return { view, listId, tasks };
    });
  }

  async createTask(actor: Actor, input: unknown) {
    const command = parseCommandFlexible(input, ['listItemId', 'title', 'notes', 'dueAt', 'priority', 'starred', 'labels', 'assignedEmail', 'parentId', 'recurrence'] as const, ['listItemId', 'title']);
    const title = appName(command.title, 200);
    const notes = appText(command.notes, 4000, true);
    const dueAt = parseDate(command.dueAt);
    const priority = command.priority === undefined ? 4 : Number(command.priority);
    if (![1, 2, 3, 4].includes(priority)) throw invalidAppRequest('Choose a valid priority.');
    if (command.starred !== undefined && typeof command.starred !== 'boolean') throw invalidAppRequest('Check the task star.');
    const starred = command.starred === true;
    const labels = normalizeLabels(command.labels);
    const recurrence = command.recurrence ? String(command.recurrence) : null;
    if (recurrence && !RECURRENCES.includes(recurrence)) throw invalidAppRequest('Choose a valid repeat rule.');
    const assignee = await this.resolveEmail(actor, command.assignedEmail);
    const payloadDigest = sha(['tasks.create', command.listItemId, title, notes, dueAt?.toISOString() || null, priority, starred, labels, assignee.uid, command.parentId || null, recurrence]);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const listAccess = await this.listAccess(tx, actor, String(command.listItemId));
      if (listAccess.role === 'viewer') throw resourceMissing();
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.tasks.create', payloadDigest);
      if (replay) return replay;
      if (assignee.uid && !(await this.authority.isWorkspaceMember(tx, assignee.uid, listAccess.item.workspace_id)) && assignee.uid !== actor.uid) {
        throw appConflict('assignee_unavailable', 'That account is not a member of this workspace.');
      }
      let parentId: string | null = null;
      if (command.parentId) {
        parentId = String(command.parentId);
        const [parent] = await tx.$queryRaw<{ list_item_id: string }[]>`SELECT list_item_id FROM workspace_tasks WHERE id = ${parentId}::uuid AND deleted_at IS NULL`;
        if (!parent || parent.list_item_id !== listAccess.item.id) throw invalidAppRequest('Choose a parent task in this list.');
      }
      const [maxRow] = await tx.$queryRaw<{ pos: number }[]>`
        SELECT COALESCE(max(position), 0)::int AS pos FROM workspace_tasks WHERE list_item_id = ${listAccess.item.id}::uuid AND deleted_at IS NULL`;
      const id = randomUUID();
      await tx.$executeRaw`
        INSERT INTO workspace_tasks(id, list_item_id, workspace_id, parent_id, title, notes, due_at, priority, starred, labels, assigned_uid, assigned_email, recurrence, position, created_by, updated_by)
        VALUES (${id}::uuid, ${listAccess.item.id}::uuid, ${listAccess.item.workspace_id}, ${parentId}::uuid, ${title}, ${notes}, ${dueAt}, ${priority},
          ${starred}, ${JSON.stringify(labels)}::jsonb, ${assignee.uid}, ${assignee.email}, ${recurrence}, ${(maxRow?.pos || 0) + 1}, ${actor.uid}, ${actor.uid})`;
      const [row] = await tx.$queryRaw<TaskRow[]>`SELECT * FROM workspace_tasks WHERE id = ${id}::uuid`;
      const result = mapTask(row);
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.tasks.create', payloadDigest, result);
      return result;
    });
  }

  async updateTask(actor: Actor, taskIdValue: string, input: unknown) {
    const taskId = String(taskIdValue || '');
    if (!/^[a-f0-9-]{36}$/i.test(taskId)) throw resourceMissing();
    const command = parseCommandFlexible(input, ['title', 'notes', 'dueAt', 'priority', 'starred', 'labels', 'assignedEmail', 'parentId', 'recurrence', 'position'] as const);
    const assignee = command.assignedEmail === undefined ? undefined : await this.resolveEmail(actor, command.assignedEmail);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [existing] = await tx.$queryRaw<TaskRow[]>`SELECT * FROM workspace_tasks WHERE id = ${taskId}::uuid AND deleted_at IS NULL FOR UPDATE`;
      if (!existing) throw resourceMissing();
      const listAccess = await this.listAccess(tx, actor, existing.list_item_id);
      if (listAccess.role === 'viewer' && existing.assigned_uid !== actor.uid) throw resourceMissing();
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
      const recurrence = command.recurrence === undefined ? existing.recurrence : (command.recurrence ? String(command.recurrence) : null);
      if (recurrence && !RECURRENCES.includes(recurrence)) throw invalidAppRequest('Choose a valid repeat rule.');
      if (assignee?.uid && !(await this.authority.isWorkspaceMember(tx, assignee.uid, listAccess.item.workspace_id)) && assignee.uid !== actor.uid) {
        throw appConflict('assignee_unavailable', 'That account is not a member of this workspace.');
      }
      let parentId = command.parentId === undefined ? existing.parent_id : (command.parentId ? String(command.parentId) : null);
      if (parentId) {
        if (parentId === taskId) throw invalidAppRequest('A task cannot be its own parent.');
        const [parent] = await tx.$queryRaw<{ list_item_id: string; parent_id: string | null }[]>`
          SELECT list_item_id, parent_id FROM workspace_tasks WHERE id = ${parentId}::uuid AND deleted_at IS NULL`;
        if (!parent || parent.list_item_id !== existing.list_item_id || parent.parent_id) throw invalidAppRequest('Choose a top-level task in this list.');
      }
      const nextAssignedUid = assignee === undefined ? existing.assigned_uid : assignee.uid;
      const nextAssignedEmail = assignee === undefined ? existing.assigned_email : assignee.email;
      const position = command.position === undefined ? existing.position : Number(command.position);
      if (!Number.isSafeInteger(position) || position < 0 || position > 100000) throw invalidAppRequest();
      await tx.$executeRaw`
        UPDATE workspace_tasks SET title=${title}, notes=${notes}, due_at=${dueAt}, priority=${priority},
          starred=${starred}, labels=${JSON.stringify(labels)}::jsonb,
          assigned_uid=${nextAssignedUid}, assigned_email=${nextAssignedEmail}, parent_id=${parentId}::uuid,
          recurrence=${recurrence}, position=${position}, updated_by=${actor.uid}, updated_at=clock_timestamp()
        WHERE id = ${taskId}::uuid`;
      const [row] = await tx.$queryRaw<TaskRow[]>`SELECT * FROM workspace_tasks WHERE id = ${taskId}::uuid`;
      const result = mapTask(row, { canEdit: listAccess.role !== 'viewer', canComplete: listAccess.role !== 'viewer' || existing.assigned_uid === actor.uid });
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.tasks.update', payloadDigest, result);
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
      await this.authority.requireWorkspaceRead(tx, actor);
      const [existing] = await tx.$queryRaw<TaskRow[]>`SELECT * FROM workspace_tasks WHERE id = ${taskId}::uuid AND deleted_at IS NULL FOR UPDATE`;
      if (!existing) throw resourceMissing();
      const listAccess = await this.listAccess(tx, actor, existing.list_item_id);
      if (listAccess.role === 'viewer' && existing.assigned_uid !== actor.uid) throw resourceMissing();
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.tasks.complete', payloadDigest);
      if (replay) return replay;
      let nextTask: any = null;
      if (command.completed) {
        if (!existing.completed_at) {
          await tx.$executeRaw`
            UPDATE workspace_tasks SET completed_at = clock_timestamp(), completed_by = ${actor.uid}, updated_by = ${actor.uid}, updated_at = clock_timestamp()
            WHERE id = ${taskId}::uuid`;
          if (existing.recurrence && existing.due_at && !existing.parent_id) {
            const nextId = randomUUID();
            const [maxRow] = await tx.$queryRaw<{ pos: number }[]>`
              SELECT COALESCE(max(position), 0)::int AS pos FROM workspace_tasks WHERE list_item_id = ${existing.list_item_id}::uuid AND deleted_at IS NULL`;
            await tx.$executeRaw`
              INSERT INTO workspace_tasks(id, list_item_id, workspace_id, title, notes, due_at, priority, starred, labels, assigned_uid, assigned_email, recurrence, position, created_by, updated_by)
              VALUES (${nextId}::uuid, ${existing.list_item_id}::uuid, ${existing.workspace_id}, ${existing.title}, ${existing.notes}, ${nextDue(existing.due_at, existing.recurrence)},
                ${existing.priority}, ${Boolean(existing.starred)}, ${JSON.stringify(taskLabels(existing.labels))}::jsonb, ${existing.assigned_uid}, ${existing.assigned_email}, ${existing.recurrence}, ${(maxRow?.pos || 0) + 1}, ${actor.uid}, ${actor.uid})`;
            const [created] = await tx.$queryRaw<TaskRow[]>`SELECT * FROM workspace_tasks WHERE id = ${nextId}::uuid`;
            nextTask = mapTask(created);
          }
        }
      } else {
        await tx.$executeRaw`
          UPDATE workspace_tasks SET completed_at = NULL, completed_by = NULL, updated_by = ${actor.uid}, updated_at = clock_timestamp()
          WHERE id = ${taskId}::uuid`;
      }
      const [row] = await tx.$queryRaw<TaskRow[]>`SELECT * FROM workspace_tasks WHERE id = ${taskId}::uuid`;
      const result = { task: mapTask(row, { canEdit: listAccess.role !== 'viewer', canComplete: true }), nextTask };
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
      await this.authority.requireWorkspaceRead(tx, actor);
      const [existing] = await tx.$queryRaw<TaskRow[]>`SELECT * FROM workspace_tasks WHERE id = ${taskId}::uuid AND deleted_at IS NULL FOR UPDATE`;
      if (!existing) throw resourceMissing();
      const listAccess = await this.listAccess(tx, actor, existing.list_item_id);
      if (listAccess.role === 'viewer') throw resourceMissing();
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.tasks.delete', payloadDigest);
      if (replay) return replay;
      await tx.$executeRaw`
        WITH RECURSIVE subtree AS (
          SELECT id FROM workspace_tasks WHERE id = ${taskId}::uuid
          UNION ALL SELECT c.id FROM workspace_tasks c JOIN subtree s ON c.parent_id = s.id
        ) UPDATE workspace_tasks SET deleted_at = clock_timestamp(), updated_by = ${actor.uid}, updated_at = clock_timestamp() WHERE id IN (SELECT id FROM subtree)`;
      const result = { id: taskId, deleted: true };
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.tasks.delete', payloadDigest, result);
      return result;
    });
  }
}

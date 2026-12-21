import { ConflictException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { fileScope, lockWorkspaceWriteScope } from '../file/file-store.sql';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { fileId } from '../workspace-files/workspace-files.contract';
import {
  appConflict, appName, iso, mapNativeRow, nativeKindToApp, nativeKinds, resourceMissing, safeJson, sanitizeNativeContentForActor,
  validateNativeContent, workspaceUnavailable,
} from './workspace-apps.contract';

export type Tx = Prisma.TransactionClient;
export type Actor = { uid: string; workspaceId: string };
export type Role = 'owner' | 'editor' | 'viewer';
export type ItemRow = {
  id: string; owner_uid: string; workspace_id: string; parent_id: string | null; kind: string; name: string;
  mime_type: string | null; size_bytes: number; current_revision: number; digest: string | null; storage_key: string | null;
  trashed_at: Date | null; trashed_by: string | null; trash_token: string | null; origin_kind: string | null;
  origin_id: string | null; created_by: string; updated_by: string; created_at: Date; updated_at: Date;
};
export type NativeRow = {
  item_id: string; app: string; content: any; revision: number; updated_by: string; created_at: Date; updated_at: Date;
};
export type Access = { item: ItemRow; role: Role; workspaceAccess: boolean; shareId: string | null };
export const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const commandKey = (uid: string, command: string) => `wapps-v1:${uid}:${command}`;
const unavailable = () => new ServiceUnavailableException({ code: 'apps_unavailable', message: 'Workspace apps could not be reached. Try again.' });

@Injectable()
export class WorkspaceAppsAuthority {
  constructor(private readonly connection: WorkspaceRuntimeConnection, private readonly config: ConfigService) {}

  enabled() { return this.config.get('DATA_WORKSPACE_APPS_ENABLED') !== 'false'; }
  requireEnabled() { if (!this.enabled()) throw new ServiceUnavailableException({ code: 'apps_unavailable', message: 'Workspace apps are not available right now.' }); }

  async transaction<T>(perform: (tx: Tx) => Promise<T>, timeout = 12000) {
    this.requireEnabled();
    try {
      const { client, identity } = this.connection.connect();
      return await client.$transaction(async tx => {
        await tx.$queryRaw`SELECT set_config('statement_timeout',${String(Math.max(4000, timeout - 1500))},true)`;
        await assertWorkspaceRuntimeIdentity(tx, identity);
        return perform(tx);
      }, { maxWait: 1500, timeout });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw unavailable();
    }
  }

  async workspaceRole(tx: Tx, uid: string, workspace: string): Promise<{ ownerUid: string; role: Role } | null> {
    const [row] = await tx.$queryRaw<{ owner_uid: string; role: string | null; allowed: boolean }[]>`
      SELECT w.uid AS owner_uid, m.role::text AS role,
        (${fileScope(Prisma.sql`${uid}`, Prisma.sql`${workspace}::text`)}) AS allowed
      FROM workspaces w
      LEFT JOIN workspace_memberships m ON m."workspaceId" = w.id AND m.uid = ${uid}
      WHERE w.id = ${workspace}`;
    if (!row || !row.allowed) return null;
    if (row.owner_uid === uid || row.role === 'ADMIN') return { ownerUid: row.owner_uid, role: 'owner' };
    if (row.role === 'MEMBER') return { ownerUid: row.owner_uid, role: 'editor' };
    return null;
  }
  async requireWorkspaceRead(tx: Tx, actor: Actor) {
    const role = await this.workspaceRole(tx, actor.uid, actor.workspaceId);
    if (!role) throw workspaceUnavailable();
    return role;
  }
  async lockWorkspaceWrite(tx: Tx, actor: Actor) {
    if (!await lockWorkspaceWriteScope(tx, actor.uid, actor.workspaceId)) throw workspaceUnavailable();
    const role = await this.workspaceRole(tx, actor.uid, actor.workspaceId);
    if (!role || role.role === 'viewer') throw workspaceUnavailable();
    return role;
  }
  async workspaceOwnerUid(tx: Tx, workspaceId: string) {
    const [row] = await tx.$queryRaw<{ uid: string }[]>`SELECT uid FROM workspaces WHERE id = ${workspaceId}`;
    if (!row) throw workspaceUnavailable();
    return row.uid;
  }
  async isWorkspaceMember(tx: Tx, uid: string, workspaceId: string) {
    const [row] = await tx.$queryRaw<{ allowed: boolean }[]>`
      SELECT (${fileScope(Prisma.sql`${uid}`, Prisma.sql`${workspaceId}::text`)}) AS allowed`;
    return Boolean(row?.allowed);
  }

  private async treeHasTrash(tx: Tx, itemId: string) {
    const [trashed] = await tx.$queryRaw<{ blocked: boolean }[]>`
      WITH RECURSIVE chain AS (
        SELECT i.id, i.parent_id FROM workspace_items i WHERE i.id = ${itemId}::uuid
        UNION ALL
        SELECT p.id, p.parent_id FROM workspace_items p JOIN chain c ON p.id = c.parent_id
      )
      SELECT EXISTS (SELECT 1 FROM workspace_items x JOIN chain c ON x.id = c.id WHERE x.trashed_at IS NOT NULL) AS blocked`;
    return Boolean(trashed?.blocked);
  }
  async accessToItem(tx: Tx, uid: string, itemId: string): Promise<Access | null> {
    const [item] = await tx.$queryRaw<ItemRow[]>`SELECT i.* FROM workspace_items i WHERE i.id = ${itemId}::uuid`;
    if (!item) return null;
    const membership = await this.workspaceRole(tx, uid, item.workspace_id);
    if (membership) return { item, role: membership.role, workspaceAccess: true, shareId: null };
    if (item.trashed_at) return null;
    const [share] = await tx.$queryRaw<{ id: string; capability: string }[]>`
      WITH RECURSIVE chain AS (
        SELECT i.id, i.parent_id FROM workspace_items i WHERE i.id = ${itemId}::uuid
        UNION ALL
        SELECT p.id, p.parent_id FROM workspace_items p JOIN chain c ON p.id = c.parent_id
      )
      SELECT s.id, s.capability FROM workspace_item_shares s
      JOIN chain c ON c.id = s.item_id
      LEFT JOIN workspace_item_links l ON l.id = s.link_id
      WHERE s.recipient_uid = ${uid} AND s.revoked_at IS NULL
        AND (s.link_id IS NULL OR (l.revoked_at IS NULL AND (l.expires_at IS NULL OR l.expires_at > clock_timestamp())))
      ORDER BY CASE s.capability WHEN 'editor' THEN 1 ELSE 0 END DESC, s.created_at DESC LIMIT 1`;
    if (!share) return null;
    if (await this.treeHasTrash(tx, itemId)) return null;
    return { item, role: share.capability === 'editor' ? 'editor' : 'viewer', workspaceAccess: false, shareId: share.id };
  }
  async requireItem(tx: Tx, actor: Actor, itemId: string) {
    const access = await this.accessToItem(tx, actor.uid, fileId(itemId));
    if (!access) throw resourceMissing();
    return access;
  }
  async lockItemForEdit(tx: Tx, actor: Actor, itemId: string, allowShareEditor = true) {
    const id = fileId(itemId);
    const initial = await this.accessToItem(tx, actor.uid, id);
    if (!initial) throw resourceMissing();
    if (initial.role === 'viewer' || (!allowShareEditor && !initial.workspaceAccess)) throw resourceMissing();
    if (initial.workspaceAccess && initial.item.workspace_id !== actor.workspaceId) throw resourceMissing();
    if (initial.workspaceAccess) await this.lockWorkspaceWrite(tx, actor);
    else await tx.$queryRaw`SELECT id FROM workspace_items WHERE id = ${id}::uuid FOR UPDATE`;
    const fresh = await this.accessToItem(tx, actor.uid, id);
    if (!fresh || fresh.role === 'viewer' || fresh.item.trashed_at) throw resourceMissing();
    return fresh;
  }

  async replayCommand(tx: Tx, uid: string, command: string, kind: string, payloadDigest: string) {
    const [prior] = await tx.$queryRaw<{ uid: string; kind: string; status: string; payload_digest: string; result_json: any }[]>`
      SELECT uid, kind, status::text AS status, "payloadDigest" AS payload_digest, "resultJson" AS result_json
      FROM command_results WHERE "commandId" = ${commandKey(uid, command)}`;
    if (!prior) return null;
    if (prior.uid !== uid || prior.kind !== kind || prior.status !== 'COMMITTED' || prior.payload_digest !== payloadDigest)
      throw appConflict('command_conflict', 'This action was already used for different details.');
    return safeJson<any>(prior.result_json, null);
  }
  async recordCommand(tx: Tx, uid: string, workspace: string, command: string, kind: string, payloadDigest: string, result: unknown) {
    await tx.$executeRaw`
      INSERT INTO command_results(id, uid, "workspaceId", "commandId", kind, "payloadDigest", status, "committedAt", "resultJson")
      VALUES (${randomUUID()}, ${uid}, ${workspace}, ${commandKey(uid, command)}, ${kind}, ${payloadDigest}, 'COMMITTED', CURRENT_TIMESTAMP, ${JSON.stringify(result)}::jsonb)`;
  }

  async requireNative(tx: Tx, actor: Actor, itemId: string, app?: string) {
    const id = fileId(itemId);
    const access = await this.requireItem(tx, actor, id);
    if (access.workspaceAccess && access.item.workspace_id !== actor.workspaceId) throw resourceMissing();
    if (access.item.trashed_at) throw resourceMissing();
    if (!nativeKinds.includes(access.item.kind as any)) throw resourceMissing();
    const [doc] = await tx.$queryRaw<NativeRow[]>`
      SELECT * FROM workspace_native_documents WHERE item_id = ${id}::uuid`;
    if (!doc) throw resourceMissing();
    if (app && doc.app !== app) throw resourceMissing();
    return { access, doc };
  }

  async createNativeItem(tx: Tx, actor: Actor, input: {
    app: string; kind: string; name: string; content?: Record<string, any>; originKind?: string | null; originId?: string | null;
  }) {
    const role = await this.lockWorkspaceWrite(tx, actor);
    const name = appName(input.name);
    const id = randomUUID();
    const app = input.app as any;
    const content = input.content === undefined ? undefined : validateNativeContent(app, input.content);
    const finalContent = content ?? (await import('./workspace-apps.contract')).defaultNativeContent(app, name);
    await tx.$executeRaw`
      INSERT INTO workspace_items(id, owner_uid, workspace_id, parent_id, kind, name, size_bytes, current_revision,
        origin_kind, origin_id, created_by, updated_by)
      VALUES (${id}::uuid, ${role.ownerUid}, ${actor.workspaceId}, NULL, ${input.kind}, ${name}, 0, 1,
        ${input.originKind || null}, ${input.originId || null}, ${actor.uid}, ${actor.uid})`;
    await tx.$executeRaw`
      INSERT INTO workspace_item_revisions(id, item_id, revision, kind, name, size_bytes, created_by)
      VALUES (${randomUUID()}::uuid, ${id}::uuid, 1, ${input.kind}, ${name}, 0, ${actor.uid})`;
    await tx.$executeRaw`
      INSERT INTO workspace_native_documents(item_id, app, content, revision, updated_by)
      VALUES (${id}::uuid, ${input.app}, ${JSON.stringify(finalContent)}::jsonb, 1, ${actor.uid})`;
    await tx.$executeRaw`
      INSERT INTO workspace_resource_revisions(id, item_id, revision, content, created_by)
      VALUES (${randomUUID()}::uuid, ${id}::uuid, 1, ${JSON.stringify(finalContent)}::jsonb, ${actor.uid})`;
    return { id, name };
  }

  async updateNativeContent(tx: Tx, actor: Actor, itemId: string, content: unknown, expectedRevision: number) {
    const access = await this.lockItemForEdit(tx, actor, itemId);
    const id = access.item.id;
    const [doc] = await tx.$queryRaw<NativeRow[]>`SELECT * FROM workspace_native_documents WHERE item_id = ${id}::uuid FOR UPDATE`;
    if (!doc) throw resourceMissing();
    if (access.item.current_revision !== expectedRevision) {
      throw appConflict('revision_conflict', 'This item changed since you opened it. Reload to get the latest version.', { currentRevision: access.item.current_revision });
    }
    const app = doc.app as any;
    const validated = validateNativeContent(app, content);
    const nextRevision = access.item.current_revision + 1;
    await tx.$executeRaw`
      UPDATE workspace_native_documents SET content = ${JSON.stringify(validated)}::jsonb, revision = ${nextRevision},
        updated_by = ${actor.uid}, updated_at = clock_timestamp() WHERE item_id = ${id}::uuid`;
    await tx.$executeRaw`
      UPDATE workspace_items SET current_revision = ${nextRevision}, updated_by = ${actor.uid}, updated_at = clock_timestamp()
      WHERE id = ${id}::uuid`;
    await tx.$executeRaw`
      INSERT INTO workspace_item_revisions(id, item_id, revision, kind, name, size_bytes, created_by)
      VALUES (${randomUUID()}::uuid, ${id}::uuid, ${nextRevision}, ${access.item.kind}, ${access.item.name}, 0, ${actor.uid})`;
    await tx.$executeRaw`
      INSERT INTO workspace_resource_revisions(id, item_id, revision, content, created_by)
      VALUES (${randomUUID()}::uuid, ${id}::uuid, ${nextRevision}, ${JSON.stringify(validated)}::jsonb, ${actor.uid})`;
    return { revision: nextRevision, content: validated, app: doc.app };
  }

  async nativeList(actor: Actor, app: string, kind: string, query: Record<string, unknown>) {
    const q = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '';
    return this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      const pattern = q ? '%' + q.replace(/[\\%_]/g, '\\$&') + '%' : null;
      const rows = await tx.$queryRaw<ItemRow[]>`
        SELECT i.* FROM workspace_items i JOIN workspace_native_documents d ON d.item_id = i.id
        WHERE d.app = ${app} AND i.kind = ${kind} AND i.trashed_at IS NULL
          AND (
            i.workspace_id = ${actor.workspaceId}
            OR EXISTS (
              SELECT 1 FROM workspace_item_shares s LEFT JOIN workspace_item_links l ON l.id = s.link_id
              WHERE s.item_id = i.id AND s.recipient_uid = ${actor.uid} AND s.revoked_at IS NULL
                AND (s.link_id IS NULL OR (l.revoked_at IS NULL AND (l.expires_at IS NULL OR l.expires_at > clock_timestamp())))
            )
          )
          AND (${pattern}::text IS NULL OR lower(i.name) LIKE lower(${pattern}) ESCAPE '\\')
        ORDER BY i.updated_at DESC, i.id DESC LIMIT 120`;
      const ids = rows.map(row => row.id);
      const stars = ids.length ? await tx.$queryRaw<{ item_id: string }[]>`
        SELECT item_id FROM workspace_item_stars WHERE uid = ${actor.uid} AND item_id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))})` : [];
      const starred = new Set(stars.map(row => row.item_id));
      const sharedIds = rows.filter(row => row.workspace_id !== actor.workspaceId).map(row => row.id);
      const shareRows = sharedIds.length ? await tx.$queryRaw<{ item_id: string; capability: string }[]>`
        SELECT s.item_id, s.capability FROM workspace_item_shares s LEFT JOIN workspace_item_links l ON l.id = s.link_id
        WHERE s.recipient_uid = ${actor.uid} AND s.revoked_at IS NULL
          AND (s.link_id IS NULL OR (l.revoked_at IS NULL AND (l.expires_at IS NULL OR l.expires_at > clock_timestamp())))
          AND s.item_id IN (${Prisma.join(sharedIds.map(id => Prisma.sql`${id}::uuid`))})` : [];
      const caps = new Map<string, Role>();
      for (const row of shareRows) {
        const role: Role = row.capability === 'editor' ? 'editor' : 'viewer';
        if (!caps.get(row.item_id) || role === 'editor') caps.set(row.item_id, role);
      }
      return {
        app, items: rows.map(row => mapNativeRow(row, app, {
          starred: starred.has(row.id),
          capability: row.workspace_id === actor.workspaceId ? 'owner' : (caps.get(row.id) || 'viewer'),
          shared: row.workspace_id !== actor.workspaceId,
        })),
      };
    });
  }

  async nativeDetailValue(tx: Tx, actor: Actor, access: Access, doc: NativeRow) {
    const [star] = await tx.$queryRaw<{ present: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM workspace_item_stars WHERE item_id = ${access.item.id}::uuid AND uid = ${actor.uid}) AS present`;
    const canManage = access.workspaceAccess && access.role !== 'viewer';
    const canEdit = access.role !== 'viewer' && !access.item.trashed_at;
    const app = doc.app as any;
    return {
      app: doc.app,
      item: mapNativeRow(access.item, doc.app, {
        starred: Boolean(star?.present), capability: access.role, shared: !access.workspaceAccess,
      }),
      content: sanitizeNativeContentForActor(app, safeJson<Record<string, any>>(doc.content, {}), canManage),
      capabilities: {
        edit: canEdit, comment: canEdit || access.role === 'viewer', share: canManage && !access.item.trashed_at,
        trash: canManage && !access.item.trashed_at, restore: access.workspaceAccess && Boolean(access.item.trashed_at),
        deleteForever: access.workspaceAccess && Boolean(access.item.trashed_at), manage: canManage,
      },
      revision: access.item.current_revision,
      updatedAt: iso(access.item.updated_at),
    };
  }

  async nativeDetail(actor: Actor, itemId: string, expectedApp?: string) {
    return this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      const { access, doc } = await this.requireNative(tx, actor, itemId, expectedApp);
      return this.nativeDetailValue(tx, actor, access, doc);
    });
  }

  async nativeCreate(actor: Actor, app: string, kind: string, input: unknown, commandFields = ['name', 'content'] as const) {
    const { parseAppCommand } = await import('./workspace-apps.contract');
    const command = parseAppCommand(input, commandFields);
    const name = appName(command.name);
    const content = command.content === undefined || command.content === null ? undefined : validateNativeContent(app as any, command.content);
    const payloadDigest = sha(['native.create', app, kind, name, content ?? null]);
    return this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, `apps.${app}.create`, payloadDigest);
      if (replay) return replay;
      const created = await this.createNativeItem(tx, actor, { app, kind, name, content });
      const fresh = await this.requireNative(tx, actor, created.id, app);
      const result = await this.nativeDetailValue(tx, actor, fresh.access, fresh.doc);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, `apps.${app}.create`, payloadDigest, result);
      return result;
    });
  }

  async nativeSave(actor: Actor, itemId: string, input: unknown) {
    const { parseAppCommand, boundedInteger } = await import('./workspace-apps.contract');
    const command = parseAppCommand(input, ['content', 'expectedRevision'] as const);
    const expected = boundedInteger(command.expectedRevision, 1, 1_000_000, 0);
    const payloadDigest = sha(['native.save', fileId(itemId), command.content, expected]);
    return this.transaction(async tx => {
      const id = fileId(itemId);
      const { access, doc } = await this.requireNative(tx, actor, id);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, `apps.${doc.app}.save`, payloadDigest);
      if (replay) return replay;
      await this.updateNativeContent(tx, actor, id, command.content, expected);
      const fresh = await this.requireNative(tx, actor, id);
      const result = await this.nativeDetailValue(tx, actor, fresh.access, fresh.doc);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, `apps.${doc.app}.save`, payloadDigest, result);
      return result;
    });
  }

  async nativeRevisions(actor: Actor, itemId: string) {
    const id = fileId(itemId);
    return this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      const { access, doc } = await this.requireNative(tx, actor, id);
      const rows = await tx.$queryRaw<{ revision: number; created_by: string; created_at: Date; content: any }[]>`
        SELECT revision, created_by, created_at, content FROM workspace_resource_revisions
        WHERE item_id = ${id}::uuid ORDER BY revision DESC LIMIT 80`;
      return {
        itemId: id, app: doc.app,
        versions: rows.map(row => ({
          revision: row.revision, createdBy: row.created_by, createdAt: iso(row.created_at),
          current: row.revision === access.item.current_revision, content: row.content,
        })),
      };
    });
  }

  async nativeRestoreRevision(actor: Actor, itemId: string, revisionValue: unknown, input: unknown) {
    const { parseAppCommand, boundedInteger } = await import('./workspace-apps.contract');
    const id = fileId(itemId);
    const revision = boundedInteger(revisionValue, 1, 1_000_000, 0);
    const command = parseAppCommand(input, [] as const);
    const payloadDigest = sha(['native.restore', id, revision]);
    return this.transaction(async tx => {
      const { access, doc } = await this.requireNative(tx, actor, id);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, `apps.${doc.app}.restore`, payloadDigest);
      if (replay) return replay;
      const [source] = await tx.$queryRaw<{ content: any }[]>`
        SELECT content FROM workspace_resource_revisions WHERE item_id = ${id}::uuid AND revision = ${revision}`;
      if (!source) throw resourceMissing();
      await this.updateNativeContent(tx, actor, id, source.content, access.item.current_revision);
      const fresh = await this.requireNative(tx, actor, id);
      const result = await this.nativeDetailValue(tx, actor, fresh.access, fresh.doc);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, `apps.${doc.app}.restore`, payloadDigest, result);
      return result;
    });
  }

  async listNativeComments(actor: Actor, itemId: string) {
    const id = fileId(itemId);
    return this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      await this.requireNative(tx, actor, id);
      const rows = await tx.$queryRaw<any[]>`
        SELECT id, item_id, author_uid, block_id, kind, body, parent_id, resolved_by, resolved_at, created_at, updated_at
        FROM workspace_resource_comments WHERE item_id = ${id}::uuid ORDER BY created_at ASC LIMIT 400`;
      return { itemId: id, comments: rows.map(mapComment) };
    });
  }

  async addNativeComment(actor: Actor, itemId: string, input: unknown) {
    const { parseAppCommand, appText, optionalUuid } = await import('./workspace-apps.contract');
    const id = fileId(itemId);
    const command = parseAppCommand(input, ['body', 'blockId', 'kind', 'parentId'] as const);
    const body = appText(command.body, 4000);
    if (!body) throw resourceMissing();
    const blockId = command.blockId === null || command.blockId === undefined || command.blockId === '' ? null : appText(command.blockId, 120);
    const kind = command.kind === 'suggestion' ? 'suggestion' : 'comment';
    const parentId = optionalUuid(command.parentId);
    const payloadDigest = sha(['native.comment', id, body, blockId, kind, parentId]);
    return this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      const { doc } = await this.requireNative(tx, actor, id);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'apps.comment.add', payloadDigest);
      if (replay) return replay;
      if (parentId) {
        const [parent] = await tx.$queryRaw<{ item_id: string }[]>`SELECT item_id FROM workspace_resource_comments WHERE id = ${parentId}::uuid`;
        if (!parent || parent.item_id !== id) throw resourceMissing();
      }
      const commentId = randomUUID();
      await tx.$executeRaw`
        INSERT INTO workspace_resource_comments(id, item_id, author_uid, block_id, kind, body, parent_id)
        VALUES (${commentId}::uuid, ${id}::uuid, ${actor.uid}, ${blockId}, ${kind}, ${body}, ${parentId}::uuid)`;
      const result = { itemId: id, app: doc.app, comment: await this.commentById(tx, commentId) };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.comment.add', payloadDigest, result);
      return result;
    });
  }

  async resolveNativeComment(actor: Actor, commentIdValue: unknown, input: unknown) {
    const { parseAppCommand } = await import('./workspace-apps.contract');
    const commentId = fileId(commentIdValue);
    const command = parseAppCommand(input, ['resolved'] as const);
    if (typeof command.resolved !== 'boolean') throw resourceMissing();
    const payloadDigest = sha(['native.comment.resolve', commentId, command.resolved]);
    return this.transaction(async tx => {
      const [comment] = await tx.$queryRaw<{ item_id: string }[]>`SELECT item_id FROM workspace_resource_comments WHERE id = ${commentId}::uuid`;
      if (!comment) throw resourceMissing();
      await this.requireWorkspaceRead(tx, actor);
      const { doc } = await this.requireNative(tx, actor, comment.item_id);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'apps.comment.resolve', payloadDigest);
      if (replay) return replay;
      await tx.$executeRaw`
        UPDATE workspace_resource_comments SET resolved_by = ${command.resolved ? actor.uid : null},
          resolved_at = ${command.resolved ? new Date() : null}, updated_at = clock_timestamp() WHERE id = ${commentId}::uuid`;
      const result = { itemId: comment.item_id, app: doc.app, comment: await this.commentById(tx, commentId) };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.comment.resolve', payloadDigest, result);
      return result;
    });
  }

  private async commentById(tx: Tx, id: string) {
    const [row] = await tx.$queryRaw<any[]>`
      SELECT id, item_id, author_uid, block_id, kind, body, parent_id, resolved_by, resolved_at, created_at, updated_at
      FROM workspace_resource_comments WHERE id = ${id}::uuid`;
    return row ? mapComment(row) : null;
  }

  async workspaceMembers(tx: Tx, workspaceId: string) {
    const rows = await tx.$queryRaw<{ uid: string; role: string }[]>`
      SELECT w.uid AS uid, 'OWNER'::text AS role FROM workspaces w WHERE w.id = ${workspaceId}
      UNION
      SELECT m.uid, m.role::text FROM workspace_memberships m WHERE m."workspaceId" = ${workspaceId}`;
    return rows.filter(row => row.role !== 'GUEST');
  }
}

export function mapComment(row: any) {
  return {
    id: row.id, itemId: row.item_id, authorUid: row.author_uid, blockId: row.block_id || null,
    kind: row.kind, body: row.body, parentId: row.parent_id || null,
    resolvedBy: row.resolved_by || null, resolvedAt: iso(row.resolved_at),
    createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
  };
}

import { ConflictException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { fileScope, lockWorkspaceWriteScope } from '../file/file-store.sql';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { fileId, parseVersionRestore } from '../workspace-files/workspace-files.contract';
import { eligibleRecipient, incomingWorkspaceFiles, liveFileShare, validFileOwner } from '../workspace-files/workspace-files.access';
import {
  appConflict, appName, invalidAppRequest, iso, mapNativeRow, nativeKindToApp, nativeKinds, optionalUuid, renameNativeContent, resourceMissing, safeJson, sanitizeNativeContentForActor,
  validateNativeContent, workspaceUnavailable,
} from './workspace-apps.contract';

export type Tx = Prisma.TransactionClient;
export type Actor = { uid: string; workspaceId: string; sessionId?: string };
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
export type Access = { item: ItemRow; role: Role | 'commenter'; workspaceAccess: boolean; shareId: string | null };
type Incoming = { share_id: string; capability: 'editor' | 'commenter' | 'viewer'; parent_visible: boolean };
const canEditItem = (role: Access['role']) => role === 'owner' || role === 'editor';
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
  async accessToItem(tx: Tx, actor: Actor, itemId: string, includeTrashed = false): Promise<Access | null> {
    const [item] = await tx.$queryRaw<ItemRow[]>`SELECT i.* FROM workspace_items i WHERE i.id = ${fileId(itemId)}::uuid`;
    // A shortcut conveys no authority and is resolved only by File.
    if (!item || item.kind === 'shortcut' || (!includeTrashed && item.trashed_at)) return null;
    if (item.workspace_id === actor.workspaceId) {
      const membership = await this.workspaceRole(tx, actor.uid, actor.workspaceId);
      return membership ? { item, role: membership.role, workspaceAccess: true, shareId: null } : null;
    }
    // Trashed workspace items never expose grants to other workspaces.
    if (item.trashed_at) return null;
    const [grant] = await tx.$queryRaw<Incoming[]>`
      SELECT * FROM (${incomingWorkspaceFiles(Prisma.sql`${actor.uid}`, Prisma.sql`${actor.workspaceId}`)}) incoming
      WHERE incoming.item_id = ${itemId}::uuid`;
    if (!grant || await this.treeHasTrash(tx, itemId)) return null;
    return {
      item: grant.parent_visible ? item : { ...item, parent_id: null },
      role: grant.capability, workspaceAccess: false, shareId: grant.share_id,
    };
  }
  async requireItem(tx: Tx, actor: Actor, itemId: string, includeTrashed = false) {
    const access = await this.accessToItem(tx, actor, itemId, includeTrashed);
    if (!access) throw resourceMissing();
    return access;
  }
  async lockItemForEdit(tx: Tx, actor: Actor, itemId: string, allowShareEditor = true, allowComment = false) {
    const allowed = (access: Access) => (canEditItem(access.role) || (allowComment && access.role === 'commenter'))
      && (allowShareEditor || access.workspaceAccess);
    const initial = await this.requireItem(tx, actor, itemId);
    if (!allowed(initial)) throw resourceMissing();
    // Match File's lock order so changes to a folder or its grants cannot
    // interleave with an incoming edit or comment.
    if (!initial.workspaceAccess) {
      await tx.$queryRaw`SELECT uid FROM persons WHERE uid IN (${actor.uid}, ${initial.item.owner_uid}) ORDER BY uid FOR UPDATE`;
    }
    await this.lockWorkspaceWrite(tx, actor);
    const fresh = await this.requireItem(tx, actor, itemId);
    if (!allowed(fresh)) throw resourceMissing();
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

  async requireNative(tx: Tx, actor: Actor, itemId: string, app?: string, includeTrashed = false) {
    const id = fileId(itemId);
    const access = await this.requireItem(tx, actor, id, includeTrashed);
    if (access.workspaceAccess && access.item.workspace_id !== actor.workspaceId) throw resourceMissing();
    if (access.item.trashed_at && !includeTrashed) throw resourceMissing();
    const [doc] = await tx.$queryRaw<NativeRow[]>`
      SELECT * FROM workspace_native_documents WHERE item_id = ${id}::uuid`;
    if (!doc) throw resourceMissing();
    const allowedKind = access.item.kind === 'tasklist' ? doc.app === 'tasks' : nativeKinds.includes(access.item.kind as any);
    if (!allowedKind) throw resourceMissing();
    if (app && doc.app !== app) throw resourceMissing();
    return { access, doc };
  }

  async resolveLinkedSheet(tx: Tx, formWorkspaceId: string, rawSheetId: unknown) {
    const sheetId = optionalUuid(rawSheetId);
    if (!sheetId) return null;
    const [row] = await tx.$queryRaw<{
      id: string; workspace_id: string; kind: string; name: string; app: string; content: any;
      current_revision: number; updated_by: string; created_at: Date; updated_at: Date; trashed_at: Date | null;
    }[]>`
      SELECT i.id, i.workspace_id, i.kind, i.name, i.current_revision, i.updated_by, i.created_at, i.updated_at,
        i.trashed_at, d.app, d.content
      FROM workspace_items i JOIN workspace_native_documents d ON d.item_id = i.id
      WHERE i.id = ${sheetId}::uuid`;
    if (!row || row.trashed_at || row.workspace_id !== formWorkspaceId || row.kind !== 'sheet' || row.app !== 'sheets') return null;
    return row;
  }

  async validateFormLinkedSheet(tx: Tx, actor: Actor, formItem: Pick<ItemRow, 'workspace_id'>, formAccess: Pick<Access, 'workspaceAccess'>, content: Record<string, any>) {
    const raw = content?.linkedSheetId;
    if (raw === undefined || raw === null || raw === '') return;
    const sheet = await this.resolveLinkedSheet(tx, formItem.workspace_id, raw);
    if (!sheet) throw invalidAppRequest('Choose an available spreadsheet from this workspace.');
    if (!formAccess.workspaceAccess) {
      const sheetAccess = await this.accessToItem(tx, actor, sheet.id);
      if (!sheetAccess) throw invalidAppRequest('Choose an available spreadsheet from this workspace.');
    }
  }

  async createNativeItem(tx: Tx, actor: Actor, input: {
    app: string; kind: string; name: string; parentId?: string | null; content?: Record<string, any>; originKind?: string | null; originId?: string | null;
  }) {
    const role = await this.lockWorkspaceWrite(tx, actor);
    const name = appName(input.name);
    if (input.parentId) {
      const parent = await this.requireItem(tx, actor, input.parentId);
      if (!parent.workspaceAccess || !canEditItem(parent.role) || parent.item.kind !== 'folder' ||
          parent.item.workspace_id !== actor.workspaceId || await this.treeHasTrash(tx, input.parentId)) throw resourceMissing();
    }
    const id = randomUUID();
    const app = input.app as any;
    const content = input.content === undefined ? undefined : validateNativeContent(app, input.content);
    const finalContent = content ?? (await import('./workspace-apps.contract')).defaultNativeContent(app, name);
    if (app === 'forms') {
      await this.validateFormLinkedSheet(tx, actor, { workspace_id: actor.workspaceId }, { workspaceAccess: true }, finalContent);
    }
    await tx.$executeRaw`
      INSERT INTO workspace_items(id, owner_uid, workspace_id, parent_id, kind, name, size_bytes, current_revision,
        origin_kind, origin_id, created_by, updated_by)
      VALUES (${id}::uuid, ${role.ownerUid}, ${actor.workspaceId}, ${input.parentId || null}::uuid, ${input.kind}, ${name}, 0, 1,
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

  async updateNativeContent(tx: Tx, actor: Actor, itemId: string, content: unknown, expectedRevision: number, validateLinkedSheet = false, expectedName?: string) {
    const access = await this.lockItemForEdit(tx, actor, itemId);
    const id = access.item.id;
    const [doc] = await tx.$queryRaw<NativeRow[]>`SELECT * FROM workspace_native_documents WHERE item_id = ${id}::uuid FOR UPDATE`;
    if (!doc) throw resourceMissing();
    if (access.item.current_revision !== expectedRevision) {
      throw appConflict('revision_conflict', 'This item changed since you opened it. Reload to get the latest version.', { currentRevision: access.item.current_revision });
    }
    const app = doc.app as any;
    const validated = validateNativeContent(app, content);
    if (validateLinkedSheet && app === 'forms') {
      await this.validateFormLinkedSheet(tx, actor, access.item, access, validated);
    }
    // These editors have a single title field. Use the current file name as
    // a precondition since a rename alone does not increment the revision.
    let nextName = access.item.name;
    if (expectedName !== undefined) {
      if (app !== 'forms' && app !== 'projects') throw invalidAppRequest();
      if (access.item.name !== expectedName) {
        throw appConflict('revision_conflict', 'This item was renamed. Reload before saving again.', { currentRevision: access.item.current_revision });
      }
      nextName = appName(validated.title);
    }
    const nextRevision = access.item.current_revision + 1;
    await tx.$executeRaw`
      UPDATE workspace_native_documents SET content = ${JSON.stringify(validated)}::jsonb, revision = ${nextRevision},
        updated_by = ${actor.uid}, updated_at = clock_timestamp() WHERE item_id = ${id}::uuid`;
    await tx.$executeRaw`
      UPDATE workspace_items SET name = ${nextName}, current_revision = ${nextRevision}, updated_by = ${actor.uid}, updated_at = clock_timestamp()
      WHERE id = ${id}::uuid`;
    await tx.$executeRaw`
      INSERT INTO workspace_item_revisions(id, item_id, revision, kind, name, size_bytes, created_by)
      VALUES (${randomUUID()}::uuid, ${id}::uuid, ${nextRevision}, ${access.item.kind}, ${nextName}, 0, ${actor.uid})`;
    await tx.$executeRaw`
      INSERT INTO workspace_resource_revisions(id, item_id, revision, content, created_by)
      VALUES (${randomUUID()}::uuid, ${id}::uuid, ${nextRevision}, ${JSON.stringify(validated)}::jsonb, ${actor.uid})`;
    return { revision: nextRevision, content: validated, app: doc.app };
  }

  async nativeList(actor: Actor, app: string, kind: string, query: Record<string, unknown>) {
    const q = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '';
    const trashValue = query.trash;
    const trashOnly = trashValue === 1 || trashValue === true || trashValue === '1' || trashValue === 'true';
    if (trashValue !== undefined && !trashOnly
      && !(trashValue === 0 || trashValue === false || trashValue === '0' || trashValue === 'false' || trashValue === '')) {
      throw invalidAppRequest();
    }
    return this.transaction(async tx => {
      const membership = await this.requireWorkspaceRead(tx, actor);
      const pattern = q ? '%' + q.replace(/[\\%_]/g, '\\$&') + '%' : null;
      if (app === 'notes') await this.purgeExpiredNotes(tx, actor.workspaceId);
      const scope = trashOnly
        ? Prisma.sql`i.trashed_at IS NOT NULL AND i.workspace_id = ${actor.workspaceId}`
        : Prisma.sql`i.trashed_at IS NULL AND (i.workspace_id = ${actor.workspaceId} OR g.item_id IS NOT NULL)`;
      const order = trashOnly ? Prisma.sql`i.trashed_at DESC, i.id DESC` : Prisma.sql`i.updated_at DESC, i.id DESC`;
      const rows = await tx.$queryRaw<(ItemRow & Pick<Incoming, 'capability' | 'parent_visible'> & { starred: boolean })[]>`
        WITH incoming AS (${incomingWorkspaceFiles(Prisma.sql`${actor.uid}`, Prisma.sql`${actor.workspaceId}`)})
        SELECT i.*, g.capability, g.parent_visible, star.item_id IS NOT NULL AS starred
        FROM workspace_items i JOIN workspace_native_documents d ON d.item_id = i.id
        LEFT JOIN incoming g ON g.item_id = i.id
        LEFT JOIN workspace_item_stars star ON star.item_id = i.id AND star.uid = ${actor.uid}
        WHERE d.app = ${app} AND i.kind = ${kind} AND ${scope}
          AND (${pattern}::text IS NULL OR lower(i.name) LIKE lower(${pattern}) ESCAPE '\\')
        ORDER BY ${order} LIMIT 120`;
      return {
        app, items: rows.map(row => {
          const shared = row.workspace_id !== actor.workspaceId;
          const visible = shared && !row.parent_visible ? { ...row, parent_id: null } : row;
          return mapNativeRow(visible, app, {
            starred: row.starred, capability: shared ? row.capability : membership.role, shared,
          });
        }),
        ...(app === 'notes' ? { trashRetentionDays: 7 } : {}),
      };
    });
  }

  async nativeDetailValue(tx: Tx, actor: Actor, access: Access, doc: NativeRow) {
    const [star] = await tx.$queryRaw<{ present: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM workspace_item_stars WHERE item_id = ${access.item.id}::uuid AND uid = ${actor.uid}) AS present`;
    const canEdit = canEditItem(access.role) && !access.item.trashed_at;
    const canManage = access.workspaceAccess && canEdit;
    const [shareScope] = canManage && access.role === 'owner' ? await tx.$queryRaw<{ allowed: boolean }[]>`
      SELECT ${validFileOwner(Prisma.sql`${actor.uid}`, Prisma.sql`${actor.workspaceId}::text`)} AS allowed` : [];
    const app = doc.app as any;
    const item = mapNativeRow(access.item, doc.app, {
      starred: Boolean(star?.present), capability: access.role, shared: !access.workspaceAccess,
    });
    return {
      app: doc.app,
      item,
      content: sanitizeNativeContentForActor(app, safeJson<Record<string, any>>(doc.content, {}), canManage),
      capabilities: {
        ...((app === 'forms' || app === 'projects') && canEdit && { saveWithName: true }),
        edit: canEdit, rename: canEdit, history: canEdit, comment: canEdit || access.role === 'commenter', share: Boolean(shareScope?.allowed),
        trash: canManage && !access.item.trashed_at,
        restore: access.workspaceAccess && canEditItem(access.role) && Boolean(access.item.trashed_at),
        deleteForever: access.workspaceAccess && canEditItem(access.role) && Boolean(access.item.trashed_at), manage: canManage,
        commentLifecycle: true, commentReactions: true, commentAssignment: true,
        suggestionAccept: doc.app === 'documents', inlineSuggestions: doc.app === 'documents', sheetExport: doc.app === 'sheets',
        sheetFormulaVersion: doc.app === 'sheets' ? 2 : undefined,
        sheetFormatVersion: doc.app === 'sheets' ? 2 : undefined,
        sheetRuleVersion: doc.app === 'sheets' ? 2 : undefined,
        sheetValidationVersion: doc.app === 'sheets' ? 2 : undefined,
        sheetChartVersion: doc.app === 'sheets' ? 2 : undefined,
        slideVersion: doc.app === 'slides' ? 2 : undefined,
        canvasVersion: doc.app === 'canvas' ? 2 : undefined,
        ...(doc.app === 'forms' ? { sheetSync: true } : {}),
        collab: true,
      },
      revision: access.item.current_revision,
      updatedAt: iso(access.item.updated_at),
      trashedAt: iso(access.item.trashed_at),
      trashedBy: access.item.trashed_by || null,
      trashPurgeAt: item.trashPurgeAt,
      trashDaysRemaining: item.trashDaysRemaining,
      trashRetentionDays: item.trashRetentionDays,
    };
  }

  async nativeDetail(actor: Actor, itemId: string, expectedApp?: string) {
    const result = await this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      const { access, doc } = await this.requireNative(tx, actor, itemId, expectedApp, true);
      if (doc.app === 'notes' && access.workspaceAccess) {
        await this.purgeExpiredNotes(tx, actor.workspaceId);
        const [stillThere] = await tx.$queryRaw<{ present: boolean }[]>`
          SELECT EXISTS (SELECT 1 FROM workspace_items WHERE id = ${access.item.id}::uuid) AS present`;
        if (!stillThere?.present) return null;
      }
      // Trashed native items are visible to workspace editors who can restore them;
      // shared users lose access as soon as the workspace trash entry is created.
      if (access.item.trashed_at && !(access.workspaceAccess && canEditItem(access.role))) throw resourceMissing();
      return this.nativeDetailValue(tx, actor, access, doc);
    });
    if (result === null) throw resourceMissing();
    return result;
  }

  async nativeCreate(actor: Actor, app: string, kind: string, input: unknown, commandFields = ['name', 'content'] as const) {
    const { parseAppCommand } = await import('./workspace-apps.contract');
    const scoped = Boolean(input && typeof input === 'object' && 'parentId' in input);
    const command = parseAppCommand(input, scoped ? [...commandFields, 'parentId'] as const : commandFields);
    const parentId = scoped ? fileId(command.parentId) : null;
    const name = appName(command.name);
    const content = command.content === undefined || command.content === null ? undefined : validateNativeContent(app as any, command.content);
    const payloadDigest = sha(['native.create', app, kind, name, content ?? null, ...(parentId ? [parentId] : [])]);
    return this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, `apps.${app}.create`, payloadDigest);
      if (replay) {
        const prior = await this.requireNative(tx, actor, replay.item.id, app);
        if (!prior.access.workspaceAccess) throw resourceMissing();
        return this.nativeDetailValue(tx, actor, prior.access, prior.doc);
      }
      const created = await this.createNativeItem(tx, actor, { app, kind, name, content, parentId });
      const fresh = await this.requireNative(tx, actor, created.id, app);
      const result = await this.nativeDetailValue(tx, actor, fresh.access, fresh.doc);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, `apps.${app}.create`, payloadDigest, { item: { id: created.id } });
      return result;
    });
  }

  async nativeRename(actor: Actor, itemId: string, input: unknown) {
    const { parseAppCommand } = await import('./workspace-apps.contract');
    const id = fileId(itemId);
    const command = parseAppCommand(input, ['name'] as const);
    const name = appName(command.name);
    const payloadDigest = sha(['native.rename', id, name]);
    return this.transaction(async tx => {
      // Reject trashed items through the normal edit lock; shared editors may rename.
      await this.lockItemForEdit(tx, actor, id);
      const { access, doc } = await this.requireNative(tx, actor, id);
      if (!canEditItem(access.role)) throw resourceMissing();
      const commandKind = `apps.${doc.app}.rename`;
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, commandKind, payloadDigest);
      if (replay) {
        const fresh = await this.requireNative(tx, actor, id);
        return this.nativeDetailValue(tx, actor, fresh.access, fresh.doc);
      }
      const content = renameNativeContent(safeJson<Record<string, any>>(doc.content, {}), name, doc.app);
      await tx.$executeRaw`
        UPDATE workspace_items SET name = ${name}, updated_by = ${actor.uid}, updated_at = clock_timestamp()
        WHERE id = ${id}::uuid`;
      await tx.$executeRaw`
        UPDATE workspace_native_documents SET content = ${JSON.stringify(content)}::jsonb,
          updated_by = ${actor.uid}, updated_at = clock_timestamp() WHERE item_id = ${id}::uuid`;
      const fresh = await this.requireNative(tx, actor, id);
      const result = await this.nativeDetailValue(tx, actor, fresh.access, fresh.doc);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, commandKind, payloadDigest, { item: { id } });
      return result;
    });
  }

  async nativeTrash(actor: Actor, itemId: string, input: unknown) {
    const { parseAppCommand } = await import('./workspace-apps.contract');
    const id = fileId(itemId);
    const command = parseAppCommand(input, [] as const);
    const payloadDigest = sha(['native.trash', id]);
    return this.transaction(async tx => {
      const initial = await this.requireNative(tx, actor, id, undefined, true);
      if (!initial.access.workspaceAccess || !canEditItem(initial.access.role)) throw resourceMissing();
      await this.lockWorkspaceWrite(tx, actor);
      const { access, doc } = await this.requireNative(tx, actor, id, undefined, true);
      if (!access.workspaceAccess || !canEditItem(access.role)) throw resourceMissing();
      const commandKind = `apps.${doc.app}.trash`;
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, commandKind, payloadDigest);
      if (replay) return this.nativeDetailValue(tx, actor, access, doc);
      if (access.item.trashed_at) throw appConflict('already_trashed', 'This item is already in Trash.');
      if (access.item.kind === 'tasklist') {
        const [defaultRow] = await tx.$queryRaw<{ id: string }[]>`
          SELECT i.id FROM workspace_items i JOIN workspace_native_documents d ON d.item_id = i.id AND d.app = 'tasks'
          WHERE i.workspace_id = ${access.item.workspace_id} AND i.kind = 'tasklist' AND i.trashed_at IS NULL
          ORDER BY i.created_at ASC, i.id ASC LIMIT 1`;
        if (defaultRow && defaultRow.id === access.item.id) throw appConflict('default_list_locked', 'The default list can’t be deleted.');
      }
      const token = randomUUID();
      await tx.$executeRaw`
        UPDATE workspace_items SET trashed_at = clock_timestamp(), trashed_by = ${actor.uid}, trash_token = ${token}::uuid,
          updated_by = ${actor.uid}, updated_at = clock_timestamp() WHERE id = ${id}::uuid`;
      const fresh = await this.requireNative(tx, actor, id, undefined, true);
      const result = await this.nativeDetailValue(tx, actor, fresh.access, fresh.doc);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, commandKind, payloadDigest, { item: { id } });
      return result;
    });
  }

  async nativeRestore(actor: Actor, itemId: string, input: unknown) {
    const { parseAppCommand } = await import('./workspace-apps.contract');
    const id = fileId(itemId);
    const command = parseAppCommand(input, [] as const);
    const payloadDigest = sha(['native.restore', id]);
    const result = await this.transaction(async tx => {
      const initial = await this.requireNative(tx, actor, id, undefined, true);
      if (!initial.access.workspaceAccess || !canEditItem(initial.access.role)) throw resourceMissing();
      await this.lockWorkspaceWrite(tx, actor);
      const { access, doc } = await this.requireNative(tx, actor, id, undefined, true);
      if (!access.workspaceAccess || !canEditItem(access.role)) throw resourceMissing();
      if (doc.app === 'notes' && access.workspaceAccess) {
        await this.purgeExpiredNotes(tx, actor.workspaceId);
        const [stillThere] = await tx.$queryRaw<{ present: boolean }[]>`
          SELECT EXISTS (SELECT 1 FROM workspace_items WHERE id = ${access.item.id}::uuid) AS present`;
        if (!stillThere?.present) return null;
      }
      const commandKind = `apps.${doc.app}.untrash`;
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, commandKind, payloadDigest);
      if (replay) return this.nativeDetailValue(tx, actor, access, doc);
      if (!access.item.trashed_at) throw appConflict('not_trashed', 'This item is not in Trash.');
      if (access.item.parent_id) {
        const [parent] = await tx.$queryRaw<{ trashed_at: Date | null }[]>`
          SELECT trashed_at FROM workspace_items WHERE id = ${access.item.parent_id}::uuid`;
        if (!parent || parent.trashed_at) {
          await tx.$executeRaw`UPDATE workspace_items SET parent_id = NULL WHERE id = ${id}::uuid`;
        }
      }
      await tx.$executeRaw`
        UPDATE workspace_items SET trashed_at = NULL, trashed_by = NULL, trash_token = NULL,
          updated_by = ${actor.uid}, updated_at = clock_timestamp() WHERE id = ${id}::uuid`;
      const fresh = await this.requireNative(tx, actor, id, undefined, true);
      const detail = await this.nativeDetailValue(tx, actor, fresh.access, fresh.doc);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, commandKind, payloadDigest, { item: { id } });
      return detail;
    });
    if (result === null) throw resourceMissing();
    return result;
  }

  async nativeDeleteForever(actor: Actor, itemId: string, input: unknown) {
    const { parseAppCommand } = await import('./workspace-apps.contract');
    const id = fileId(itemId);
    const command = parseAppCommand(input, [] as const);
    const payloadDigest = sha(['native.deleteForever', actor.workspaceId, id]);
    const commandKind = 'apps.native.deleteForever';
    return this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, commandKind, payloadDigest);
      if (replay) return { itemId: id, deleted: true };
      const { access } = await this.requireNative(tx, actor, id, undefined, true);
      if (!access.workspaceAccess || access.item.workspace_id !== actor.workspaceId || !canEditItem(access.role)) throw resourceMissing();
      if (!access.item.trashed_at) throw resourceMissing();
      const deleted = await this.deleteNativeRows(tx, [id], actor.workspaceId);
      if (deleted !== 1) throw resourceMissing();
      const result = { itemId: id, deleted: true };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, commandKind, payloadDigest, result);
      return result;
    });
  }

  async nativeEmptyTrash(actor: Actor, app: string, kind: string, input: unknown) {
    const { parseAppCommand } = await import('./workspace-apps.contract');
    const command = parseAppCommand(input, [] as const);
    const payloadDigest = sha(['native.emptyTrash', actor.workspaceId, app]);
    const commandKind = `apps.${app}.emptyTrash`;
    return this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, commandKind, payloadDigest);
      if (replay) return replay;
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT i.id FROM workspace_items i JOIN workspace_native_documents d ON d.item_id = i.id
        WHERE i.workspace_id = ${actor.workspaceId} AND i.kind = ${kind} AND d.app = ${app}
          AND i.trashed_at IS NOT NULL ORDER BY i.id`;
      const deleted = await this.deleteNativeRows(tx, rows.map(row => row.id), actor.workspaceId);
      const result = { app, deleted };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, commandKind, payloadDigest, result);
      return result;
    });
  }

  private async purgeExpiredNotes(tx: Tx, workspaceId: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT i.id FROM workspace_items i JOIN workspace_native_documents d ON d.item_id = i.id
      WHERE i.workspace_id = ${workspaceId} AND d.app = 'notes' AND i.kind = 'note'
        AND i.trashed_at IS NOT NULL AND i.trashed_at <= clock_timestamp() - interval '7 days'`;
    if (!rows.length) return 0;
    return this.deleteNativeRows(tx, rows.map(row => row.id), workspaceId);
  }

  private async deleteNativeRows(tx: Tx, ids: string[], workspaceId: string) {
    if (!ids.length) return 0;
    await tx.$executeRaw`DELETE FROM workspace_resource_comment_reactions
      WHERE comment_id IN (SELECT id FROM workspace_resource_comments WHERE item_id = ANY(${ids}::uuid[]))`;
    await tx.$executeRaw`DELETE FROM workspace_resource_comments WHERE item_id = ANY(${ids}::uuid[])`;
    await tx.$executeRaw`DELETE FROM workspace_resource_revisions WHERE item_id = ANY(${ids}::uuid[])`;
    await tx.$executeRaw`DELETE FROM workspace_form_responses WHERE form_item_id = ANY(${ids}::uuid[])`;
    await tx.$executeRaw`DELETE FROM workspace_item_revisions WHERE item_id = ANY(${ids}::uuid[])`;
    await tx.$executeRaw`DELETE FROM workspace_item_stars WHERE item_id = ANY(${ids}::uuid[])`;
    await tx.$executeRaw`DELETE FROM workspace_item_shares WHERE item_id = ANY(${ids}::uuid[])`;
    await tx.$executeRaw`DELETE FROM workspace_item_links WHERE item_id = ANY(${ids}::uuid[])`;
    await tx.$executeRaw`DELETE FROM workspace_file_requests WHERE item_id = ANY(${ids}::uuid[])`;
    await tx.$executeRaw`DELETE FROM workspace_file_opens WHERE item_id = ANY(${ids}::uuid[])`;
    await tx.$executeRaw`DELETE FROM workspace_file_dismissals WHERE item_id = ANY(${ids}::uuid[])`;
    await tx.$executeRaw`DELETE FROM workspace_file_search WHERE item_id = ANY(${ids}::uuid[])`;
    await tx.$executeRaw`DELETE FROM workspace_tasks WHERE list_item_id = ANY(${ids}::uuid[])`;
    await tx.$executeRaw`DELETE FROM workspace_site_publications WHERE item_id = ANY(${ids}::uuid[])`;
    await tx.$executeRaw`UPDATE workspace_items SET parent_id = NULL
      WHERE parent_id = ANY(${ids}::uuid[]) AND id <> ALL(${ids}::uuid[])`;
    await tx.$executeRaw`DELETE FROM workspace_native_documents WHERE item_id = ANY(${ids}::uuid[])`;
    const deleted = await tx.$executeRaw`DELETE FROM workspace_items
      WHERE id = ANY(${ids}::uuid[]) AND workspace_id = ${workspaceId}`;
    return Number(deleted) || 0;
  }

  async nativeSave(actor: Actor, itemId: string, input: unknown) {
    const { parseAppCommand, boundedInteger } = await import('./workspace-apps.contract');
    const named = input && typeof input === 'object' && Object.hasOwn(input, 'expectedName');
    const command = named
      ? parseAppCommand(input, ['content', 'expectedRevision', 'expectedName'] as const)
      : parseAppCommand(input, ['content', 'expectedRevision'] as const);
    const expectedName = 'expectedName' in command ? appName(command.expectedName) : undefined;
    const expected = boundedInteger(command.expectedRevision, 1, 1_000_000, 0);
    const payloadDigest = sha(['native.save', fileId(itemId), command.content, expected, ...(expectedName === undefined ? [] : [expectedName])]);
    return this.transaction(async tx => {
      const id = fileId(itemId);
      const { access, doc } = await this.requireNative(tx, actor, id);
      if (!canEditItem(access.role)) throw resourceMissing();
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, `apps.${doc.app}.save`, payloadDigest);
      if (replay) return this.nativeDetailValue(tx, actor, access, doc);
      await this.updateNativeContent(tx, actor, id, command.content, expected, true, expectedName);
      const fresh = await this.requireNative(tx, actor, id);
      const result = await this.nativeDetailValue(tx, actor, fresh.access, fresh.doc);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, `apps.${doc.app}.save`, payloadDigest, { item: { id } });
      return result;
    });
  }

  async nativeRevisions(actor: Actor, itemId: string) {
    const id = fileId(itemId);
    return this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      const { access, doc } = await this.requireNative(tx, actor, id);
      if (!canEditItem(access.role)) throw resourceMissing();
      // Keep recent history bounded, plus the document's explicitly named
      // milestones (at most 100). A milestone may also be in the recent set.
      const named = doc.app === 'documents' ? Object.keys(doc.content?.namedVersions ?? {}).map(Number) : [];
      const rows = await tx.$queryRaw<{ revision: number; created_by: string; created_at: Date; content: any }[]>`
        WITH included AS (
          (SELECT revision FROM workspace_resource_revisions WHERE item_id = ${id}::uuid ORDER BY revision DESC LIMIT 80)
          UNION SELECT unnest(${named}::integer[])
        )
        SELECT revision, created_by, created_at, content FROM workspace_resource_revisions
        JOIN included USING (revision) WHERE item_id = ${id}::uuid ORDER BY revision DESC`;
      return {
        itemId: id, app: doc.app,
        versions: rows.map(row => ({
          revision: row.revision, createdBy: row.created_by, createdAt: iso(row.created_at),
          current: row.revision === access.item.current_revision,
          content: sanitizeNativeContentForActor(doc.app as any, safeJson(row.content, {}), access.workspaceAccess),
        })),
      };
    });
  }

  async nativeRestoreRevision(actor: Actor, itemId: string, revisionValue: unknown, input: unknown) {
    const { boundedInteger } = await import('./workspace-apps.contract');
    const id = fileId(itemId);
    const revision = boundedInteger(revisionValue, 1, 1_000_000, 0);
    const command = parseVersionRestore(input);
    const payloadDigest = sha(['native.restore', id, revision, command.expectedHead]);
    return this.transaction(async tx => {
      await this.lockItemForEdit(tx, actor, id);
      const { access, doc } = await this.requireNative(tx, actor, id);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, `apps.${doc.app}.restore`, payloadDigest);
      if (replay) return this.nativeDetailValue(tx, actor, access, doc);
      const [source] = await tx.$queryRaw<{ content: any }[]>`
        SELECT content FROM workspace_resource_revisions WHERE item_id = ${id}::uuid AND revision = ${revision}`;
      if (!source) throw resourceMissing();
      // Names describe the history itself. Restoring text must neither lose
      // current names nor resurrect names removed since the source revision.
      const content = doc.app === 'documents' && (doc.content.namedVersions || source.content.namedVersions)
        ? { ...source.content, namedVersions: doc.content.namedVersions ?? {} } : source.content;
      await this.updateNativeContent(tx, actor, id, content, command.expectedHead);
      const fresh = await this.requireNative(tx, actor, id);
      const result = await this.nativeDetailValue(tx, actor, fresh.access, fresh.doc);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, `apps.${doc.app}.restore`, payloadDigest, { item: { id } });
      return result;
    });
  }

  async listNativeComments(actor: Actor, itemId: string, query: Record<string, unknown> = {}) {
    const id = fileId(itemId);
    if (Object.keys(query).some(key => key !== 'after')) throw invalidAppRequest();
    let after: string | null = null;
    if (query.after !== undefined) {
      try { after = fileId(query.after); }
      catch { throw invalidAppRequest(); }
    }
    return this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      await this.requireNative(tx, actor, id);
      const rows = await tx.$queryRaw<any[]>`
        SELECT id, item_id, author_uid, block_id, kind, body, parent_id, assignee_uid, mentions, resolved_by, resolved_at, created_at, updated_at
        FROM workspace_resource_comments WHERE item_id = ${id}::uuid
        ${after ? Prisma.sql`AND (created_at, id) > (
          SELECT created_at, id FROM workspace_resource_comments WHERE item_id = ${id}::uuid AND id = ${after}::uuid
        )` : Prisma.empty}
        ORDER BY created_at, id LIMIT 401`;
      if (after && !rows.length) throw appConflict('comments_changed', 'Reload the comments before continuing.');
      const more = rows.length > 400;
      if (more) rows.pop();
      const ids = rows.map(row => row.id);
      const reactions = ids.length ? await tx.$queryRaw<{ comment_id: string; emoji: string; count: number; mine: boolean }[]>`
        SELECT comment_id, emoji, count(*)::int AS count, bool_or(uid = ${actor.uid}) AS mine
        FROM workspace_resource_comment_reactions WHERE comment_id = ANY(${ids}::uuid[]) GROUP BY comment_id, emoji ORDER BY emoji` : [];
      return {
        itemId: id, after: more ? ids.at(-1) : null,
        comments: rows.map(row => mapComment(row, reactions.filter(reaction => reaction.comment_id === row.id))),
      };
    });
  }

  async addNativeComment(actor: Actor, itemId: string, input: unknown) {
    const { parseCommandFlexible, appText, optionalUuid } = await import('./workspace-apps.contract');
    const id = fileId(itemId);
    const command = parseCommandFlexible(input, ['body', 'blockId', 'kind', 'parentId', 'mentions', 'assigneeUid'] as const,
      ['body', 'blockId', 'kind', 'parentId'] as const);
    const body = appText(command.body, 4000);
    if (!body) throw resourceMissing();
    const blockId = command.blockId === null || command.blockId === undefined || command.blockId === '' ? null : appText(command.blockId, 120);
    const kind = command.kind === 'suggestion' ? 'suggestion' : 'comment';
    const parentId = optionalUuid(command.parentId);
    const mentions = parseCommentMentions(body, command.mentions);
    const requestedAssignee = command.assigneeUid === null || command.assigneeUid === undefined || command.assigneeUid === '' ? null : String(command.assigneeUid);
    const payloadDigest = sha(['native.comment', id, body, blockId, kind, parentId, mentions, requestedAssignee]);
    return this.transaction(async tx => {
      await this.lockItemForEdit(tx, actor, id, true, true);
      const { access, doc } = await this.requireNative(tx, actor, id);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'apps.comment.add', payloadDigest);
      if (replay) return replay;
      const assigneeUid = await this.validCommentAssignee(tx, access.item, actor, requestedAssignee);
      if (parentId) {
        const [parent] = await tx.$queryRaw<{ item_id: string; parent_id: string | null; block_id: string | null; kind: string; resolved_by: string | null }[]>`
          SELECT item_id, parent_id, block_id, kind, resolved_by FROM workspace_resource_comments WHERE id = ${parentId}::uuid FOR UPDATE`;
        if (!parent || parent.item_id !== id || parent.parent_id) throw resourceMissing();
        if (parent.resolved_by) throw appConflict('thread_closed', 'Reopen the conversation before replying.');
      }
      const [parentInfo] = parentId ? await tx.$queryRaw<{ block_id: string | null; kind: string }[]>`
        SELECT block_id, kind FROM workspace_resource_comments WHERE id = ${parentId}::uuid` : [];
      const commentId = randomUUID();
      await tx.$executeRaw`
        INSERT INTO workspace_resource_comments(id, item_id, author_uid, block_id, kind, body, parent_id, assignee_uid, mentions)
        VALUES (${commentId}::uuid, ${id}::uuid, ${actor.uid}, ${parentId ? (parentInfo?.block_id || null) : blockId}, ${parentId ? (parentInfo?.kind || 'comment') : kind}, ${body}, ${parentId}::uuid, ${assigneeUid}, ${JSON.stringify(mentions)}::jsonb)`;
      const result = { itemId: id, app: doc.app, comment: await this.commentById(tx, commentId, actor.uid) };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.comment.add', payloadDigest, result);
      return result;
    });
  }

  async editNativeComment(actor: Actor, commentIdValue: unknown, input: unknown) {
    const { parseCommandFlexible, appText } = await import('./workspace-apps.contract');
    const commentId = fileId(commentIdValue);
    const command = parseCommandFlexible(input, ['body', 'mentions'] as const, ['body'] as const);
    const body = appText(command.body, 4000);
    if (!body) throw resourceMissing();
    const explicitMentions = command.mentions;
    const payloadDigest = sha(['native.comment.edit', commentId, body, explicitMentions ?? null]);
    return this.transaction(async tx => {
      const [initial] = await tx.$queryRaw<{ item_id: string; author_uid: string; mentions: any }[]>`
        SELECT item_id, author_uid, mentions FROM workspace_resource_comments WHERE id = ${commentId}::uuid`;
      if (!initial) throw resourceMissing();
      await this.lockItemForEdit(tx, actor, initial.item_id, true, initial.author_uid === actor.uid);
      const { doc } = await this.requireNative(tx, actor, initial.item_id);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'apps.comment.edit', payloadDigest);
      if (replay) return replay;
      const [comment] = await tx.$queryRaw<{ author_uid: string; mentions: any }[]>`
        SELECT author_uid, mentions FROM workspace_resource_comments WHERE id = ${commentId}::uuid AND item_id = ${initial.item_id}::uuid FOR UPDATE`;
      if (!comment || comment.author_uid !== actor.uid) throw resourceMissing();
      const mentions = parseCommentMentions(body, explicitMentions ?? []);
      await tx.$executeRaw`
        UPDATE workspace_resource_comments SET body = ${body}, mentions = ${JSON.stringify(mentions)}::jsonb, updated_at = clock_timestamp()
        WHERE id = ${commentId}::uuid`;
      const result = { itemId: initial.item_id, app: doc.app, comment: await this.commentById(tx, commentId, actor.uid) };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.comment.edit', payloadDigest, result);
      return result;
    });
  }

  async assignNativeComment(actor: Actor, commentIdValue: unknown, input: unknown) {
    const { parseAppCommand } = await import('./workspace-apps.contract');
    const commentId = fileId(commentIdValue);
    const command = parseAppCommand(input, ['assigneeUid'] as const);
    const requested = command.assigneeUid === null || command.assigneeUid === undefined || command.assigneeUid === '' ? null : String(command.assigneeUid);
    const payloadDigest = sha(['native.comment.assign', commentId, requested]);
    return this.transaction(async tx => {
      const [initial] = await tx.$queryRaw<{ item_id: string; author_uid: string }[]>`
        SELECT item_id, author_uid FROM workspace_resource_comments WHERE id = ${commentId}::uuid`;
      if (!initial) throw resourceMissing();
      await this.lockItemForEdit(tx, actor, initial.item_id, true, initial.author_uid === actor.uid);
      const { access, doc } = await this.requireNative(tx, actor, initial.item_id);
      const [comment] = await tx.$queryRaw<{ author_uid: string }[]>`
        SELECT author_uid FROM workspace_resource_comments WHERE id = ${commentId}::uuid AND item_id = ${initial.item_id}::uuid FOR UPDATE`;
      if (!comment) throw resourceMissing();
      if (!canEditItem(access.role) && comment.author_uid !== actor.uid) throw resourceMissing();
      const assigneeUid = await this.validCommentAssignee(tx, access.item, actor, requested);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'apps.comment.assign', payloadDigest);
      if (replay) return replay;
      await tx.$executeRaw`
        UPDATE workspace_resource_comments SET assignee_uid = ${assigneeUid}, updated_at = clock_timestamp()
        WHERE id = ${commentId}::uuid`;
      const result = { itemId: initial.item_id, app: doc.app, comment: await this.commentById(tx, commentId, actor.uid) };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.comment.assign', payloadDigest, result);
      return result;
    });
  }

  async reactNativeComment(actor: Actor, commentIdValue: unknown, input: unknown) {
    const { parseAppCommand } = await import('./workspace-apps.contract');
    const commentId = fileId(commentIdValue);
    const command = parseAppCommand(input, ['emoji'] as const);
    const emoji = typeof command.emoji === 'string' ? command.emoji.trim() : '';
    if (!emoji || emoji.length > 24 || /[\u0000-\u001f\u007f]/.test(emoji)) throw invalidAppRequest('Choose a valid reaction.');
    const payloadDigest = sha(['native.comment.react', commentId, emoji]);
    return this.transaction(async tx => {
      const [initial] = await tx.$queryRaw<{ item_id: string; author_uid: string }[]>`
        SELECT item_id, author_uid FROM workspace_resource_comments WHERE id = ${commentId}::uuid`;
      if (!initial) throw resourceMissing();
      await this.lockItemForEdit(tx, actor, initial.item_id, true, true);
      const { doc } = await this.requireNative(tx, actor, initial.item_id);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'apps.comment.react', payloadDigest);
      if (replay) return replay;
      const [existing] = await tx.$queryRaw<{ present: boolean }[]>`
        SELECT EXISTS (SELECT 1 FROM workspace_resource_comment_reactions
          WHERE comment_id = ${commentId}::uuid AND uid = ${actor.uid} AND emoji = ${emoji}) AS present`;
      if (existing?.present) {
        await tx.$executeRaw`DELETE FROM workspace_resource_comment_reactions WHERE comment_id = ${commentId}::uuid AND uid = ${actor.uid} AND emoji = ${emoji}`;
      } else {
        await tx.$executeRaw`INSERT INTO workspace_resource_comment_reactions(comment_id, uid, emoji)
          VALUES (${commentId}::uuid, ${actor.uid}, ${emoji}) ON CONFLICT DO NOTHING`;
      }
      const reactions = await tx.$queryRaw<{ emoji: string; count: number; mine: boolean }[]>`
        SELECT emoji, count(*)::int AS count, bool_or(uid = ${actor.uid}) AS mine
        FROM workspace_resource_comment_reactions WHERE comment_id = ${commentId}::uuid GROUP BY emoji ORDER BY emoji`;
      const result = {
        itemId: initial.item_id, app: doc.app, commentId,
        reactions: reactions.map(row => ({ emoji: row.emoji, count: Number(row.count), mine: row.mine })),
      };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.comment.react', payloadDigest, result);
      return result;
    });
  }

  private async validCommentAssignee(tx: Tx, item: ItemRow, actor: Actor, value: string | null) {
    if (!value) return null;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw invalidAppRequest('Check the assignee.');
    const [allowed] = await tx.$queryRaw<{ allowed: boolean }[]>`
      SELECT (
        ${value} = ${actor.uid} OR ${value} = ${item.owner_uid}
        OR EXISTS (SELECT 1 FROM workspace_memberships m WHERE m."workspaceId" = ${item.workspace_id} AND m.uid = ${value} AND m.role::text <> 'GUEST')
        OR EXISTS (SELECT 1 FROM workspace_item_shares s LEFT JOIN workspace_item_links l ON l.id = s.link_id
          WHERE s.item_id = ${item.id}::uuid AND s.recipient_uid = ${value}
            AND ${liveFileShare}
            AND ${validFileOwner(Prisma.sql`${item.owner_uid}`, Prisma.sql`${item.workspace_id}`)}
            AND ${eligibleRecipient(Prisma.sql`${item.owner_uid}`, Prisma.sql`s.recipient_uid`, Prisma.sql`s.link_id IS NOT NULL`)})
      ) AS allowed`;
    if (!allowed?.allowed) throw invalidAppRequest('Check the assignee.');
    return value;
  }

  async deleteNativeComment(actor: Actor, commentIdValue: unknown, input: unknown) {
    const { parseAppCommand } = await import('./workspace-apps.contract');
    const commentId = fileId(commentIdValue);
    const command = parseAppCommand(input, [] as const);
    const payloadDigest = sha(['native.comment.delete', commentId]);
    return this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'apps.comment.delete', payloadDigest);
      if (replay) {
        if (replay.itemId) await this.requireNative(tx, actor, replay.itemId);
        return replay;
      }
      const [initial] = await tx.$queryRaw<{ item_id: string; author_uid: string; parent_id: string | null }[]>`
        SELECT item_id, author_uid, parent_id FROM workspace_resource_comments WHERE id = ${commentId}::uuid`;
      if (!initial) throw resourceMissing();
      await this.lockItemForEdit(tx, actor, initial.item_id, true, initial.author_uid === actor.uid);
      const { access, doc } = await this.requireNative(tx, actor, initial.item_id);
      const [comment] = await tx.$queryRaw<{ author_uid: string; parent_id: string | null; block_id: string | null }[]>`
        SELECT author_uid, parent_id, block_id FROM workspace_resource_comments
        WHERE id = ${commentId}::uuid AND item_id = ${initial.item_id}::uuid FOR UPDATE`;
      if (!comment) throw resourceMissing();
      if (!canEditItem(access.role) && comment.author_uid !== actor.uid) throw resourceMissing();
      const rows = comment.parent_id
        ? await tx.$queryRaw<{ id: string }[]>`DELETE FROM workspace_resource_comments WHERE id = ${commentId}::uuid RETURNING id`
        : await tx.$queryRaw<{ id: string }[]>`
            DELETE FROM workspace_resource_comments WHERE item_id = ${initial.item_id}::uuid
              AND (id = ${commentId}::uuid OR parent_id = ${commentId}::uuid) RETURNING id`;
      const deletedIds = rows.map(row => row.id);
      const result: Record<string, any> = { itemId: initial.item_id, app: doc.app, commentId, deleted: true, deletedIds };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.comment.delete', payloadDigest, result);
      return result;
    });
  }

  async acceptNativeSuggestion(actor: Actor, commentIdValue: unknown, input: unknown) {
    const { parseAppCommand, boundedInteger } = await import('./workspace-apps.contract');
    const commentId = fileId(commentIdValue);
    const command = parseAppCommand(input, ['expectedRevision'] as const);
    if (command.expectedRevision === undefined) throw resourceMissing();
    const expected = boundedInteger(command.expectedRevision, 1, 1_000_000, 0);
    const payloadDigest = sha(['native.suggestion.accept', commentId, expected]);
    return this.transaction(async tx => {
      const [comment] = await tx.$queryRaw<{ item_id: string; author_uid: string; block_id: string | null; kind: string; body: string; parent_id: string | null; resolved_at: Date | null }[]>`
        SELECT item_id, author_uid, block_id, kind, body, parent_id, resolved_at
        FROM workspace_resource_comments WHERE id = ${commentId}::uuid FOR UPDATE`;
      if (!comment) throw resourceMissing();
      await this.lockItemForEdit(tx, actor, comment.item_id);
      const { access, doc } = await this.requireNative(tx, actor, comment.item_id, 'documents');
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'apps.suggestion.accept', payloadDigest);
      if (replay) {
        const fresh = await this.requireNative(tx, actor, comment.item_id, 'documents');
        const detail = await this.nativeDetailValue(tx, actor, fresh.access, fresh.doc);
        return { ...detail, comment: await this.commentById(tx, commentId, actor.uid) };
      }
      if (comment.parent_id) throw resourceMissing();
      if (!canEditItem(access.role)) throw resourceMissing();
      if (comment.kind !== 'suggestion') throw resourceMissing();
      if (comment.resolved_at) throw appConflict('already_resolved', 'This suggestion was already resolved.');
      if (access.item.current_revision !== expected) {
        throw appConflict('revision_conflict', 'This item changed since you opened it. Reload to get the latest version.', { currentRevision: access.item.current_revision });
      }
      const nextContent = applyCommentSuggestion(safeJson<Record<string, any>>(doc.content, {}), comment.block_id, String(comment.body || '').trim());
      await this.updateNativeContent(tx, actor, access.item.id, nextContent, expected);
      await tx.$executeRaw`
        UPDATE workspace_resource_comments SET resolved_by = ${actor.uid}, resolved_at = clock_timestamp(), updated_at = clock_timestamp()
        WHERE id = ${commentId}::uuid`;
      const fresh = await this.requireNative(tx, actor, access.item.id, 'documents');
      const detail = await this.nativeDetailValue(tx, actor, fresh.access, fresh.doc);
      const result = { ...detail, comment: await this.commentById(tx, commentId, actor.uid) };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.suggestion.accept', payloadDigest, { itemId: access.item.id, revision: fresh.access.item.current_revision, commentId });
      return result;
    });
  }

  async decideInlineSuggestion(actor: Actor, itemIdValue: unknown, suggestionIdValue: unknown, input: unknown) {
    const { parseAppCommand, boundedInteger } = await import('./workspace-apps.contract');
    const id = fileId(itemIdValue);
    if (typeof suggestionIdValue !== 'string' || !suggestionIdValue || suggestionIdValue.length > 80 || /[\u0000-\u001f\u007f]/.test(suggestionIdValue)) throw resourceMissing();
    const suggestionId = suggestionIdValue;
    const command = parseAppCommand(input, ['decision', 'expectedRevision'] as const);
    if ((command.decision !== 'accept' && command.decision !== 'reject') || command.expectedRevision === undefined) throw resourceMissing();
    const decision: 'accept' | 'reject' = command.decision;
    const expected = boundedInteger(command.expectedRevision, 1, 1_000_000, 0);
    const payloadDigest = sha(['native.inlineSuggestion.decide', id, suggestionId, decision, expected]);
    return this.transaction(async tx => {
      const { access, doc } = await this.requireNative(tx, actor, id, 'documents');
      if (!canEditItem(access.role)) throw resourceMissing();
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'apps.documents.suggestion.decide', payloadDigest);
      if (replay) {
        const fresh = await this.requireNative(tx, actor, id, 'documents');
        return this.nativeDetailValue(tx, actor, fresh.access, fresh.doc);
      }
      if (access.item.current_revision !== expected) {
        throw appConflict('revision_conflict', 'This item changed since you opened it. Reload to get the latest version.', { currentRevision: access.item.current_revision });
      }
      const content = safeJson<Record<string, any>>(doc.content, {});
      const suggestions = Array.isArray(content.inlineSuggestions) ? content.inlineSuggestions : [];
      const suggestion = suggestions.find((row: any) => row && row.id === suggestionId);
      if (!suggestion) throw appConflict('suggestion_missing', 'This suggestion is no longer available. Reload to see the latest changes.');
      const next = decideDocumentInlineSuggestion(content, suggestion, decision);
      await this.updateNativeContent(tx, actor, id, next, expected);
      const fresh = await this.requireNative(tx, actor, id, 'documents');
      const result = await this.nativeDetailValue(tx, actor, fresh.access, fresh.doc);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.documents.suggestion.decide', payloadDigest, { itemId: id, revision: fresh.access.item.current_revision, suggestionId, decision });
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
      const [comment] = await tx.$queryRaw<{ item_id: string; author_uid: string }[]>`
        SELECT item_id, author_uid FROM workspace_resource_comments WHERE id = ${commentId}::uuid`;
      if (!comment) throw resourceMissing();
      await this.lockItemForEdit(tx, actor, comment.item_id, true, comment.author_uid === actor.uid);
      const { doc } = await this.requireNative(tx, actor, comment.item_id);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'apps.comment.resolve', payloadDigest);
      if (replay) return replay;
      await tx.$executeRaw`
        UPDATE workspace_resource_comments SET resolved_by = ${command.resolved ? actor.uid : null},
          resolved_at = ${command.resolved ? new Date() : null}, updated_at = clock_timestamp() WHERE id = ${commentId}::uuid`;
      const result = { itemId: comment.item_id, app: doc.app, comment: await this.commentById(tx, commentId, actor.uid) };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.comment.resolve', payloadDigest, result);
      return result;
    });
  }

  private async commentById(tx: Tx, id: string, actorUid = '') {
    const [row] = await tx.$queryRaw<any[]>`
      SELECT id, item_id, author_uid, block_id, kind, body, parent_id, assignee_uid, mentions, resolved_by, resolved_at, created_at, updated_at
      FROM workspace_resource_comments WHERE id = ${id}::uuid`;
    if (!row) return null;
    const reactions = await tx.$queryRaw<{ emoji: string; count: number; mine: boolean }[]>`
      SELECT emoji, count(*)::int AS count, bool_or(uid = ${actorUid}) AS mine
      FROM workspace_resource_comment_reactions WHERE comment_id = ${id}::uuid GROUP BY emoji ORDER BY emoji`;
    return mapComment(row, reactions);
  }

  async workspaceMembers(tx: Tx, workspaceId: string) {
    const rows = await tx.$queryRaw<{ uid: string; role: string }[]>`
      SELECT w.uid AS uid, 'OWNER'::text AS role FROM workspaces w WHERE w.id = ${workspaceId}
      UNION
      SELECT m.uid, m.role::text FROM workspace_memberships m WHERE m."workspaceId" = ${workspaceId}`;
    return rows.filter(row => row.role !== 'GUEST');
  }
}

function commentBlockId(value: string | null) {
  if (!value) return null;
  if (!value.startsWith('a1~')) return value;
  const [, blockId] = value.split('~');
  return blockId || null;
}
function textRunsFromText(text: string) {
  return String(text || '').split('\n').flatMap((line, index) => index ? [{ text: '\n' }, { text: line }] : [{ text: line }]);
}
function mapDocumentBlocks(content: Record<string, any>, blockId: string, update: (block: Record<string, any>) => Record<string, any>) {
  let found = false;
  const mapBlocks = (blocks: any[]) => (blocks || []).map(block => {
    if (!block || block.id !== blockId) return block;
    found = true;
    return update(block);
  });
  const tabs = Array.isArray(content.tabs) ? content.tabs.map((tab: any) => ({ ...tab, blocks: mapBlocks(tab.blocks) })) : null;
  let blocks = Array.isArray(content.blocks) ? mapBlocks(content.blocks) : content.blocks;
  if (!found) return null;
  if (tabs) {
    const active = tabs.find((tab: any) => tab.id === content.activeTabId) || tabs[0];
    if (active?.blocks) blocks = active.blocks;
  }
  return { ...content, ...(tabs ? { tabs } : {}), blocks };
}
function applyCommentSuggestion(content: Record<string, any>, rawBlockId: string | null, raw: string) {
  const blockId = commentBlockId(rawBlockId);
  if (!blockId || !raw) throw resourceMissing();
  const next = mapDocumentBlocks(content, blockId, block => {
    const type = block.type;
    if (['paragraph', 'heading1', 'heading2', 'heading3'].includes(type)) return { ...block, runs: textRunsFromText(raw) };
    if (type === 'code') return { ...block, code: raw };
    if (type === 'math') return { ...block, text: raw };
    if (type === 'bookmark') return { ...block, title: raw };
    if (type === 'image') return { ...block, caption: raw };
    if (['bullets', 'numbers', 'checklist'].includes(type)) return { ...block, items: raw.split('\n').map(line => ({ text: line, done: false })) };
    throw invalidAppRequest('This block type cannot accept a text suggestion yet.');
  });
  if (!next) throw resourceMissing();
  return next;
}
function decideDocumentInlineSuggestion(content: Record<string, any>, suggestion: Record<string, any>, decision: 'accept' | 'reject') {
  let next = content;
  if (decision === 'accept') {
    const updated = mapDocumentBlocks(content, suggestion.blockId, block => ({
      ...block, runs: (Array.isArray(suggestion.proposedRuns) ? suggestion.proposedRuns : [{ text: '' }]).map((run: any) => ({ ...run })),
    }));
    if (!updated) throw appConflict('suggestion_missing', 'The block for this suggestion is no longer available. Reload to see the latest changes.');
    next = updated;
  }
  return {
    ...next,
    inlineSuggestions: (Array.isArray(content.inlineSuggestions) ? content.inlineSuggestions : []).filter((row: any) => row.id !== suggestion.id),
  };
}

function normalizeMention(value: unknown) {
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/^@/, '');
  if (!text || text.length > 254 || /[\u0000-\u001f\u007f\s]/.test(text)) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? text.toLowerCase() : text;
}
function parseCommentMentions(body: string, explicit: unknown) {
  const out = new Set<string>();
  if (explicit !== undefined) {
    if (!Array.isArray(explicit) || explicit.length > 20) throw invalidAppRequest('Check the mentions.');
    for (const entry of explicit) {
      const mention = normalizeMention(entry);
      if (!mention) throw invalidAppRequest('Check the mentions.');
      out.add(mention);
    }
  }
  for (const match of String(body || '').matchAll(/@([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g)) {
    if (out.size >= 20) break;
    const mention = normalizeMention(match[1]);
    if (mention) out.add(mention);
  }
  return [...out].slice(0, 20);
}

export function mapComment(row: any, reactions: { emoji: string; count: number; mine: boolean }[] = []) {
  const created = row.created_at ? new Date(row.created_at).getTime() : 0;
  const updated = row.updated_at ? new Date(row.updated_at).getTime() : 0;
  const mentions = Array.isArray(row.mentions) ? row.mentions : safeJson<any[]>(row.mentions, []);
  return {
    id: row.id, itemId: row.item_id, authorUid: row.author_uid, blockId: row.block_id || null,
    kind: row.kind, body: row.body, parentId: row.parent_id || null,
    assigneeUid: row.assignee_uid || null,
    mentions: Array.isArray(mentions) ? mentions.filter((entry: unknown) => typeof entry === 'string').slice(0, 20) : [],
    reactions: reactions.map(({ emoji, count, mine }) => ({ emoji, count: Number(count), mine: Boolean(mine) })),
    resolvedBy: row.resolved_by || null, resolvedAt: iso(row.resolved_at),
    edited: Boolean(created && updated && updated > created),
    createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
  };
}

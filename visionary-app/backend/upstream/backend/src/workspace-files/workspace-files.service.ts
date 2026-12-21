import { BadRequestException, ConflictException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { FirebaseAdminService } from '../auth/firebase/firebase-admin.service';
import { fileScope, lockWorkspaceWriteScope } from '../file/file-store.sql';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import {
  WORKSPACE_FILE_CHUNK_BYTES, WORKSPACE_FILES_QUOTA_BYTES,
  allowedFileType, capability, commandId, declaredSize, digest as fileDigest, email, fileId, folderColor, linkExpiryHours, linkToken,
  listSorts, mimeDetails, nextCursor, optionalParent, parseCommand, parseListQuery, revisionNumber, verifyFileBytes,
  workspaceFileConflict, workspaceFileMissing, workspaceFilesUnavailable, workspaceId as workspaceKey, workspaceLinkUnavailable, workspaceName,
} from './workspace-files.contract';
import { WorkspaceFileStorage } from './workspace-files.storage';

type Tx = Prisma.TransactionClient;
type Actor = { uid: string; workspaceId: string };
type Role = 'owner' | 'editor' | 'viewer';
type ItemRow = {
  id: string; owner_uid: string; workspace_id: string; parent_id: string | null; kind: string; name: string;
  mime_type: string | null; size_bytes: number; current_revision: number; digest: string | null; storage_key: string | null;
  trashed_at: Date | null; trashed_by: string | null; trash_token: string | null; origin_kind: string | null;
  origin_id: string | null; color: string | null; created_by: string; updated_by: string; created_at: Date; updated_at: Date;
};
type RevisionRow = {
  id: string; item_id: string; revision: number; kind: string; name: string; mime_type: string | null;
  size_bytes: number; digest: string | null; storage_key: string | null; created_by: string; created_at: Date;
};
type ShareRow = {
  id: string; item_id: string; recipient_uid: string; recipient_email: string; capability: string;
  link_id: string | null; created_by: string; created_at: Date; revoked_at: Date | null;
};
type LinkRow = {
  id: string; item_id: string; token_hash: string; capability: string; expires_at: Date | null;
  created_by: string; created_at: Date; revoked_at: Date | null; revoked_by: string | null;
};
type UploadRow = {
  id: string; uid: string; workspace_id: string; parent_id: string | null; target_item_id: string | null; name: string;
  declared_type: string; declared_size: number; bytes_received: number; chunk_bytes: number; expected_digest: string;
  state: string; expires_at: Date; created_at: Date; updated_at: Date;
};
type Access = { item: ItemRow; role: Role; workspaceAccess: boolean; shareId: string | null };

const iso = (value: Date | string) => value instanceof Date ? value.toISOString() : new Date(value).toISOString();
const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const unavailable = () => new ServiceUnavailableException({ code: 'files_unavailable', message: 'Files could not be reached. Try again.' });
const permissionDenied = () => new NotFoundException({ code: 'file_unavailable', message: 'This file or folder is no longer available.' });
const invalidRequest = (message = 'Check the file details and try again.') => new BadRequestException(message);
const conflict = (code: string, message: string) => workspaceFileConflict(code, message);

function mapItem(row: ItemRow, extras: { starred?: boolean; capability?: Role; shared?: boolean } = {}) {
  const info = mimeDetails(row.mime_type);
  return {
    id: row.id, kind: row.kind, name: row.name, mimeType: row.mime_type || null, sizeBytes: row.size_bytes,
    revision: row.current_revision, digest: row.digest || null, updatedAt: iso(row.updated_at), createdAt: iso(row.created_at),
    createdBy: row.created_by, updatedBy: row.updated_by, ownerUid: row.owner_uid, workspaceId: row.workspace_id,
    parentId: row.parent_id, trashedAt: row.trashed_at ? iso(row.trashed_at) : null, trashedBy: row.trashed_by || null,
    originKind: row.origin_kind || null, originId: row.origin_id || null,
    color: row.color || null,
    shortcutTargetId: row.kind === 'shortcut' && row.origin_kind === 'shortcut' && row.origin_id ? row.origin_id : null,
    previewKind: info?.preview || 'none',
    starred: Boolean(extras.starred), capability: extras.capability || 'viewer', shared: Boolean(extras.shared),
  };
}
function mapRevision(row: RevisionRow, current: boolean) {
  return {
    id: row.id, revision: row.revision, kind: row.kind, name: row.name, mimeType: row.mime_type || null,
    sizeBytes: row.size_bytes, digest: row.digest || null, createdBy: row.created_by, createdAt: iso(row.created_at),
    current, previewKind: mimeDetails(row.mime_type)?.preview || 'none',
  };
}
function mapShare(row: ShareRow) {
  return {
    id: row.id, recipientUid: row.recipient_uid, recipientEmail: row.recipient_email, capability: row.capability,
    viaLink: Boolean(row.link_id), createdBy: row.created_by, createdAt: iso(row.created_at),
  };
}
function mapLink(row: LinkRow) {
  const expires = row.expires_at ? new Date(row.expires_at).getTime() : null;
  const expired = expires !== null && expires <= Date.now();
  return {
    id: row.id, itemId: row.item_id, capability: row.capability, expiresAt: row.expires_at ? iso(row.expires_at) : null,
    createdBy: row.created_by, createdAt: iso(row.created_at), expired,
    active: !row.revoked_at && !expired,
  };
}
function linkTokenFor(uid: string, command: string) {
  return createHash('sha256').update(`wfiles-link-v1:${uid}:${command}`).digest('base64url');
}
function linkPath(token: string) {
  return `/dashboard/files?link=${encodeURIComponent(token)}`;
}
function copyName(name: string) {
  const prefix = 'Copy of ';
  return prefix + name.slice(0, 180 - prefix.length);
}
function mapFileComment(row: any) {
  return {
    id: row.id, itemId: row.item_id, authorUid: row.author_uid, kind: row.kind, body: row.body,
    parentId: row.parent_id || null, resolvedBy: row.resolved_by || null,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString(),
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : new Date(row.updated_at).toISOString(),
  };
}
function mapUpload(row: UploadRow) {
  return {
    uploadId: row.id, name: row.name, declaredType: row.declared_type, declaredSize: row.declared_size,
    bytesReceived: row.bytes_received, chunkBytes: row.chunk_bytes, expectedDigest: row.expected_digest,
    state: row.state, expiresAt: iso(row.expires_at),
  };
}
function likePattern(value: string) {
  return '%' + value.replace(/[\\%_]/g, '\\$&') + '%';
}
function typePredicate(type: string) {
  switch (type) {
    case 'folder': return Prisma.sql`i.kind = 'folder'`;
    case 'file': return Prisma.sql`i.kind = 'file'`;
    case 'shortcut': return Prisma.sql`i.kind = 'shortcut'`;
    case 'document': return Prisma.sql`i.kind IN ('document', 'note')`;
    case 'sheet': return Prisma.sql`i.kind = 'sheet'`;
    case 'slide': return Prisma.sql`i.kind = 'slide'`;
    case 'form': return Prisma.sql`i.kind = 'form'`;
    case 'canvas': return Prisma.sql`i.kind = 'canvas'`;
    case 'project': return Prisma.sql`i.kind = 'project'`;
    case 'pdf': return Prisma.sql`i.kind = 'file' AND i.mime_type = 'application/pdf'`;
    case 'image': return Prisma.sql`i.kind = 'file' AND i.mime_type LIKE 'image/%'`;
    case 'text': return Prisma.sql`i.kind = 'file' AND i.mime_type IN ('text/plain','text/markdown','text/csv','application/json')`;
    case 'archive': return Prisma.sql`i.kind = 'file' AND i.mime_type = 'application/zip'`;
    case 'other': return Prisma.sql`i.kind = 'file' AND (i.mime_type IS NULL OR i.mime_type NOT IN (
      'application/pdf','image/png','image/jpeg','image/webp','text/plain','text/markdown','text/csv','application/json','application/zip'))`;
    default: return null;
  }
}
function commandKey(uid: string, commandIdValue: string) {
  return `wfiles-v1:${uid}:${commandIdValue}`;
}

@Injectable()
export class WorkspaceFilesService {
  constructor(
    private readonly connection: WorkspaceRuntimeConnection,
    private readonly storage: WorkspaceFileStorage,
    private readonly admin: FirebaseAdminService,
    private readonly config: ConfigService,
  ) {}

  enabled() {
    return this.config.get('DATA_WORKSPACE_FILES_ENABLED') === 'true' && this.storage.available();
  }
  private requireEnabled() {
    if (!this.enabled()) throw workspaceFilesUnavailable();
  }

  private async transaction<T>(perform: (tx: Tx) => Promise<T>, timeout = 12000) {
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

  private async workspaceRole(tx: Tx, uid: string, workspace: string): Promise<{ ownerUid: string; role: Role } | null> {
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
  private async requireWorkspaceRead(tx: Tx, actor: Actor) {
    const role = await this.workspaceRole(tx, actor.uid, actor.workspaceId);
    if (!role) throw permissionDenied();
    return role;
  }
  private async lockWorkspaceWrite(tx: Tx, actor: Actor) {
    if (!await lockWorkspaceWriteScope(tx, actor.uid, actor.workspaceId)) throw permissionDenied();
    const role = await this.workspaceRole(tx, actor.uid, actor.workspaceId);
    if (!role || role.role === 'viewer') throw permissionDenied();
    return role;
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
  private async accessToItem(tx: Tx, uid: string, itemId: string): Promise<Access | null> {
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
  private async requireItem(tx: Tx, actor: Actor, itemId: string) {
    const access = await this.accessToItem(tx, actor.uid, itemId);
    if (!access) throw permissionDenied();
    return access;
  }
  private async lockItemForEdit(tx: Tx, actor: Actor, itemId: string, allowShareEditor = true) {
    const initial = await this.accessToItem(tx, actor.uid, itemId);
    if (!initial) throw permissionDenied();
    if (initial.role === 'viewer' || (!allowShareEditor && !initial.workspaceAccess)) throw permissionDenied();
    if (initial.workspaceAccess && initial.item.workspace_id !== actor.workspaceId) throw permissionDenied();
    if (initial.workspaceAccess) await this.lockWorkspaceWrite(tx, actor);
    else await tx.$queryRaw`SELECT id FROM workspace_items WHERE id = ${itemId}::uuid FOR UPDATE`;
    const fresh = await this.accessToItem(tx, actor.uid, itemId);
    if (!fresh || fresh.role === 'viewer' || fresh.item.trashed_at) throw permissionDenied();
    return fresh;
  }
  private async breadcrumbs(tx: Tx, access: Access) {
    const crumbs: { id: string; name: string }[] = [];
    let parentId = access.item.parent_id;
    let guard = 0;
    while (parentId && guard++ < 64) {
      const [parent] = await tx.$queryRaw<{ id: string; name: string; parent_id: string | null }[]>`
        SELECT id, name, parent_id FROM workspace_items WHERE id = ${parentId}::uuid`;
      if (!parent) break;
      crumbs.unshift({ id: parent.id, name: parent.name });
      parentId = parent.parent_id;
    }
    return crumbs;
  }
  private async starredSet(tx: Tx, uid: string, ids: string[]) {
    if (!ids.length) return new Set<string>();
    const rows = await tx.$queryRaw<{ item_id: string }[]>`
      SELECT item_id FROM workspace_item_stars WHERE uid = ${uid} AND item_id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))})`;
    return new Set(rows.map(row => row.item_id));
  }
  private async usageBytes(tx: Tx, workspace: string) {
    const [row] = await tx.$queryRaw<{ used: number }[]>`
      SELECT COALESCE(sum(size_bytes), 0)::int AS used FROM workspace_items
      WHERE workspace_id = ${workspace} AND kind <> 'folder'`;
    return row?.used || 0;
  }
  private async replayCommand(tx: Tx, uid: string, command: string, kind: string, payloadDigest: string) {
    const [prior] = await tx.$queryRaw<{ uid: string; kind: string; status: string; payload_digest: string; result_json: any }[]>`
      SELECT uid, kind, status::text AS status, "payloadDigest" AS payload_digest, "resultJson" AS result_json
      FROM command_results WHERE "commandId" = ${commandKey(uid, command)}`;
    if (!prior) return null;
    if (prior.uid !== uid || prior.kind !== kind || prior.status !== 'COMMITTED' || prior.payload_digest !== payloadDigest)
      throw conflict('command_conflict', 'This action was already used for different details.');
    return prior.result_json;
  }
  private async recordCommand(tx: Tx, uid: string, workspace: string, command: string, kind: string, payloadDigest: string, result: unknown) {
    await tx.$executeRaw`
      INSERT INTO command_results(id, uid, "workspaceId", "commandId", kind, "payloadDigest", status, "committedAt", "resultJson")
      VALUES (${randomUUID()}, ${uid}, ${workspace}, ${commandKey(uid, command)}, ${kind}, ${payloadDigest}, 'COMMITTED', CURRENT_TIMESTAMP, ${JSON.stringify(result)}::jsonb)`;
  }
  private async versions(tx: Tx, itemId: string, currentRevision: number) {
    const rows = await tx.$queryRaw<RevisionRow[]>`
      SELECT * FROM workspace_item_revisions WHERE item_id = ${itemId}::uuid ORDER BY revision DESC LIMIT 60`;
    return rows.map(row => mapRevision(row, row.revision === currentRevision));
  }
  private async activeShares(tx: Tx, itemId: string) {
    const rows = await tx.$queryRaw<ShareRow[]>`
      SELECT s.id, s.item_id, s.recipient_uid, s.recipient_email, s.capability, s.link_id, s.created_by, s.created_at, s.revoked_at
      FROM workspace_item_shares s LEFT JOIN workspace_item_links l ON l.id = s.link_id
      WHERE s.item_id = ${itemId}::uuid AND s.revoked_at IS NULL
        AND (s.link_id IS NULL OR (l.revoked_at IS NULL AND (l.expires_at IS NULL OR l.expires_at > clock_timestamp())))
      ORDER BY s.created_at ASC, s.id ASC`;
    return rows.map(mapShare);
  }
  private async activeLinks(tx: Tx, itemId: string) {
    const rows = await tx.$queryRaw<LinkRow[]>`
      SELECT * FROM workspace_item_links WHERE item_id = ${itemId}::uuid AND revoked_at IS NULL
      ORDER BY created_at DESC, id DESC LIMIT 20`;
    return rows.map(mapLink);
  }
  private async detailValue(tx: Tx, actor: Actor, access: Access) {
    const starred = await this.starredSet(tx, actor.uid, [access.item.id]);
    const versions = await this.versions(tx, access.item.id, access.item.current_revision);
    const canManage = access.workspaceAccess && access.role !== 'viewer';
    const canEdit = access.role !== 'viewer';
    return {
      item: mapItem(access.item, { starred: starred.has(access.item.id), capability: access.role, shared: !access.workspaceAccess }),
      breadcrumbs: await this.breadcrumbs(tx, access),
      versions,
      ...(canManage ? { shares: await this.activeShares(tx, access.item.id) } : {}),
      capabilities: {
        edit: canEdit && !access.item.trashed_at, share: canManage && !access.item.trashed_at,
        trash: canManage && !access.item.trashed_at, restore: access.workspaceAccess && Boolean(access.item.trashed_at),
        deleteForever: access.workspaceAccess && Boolean(access.item.trashed_at),
        duplicate: !access.item.trashed_at && ['file', 'folder'].includes(access.item.kind),
      },
    };
  }

  async list(actor: Actor, rawQuery: Record<string, unknown>) {
    const query = parseListQuery(rawQuery);
    return this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      const sharedGrant = Prisma.sql`EXISTS (
        SELECT 1 FROM workspace_item_shares s LEFT JOIN workspace_item_links l ON l.id = s.link_id
        WHERE s.item_id = i.id AND s.recipient_uid = ${actor.uid} AND s.revoked_at IS NULL
          AND (s.link_id IS NULL OR (l.revoked_at IS NULL AND (l.expires_at IS NULL OR l.expires_at > clock_timestamp()))))`;
      const baseWhere = (view = query.view) => {
        if (view === 'shared') return Prisma.sql`${sharedGrant} AND i.trashed_at IS NULL`;
        if (view === 'starred') return Prisma.sql`EXISTS (
          SELECT 1 FROM workspace_item_stars st WHERE st.item_id = i.id AND st.uid = ${actor.uid})
          AND i.trashed_at IS NULL AND (
            (${fileScope(Prisma.sql`${actor.uid}`, Prisma.sql`i.workspace_id`)})
            OR ${sharedGrant})`;
        if (view === 'trash') return Prisma.sql`i.workspace_id = ${actor.workspaceId} AND i.trashed_at IS NOT NULL
          AND (i.parent_id IS NULL OR NOT EXISTS (
            SELECT 1 FROM workspace_items p WHERE p.id = i.parent_id AND p.trash_token = i.trash_token))`;
        if (view === 'recent' || view === 'home') return Prisma.sql`i.workspace_id = ${actor.workspaceId} AND i.trashed_at IS NULL`;
        return Prisma.sql`i.workspace_id = ${actor.workspaceId} AND i.trashed_at IS NULL AND i.parent_id IS NULL`;
      };
      let where: Prisma.Sql;
      let folder: ItemRow | null = null;
      let folderAccess: Access | null = null;
      if (query.parentId && query.view !== 'starred' && query.view !== 'trash') {
        const access = await this.requireItem(tx, actor, query.parentId);
        if (access.item.kind !== 'folder' || access.item.trashed_at) throw permissionDenied();
        if (access.workspaceAccess && access.item.workspace_id !== actor.workspaceId) throw permissionDenied();
        if (!access.workspaceAccess && query.view !== 'shared') throw permissionDenied();
        folder = access.item;
        folderAccess = access;
        where = Prisma.sql`i.workspace_id = ${access.item.workspace_id} AND i.trashed_at IS NULL AND i.parent_id = ${query.parentId}::uuid`;
      } else if (query.view === 'starred' || query.view === 'shared') {
        where = baseWhere();
      } else if (query.view === 'home') {
        where = baseWhere('recent');
      } else {
        where = baseWhere();
      }
      where = Prisma.sql`${where} AND i.kind NOT IN ('tasklist', 'site', 'research')`;
      where = Prisma.sql`${where} AND (i.kind <> 'shortcut' OR EXISTS (
        SELECT 1 FROM workspace_items t WHERE t.id::text = i.origin_id AND t.trashed_at IS NULL))`;
      if (query.type !== 'all') {
        const predicate = typePredicate(query.type);
        if (!predicate) throw invalidRequest();
        where = Prisma.sql`${where} AND ${predicate}`;
      }
      if (query.date === 'today') where = Prisma.sql`${where} AND i.updated_at >= date_trunc('day', clock_timestamp())`;
      else if (query.date === '7days') where = Prisma.sql`${where} AND i.updated_at >= clock_timestamp() - interval '7 days'`;
      else if (query.date === '30days') where = Prisma.sql`${where} AND i.updated_at >= clock_timestamp() - interval '30 days'`;
      else if (query.date === 'year') where = Prisma.sql`${where} AND i.updated_at >= date_trunc('year', clock_timestamp())`;
      else if (query.date === 'custom' || query.from || query.to) {
        if (query.from) where = Prisma.sql`${where} AND i.updated_at >= ${query.from}::date`;
        if (query.to) where = Prisma.sql`${where} AND i.updated_at < (${query.to}::date + interval '1 day')`;
      }
      if (query.owner === 'me') where = Prisma.sql`${where} AND i.created_by = ${actor.uid}`;
      else if (query.owner === 'others') where = Prisma.sql`${where} AND i.created_by <> ${actor.uid}`;
      if (query.search) {
        const pattern = likePattern(query.search);
        where = Prisma.sql`${where} AND lower(i.name) LIKE lower(${pattern}) ESCAPE '\\'`;
      }
      const order = query.sort === 'updated' ? Prisma.sql`i.updated_at DESC, i.id DESC`
        : query.sort === 'size' ? Prisma.sql`i.size_bytes DESC, i.id DESC` : Prisma.sql`lower(i.name), i.id`;
      const rows = await tx.$queryRaw<ItemRow[]>`
        SELECT i.* FROM workspace_items i WHERE ${where} ORDER BY ${order} LIMIT ${61} OFFSET ${query.after}`;
      const page = rows.slice(0, 60);
      const ids = page.map(row => row.id);
      const stars = await this.starredSet(tx, actor.uid, ids);
      const shareRows = !folderAccess && query.view === 'shared' ? await tx.$queryRaw<{ item_id: string; capability: string }[]>`
        SELECT s.item_id, s.capability FROM workspace_item_shares s LEFT JOIN workspace_item_links l ON l.id = s.link_id
        WHERE s.recipient_uid = ${actor.uid} AND s.revoked_at IS NULL
          AND (s.link_id IS NULL OR (l.revoked_at IS NULL AND (l.expires_at IS NULL OR l.expires_at > clock_timestamp())))
          AND s.item_id IN (${Prisma.join(ids.length ? ids.map(id => Prisma.sql`${id}::uuid`) : [Prisma.sql`'00000000-0000-0000-0000-000000000000'::uuid`])})` : [];
      const shareCapability = new Map<string, Role>();
      for (const row of shareRows) {
        const next: Role = row.capability === 'editor' ? 'editor' : 'viewer';
        const prior = shareCapability.get(row.item_id);
        if (!prior || next === 'editor') shareCapability.set(row.item_id, next);
      }
      const sharedView = folderAccess ? !folderAccess.workspaceAccess : query.view === 'shared';
      const items = page.map(row => mapItem(row, {
        starred: stars.has(row.id),
        capability: folderAccess ? folderAccess.role : (query.view === 'shared' ? (shareCapability.get(row.id) || 'viewer') : 'owner'),
        shared: sharedView,
      }));
      const used = await this.usageBytes(tx, actor.workspaceId);
      return {
        view: query.view, parentId: folder?.id ?? null, items,
        breadcrumbs: folder ? [...await this.breadcrumbs(tx, folderAccess!), { id: folder.id, name: folder.name }] : [],
        sort: query.sort, type: query.type, date: query.date, owner: query.owner, q: query.search,
        from: query.from, to: query.to,
        nextCursor: rows.length > 60 ? nextCursor(query.after + 60) : null,
        usage: { usedBytes: used, limitBytes: WORKSPACE_FILES_QUOTA_BYTES },
      };
    });
  }

  async detail(actor: Actor, itemId: string) {
    return this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      const access = await this.requireItem(tx, actor, fileId(itemId));
      return this.detailValue(tx, actor, access);
    });
  }

  async children(actor: Actor, folderId: string, rawQuery: Record<string, unknown>) {
    const sort = rawQuery.sort === 'updated' ? 'updated' : rawQuery.sort === 'size' ? 'size' : 'name';
    if (!listSorts.includes(sort)) throw invalidRequest();
    return this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      const access = await this.requireItem(tx, actor, fileId(folderId));
      if (access.item.kind !== 'folder' || access.item.trashed_at) throw permissionDenied();
      const order = sort === 'updated' ? Prisma.sql`i.updated_at DESC, i.id DESC`
        : sort === 'size' ? Prisma.sql`i.size_bytes DESC, i.id DESC` : Prisma.sql`lower(i.name), i.id`;
      const rows = await tx.$queryRaw<ItemRow[]>`
        SELECT i.* FROM workspace_items i WHERE i.parent_id = ${access.item.id}::uuid AND i.trashed_at IS NULL ORDER BY ${order} LIMIT 100`;
      const stars = await this.starredSet(tx, actor.uid, rows.map(row => row.id));
      return {
        folder: mapItem(access.item, { capability: access.role, shared: !access.workspaceAccess, starred: stars.has(access.item.id) }),
        breadcrumbs: [...await this.breadcrumbs(tx, access), { id: access.item.id, name: access.item.name }],
        items: rows.map(row => mapItem(row, { starred: stars.has(row.id), capability: access.role, shared: !access.workspaceAccess })),
      };
    });
  }

  async folders(actor: Actor) {
    return this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      const rows = await tx.$queryRaw<{ id: string; name: string; parent_id: string | null; color: string | null }[]>`
        SELECT id, name, parent_id, color FROM workspace_items
        WHERE workspace_id = ${actor.workspaceId} AND kind = 'folder' AND trashed_at IS NULL
        ORDER BY lower(name), id LIMIT 200`;
      const starred = await this.starredSet(tx, actor.uid, rows.map(row => row.id));
      return { items: rows.map(row => ({
        id: row.id, name: row.name, parentId: row.parent_id, color: row.color || null, starred: starred.has(row.id),
      })) };
    });
  }

  async createFolder(actor: Actor, input: unknown) {
    const command = parseCommand(input, ['name', 'parentId'] as const);
    const name = workspaceName(command.name);
    const parentId = optionalParent(command.parentId);
    const payloadDigest = sha(['folder.create', name, parentId]);
    return this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'files.folder.create', payloadDigest);
      if (replay) return replay;
      if (parentId) {
        const parent = await this.accessToItem(tx, actor.uid, parentId);
        if (!parent || !parent.workspaceAccess || parent.role === 'viewer' || parent.item.kind !== 'folder' ||
            parent.item.trashed_at || parent.item.workspace_id !== actor.workspaceId) throw workspaceFileMissing();
      }
      const [workspace] = await tx.$queryRaw<{ uid: string }[]>`SELECT uid FROM workspaces WHERE id = ${actor.workspaceId}`;
      const id = randomUUID();
      await tx.$executeRaw`
        INSERT INTO workspace_items(id, owner_uid, workspace_id, parent_id, kind, name, size_bytes, current_revision, created_by, updated_by)
        VALUES (${id}::uuid, ${workspace.uid}, ${actor.workspaceId}, ${parentId}::uuid, 'folder', ${name}, 0, 1, ${actor.uid}, ${actor.uid})`;
      await tx.$executeRaw`
        INSERT INTO workspace_item_revisions(id, item_id, revision, kind, name, size_bytes, created_by)
        VALUES (${randomUUID()}::uuid, ${id}::uuid, 1, 'folder', ${name}, 0, ${actor.uid})`;
      const access = await this.requireItem(tx, actor, id);
      const result = await this.detailValue(tx, actor, access);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.folder.create', payloadDigest, result);
      return result;
    });
  }

  async renameItem(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const command = parseCommand(input, ['name'] as const);
    const name = workspaceName(command.name);
    const payloadDigest = sha(['item.rename', id, name]);
    return this.transaction(async tx => {
      const access = await this.lockItemForEdit(tx, actor, id);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'files.item.rename', payloadDigest);
      if (replay) return replay;
      await tx.$executeRaw`UPDATE workspace_items SET name = ${name}, updated_by = ${actor.uid}, updated_at = clock_timestamp() WHERE id = ${id}::uuid`;
      const fresh = await this.requireItem(tx, actor, id);
      const result = await this.detailValue(tx, actor, fresh);
      await this.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'files.item.rename', payloadDigest, result);
      return result;
    });
  }

  async moveItem(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const command = parseCommand(input, ['parentId'] as const);
    const parentId = optionalParent(command.parentId);
    const payloadDigest = sha(['item.move', id, parentId]);
    return this.transaction(async tx => {
      const access = await this.requireItem(tx, actor, id);
      if (!access.workspaceAccess || access.role === 'viewer' || access.item.trashed_at || access.item.workspace_id !== actor.workspaceId) throw permissionDenied();
      await this.lockWorkspaceWrite(tx, actor);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'files.item.move', payloadDigest);
      if (replay) return replay;
      if (parentId) {
        const parent = await this.requireItem(tx, actor, parentId);
        if (!parent.workspaceAccess || parent.role === 'viewer' || parent.item.kind !== 'folder' ||
            parent.item.trashed_at || parent.item.workspace_id !== actor.workspaceId) throw workspaceFileMissing();
        const [cycle] = await tx.$queryRaw<{ cycle: boolean }[]>`
          WITH RECURSIVE descendants AS (
            SELECT id FROM workspace_items WHERE id = ${id}::uuid
            UNION ALL SELECT c.id FROM workspace_items c JOIN descendants d ON c.parent_id = d.id
          ) SELECT EXISTS (SELECT 1 FROM descendants WHERE id = ${parentId}::uuid) AS cycle`;
        if (cycle?.cycle) throw conflict('folder_cycle', 'A folder cannot be moved inside itself.');
        if (parentId === id) throw conflict('folder_cycle', 'A folder cannot be moved inside itself.');
      }
      await tx.$executeRaw`UPDATE workspace_items SET parent_id = ${parentId}::uuid, updated_by = ${actor.uid}, updated_at = clock_timestamp() WHERE id = ${id}::uuid`;
      const fresh = await this.requireItem(tx, actor, id);
      const result = await this.detailValue(tx, actor, fresh);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.item.move', payloadDigest, result);
      return result;
    });
  }

  async duplicateItem(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const command = parseCommand(input, ['parentId'] as const);
    const parentId = optionalParent(command.parentId);
    const payloadDigest = sha(['item.duplicate', id, parentId]);
    return this.transaction(async tx => {
      const access = await this.accessToItem(tx, actor.uid, id);
      if (!access || access.item.trashed_at) throw permissionDenied();
      if (!['file', 'folder'].includes(access.item.kind)) throw invalidRequest('Open the app to make a copy of this item.');
      const { ownerUid } = await this.lockWorkspaceWrite(tx, actor);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'files.item.duplicate', payloadDigest);
      if (replay) return replay;
      if (parentId) {
        const parent = await this.accessToItem(tx, actor.uid, parentId);
        if (!parent || !parent.workspaceAccess || parent.role === 'viewer' || parent.item.kind !== 'folder' ||
            parent.item.trashed_at || parent.item.workspace_id !== actor.workspaceId) throw workspaceFileMissing();
        if (access.workspaceAccess && access.item.workspace_id === actor.workspaceId) {
          const [cycle] = await tx.$queryRaw<{ cycle: boolean }[]>`
            WITH RECURSIVE descendants AS (
              SELECT id FROM workspace_items WHERE id = ${id}::uuid
              UNION ALL SELECT c.id FROM workspace_items c JOIN descendants d ON c.parent_id = d.id
            ) SELECT EXISTS (SELECT 1 FROM descendants WHERE id = ${parentId}::uuid) AS cycle`;
          if (cycle?.cycle) throw conflict('folder_cycle', 'A folder cannot be moved inside itself.');
        }
      }
      const rows = await tx.$queryRaw<ItemRow[]>`
        WITH RECURSIVE subtree AS (
          SELECT i.* FROM workspace_items i WHERE i.id = ${id}::uuid AND i.trashed_at IS NULL
          UNION ALL
          SELECT c.* FROM workspace_items c JOIN subtree p ON c.parent_id = p.id WHERE c.trashed_at IS NULL
        ) SELECT * FROM subtree`;
      const rootOld = rows.find(row => row.id === id);
      if (!rootOld) throw permissionDenied();
      if (rows.length > 500) throw invalidRequest('This folder is too large to copy at once.');
      const total = rows.reduce((sum, row) => sum + (row.kind === 'file' ? row.size_bytes : 0), 0);
      const used = await this.usageBytes(tx, actor.workspaceId);
      if (used + total > WORKSPACE_FILES_QUOTA_BYTES) throw conflict('storage_quota', 'This workspace does not have enough storage left.');
      const byParent = new Map<string, ItemRow[]>();
      for (const row of rows) {
        if (row.id === id) continue;
        const list = byParent.get(row.parent_id || '') || [];
        list.push(row);
        byParent.set(row.parent_id || '', list);
      }
      const rootId = randomUUID();
      const queue: { old: ItemRow; nextId: string; nextParentId: string | null; root: boolean }[] = [
        { old: rootOld, nextId: rootId, nextParentId: parentId, root: true },
      ];
      while (queue.length) {
        const current = queue.shift()!;
        const name = current.root ? copyName(current.old.name) : current.old.name;
        await tx.$executeRaw`
          INSERT INTO workspace_items(id, owner_uid, workspace_id, parent_id, kind, name, mime_type, size_bytes,
            current_revision, digest, storage_key, origin_kind, origin_id, created_by, updated_by)
          VALUES (${current.nextId}::uuid, ${ownerUid}, ${actor.workspaceId}, ${current.nextParentId}::uuid, ${current.old.kind}, ${name},
            ${current.old.mime_type}, ${current.old.size_bytes}, 1, ${current.old.digest}, ${current.old.storage_key},
            'copy', ${current.old.id}, ${actor.uid}, ${actor.uid})`;
        await tx.$executeRaw`
          INSERT INTO workspace_item_revisions(id, item_id, revision, kind, name, mime_type, size_bytes, digest, storage_key, created_by)
          VALUES (${randomUUID()}::uuid, ${current.nextId}::uuid, 1, ${current.old.kind}, ${name}, ${current.old.mime_type},
            ${current.old.size_bytes}, ${current.old.digest}, ${current.old.storage_key}, ${actor.uid})`;
        for (const child of byParent.get(current.old.id) || []) {
          queue.push({ old: child, nextId: randomUUID(), nextParentId: current.nextId, root: false });
        }
      }
      const fresh = await this.requireItem(tx, actor, rootId);
      const result = await this.detailValue(tx, actor, fresh);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.item.duplicate', payloadDigest, result);
      return result;
    });
  }

  async createShortcut(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const command = parseCommand(input, ['parentId'] as const);
    const parentId = optionalParent(command.parentId);
    const payloadDigest = sha(['item.shortcut', id, parentId]);
    return this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'files.item.shortcut', payloadDigest);
      if (replay) return replay;
      const access = await this.accessToItem(tx, actor.uid, id);
      if (!access || !access.workspaceAccess || access.role === 'viewer' || access.item.trashed_at ||
          access.item.workspace_id !== actor.workspaceId || ['shortcut', 'tasklist'].includes(access.item.kind)) throw workspaceFileMissing();
      if (parentId) {
        const parent = await this.accessToItem(tx, actor.uid, parentId);
        if (!parent || !parent.workspaceAccess || parent.role === 'viewer' || parent.item.kind !== 'folder' ||
            parent.item.trashed_at || parent.item.workspace_id !== actor.workspaceId) throw workspaceFileMissing();
      }
      const existingRows = parentId
        ? await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM workspace_items WHERE workspace_id = ${actor.workspaceId} AND kind = 'shortcut'
              AND origin_kind = 'shortcut' AND origin_id = ${id} AND parent_id = ${parentId}::uuid AND trashed_at IS NULL LIMIT 1`
        : await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM workspace_items WHERE workspace_id = ${actor.workspaceId} AND kind = 'shortcut'
              AND origin_kind = 'shortcut' AND origin_id = ${id} AND parent_id IS NULL AND trashed_at IS NULL LIMIT 1`;
      if (existingRows[0]) {
        const fresh = await this.requireItem(tx, actor, existingRows[0].id);
        const result = await this.detailValue(tx, actor, fresh);
        await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.item.shortcut', payloadDigest, result);
        return result;
      }
      const [workspace] = await tx.$queryRaw<{ uid: string }[]>`SELECT uid FROM workspaces WHERE id = ${actor.workspaceId}`;
      const shortcutId = randomUUID();
      await tx.$executeRaw`
        INSERT INTO workspace_items(id, owner_uid, workspace_id, parent_id, kind, name, size_bytes, current_revision,
          origin_kind, origin_id, created_by, updated_by)
        VALUES (${shortcutId}::uuid, ${workspace.uid}, ${actor.workspaceId}, ${parentId}::uuid, 'shortcut', ${access.item.name},
          0, 1, 'shortcut', ${id}, ${actor.uid}, ${actor.uid})`;
      await tx.$executeRaw`
        INSERT INTO workspace_item_revisions(id, item_id, revision, kind, name, size_bytes, created_by)
        VALUES (${randomUUID()}::uuid, ${shortcutId}::uuid, 1, 'shortcut', ${access.item.name}, 0, ${actor.uid})`;
      const fresh = await this.requireItem(tx, actor, shortcutId);
      const result = await this.detailValue(tx, actor, fresh);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.item.shortcut', payloadDigest, result);
      return result;
    });
  }

  async setColor(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const command = parseCommand(input, ['color'] as const);
    const color = folderColor(command.color);
    const payloadDigest = sha(['item.color', id, color]);
    return this.transaction(async tx => {
      const access = await this.lockItemForEdit(tx, actor, id);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'files.item.color', payloadDigest);
      if (replay) return replay;
      await tx.$executeRaw`
        UPDATE workspace_items SET color = ${color}, updated_by = ${actor.uid}, updated_at = clock_timestamp()
        WHERE id = ${id}::uuid`;
      const fresh = await this.requireItem(tx, actor, id);
      const result = await this.detailValue(tx, actor, fresh);
      await this.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'files.item.color', payloadDigest, result);
      return result;
    });
  }

  async comments(actor: Actor, itemId: string) {
    const id = fileId(itemId);
    const result = await this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      const access = await this.requireItem(tx, actor, id);
      const rows = await tx.$queryRaw<any[]>`
        SELECT id, item_id, author_uid, kind, body, parent_id, resolved_by, resolved_at, created_at, updated_at
        FROM workspace_resource_comments WHERE item_id = ${id}::uuid ORDER BY created_at ASC LIMIT 200`;
      return { itemId: id, canComment: !access.item.trashed_at, comments: rows.map(mapFileComment) };
    });
    return result;
  }

  async addComment(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const command = parseCommand(input, ['body'] as const);
    const body = typeof command.body === 'string' ? command.body.trim() : '';
    if (!body || body.length > 2000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(body)) throw invalidRequest('Write a comment before posting.');
    const payloadDigest = sha(['item.comment', id, body]);
    return this.transaction(async tx => {
      const access = await this.accessToItem(tx, actor.uid, id);
      if (!access || access.item.trashed_at) throw permissionDenied();
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'files.item.comment', payloadDigest);
      if (replay) return replay;
      const commentId = randomUUID();
      await tx.$executeRaw`
        INSERT INTO workspace_resource_comments(id, item_id, author_uid, kind, body)
        VALUES (${commentId}::uuid, ${id}::uuid, ${actor.uid}, 'comment', ${body})`;
      const [row] = await tx.$queryRaw<any[]>`
        SELECT id, item_id, author_uid, kind, body, parent_id, resolved_by, resolved_at, created_at, updated_at
        FROM workspace_resource_comments WHERE id = ${commentId}::uuid`;
      const result = { itemId: id, comment: mapFileComment(row) };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.item.comment', payloadDigest, result);
      return result;
    });
  }

  async starItem(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const command = parseCommand(input, ['starred'] as const);
    if (typeof command.starred !== 'boolean') throw invalidRequest();
    const payloadDigest = sha(['item.star', id, command.starred]);
    return this.transaction(async tx => {
      const access = await this.accessToItem(tx, actor.uid, id);
      if (!access) throw permissionDenied();
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'files.item.star', payloadDigest);
      if (replay) return replay;
      if (command.starred) await tx.$executeRaw`INSERT INTO workspace_item_stars(item_id, uid) VALUES (${id}::uuid, ${actor.uid}) ON CONFLICT DO NOTHING`;
      else await tx.$executeRaw`DELETE FROM workspace_item_stars WHERE item_id = ${id}::uuid AND uid = ${actor.uid}`;
      const fresh = await this.requireItem(tx, actor, id);
      const result = await this.detailValue(tx, actor, fresh);
      await this.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'files.item.star', payloadDigest, result);
      return result;
    });
  }

  async trashItem(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const command = parseCommand(input, [] as const);
    const payloadDigest = sha(['item.trash', id]);
    return this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'files.item.trash', payloadDigest);
      if (replay) return replay;
      const access = await this.accessToItem(tx, actor.uid, id);
      if (!access || !access.workspaceAccess || access.role === 'viewer' || access.item.workspace_id !== actor.workspaceId) throw permissionDenied();
      if (access.item.trashed_at) throw conflict('already_trashed', 'This item is already in Trash.');
      const token = randomUUID();
      await tx.$executeRaw`
        WITH RECURSIVE subtree AS (
          SELECT id FROM workspace_items WHERE id = ${id}::uuid
          UNION ALL SELECT c.id FROM workspace_items c JOIN subtree s ON c.parent_id = s.id
        )
        UPDATE workspace_items SET trashed_at = clock_timestamp(), trashed_by = ${actor.uid}, trash_token = ${token}::uuid,
          updated_by = ${actor.uid}, updated_at = clock_timestamp()
        WHERE id IN (SELECT id FROM subtree)`;
      const result = { id, trashed: true };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.item.trash', payloadDigest, result);
      return result;
    });
  }

  async restoreItem(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const command = parseCommand(input, [] as const);
    const payloadDigest = sha(['item.restore', id]);
    return this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'files.item.restore', payloadDigest);
      if (replay) return replay;
      const access = await this.accessToItem(tx, actor.uid, id);
      if (!access || !access.workspaceAccess || access.role === 'viewer' || access.item.workspace_id !== actor.workspaceId) throw permissionDenied();
      if (!access.item.trashed_at) throw conflict('not_trashed', 'This item is not in Trash.');
      const token = access.item.trash_token;
      if (access.item.parent_id) {
        const [parent] = await tx.$queryRaw<{ trashed_at: Date | null }[]>`SELECT trashed_at FROM workspace_items WHERE id = ${access.item.parent_id}::uuid`;
        if (!parent || parent.trashed_at) await tx.$executeRaw`UPDATE workspace_items SET parent_id = NULL WHERE id = ${id}::uuid`;
      }
      if (token) await tx.$executeRaw`
        UPDATE workspace_items SET trashed_at = NULL, trashed_by = NULL, trash_token = NULL,
          updated_by = ${actor.uid}, updated_at = clock_timestamp() WHERE trash_token = ${token}::uuid`;
      else await tx.$executeRaw`
        UPDATE workspace_items SET trashed_at = NULL, trashed_by = NULL, trash_token = NULL,
          updated_by = ${actor.uid}, updated_at = clock_timestamp() WHERE id = ${id}::uuid`;
      const fresh = await this.requireItem(tx, actor, id);
      const result = await this.detailValue(tx, actor, fresh);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.item.restore', payloadDigest, result);
      return result;
    });
  }

  async deleteItem(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const command = parseCommand(input, [] as const);
    const payloadDigest = sha(['item.delete', id]);
    return this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'files.item.delete', payloadDigest);
      if (replay) return replay;
      const access = await this.accessToItem(tx, actor.uid, id);
      if (!access || !access.workspaceAccess || access.role === 'viewer' || access.item.workspace_id !== actor.workspaceId || !access.item.trashed_at) throw permissionDenied();
      const token = access.item.trash_token;
      if (token) await tx.$executeRaw`DELETE FROM workspace_items WHERE trash_token = ${token}::uuid`;
      else await tx.$executeRaw`DELETE FROM workspace_items WHERE id = ${id}::uuid`;
      const result = { id, deleted: true };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.item.delete', payloadDigest, result);
      return result;
    });
  }

  async restoreVersion(actor: Actor, itemId: string, revisionValue: unknown, input: unknown) {
    const id = fileId(itemId);
    const revision = revisionNumber(revisionValue);
    const command = parseCommand(input, [] as const);
    const payloadDigest = sha(['item.version.restore', id, revision]);
    return this.transaction(async tx => {
      const access = await this.lockItemForEdit(tx, actor, id);
      if (access.item.kind !== 'file') throw invalidRequest('Folders do not have file versions.');
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'files.item.version.restore', payloadDigest);
      if (replay) return replay;
      const [source] = await tx.$queryRaw<RevisionRow[]>`
        SELECT * FROM workspace_item_revisions WHERE item_id = ${id}::uuid AND revision = ${revision}`;
      if (!source) throw workspaceFileMissing();
      const nextRevision = access.item.current_revision + 1;
      await tx.$executeRaw`
        UPDATE workspace_items SET mime_type = ${source.mime_type}, size_bytes = ${source.size_bytes}, digest = ${source.digest},
          storage_key = ${source.storage_key}, current_revision = ${nextRevision}, updated_by = ${actor.uid}, updated_at = clock_timestamp()
        WHERE id = ${id}::uuid`;
      await tx.$executeRaw`
        INSERT INTO workspace_item_revisions(id, item_id, revision, kind, name, mime_type, size_bytes, digest, storage_key, created_by)
        VALUES (${randomUUID()}::uuid, ${id}::uuid, ${nextRevision}, 'file', ${access.item.name}, ${source.mime_type},
          ${source.size_bytes}, ${source.digest}, ${source.storage_key}, ${actor.uid})`;
      const fresh = await this.requireItem(tx, actor, id);
      const result = await this.detailValue(tx, actor, fresh);
      await this.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'files.item.version.restore', payloadDigest, result);
      return result;
    });
  }

  async shares(actor: Actor, itemId: string) {
    const id = fileId(itemId);
    return this.transaction(async tx => {
      const access = await this.requireItem(tx, actor, id);
      if (!access.workspaceAccess || access.role === 'viewer') throw permissionDenied();
      return { itemId: id, shares: await this.activeShares(tx, id) };
    });
  }

  async addShare(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const command = parseCommand(input, ['email', 'capability'] as const);
    const recipientEmail = email(command.email);
    const permission = capability(command.capability);
    const payloadDigest = sha(['item.share', id, recipientEmail, permission]);
    let recipient: { uid: string; email: string };
    try {
      const user = await this.admin.getAuth().getUserByEmail(recipientEmail);
      if (!user.uid || !user.email || !user.emailVerified) throw Error();
      recipient = { uid: user.uid, email: user.email.toLowerCase() };
    } catch {
      throw new NotFoundException({ code: 'recipient_unavailable', message: 'No verified Visionary account matches that email.' });
    }
    return this.transaction(async tx => {
      const access = await this.lockItemForEdit(tx, actor, id, false);
      if (access.item.trashed_at) throw workspaceFileMissing();
      if (recipient.uid === actor.uid) throw invalidRequest('You already own this item.');
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'files.item.share', payloadDigest);
      if (replay) return replay;
      const [person] = await tx.$queryRaw<{ uid: string }[]>`SELECT uid FROM persons WHERE uid = ${recipient.uid} FOR SHARE`;
      if (!person) throw new NotFoundException({ code: 'recipient_unavailable', message: 'No verified Visionary account matches that email.' });
      await tx.$queryRaw`SELECT id FROM workspace_item_shares WHERE item_id = ${id}::uuid AND recipient_uid = ${recipient.uid} FOR UPDATE`;
      const [existing] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM workspace_item_shares WHERE item_id = ${id}::uuid AND recipient_uid = ${recipient.uid} AND revoked_at IS NULL LIMIT 1`;
      if (existing) {
        await tx.$executeRaw`UPDATE workspace_item_shares SET capability = ${permission} WHERE id = ${existing.id}::uuid`;
      } else {
        await tx.$executeRaw`
          INSERT INTO workspace_item_shares(id, item_id, recipient_uid, recipient_email, capability, created_by)
          VALUES (${randomUUID()}::uuid, ${id}::uuid, ${recipient.uid}, ${recipient.email}, ${permission}, ${actor.uid})`;
      }
      const result = { itemId: id, shares: await this.activeShares(tx, id) };
      await this.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'files.item.share', payloadDigest, result);
      return result;
    });
  }

  async revokeShare(actor: Actor, itemId: string, shareIdValue: unknown, input: unknown) {
    const id = fileId(itemId);
    const shareId = fileId(shareIdValue);
    const command = parseCommand(input, [] as const);
    const payloadDigest = sha(['item.share.revoke', id, shareId]);
    return this.transaction(async tx => {
      const access = await this.lockItemForEdit(tx, actor, id, false);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'files.item.share.revoke', payloadDigest);
      if (replay) return replay;
      const resultRows = await tx.$queryRaw<{ id: string }[]>`
        UPDATE workspace_item_shares SET revoked_at = clock_timestamp(), revoked_by = ${actor.uid}
        WHERE id = ${shareId}::uuid AND item_id = ${id}::uuid AND revoked_at IS NULL RETURNING id`;
      if (!resultRows.length) throw workspaceFileMissing();
      const result = { itemId: id, shares: await this.activeShares(tx, id) };
      await this.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'files.item.share.revoke', payloadDigest, result);
      return result;
    });
  }

  async links(actor: Actor, itemId: string) {
    const id = fileId(itemId);
    return this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      const access = await this.requireItem(tx, actor, id);
      if (!access.workspaceAccess || access.role === 'viewer' || access.item.workspace_id !== actor.workspaceId) throw permissionDenied();
      return { itemId: id, links: await this.activeLinks(tx, id) };
    });
  }

  async createLink(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const command = parseCommand(input, ['capability', 'expiresInHours'] as const);
    const permission = capability(command.capability);
    const hours = linkExpiryHours(command.expiresInHours);
    const payloadDigest = sha(['item.link.create', id, permission, hours]);
    const token = linkTokenFor(actor.uid, command.commandId);
    const tokenHash = createHash('sha256').update(token).digest('hex');
    return this.transaction(async tx => {
      const access = await this.lockItemForEdit(tx, actor, id, false);
      if (access.item.trashed_at) throw workspaceFileMissing();
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'files.item.link.create', payloadDigest);
      if (replay) {
        const [row] = await tx.$queryRaw<LinkRow[]>`SELECT * FROM workspace_item_links WHERE id = ${replay.link.id}::uuid`;
        return { itemId: id, link: row ? mapLink(row) : replay.link, url: linkPath(token) };
      }
      const linkId = randomUUID();
      const expiresAt = hours === null ? null : new Date(Date.now() + hours * 3600 * 1000);
      await tx.$executeRaw`
        INSERT INTO workspace_item_links(id, item_id, token_hash, capability, expires_at, created_by)
        VALUES (${linkId}::uuid, ${id}::uuid, ${tokenHash}, ${permission}, ${expiresAt}, ${actor.uid})`;
      const [row] = await tx.$queryRaw<LinkRow[]>`SELECT * FROM workspace_item_links WHERE id = ${linkId}::uuid`;
      const result = { itemId: id, link: mapLink(row) };
      await this.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'files.item.link.create', payloadDigest, result);
      return { ...result, url: linkPath(token) };
    });
  }

  async revokeLink(actor: Actor, itemId: string, linkIdValue: unknown, input: unknown) {
    const id = fileId(itemId);
    const linkId = fileId(linkIdValue);
    const command = parseCommand(input, [] as const);
    const payloadDigest = sha(['item.link.revoke', id, linkId]);
    return this.transaction(async tx => {
      const access = await this.lockItemForEdit(tx, actor, id, false);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'files.item.link.revoke', payloadDigest);
      if (replay) return replay;
      const changed = await tx.$queryRaw<{ id: string }[]>`
        UPDATE workspace_item_links SET revoked_at = clock_timestamp(), revoked_by = ${actor.uid}
        WHERE id = ${linkId}::uuid AND item_id = ${id}::uuid AND revoked_at IS NULL RETURNING id`;
      if (!changed.length) throw workspaceFileMissing();
      await tx.$executeRaw`
        UPDATE workspace_item_shares SET revoked_at = clock_timestamp(), revoked_by = ${actor.uid}
        WHERE link_id = ${linkId}::uuid AND item_id = ${id}::uuid AND revoked_at IS NULL`;
      const result = { itemId: id, links: await this.activeLinks(tx, id) };
      await this.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'files.item.link.revoke', payloadDigest, result);
      return result;
    });
  }

  async redeemLink(actor: Actor, input: unknown) {
    const command = parseCommand(input, ['token'] as const);
    const token = linkToken(command.token);
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const payloadDigest = sha(['link.redeem', tokenHash]);
    let recipient: { uid: string; email: string };
    try {
      const user = await this.admin.getAuth().getUser(actor.uid);
      if (!user.uid || !user.email || !user.emailVerified) throw Error();
      recipient = { uid: user.uid, email: user.email.toLowerCase() };
    } catch {
      throw new NotFoundException({ code: 'recipient_unavailable', message: 'No verified Visionary account matches that email.' });
    }
    return this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'files.link.redeem', payloadDigest);
      if (replay) return replay;
      const [link] = await tx.$queryRaw<LinkRow[]>`
        SELECT * FROM workspace_item_links WHERE token_hash = ${tokenHash} FOR UPDATE`;
      if (!link || link.revoked_at) throw workspaceLinkUnavailable();
      if (link.expires_at && new Date(link.expires_at).getTime() <= Date.now()) throw workspaceLinkUnavailable();
      if (await this.treeHasTrash(tx, link.item_id)) throw workspaceLinkUnavailable();
      const existingAccess = await this.accessToItem(tx, actor.uid, link.item_id);
      if (existingAccess?.workspaceAccess) {
        const result = await this.detailValue(tx, actor, existingAccess);
        await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.link.redeem', payloadDigest, result);
        return result;
      }
      const [person] = await tx.$queryRaw<{ uid: string }[]>`SELECT uid FROM persons WHERE uid = ${recipient.uid} FOR SHARE`;
      if (!person) throw new NotFoundException({ code: 'recipient_unavailable', message: 'No verified Visionary account matches that email.' });
      await tx.$queryRaw`SELECT id FROM workspace_item_shares WHERE item_id = ${link.item_id}::uuid AND recipient_uid = ${recipient.uid} FOR UPDATE`;
      const [existing] = await tx.$queryRaw<{ id: string; capability: string }[]>`
        SELECT id, capability FROM workspace_item_shares
        WHERE item_id = ${link.item_id}::uuid AND recipient_uid = ${recipient.uid} AND revoked_at IS NULL LIMIT 1`;
      if (existing) {
        const next = link.capability === 'editor' ? 'editor' : existing.capability;
        if (next !== existing.capability) {
          await tx.$executeRaw`UPDATE workspace_item_shares SET capability = ${next} WHERE id = ${existing.id}::uuid`;
        }
      } else {
        await tx.$executeRaw`
          INSERT INTO workspace_item_shares(id, item_id, recipient_uid, recipient_email, capability, link_id, created_by)
          VALUES (${randomUUID()}::uuid, ${link.item_id}::uuid, ${recipient.uid}, ${recipient.email},
            ${link.capability}, ${link.id}::uuid, ${link.created_by})`;
      }
      const access = await this.accessToItem(tx, actor.uid, link.item_id);
      if (!access) throw workspaceLinkUnavailable();
      const result = await this.detailValue(tx, actor, access);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.link.redeem', payloadDigest, result);
      return result;
    });
  }

  async content(actor: Actor, itemId: string, versionValue: unknown, download: boolean) {
    const id = fileId(itemId);
    const requested = versionValue === undefined || versionValue === null || versionValue === '' ? null : revisionNumber(versionValue);
    const { bytes, mimeType, name } = await this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      const access = await this.requireItem(tx, actor, id);
      if (access.item.kind === 'folder') throw invalidRequest('Folders do not have file contents.');
      let mime = access.item.mime_type;
      let storageKey = access.item.storage_key;
      let name = access.item.name;
      if (requested && requested !== access.item.current_revision) {
        const [rev] = await tx.$queryRaw<RevisionRow[]>`
          SELECT * FROM workspace_item_revisions WHERE item_id = ${id}::uuid AND revision = ${requested}`;
        if (!rev || !rev.storage_key) throw workspaceFileMissing();
        mime = rev.mime_type; storageKey = rev.storage_key; name = rev.name;
      }
      if (!storageKey) throw workspaceFileMissing();
      return { bytes: await this.storage.read(storageKey), mimeType: mime || 'application/octet-stream', name, download };
    });
    const info = mimeDetails(mimeType);
    return { bytes, mimeType, name, inline: !download && info && info.preview !== 'none', preview: info?.preview || 'none' };
  }

  async beginUpload(actor: Actor, input: unknown) {
    const command = parseCommand(input, ['name', 'declaredType', 'declaredSize', 'expectedDigest', 'parentId', 'targetItemId'] as const);
    const name = workspaceName(command.name);
    const info = allowedFileType(name, command.declaredType);
    if (!info) throw invalidRequest('This file type is not supported yet.');
    const size = declaredSize(command.declaredSize);
    const digest = fileDigest(command.expectedDigest);
    const parentId = optionalParent(command.parentId);
    const targetItemId = optionalParent(command.targetItemId);
    if (parentId && targetItemId) throw invalidRequest('Choose where to place the file.');
    const payloadDigest = sha(['upload.begin', name, info.mime, size, digest, parentId, targetItemId]);
    return this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'files.upload.begin', payloadDigest);
      if (replay) return replay;
      if (targetItemId) {
        const access = await this.accessToItem(tx, actor.uid, targetItemId);
        if (!access || !access.workspaceAccess || access.role === 'viewer' || access.item.trashed_at ||
            access.item.kind !== 'file' || access.item.workspace_id !== actor.workspaceId) throw workspaceFileMissing();
      } else if (parentId) {
        const parent = await this.accessToItem(tx, actor.uid, parentId);
        if (!parent || !parent.workspaceAccess || parent.role === 'viewer' || parent.item.kind !== 'folder' ||
            parent.item.trashed_at || parent.item.workspace_id !== actor.workspaceId) throw workspaceFileMissing();
      }
      const used = await this.usageBytes(tx, actor.workspaceId);
      const [target] = targetItemId ? await tx.$queryRaw<{ size_bytes: number }[]>`SELECT size_bytes FROM workspace_items WHERE id = ${targetItemId}::uuid` : [];
      const projected = used + size - (target?.size_bytes || 0);
      if (projected > WORKSPACE_FILES_QUOTA_BYTES) throw conflict('storage_quota', 'This workspace does not have enough storage left.');
      await tx.$executeRaw`DELETE FROM workspace_file_uploads WHERE uid = ${actor.uid} AND expires_at < clock_timestamp()`;
      const uploadId = randomUUID();
      const expires = new Date(Date.now() + 60 * 60 * 1000);
      await tx.$executeRaw`
        INSERT INTO workspace_file_uploads(id, uid, workspace_id, parent_id, target_item_id, name, declared_type,
          declared_size, bytes_received, chunk_bytes, expected_digest, state, expires_at)
        VALUES (${uploadId}::uuid, ${actor.uid}, ${actor.workspaceId}, ${parentId}::uuid, ${targetItemId}::uuid,
          ${name}, ${info.mime}, ${size}, 0, ${WORKSPACE_FILE_CHUNK_BYTES}, ${digest}, 'uploading', ${expires})`;
      const [row] = await tx.$queryRaw<UploadRow[]>`SELECT * FROM workspace_file_uploads WHERE id = ${uploadId}::uuid`;
      const result = mapUpload(row);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.upload.begin', payloadDigest, result);
      return result;
    });
  }

  private async uploadRow(tx: Tx, actor: Actor, uploadId: string, lock = false) {
    const id = fileId(uploadId);
    const rows = await tx.$queryRaw<UploadRow[]>`
      SELECT * FROM workspace_file_uploads WHERE id = ${id}::uuid AND uid = ${actor.uid} AND workspace_id = ${actor.workspaceId}
      ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`;
    const row = rows[0];
    if (!row) throw workspaceFileMissing();
    if (row.state === 'uploading' && row.expires_at.getTime() < Date.now()) throw conflict('upload_expired', 'This upload expired. Start the upload again.');
    return row;
  }
  async uploadProgress(actor: Actor, uploadId: string) {
    return this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      return mapUpload(await this.uploadRow(tx, actor, uploadId));
    });
  }
  async appendUpload(actor: Actor, uploadId: string, offsetValue: number, bytes: Buffer) {
    const id = fileId(uploadId);
    if (!Number.isSafeInteger(offsetValue) || offsetValue < 0) throw invalidRequest('Invalid upload offset.');
    const progress = await this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const row = await this.uploadRow(tx, actor, id, true);
      if (row.state !== 'uploading') throw conflict('upload_state', 'This upload is no longer accepting parts.');
      const expected = Math.min(row.chunk_bytes, row.declared_size - offsetValue);
      if (offsetValue !== row.bytes_received || bytes.length !== expected) throw conflict('upload_offset', 'Check the upload progress and continue.');
      return { row, expected };
    });
    await this.storage.appendChunk(id, offsetValue, bytes);
    return this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const row = await this.uploadRow(tx, actor, id, true);
      if (row.bytes_received !== offsetValue || row.state !== 'uploading') throw conflict('upload_offset', 'Check the upload progress and continue.');
      const next = offsetValue + bytes.length;
      await tx.$executeRaw`
        UPDATE workspace_file_uploads SET bytes_received = ${next}, updated_at = clock_timestamp() WHERE id = ${id}::uuid`;
      const [fresh] = await tx.$queryRaw<UploadRow[]>`SELECT * FROM workspace_file_uploads WHERE id = ${id}::uuid`;
      return mapUpload(fresh);
    });
  }
  async cancelUpload(actor: Actor, uploadId: string, input: unknown) {
    const id = fileId(uploadId);
    const command = parseCommand(input, [] as const);
    const result = await this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const row = await this.uploadRow(tx, actor, id, true);
      if (row.state === 'completed') throw conflict('upload_state', 'This upload already finished.');
      await tx.$executeRaw`UPDATE workspace_file_uploads SET state = 'cancelled', updated_at = clock_timestamp() WHERE id = ${id}::uuid`;
      const [fresh] = await tx.$queryRaw<UploadRow[]>`SELECT * FROM workspace_file_uploads WHERE id = ${id}::uuid`;
      return mapUpload(fresh);
    });
    await this.storage.discardUpload(id).catch(() => undefined);
    return result;
  }
  async completeUpload(actor: Actor, uploadId: string, input: unknown) {
    const id = fileId(uploadId);
    const command = parseCommand(input, [] as const);
    const payloadDigest = sha(['upload.complete', id]);
    let cleanup = false;
    try {
      const result = await this.transaction(async tx => {
        await this.lockWorkspaceWrite(tx, actor);
        const replay = await this.replayCommand(tx, actor.uid, command.commandId, 'files.upload.complete', payloadDigest);
        if (replay) return replay;
        const row = await this.uploadRow(tx, actor, id, true);
        if (row.state !== 'uploading') throw conflict('upload_state', 'This upload is no longer active.');
        if (row.bytes_received !== row.declared_size) throw conflict('upload_incomplete', 'Upload every part before finishing.');
        if (row.target_item_id) {
          const target = await this.accessToItem(tx, actor.uid, row.target_item_id);
          if (!target || !target.workspaceAccess || target.role === 'viewer' || target.item.trashed_at ||
              target.item.kind !== 'file' || target.item.workspace_id !== actor.workspaceId) throw workspaceFileMissing();
        } else if (row.parent_id) {
          const parent = await this.accessToItem(tx, actor.uid, row.parent_id);
          if (!parent || !parent.workspaceAccess || parent.role === 'viewer' || parent.item.kind !== 'folder' ||
              parent.item.trashed_at || parent.item.workspace_id !== actor.workspaceId) throw workspaceFileMissing();
        }
        const bytes = await this.storage.readUpload(id);
        if (bytes.length !== row.declared_size) throw conflict('upload_incomplete', 'Upload every part before finishing.');
        const actualDigest = createHash('sha256').update(bytes).digest('hex');
        if (actualDigest !== row.expected_digest) throw conflict('upload_changed', 'The file changed while uploading. Start again.');
        verifyFileBytes(row.declared_type, bytes);
        const storageKey = await this.storage.promote(id, actualDigest);
        cleanup = true;
        const [workspace] = await tx.$queryRaw<{ uid: string }[]>`SELECT uid FROM workspaces WHERE id = ${actor.workspaceId}`;
        let itemId: string;
        if (row.target_item_id) {
          itemId = row.target_item_id;
          const [current] = await tx.$queryRaw<{ current_revision: number; name: string }[]>`
            SELECT current_revision, name FROM workspace_items WHERE id = ${itemId}::uuid FOR UPDATE`;
          if (!current) throw workspaceFileMissing();
          const nextRevision = current.current_revision + 1;
          await tx.$executeRaw`
            UPDATE workspace_items SET mime_type = ${row.declared_type}, size_bytes = ${row.declared_size}, digest = ${actualDigest},
              storage_key = ${storageKey}, current_revision = ${nextRevision}, updated_by = ${actor.uid}, updated_at = clock_timestamp()
            WHERE id = ${itemId}::uuid`;
          await tx.$executeRaw`
            INSERT INTO workspace_item_revisions(id, item_id, revision, kind, name, mime_type, size_bytes, digest, storage_key, created_by)
            VALUES (${randomUUID()}::uuid, ${itemId}::uuid, ${nextRevision}, 'file', ${current.name}, ${row.declared_type},
              ${row.declared_size}, ${actualDigest}, ${storageKey}, ${actor.uid})`;
        } else {
          itemId = randomUUID();
          await tx.$executeRaw`
            INSERT INTO workspace_items(id, owner_uid, workspace_id, parent_id, kind, name, mime_type, size_bytes,
              current_revision, digest, storage_key, created_by, updated_by)
            VALUES (${itemId}::uuid, ${workspace.uid}, ${actor.workspaceId}, ${row.parent_id}::uuid, 'file', ${row.name},
              ${row.declared_type}, ${row.declared_size}, 1, ${actualDigest}, ${storageKey}, ${actor.uid}, ${actor.uid})`;
          await tx.$executeRaw`
            INSERT INTO workspace_item_revisions(id, item_id, revision, kind, name, mime_type, size_bytes, digest, storage_key, created_by)
            VALUES (${randomUUID()}::uuid, ${itemId}::uuid, 1, 'file', ${row.name}, ${row.declared_type},
              ${row.declared_size}, ${actualDigest}, ${storageKey}, ${actor.uid})`;
        }
        await tx.$executeRaw`DELETE FROM workspace_file_uploads WHERE id = ${id}::uuid`;
        const access = await this.requireItem(tx, actor, itemId);
        const result = await this.detailValue(tx, actor, access);
        await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.upload.complete', payloadDigest, result);
        return result;
      }, 20000);
      if (cleanup) await this.storage.discardUpload(id).catch(() => undefined);
      return result;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw unavailable();
    }
  }

}

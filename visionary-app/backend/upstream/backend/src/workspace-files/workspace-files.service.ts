import { BadRequestException, HttpException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { FirebaseAdminService } from '../auth/firebase/firebase-admin.service';
import { fileScope, lockWorkspaceWriteScope } from '../file/file-store.sql';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import {
  WORKSPACE_FILE_CHUNK_BYTES,
  allowedFileType, capability, declaredSize, digest as fileDigest, email, fileDescription, fileId, folderColor, linkExpiryHours, linkToken,
  mimeDetails, nextCursor, optionalParent, parseCommand, parseListQuery, parseSearchRequest, parseVersionRestore, recipientEmails, revisionNumber, verifyFileBytes,
  workspaceFileConflict, workspaceFileMissing, workspaceFilesUnavailable, workspaceLinkUnavailable, workspaceName,
} from './workspace-files.contract';
import { actionableFileRequests, eligibleRecipient, incomingWorkspaceFiles, liveFileShare, managedFileShare, validFileOwner } from './workspace-files.access';
import { WorkspaceFileStorage } from './workspace-files.storage';
import {
  abandonedOriginal, expireUploads, protectOriginal, publishedOriginal, queueDeletedOriginals, recoverOne, trackParts,
} from './workspace-files.cleanup';
import { fileUsage, reserveFileBytes, retainedFiles } from './workspace-files.usage';
import { destinationFingerprint, inspectMove } from './workspace-files.move';
import { descendantOf, FileSearch, folderPath, searchPredicates } from './workspace-files.search';

import { fileAnchorBlock, parseFileAnchor, readFileAnchor } from './workspace-files.anchor';
import { checkProtectedBranch, hasProtectedHistory, historyChanged, parseVersionChange, protectionKind, removeVersion, reviewVersions } from './workspace-files.history';

type Tx = Prisma.TransactionClient;
type Actor = { uid: string; workspaceId: string };
type Grant = ReturnType<typeof capability>;
type Role = 'owner' | Grant;
const strength = { viewer: 1, commenter: 2, editor: 3, owner: 4 } as const;
const edits = (role: Role) => strength[role] >= strength.editor;
type Source = { kind: 'workspace' | 'direct' | 'folder' | 'link'; itemId: string; name: string; viaLink: boolean; expiresAt?: string };
type Incoming = { capability: Grant; source_id: string; source_name: string; via_link: boolean; parent_visible: boolean; expires_at: Date | null };
type Recipient = { uid: string; email: string };
type PendingRequest = { id: string; item_id: string; recipient_uid: string; recipient_email: string; capability: Grant; created_at: Date };
type ItemRow = {
  id: string; owner_uid: string; workspace_id: string; parent_id: string | null; kind: string; name: string;
  mime_type: string | null; size_bytes: number; current_revision: number; digest: string | null; storage_key: string | null;
  trashed_at: Date | null; trashed_by: string | null; trash_token: string | null; origin_kind: string | null;
  origin_id: string | null; color: string | null; description: string; opened_at?: Date | null; created_by: string; updated_by: string; created_at: Date; updated_at: Date;
};
type RevisionRow = {
  id: string; item_id: string; revision: number; kind: string; name: string; mime_type: string | null;
  size_bytes: number; digest: string | null; storage_key: string | null; created_by: string; created_at: Date;
};
type ShareRow = {
  id: string; item_id: string; recipient_uid: string; recipient_email: string; capability: Grant; source_name: string; active: boolean;
  link_id: string | null; created_by: string; created_at: Date; revoked_at: Date | null; deadline: Date | null; expired: boolean;
};
type LinkRow = {
  id: string; item_id: string; token_hash: string; capability: string; expires_at: Date | null;
  created_by: string; created_at: Date; revoked_at: Date | null; revoked_by: string | null;
};
type UploadRow = {
  id: string; uid: string; workspace_id: string; parent_id: string | null; target_item_id: string | null; target_revision: number | null; name: string;
  declared_type: string; declared_size: number; bytes_received: number; chunk_bytes: number; expected_digest: string;
  state: string; expires_at: Date; created_at: Date; updated_at: Date;
};
type Access = { item: ItemRow; role: Role; workspaceAccess: boolean; source: Source };

const textExcerpt = (bytes: Buffer) =>
  new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, 65536), { stream: bytes.length > 65536 });

const iso = (value: Date | string) => value instanceof Date ? value.toISOString() : new Date(value).toISOString();
const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const unavailable = () => new ServiceUnavailableException({ code: 'files_unavailable', message: 'Files could not be reached. Try again.' });
const permissionDenied = () => new NotFoundException({ code: 'file_unavailable', message: 'This file or folder is no longer available.' });
const recipientsUnavailable = () => new NotFoundException({
  code: 'recipient_unavailable', message: 'Check that everyone has a verified Visionary account eligible for sharing.',
});
const invalidRequest = (message = 'Check the file details and try again.') => new BadRequestException(message);
const conflict = (code: string, message: string) => workspaceFileConflict(code, message);
const TRASH_RETENTION_DAYS = 30;
const TRASH_RETENTION_MS = TRASH_RETENTION_DAYS * 86400000;
const invalidExpiry = () => new BadRequestException({
  code: 'invalid_share_expiry', message: 'Choose a future time within 365 days.',
});
const shareChanged = () => conflict('share_changed', 'This permission has changed. Review the latest access.');
const linkChanged = () => conflict('link_changed', 'This link changed. Review the latest link settings.');
// The wire value is an absolute instant with milliseconds. Keep it fixed
// across time zones and retries. A null deadline means the link never expires.
function linkExpiryInstant(value: unknown): Date | null {
  if (value === null) return null;
  if (typeof value !== 'string' || value.length !== 24 || !Number.isFinite(Date.parse(value))
    || new Date(value).toISOString() !== value) throw invalidExpiry();
  return new Date(value);
}
function namedShare<T extends 'email' | 'emails'>(input: unknown, key: T) {
  const timed = Boolean(input && typeof input === 'object' && 'expiresAt' in input);
  const fields: (T | 'capability' | 'expiresAt')[] = [key, 'capability'];
  if (timed) fields.push('expiresAt');
  const command = parseCommand(input, fields);
  return { ...command, expiry: timed ? linkExpiryInstant(command.expiresAt) : undefined };
}
async function requireFutureExpiry(tx: Tx, expiry: Date | null | undefined) {
  if (!expiry) return;
  const [check] = await tx.$queryRaw<{ valid: boolean }[]>`
    SELECT ${expiry}::timestamptz > clock_timestamp()
      AND ${expiry}::timestamptz <= clock_timestamp() + interval '8760 hours' AS valid`;
  if (!check.valid) throw invalidExpiry();
}
function trashExpired(trashedAt: Date | string | null | undefined, now = Date.now()) {
  return Boolean(trashedAt) && new Date(trashedAt).getTime() + TRASH_RETENTION_MS <= now;
}

// Lists expose millisecond timestamps. A restore and a second trip to Trash
// must never reuse the same public version, even within one clock tick.
const nextTrashChange = Prisma.sql`GREATEST(clock_timestamp(), updated_at + interval '1 millisecond')`;

function trashCommand(action: 'trash' | 'restore' | 'delete', id: string, input: unknown) {
  const has = (key: string) => Boolean(input && typeof input === 'object' && key in input);
  const withUndo = action === 'trash' && has('withUndo');
  const withToken = action === 'restore' && has('trashToken');
  const guarded = has('expectedUpdatedAt');
  const fields: ('withUndo' | 'trashToken' | 'expectedUpdatedAt')[] = [];
  if (withUndo) fields.push('withUndo');
  if (withToken) fields.push('trashToken');
  if (guarded) fields.push('expectedUpdatedAt');
  const { commandId, withUndo: undo, trashToken, expectedUpdatedAt } = parseCommand(input, fields);
  if (withUndo && undo !== true) throw invalidRequest();
  // Preserve previous receipt hashes and distinguish a timestamp from an
  // undo token. Reusing a command ID with either guard changed must fail.
  const payloadDigest = sha([`item.${action}`, id, ...(withUndo ? [true] : []), ...(withToken ? [trashToken] : []),
    ...(guarded ? ['expectedUpdatedAt', expectedUpdatedAt] : [])]);
  return { action, commandId, withUndo, withToken, trashToken, guarded, expectedUpdatedAt, payloadDigest };
}

function localDateFilter(zone: string, query: ReturnType<typeof parseListQuery>) {
  const today = Prisma.sql`(statement_timestamp() AT TIME ZONE ${zone})::date`;
  let start: Prisma.Sql | null = null, until: Prisma.Sql | null = null;
  if (query.date === 'year') {
    start = Prisma.sql`date_trunc('year', ${today}::timestamp)`;
    until = Prisma.sql`(${start} + interval '1 year')`;
  } else if (query.date === 'yesterday') {
    start = Prisma.sql`(${today} - 1)`;
    until = today;
  } else if (query.date === 'any' || query.date === 'custom') {
    if (query.from) start = Prisma.sql`${query.from}::date`;
    if (query.to) until = Prisma.sql`(${query.to}::date + 1)`;
  } else {
    const previous = { today: 0, '7days': 6, '30days': 29, '90days': 89 }[query.date];
    start = Prisma.sql`(${today} - ${previous}::int)`;
    until = Prisma.sql`(${today} + 1)`;
  }
  // A transition can repeat midnight or skip it entirely. Compare the local
  // wall time of each instant, with a coarse UTC range on the indexed column
  // to limit conversions to potential matches across all IANA offsets.
  const local = Prisma.sql`(i.updated_at AT TIME ZONE ${zone})`;
  const lower = start ? Prisma.sql`
    AND i.updated_at >= (${start}::timestamp AT TIME ZONE 'UTC') - interval '24 hours'
    AND ${local} >= ${start}` : Prisma.empty;
  const upper = until ? Prisma.sql`
    AND i.updated_at < (${until}::timestamp AT TIME ZONE 'UTC') + interval '24 hours'
    AND ${local} < ${until}` : Prisma.empty;
  return Prisma.sql`${lower} ${upper}`;
}

function mapItem(row: ItemRow, extras: { starred?: boolean; capability?: Role; shared?: boolean } = {}) {
  const info = mimeDetails(row.mime_type);
  const trashedAt = row.trashed_at ? new Date(row.trashed_at) : null;
  const purgeAt = trashedAt ? new Date(trashedAt.getTime() + TRASH_RETENTION_MS) : null;
  return {
    id: row.id, kind: row.kind, name: row.name, mimeType: row.mime_type || null, sizeBytes: row.size_bytes,
    revision: row.current_revision, digest: row.digest || null, updatedAt: iso(row.updated_at), createdAt: iso(row.created_at),
    createdBy: row.created_by, updatedBy: row.updated_by, ownerUid: row.owner_uid, workspaceId: row.workspace_id,
    parentId: row.parent_id, trashedAt: trashedAt ? iso(trashedAt) : null, trashedBy: row.trashed_by || null,
    trashPurgeAt: purgeAt ? iso(purgeAt) : null,
    trashDaysRemaining: purgeAt ? Math.max(0, Math.ceil((purgeAt.getTime() - Date.now()) / 86400000)) : null,
    originKind: row.origin_kind || null, originId: row.origin_id || null,
    color: row.color || null, description: row.description || '', openedAt: row.opened_at ? iso(row.opened_at) : null,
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
function mapShare(row: ShareRow, itemId: string, effectiveCapability: Grant | null) {
  return {
    id: row.id, recipientUid: row.recipient_uid, recipientEmail: row.recipient_email, capability: row.capability,
    inherited: row.item_id !== itemId, sourceItemId: row.item_id, sourceName: row.source_name, effectiveCapability, active: row.active,
    viaLink: Boolean(row.link_id), createdBy: row.created_by, createdAt: iso(row.created_at),
    expiresAt: row.deadline ? iso(row.deadline) : null, expired: row.expired,
  };
}
function mapLink(row: LinkRow) {
  const expires = row.expires_at ? new Date(row.expires_at).getTime() : null;
  const expired = expires !== null && expires <= Date.now();
  const revoked = Boolean(row.revoked_at);
  return {
    id: row.id, itemId: row.item_id, capability: row.capability, expiresAt: row.expires_at ? iso(row.expires_at) : null,
    createdBy: row.created_by, createdAt: iso(row.created_at), expired, revoked,
    revokedAt: row.revoked_at ? iso(row.revoked_at) : null,
    state: revoked ? 'revoked' : expired ? 'expired' : 'active',
    active: !revoked && !expired,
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
  const anchor = row.parent_id ? null : readFileAnchor(row.block_id);
  return {
    id: row.id, itemId: row.item_id, authorUid: row.author_uid, kind: row.kind, body: row.body,
    ...(anchor && { anchor }),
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
    case 'audio': return Prisma.sql`i.kind = 'file' AND i.mime_type LIKE 'audio/%'`;
    case 'video': return Prisma.sql`i.kind = 'file' AND i.mime_type LIKE 'video/%'`;
    case 'text': return Prisma.sql`i.kind = 'file' AND i.mime_type IN ('text/plain','text/markdown','text/csv','application/json')`;
    case 'archive': return Prisma.sql`i.kind = 'file' AND i.mime_type = 'application/zip'`;
    case 'other': return Prisma.sql`i.kind = 'file' AND (i.mime_type IS NULL OR i.mime_type NOT IN (
      'application/pdf','image/png','image/jpeg','image/webp','audio/mpeg','audio/wav','video/mp4','video/webm','text/plain','text/markdown','text/csv','application/json','application/zip'))`;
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
  metadataEnabled() {
    return this.config.get('DATA_WORKSPACE_FILES_METADATA_ENABLED') !== 'false'
      && this.config.get('DATA_WORKSPACE_APPS_ENABLED') !== 'false';
  }
  private requireStorage() {
    if (!this.enabled()) throw workspaceFilesUnavailable();
  }

  private async transaction<T>(perform: (tx: Tx) => Promise<T>, timeout = 12000) {
    if (!this.enabled() && !this.metadataEnabled()) throw workspaceFilesUnavailable();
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

  private async workspaceRole(tx: Tx, uid: string, workspace: string): Promise<{ ownerUid: string; role: Role; personalOwner: boolean } | null> {
    const [row] = await tx.$queryRaw<{ owner_uid: string; role: string | null; allowed: boolean; personal: boolean }[]>`
      SELECT w.uid AS owner_uid, w."isPersonal" AS personal, m.role::text AS role,
        (${fileScope(Prisma.sql`${uid}`, Prisma.sql`${workspace}::text`)}) AS allowed
      FROM workspaces w
      LEFT JOIN workspace_memberships m ON m."workspaceId" = w.id AND m.uid = ${uid}
      WHERE w.id = ${workspace}`;
    if (!row || !row.allowed) return null;
    if (row.owner_uid === uid || row.role === 'ADMIN')
      return { ownerUid: row.owner_uid, role: 'owner', personalOwner: row.owner_uid === uid && row.personal };
    if (row.role === 'MEMBER') return { ownerUid: row.owner_uid, role: 'editor', personalOwner: false };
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
    if (!role || !edits(role.role)) throw permissionDenied();
    return role;
  }

  private async personalOwner(tx: Tx, actor: Actor) {
    const [row] = await tx.$queryRaw<{ allowed: boolean }[]>`
      SELECT ${validFileOwner(Prisma.sql`${actor.uid}`, Prisma.sql`${actor.workspaceId}::text`)} AS allowed`;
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
  private async accessToItem(tx: Tx, actor: Actor, itemId: string): Promise<Access | null> {
    const [item] = await tx.$queryRaw<ItemRow[]>`
      SELECT i.*, o.opened_at FROM workspace_items i
      LEFT JOIN workspace_file_opens o ON o.item_id = i.id AND o.uid = ${actor.uid} WHERE i.id = ${itemId}::uuid`;
    if (!item) return null;
    if (item.kind === 'shortcut' && !item.trashed_at) {
      if (!item.origin_id || item.origin_kind !== 'shortcut') return null;
      const [target] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM workspace_items WHERE id::text = ${item.origin_id} AND kind <> 'shortcut' AND trashed_at IS NULL`;
      if (!target || !await this.accessToItem(tx, actor, target.id)) return null;
    }
    if (item.workspace_id === actor.workspaceId) {
      const membership = await this.workspaceRole(tx, actor.uid, item.workspace_id);
      if (!membership) return null;
      if (trashExpired(item.trashed_at) && (membership.role !== 'owner' ||
          !await hasProtectedHistory(tx, actor.workspaceId, item.id, item.trash_token))) return null;
      return { item, role: membership.role, workspaceAccess: true,
        source: { kind: 'workspace', itemId, name: item.name, viaLink: false } };
    }
    if (item.trashed_at) return null;
    const [grant] = await tx.$queryRaw<Incoming[]>`
      SELECT * FROM (${incomingWorkspaceFiles(Prisma.sql`${actor.uid}`, Prisma.sql`${actor.workspaceId}`)}) incoming
      WHERE incoming.item_id = ${itemId}::uuid`;
    if (!grant || await this.treeHasTrash(tx, itemId)) return null;
    return {
      item: grant.parent_visible ? item : { ...item, parent_id: null }, role: grant.capability, workspaceAccess: false,
      source: { kind: grant.source_id !== itemId ? 'folder' : grant.via_link ? 'link' : 'direct',
        itemId: grant.source_id, name: grant.source_name, viaLink: grant.via_link,
        ...(grant.expires_at && { expiresAt: iso(grant.expires_at) }) },
    };
  }
  private async requireItem(tx: Tx, actor: Actor, itemId: string) {
    const access = await this.accessToItem(tx, actor, itemId);
    if (!access) throw permissionDenied();
    return access;
  }

  // Acquire locks in a stable order, including the source owner for incoming
  // edits. A grant downgrade, move or trash is serialized with the mutation.
  private async lockPeople(tx: Tx, first: string, second: string) {
    await tx.$queryRaw`SELECT uid FROM persons WHERE uid IN (${first}, ${second}) ORDER BY uid FOR UPDATE`;
  }
  private async lockItemForEdit(tx: Tx, actor: Actor, itemId: string, allowShareEditor = true, allowComment = false) {
    const allowed = (access: Access) => !access.item.trashed_at &&
      (edits(access.role) || (allowComment && access.role === 'commenter')) &&
      (allowShareEditor || (access.workspaceAccess && access.role === 'owner'));
    const initial = await this.requireItem(tx, actor, itemId);
    if (!allowed(initial)) throw permissionDenied();
    if (!initial.workspaceAccess) await this.lockPeople(tx, actor.uid, initial.item.owner_uid);
    await this.lockWorkspaceWrite(tx, actor);
    const fresh = await this.requireItem(tx, actor, itemId);
    if (!allowed(fresh)) throw permissionDenied();
    return fresh;
  }
  private async breadcrumbs(tx: Tx, actor: Actor, access: Access) {
    const crumbs: { id: string; name: string }[] = [];
    let parentId = access.item.parent_id;
    let guard = 0;
    while (parentId && guard++ < 64) {
      const parent = await this.accessToItem(tx, actor, parentId);
      if (!parent || parent.item.workspace_id !== access.item.workspace_id) break;
      crumbs.unshift({ id: parent.item.id, name: parent.item.name });
      parentId = parent.item.parent_id;
    }
    return crumbs;
  }
  private async starredSet(tx: Tx, uid: string, ids: string[]) {
    if (!ids.length) return new Set<string>();
    const rows = await tx.$queryRaw<{ item_id: string }[]>`
      SELECT item_id FROM workspace_item_stars WHERE uid = ${uid} AND item_id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))})`;
    return new Set(rows.map(row => row.item_id));
  }
  private async replayCommand(tx: Tx, actor: Actor, workspace: string, command: string, kind: string, payloadDigest: string) {
    const { uid } = actor;
    const [prior] = await tx.$queryRaw<{ uid: string; workspace_id: string; kind: string; status: string; payload_digest: string; result_json: any }[]>`
      SELECT uid, "workspaceId" AS workspace_id, kind, status::text AS status, "payloadDigest" AS payload_digest, "resultJson" AS result_json
      FROM command_results WHERE "commandId" = ${commandKey(uid, command)}`;
    if (!prior) return null;
    if (prior.uid !== uid || prior.workspace_id !== workspace || prior.kind !== kind || prior.status !== 'COMMITTED' || prior.payload_digest !== payloadDigest)
      throw conflict('command_conflict', 'This action was already used for different details.');
    // A receipt proves a command ran, never that its old capability, content
    // or collaborators may still be disclosed to this caller.
    if (prior.result_json?.item?.id) {
      const access = await this.requireItem(tx, actor, fileId(prior.result_json.item.id));
      return this.detailValue(tx, actor, access);
    }
    return prior.result_json;
  }
  private async recordCommand(tx: Tx, uid: string, workspace: string, command: string, kind: string, payloadDigest: string, result: unknown) {
    const receipt = result && typeof result === 'object' && 'item' in result && typeof result.item === 'object' &&
      result.item && 'id' in result.item ? { item: { id: result.item.id } } : result;
    await tx.$executeRaw`
      INSERT INTO command_results(id, uid, "workspaceId", "commandId", kind, "payloadDigest", status, "committedAt", "resultJson")
      VALUES (${randomUUID()}, ${uid}, ${workspace}, ${commandKey(uid, command)}, ${kind}, ${payloadDigest}, 'COMMITTED', CURRENT_TIMESTAMP, ${JSON.stringify(receipt)}::jsonb)`;
  }
  private async versions(tx: Tx, itemId: string, currentRevision: number) {
    const rows = await tx.$queryRaw<RevisionRow[]>`
      SELECT * FROM workspace_item_revisions WHERE item_id = ${itemId}::uuid ORDER BY revision DESC LIMIT 60`;
    return rows.map(row => mapRevision(row, row.revision === currentRevision));
  }
  private async activeShares(tx: Tx, itemId: string) {
    const rows = await tx.$queryRaw<ShareRow[]>`
      WITH RECURSIVE chain AS (
        SELECT id, parent_id, workspace_id, owner_uid, name FROM workspace_items WHERE id = ${itemId}::uuid
        UNION ALL
        SELECT p.id, p.parent_id, p.workspace_id, p.owner_uid, p.name FROM workspace_items p
        JOIN chain c ON p.id = c.parent_id AND p.workspace_id = c.workspace_id
      )
      SELECT s.*, c.name AS source_name,
        COALESCE(s.expires_at, l.expires_at) AS deadline,
        COALESCE(s.expires_at <= clock_timestamp(), FALSE) AS expired,
        (${eligibleRecipient(Prisma.sql`c.owner_uid`, Prisma.sql`s.recipient_uid`, Prisma.sql`s.link_id IS NOT NULL`)}) AS active
      FROM chain c JOIN workspace_item_shares s ON s.item_id = c.id
      LEFT JOIN workspace_item_links l ON l.id = s.link_id
      WHERE ${managedFileShare}
      ORDER BY (s.item_id = ${itemId}::uuid) DESC, s.created_at ASC, s.id ASC`;
    const strongest = new Map<string, Grant>();
    for (const row of rows) {
      if (row.expired) row.active = false;
      if (!row.active) continue;
      const previous = strongest.get(row.recipient_uid);
      if (!previous || strength[row.capability] > strength[previous]) strongest.set(row.recipient_uid, row.capability);
    }
    return rows.map(row => mapShare(row, itemId, strongest.get(row.recipient_uid) ?? null));
  }
  private async sharingState(tx: Tx, itemId: string) {
    const requests = await tx.$queryRaw<PendingRequest[]>`
      SELECT * FROM (${actionableFileRequests(Prisma.sql`${itemId}::uuid`)}) pending ORDER BY created_at, id`;
    return { itemId, canExpireDirectShares: true, shares: await this.activeShares(tx, itemId),
      requests: requests.map(row => ({ id: row.id, recipientEmail: row.recipient_email,
        capability: row.capability, createdAt: iso(row.created_at) })) };
  }
  private async activeLinks(tx: Tx, itemId: string) {
    const rows = await tx.$queryRaw<LinkRow[]>`
      SELECT * FROM workspace_item_links WHERE item_id = ${itemId}::uuid
      ORDER BY (revoked_at IS NULL) DESC, created_at DESC, id DESC LIMIT 20`;
    return rows.map(mapLink);
  }
  private async detailValue(tx: Tx, actor: Actor, access: Access) {
    const starred = await this.starredSet(tx, actor.uid, [access.item.id]);
    const canEdit = edits(access.role);
    const versions = canEdit ? await this.versions(tx, access.item.id, access.item.current_revision) : [];
    const canManage = access.workspaceAccess && access.role === 'owner';
    const canShare = canManage && !access.item.trashed_at && await this.personalOwner(tx, actor);
    return {
      item: mapItem(access.item, { starred: starred.has(access.item.id), capability: access.role, shared: !access.workspaceAccess }),
      breadcrumbs: await this.breadcrumbs(tx, actor, access),
      versions,
      accessSource: access.source,
      ...(canShare ? await this.sharingState(tx, access.item.id) : {}),
      capabilities: {
        edit: canEdit && !access.item.trashed_at, share: canShare,
        comment: access.role !== 'viewer' && !access.item.trashed_at, history: canEdit,
        trash: access.workspaceAccess && canEdit && !access.item.trashed_at, restore: access.workspaceAccess && Boolean(access.item.trashed_at),
        ...(this.ownsFileHistory(actor, access) && { manageVersions: true }),
        deleteForever: canManage && Boolean(access.item.trashed_at),
        duplicate: !access.item.trashed_at && ['file', 'folder'].includes(access.item.kind),
      },
    };
  }

  // Database and browser time zone data can differ. Cache only the database
  // catalog for this runtime binding, never user input or current UTC offsets.
  private databaseZones?: ReadonlySet<string>;
  private async listZone(tx: Tx, { name, canonical }: { name: string; canonical: string }) {
    if (!this.databaseZones) {
      const zones = await tx.$queryRaw<{ name: string }[]>`SELECT name FROM pg_catalog.pg_timezone_names`;
      this.databaseZones = new Set(zones.map(zone => zone.name));
    }
    if (this.databaseZones.has(name)) return name;
    if (this.databaseZones.has(canonical)) return canonical;
    throw invalidRequest('Choose a supported time zone.');
  }

  private async removeTrashRoot(tx: Tx, workspaceId: string, actorUid: string, id: string, token: string | null) {
    // Detach independently trashed children before removing this branch so
    // they keep their own retention deadline and can still be restored.
    await tx.$executeRaw`
      WITH RECURSIVE removing AS (
        SELECT id FROM workspace_items WHERE id = ${id}::uuid AND workspace_id = ${workspaceId}
        UNION ALL
        SELECT i.id FROM workspace_items i JOIN removing r ON i.parent_id = r.id
        WHERE i.workspace_id = ${workspaceId} AND i.trash_token = ${token}::uuid
      )
      UPDATE workspace_items SET parent_id = NULL, updated_by = ${actorUid}, updated_at = ${nextTrashChange}
        WHERE parent_id IN (SELECT id FROM removing) AND id NOT IN (SELECT id FROM removing)`;
    await checkProtectedBranch(tx, workspaceId, id);
    await queueDeletedOriginals(tx, id, workspaceId);
    await tx.$executeRaw`DELETE FROM workspace_items WHERE id = ${id}::uuid AND workspace_id = ${workspaceId}`;
  }

  // Bin entries are permanently removed once they have spent 30 days in Bin.
  // Runs inside the caller's transaction so cleanup receipts stay atomic.
  private async purgeExpiredTrash(tx: Tx, workspaceId: string, actorUid: string) {
    const roots = await tx.$queryRaw<{ id: string; trash_token: string | null }[]>`
      SELECT i.id, i.trash_token FROM workspace_items i
      WHERE i.workspace_id = ${workspaceId} AND i.trashed_at IS NOT NULL
        AND i.trashed_at <= clock_timestamp() - interval '30 days'
        AND (i.parent_id IS NULL OR NOT EXISTS (
          SELECT 1 FROM workspace_items p WHERE p.id = i.parent_id
            AND p.trashed_at IS NOT NULL AND p.trash_token = i.trash_token))
      ORDER BY i.id FOR UPDATE SKIP LOCKED`;
    let purged = 0;
    for (const root of roots) {
      if (await hasProtectedHistory(tx, workspaceId, root.id, root.trash_token)) continue;
      await this.removeTrashRoot(tx, workspaceId, actorUid, root.id, root.trash_token);
      purged++;
    }
    return purged;
  }

  async list(actor: Actor, rawQuery: Record<string, unknown>, childrenOnly = false) {
    return this.readList(actor, parseListQuery(rawQuery), childrenOnly);
  }

  async search(actor: Actor, input: unknown) {
    const { query, people, recursive, starred, paths, title } = parseSearchRequest(input);
    const addresses = [...new Set(Object.values(people).filter(value => value !== 'me'))];
    const users = new Map([['me', actor.uid]]);
    if (addresses.length) {
      // No directory autocomplete. Resolve only explicit addresses, after
      // workspace admission, outside the transaction used to read items.
      await this.transaction(tx => this.requireWorkspaceRead(tx, actor));
      try {
        const records = await this.admin.getAuth().getUsers(addresses.map(email => ({ email })));
        for (const user of records.users) {
          const address = user.email?.toLowerCase();
          if (!address || !addresses.includes(address) || !user.emailVerified || user.disabled || !user.uid) continue;
          users.set(address, users.has(address) ? '' : user.uid);
        }
      } catch { throw unavailable(); }
    }
    const resolved: FileSearch['people'] = {};
    let unresolved = false;
    for (const [key, address] of Object.entries(people)) {
      const uid = users.get(address);
      if (!uid) unresolved = true;
      else resolved[key as keyof typeof resolved] = uid;
    }
    const page = await this.readList(actor, query, false, { recursive, starred, paths, title, people: resolved, unresolved });
    return { ...page, searchVersion: 1 };
  }

  private async readList(actor: Actor, query: ReturnType<typeof parseListQuery>, childrenOnly: boolean, search?: FileSearch) {
    const { page, purged } = await this.transaction(async tx => {
      const membership = await this.requireWorkspaceRead(tx, actor);
      const purged = await this.purgeExpiredTrash(tx, actor.workspaceId, actor.uid);
      const own = Prisma.sql`i.workspace_id = ${actor.workspaceId}`;
      const visible = Prisma.sql`(i.workspace_id = ${actor.workspaceId} OR incoming.item_id IS NOT NULL)`;
      let where: Prisma.Sql;
      let folderAccess: Access | null = null;
      if (query.parentId && query.view !== 'starred' && query.view !== 'trash') {
        folderAccess = await this.requireItem(tx, actor, query.parentId);
        if (folderAccess.item.kind !== 'folder' || folderAccess.item.trashed_at) throw permissionDenied();
        if (!childrenOnly && !folderAccess.workspaceAccess && query.view !== 'shared') throw permissionDenied();
        where = Prisma.sql`${visible} AND i.workspace_id = ${folderAccess.item.workspace_id}
          AND i.trashed_at IS NULL AND ${search?.recursive
            ? descendantOf(folderAccess.item.workspace_id, query.parentId)
            : Prisma.sql`i.parent_id = ${query.parentId}::uuid`}`;
      } else if (query.view === 'requests') {
        // Only the owner of the active personal workspace can resolve
        // requests. No incoming grant or membership can confer this right.
        where = Prisma.sql`${own} AND i.owner_uid = ${actor.uid} AND i.trashed_at IS NULL
          AND EXISTS (${actionableFileRequests(Prisma.sql`i.id`)})`;
      } else if (query.view === 'shared') {
        where = Prisma.sql`incoming.item_id IS NOT NULL AND i.trashed_at IS NULL`;
        if (!search && !query.search && query.type === 'all') where = Prisma.sql`${where} AND incoming.direct`;
      } else if (query.view === 'starred') {
        where = Prisma.sql`${visible} AND i.trashed_at IS NULL
          AND EXISTS (SELECT 1 FROM workspace_item_stars st WHERE st.item_id = i.id AND st.uid = ${actor.uid})`;
      } else if (query.view === 'storage') {
        where = Prisma.sql`${own} AND i.trashed_at IS NULL AND i.kind = 'file'`;
      } else if (query.view === 'trash') {
        where = Prisma.sql`${own} AND i.trashed_at IS NOT NULL AND (i.parent_id IS NULL OR NOT EXISTS (
          SELECT 1 FROM workspace_items p WHERE p.id = i.parent_id AND p.trashed_at IS NOT NULL AND p.trash_token = i.trash_token))`;
      } else if (query.view === 'home' || query.view === 'recent') {
        where = Prisma.sql`${visible} AND i.trashed_at IS NULL`;
      } else {
        where = Prisma.sql`${own} AND i.trashed_at IS NULL ${search?.recursive ? Prisma.empty : Prisma.sql`AND i.parent_id IS NULL`}`;
      }
      where = Prisma.sql`${where} AND i.kind NOT IN ('tasklist', 'site', 'research')`;
      // Preferences are personal and never authority. Apply them before
      // pagination in the affected root list only. Search and explicit
      // navigation always use the underlying permission checks.
      if (!search && !query.parentId && !query.search) {
        const suggestions = query.view === 'home' && query.type === 'all' && query.date === 'any'
          && query.owner === 'any' && !query.from && !query.to;
        if (suggestions || query.view === 'shared') {
          const area = suggestions ? 'suggestions' : 'shared';
          where = Prisma.sql`${where} AND NOT EXISTS (
            SELECT 1 FROM workspace_file_dismissals d
            WHERE d.uid = ${actor.uid} AND d.workspace_id = ${actor.workspaceId}
              AND d.area = ${area} AND d.item_id = i.id)`;
        }
      }
      if (query.view === 'recent') where = Prisma.sql`${where} AND o.opened_at IS NOT NULL`;
      if (query.view !== 'trash') where = Prisma.sql`${where} AND (i.kind <> 'shortcut' OR EXISTS (
        SELECT 1 FROM workspace_items t WHERE t.id::text = i.origin_id AND t.trashed_at IS NULL AND
          (t.workspace_id = ${actor.workspaceId} OR EXISTS (SELECT 1 FROM available target WHERE target.item_id = t.id))))`;
      if (query.type !== 'all') {
        const predicate = typePredicate(query.type);
        if (!predicate) throw invalidRequest();
        where = Prisma.sql`${where} AND ${predicate}`;
      }
      if (query.timeZone && (query.date !== 'any' || query.from || query.to)) {
        const zone = await this.listZone(tx, query.timeZone);
        where = Prisma.sql`${where} ${localDateFilter(zone, query)}`;
      }
      // Clients that omit a zone retain the existing database-time filters.
      else if (query.date === 'today') where = Prisma.sql`${where} AND i.updated_at >= date_trunc('day', clock_timestamp())`;
      else if (query.date === 'yesterday') where = Prisma.sql`${where} AND i.updated_at >= CURRENT_DATE - 1 AND i.updated_at < CURRENT_DATE`;
      else if (query.date === '7days') where = Prisma.sql`${where} AND i.updated_at >= clock_timestamp() - interval '7 days'`;
      else if (query.date === '30days') where = Prisma.sql`${where} AND i.updated_at >= clock_timestamp() - interval '30 days'`;
      else if (query.date === '90days') where = Prisma.sql`${where} AND i.updated_at >= CURRENT_DATE - 89 AND i.updated_at < CURRENT_DATE + 1`;
      else if (query.date === 'year') where = Prisma.sql`${where} AND i.updated_at >= date_trunc('year', clock_timestamp())`;
      else if (query.date === 'custom' || query.from || query.to) {
        if (query.from) where = Prisma.sql`${where} AND i.updated_at >= ${query.from}::date`;
        if (query.to) where = Prisma.sql`${where} AND i.updated_at < (${query.to}::date + interval '1 day')`;
      }
      if (search) where = Prisma.sql`${where} ${searchPredicates(actor, membership.personalOwner, search)}`;
      if (query.owner === 'me') where = Prisma.sql`${where} AND i.owner_uid = ${actor.uid}`;
      else if (query.owner === 'others') where = Prisma.sql`${where} AND i.owner_uid <> ${actor.uid}`;
      if (search?.title) where = Prisma.sql`${where} AND position(lower(${search.title}) in lower(i.name)) > 0`;
      if (query.search) {
        const pattern = likePattern(query.search);
        const nameMatch = Prisma.sql`lower(i.name) LIKE lower(${pattern}) ESCAPE '\\'`;
        const match = query.scope === 'name' ? nameMatch : Prisma.sql`${nameMatch}
          OR lower(i.description) LIKE lower(${pattern}) ESCAPE '\\'
          OR EXISTS (SELECT 1 FROM workspace_file_search indexed WHERE indexed.item_id = i.id
            AND indexed.revision = i.current_revision AND lower(indexed.excerpt) LIKE lower(${pattern}) ESCAPE '\\')`;
        where = Prisma.sql`${where} AND (${match})`;
      }
      const storage = query.view === 'storage';
      const lastEvent = query.view === 'recent' ? Prisma.sql`o.opened_at`
        : query.view === 'trash' ? Prisma.sql`i.trashed_at` : Prisma.sql`i.updated_at`;
      const size = storage ? Prisma.sql`i.size_bytes + held.history_bytes` : Prisma.sql`i.size_bytes`;
      // Rank a literal title above a prefix, then any title match, then body matches.
      // Keep a stable order across page boundaries even when many scores tie.
      const rank = Prisma.sql`CASE WHEN lower(i.name) = lower(${query.search}) THEN 4
        WHEN position(lower(${query.search}) in lower(i.name)) = 1 THEN 3
        WHEN position(lower(${query.search}) in lower(i.name)) > 1 THEN 2
        WHEN position(lower(${query.search}) in lower(i.description)) > 0 THEN 1 ELSE 0 END`;
      const order = query.sort === 'updated' ? lastEvent : query.sort === 'size' ? size
        : query.sort === 'relevance' && query.search ? rank : Prisma.sql`lower(i.name)`;
      const grouping = query.folders === 'first' ? Prisma.sql`(i.kind = 'folder') DESC,` : Prisma.empty;
      const direction = query.direction === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
      // Folder archives reject more than 400 entries rather than silently
      // downloading a partial archive. Ordinary lists remain paged at 60.
      const take = childrenOnly ? 401 : 60;
      const rows = await tx.$queryRaw<(ItemRow & Incoming & { retained_bytes: number; parent_names?: string[] })[]>`
        WITH available AS (${incomingWorkspaceFiles(Prisma.sql`${actor.uid}`, Prisma.sql`${actor.workspaceId}`)})
        SELECT i.*, incoming.capability, incoming.parent_visible, o.opened_at, ${size} AS retained_bytes
          ${search?.paths ? folderPath(actor.workspaceId) : Prisma.empty}
        FROM workspace_items i LEFT JOIN available incoming ON incoming.item_id = i.id
        ${storage ? Prisma.sql`JOIN (${retainedFiles(actor.workspaceId)}) held ON held.id = i.id` : Prisma.empty}
        LEFT JOIN workspace_file_opens o ON o.item_id = i.id AND o.uid = ${actor.uid}
        WHERE ${where} ORDER BY ${grouping} ${order} ${direction}, i.id ${direction} LIMIT ${take + 1} OFFSET ${query.after}`;
      const page = rows.slice(0, take);
      const ids = page.map(row => row.id);
      const folder = folderAccess?.item;
      if (folder) ids.push(folder.id);
      const stars = await this.starredSet(tx, actor.uid, ids);
      const items = page.map(row => {
        const shared = row.workspace_id !== actor.workspaceId;
        const mapped = mapItem(shared && !row.parent_visible ? { ...row, parent_id: null } : row, {
          starred: stars.has(row.id), capability: shared ? row.capability : membership.role, shared,
        });
        if (search?.paths) return { ...mapped, parentNames: row.parent_names };
        return storage ? { ...mapped, retainedBytes: row.retained_bytes } : mapped;
      });
      return { purged, page: {
        view: query.view, parentId: folder?.id ?? null, items, canReviewMoves: membership.personalOwner,
        ...(childrenOnly && folderAccess && folder ? { folder: mapItem(folder, {
          capability: folderAccess.role, shared: !folderAccess.workspaceAccess, starred: stars.has(folder.id),
        }) } : {}),
        breadcrumbs: folder && folderAccess ? [...await this.breadcrumbs(tx, actor, folderAccess), { id: folder.id, name: folder.name }] : [],
        direction: query.direction, scope: query.scope,
        sort: query.sort, type: query.type, date: query.date, owner: query.owner, q: query.search,
        from: query.from, to: query.to, ...(query.timeZone ? { timeZone: query.timeZone.name } : {}),
        trashRetentionDays: TRASH_RETENTION_DAYS,
        nextCursor: rows.length > take ? nextCursor(query.after + take) : null,
        usage: await fileUsage(tx, actor.workspaceId),
      } };
    });
    if (purged) await this.recoverStorage();
    return page;
  }

  async activity(actor: Actor, rawQuery: Record<string, unknown> = {}) {
    if (Object.keys(rawQuery).some(key => key !== 'after')) throw invalidRequest();
    const { after } = parseListQuery(rawQuery);
    const take = 40;
    return this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      const rows = await tx.$queryRaw<{
        command_id: string; kind: string; uid: string; at: Date; item_id: string; name: string; item_kind: string;
        mime_type: string | null; trashed_at: Date | null; size_bytes: number; color: string | null;
        origin_kind: string | null; origin_id: string | null;
      }[]>`
        SELECT cr."commandId" AS command_id, cr.kind, cr.uid, cr."committedAt"::timestamptz AS at,
          i.id AS item_id, i.name, i.kind AS item_kind, i.mime_type, i.trashed_at, i.size_bytes, i.color,
          i.origin_kind, i.origin_id
        FROM command_results cr
        JOIN workspace_items i ON i.id = CASE
          WHEN COALESCE(cr."resultJson"->'item'->>'id', cr."resultJson"->>'itemId', cr."resultJson"->>'id')
            ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          THEN COALESCE(cr."resultJson"->'item'->>'id', cr."resultJson"->>'itemId', cr."resultJson"->>'id')::uuid
          ELSE NULL END
        WHERE cr."workspaceId" = ${actor.workspaceId} AND cr.status = 'COMMITTED' AND cr."committedAt" IS NOT NULL
          AND i.workspace_id = ${actor.workspaceId} AND i.kind NOT IN ('site', 'research')
          AND cr.kind IN ('files.upload.complete', 'files.folder.create', 'files.item.rename', 'files.item.description',
            'files.item.move', 'files.item.duplicate', 'files.item.shortcut', 'files.item.color', 'files.item.trash',
            'files.item.restore', 'files.item.share', 'files.item.share.revoke', 'files.item.share.change',
            'files.item.link.create', 'files.item.link.update', 'files.item.link.revoke', 'files.item.open',
            'files.item.version.restore', 'files.item.comment')
        ORDER BY cr."committedAt" DESC, cr.id DESC LIMIT ${take + 1} OFFSET ${after}`;
      const page = rows.slice(0, take);
      const stars = await this.starredSet(tx, actor.uid, page.map(row => row.item_id));
      return {
        items: page.map(row => ({
          id: row.command_id, kind: row.kind, actorUid: row.uid, at: iso(row.at),
          item: {
            id: row.item_id, kind: row.item_kind, name: row.name, mimeType: row.mime_type || null,
            sizeBytes: row.size_bytes, color: row.color || null,
            trashedAt: row.trashed_at ? iso(row.trashed_at) : null,
            shortcutTargetId: row.item_kind === 'shortcut' && row.origin_kind === 'shortcut' && row.origin_id ? row.origin_id : null,
            previewKind: mimeDetails(row.mime_type)?.preview || 'none',
            starred: stars.has(row.item_id),
          },
        })),
        nextCursor: rows.length > take ? nextCursor(after + take) : null,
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

  async setVisibility(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const { commandId, area, hidden } = parseCommand(input, ['area', 'hidden'] as const);
    if ((area !== 'suggestions' && area !== 'shared') || typeof hidden !== 'boolean') throw invalidRequest();
    const payloadDigest = sha(['item.visibility', id, area, hidden]);
    return this.transaction(async tx => {
      // Viewers can manage their own list. Never require edit rights on the
      // original, and serialize the change with revocation and deletion.
      const initial = await this.requireItem(tx, actor, id);
      if (!initial.workspaceAccess) await this.lockPeople(tx, actor.uid, initial.item.owner_uid);
      await this.lockWorkspaceWrite(tx, actor);
      const access = await this.requireItem(tx, actor, id);
      if (access.item.trashed_at || (area === 'shared' && access.workspaceAccess) ||
          ['tasklist', 'site', 'research'].includes(access.item.kind)) throw permissionDenied();
      const replay = await this.replayCommand(tx, actor, actor.workspaceId, commandId, 'files.item.visibility', payloadDigest);
      const matching = Prisma.sql`uid = ${actor.uid} AND workspace_id = ${actor.workspaceId}
        AND area = ${area} AND item_id = ${id}::uuid`;
      if (replay) {
        // Returning the old state could undo a later decision on another device.
        const [current] = await tx.$queryRaw<{ hidden: boolean }[]>`
          SELECT EXISTS (SELECT 1 FROM workspace_file_dismissals WHERE ${matching}) AS hidden`;
        return { itemId: id, area, hidden: current.hidden };
      }
      if (hidden) {
        await tx.$executeRaw`
          INSERT INTO workspace_file_dismissals(uid, workspace_id, area, item_id)
          VALUES (${actor.uid}, ${actor.workspaceId}, ${area}, ${id}::uuid)
          ON CONFLICT (uid, workspace_id, area, item_id) DO NOTHING`;
      } else {
        await tx.$executeRaw`DELETE FROM workspace_file_dismissals WHERE ${matching}`;
      }
      const result = { itemId: id, area, hidden };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, commandId, 'files.item.visibility', payloadDigest, result);
      return result;
    });
  }

  async openItem(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const command = parseCommand(input, [] as const);
    const payloadDigest = sha(['item.open', id]);
    return this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const access = await this.requireItem(tx, actor, id);
      if (access.item.trashed_at) throw permissionDenied();
      const replay = await this.replayCommand(tx, actor, actor.workspaceId, command.commandId, 'files.item.open', payloadDigest);
      if (replay) return replay;
      // Only a deliberate new open restores an entry. Detail reads, search
      // results and replayed commands must not change a private dismissal.
      await tx.$executeRaw`
        DELETE FROM workspace_file_dismissals
        WHERE uid = ${actor.uid} AND workspace_id = ${actor.workspaceId} AND item_id = ${id}::uuid`;
      await tx.$executeRaw`
        INSERT INTO workspace_file_opens(item_id, uid) VALUES (${id}::uuid, ${actor.uid})
        ON CONFLICT (item_id, uid) DO UPDATE SET opened_at = clock_timestamp()`;
      const result = await this.detailValue(tx, actor, await this.requireItem(tx, actor, id));
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.item.open', payloadDigest, result);
      return result;
    });
  }

  async children(actor: Actor, folderId: string, rawQuery: Record<string, unknown>) {
    if (Object.keys(rawQuery).some(key => !['sort', 'direction', 'after'].includes(key))) throw invalidRequest();
    return this.list(actor, { ...rawQuery, parentId: fileId(folderId), view: 'my' }, true);
  }

  // A folder may grant access through any ancestor. Snapshot the grants and
  // unexpired links, including dormant grants that could become eligible again.
  // Never send recipient IDs, addresses, link secrets or other private metadata
  // to the destination picker.
  private async folderAudiences(tx: Tx, workspaceId: string, folders: string[]) {
    const result = new Map<string, { fingerprint: string; people: number; links: number; role: Grant }>();
    if (!folders.length) return result;
    const rows = await tx.$queryRaw<{ root: string; grants: { id: string; who: string | null; role: Grant; expiry: string | null }[] }[]>`
      WITH RECURSIVE chain AS (
        SELECT id AS root, id, parent_id FROM workspace_items
        WHERE id = ANY(${folders}::uuid[]) AND workspace_id = ${workspaceId} AND kind = 'folder' AND trashed_at IS NULL
        UNION
        SELECT c.root, p.id, p.parent_id FROM chain c JOIN workspace_items p ON p.id = c.parent_id
        WHERE p.workspace_id = ${workspaceId} AND p.trashed_at IS NULL
      ), access_paths AS (
        SELECT c.root, s.id, s.recipient_uid AS who, s.capability, s.expires_at FROM chain c
        JOIN workspace_item_shares s ON s.item_id = c.id LEFT JOIN workspace_item_links l ON l.id = s.link_id
        WHERE ${liveFileShare}
        UNION ALL
        SELECT c.root, l.id, NULL, l.capability, NULL FROM chain c JOIN workspace_item_links l ON l.item_id = c.id
        WHERE l.revoked_at IS NULL AND (l.expires_at IS NULL OR l.expires_at > clock_timestamp())
      )
      SELECT root, jsonb_agg(jsonb_build_object('id',id,'who',who,'role',capability,'expiry',expires_at) ORDER BY id) AS grants
      FROM access_paths GROUP BY root`;
    for (const { root, grants } of rows) {
      const role = grants.reduce<Grant>((max, grant) => strength[max] > strength[grant.role] ? max : grant.role, 'viewer');
      result.set(root, { fingerprint: destinationFingerprint(root, grants),
        people: new Set(grants.map(grant => grant.who).filter(Boolean)).size,
        links: grants.filter(grant => !grant.who).length, role });
    }
    return result;
  }

  async folders(actor: Actor, rawQuery: Record<string, unknown> = {}) {
    if (Object.keys(rawQuery).some(key => key !== 'after')) throw invalidRequest();
    const { after } = parseListQuery(rawQuery);
    const take = 200;
    return this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      const page = await tx.$queryRaw<{ id: string; name: string; parent_id: string | null; color: string | null }[]>`
        SELECT id, name, parent_id, color FROM workspace_items
        WHERE workspace_id = ${actor.workspaceId} AND kind = 'folder' AND trashed_at IS NULL
        ORDER BY lower(name), id LIMIT ${take + 1} OFFSET ${after}`;
      const rows = page.slice(0, take);
      const starred = await this.starredSet(tx, actor.uid, rows.map(row => row.id));
      const audiences = await this.folderAudiences(tx, actor.workspaceId, rows.map(row => row.id));
      return { items: rows.map(row => ({
        id: row.id, name: row.name, audience: audiences.get(row.id) || null, parentId: row.parent_id, color: row.color || null, starred: starred.has(row.id),
      })), nextCursor: page.length > take ? nextCursor(after + take) : null };
    });
  }

  async createFolder(actor: Actor, input: unknown) {
    const command = parseCommand(input, ['name', 'parentId'] as const);
    const name = workspaceName(command.name);
    const parentId = optionalParent(command.parentId);
    const payloadDigest = sha(['folder.create', name, parentId]);
    return this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const replay = await this.replayCommand(tx, actor, actor.workspaceId, command.commandId, 'files.folder.create', payloadDigest);
      if (replay) return replay;
      if (parentId) {
        const parent = await this.accessToItem(tx, actor, parentId);
        if (!parent || !parent.workspaceAccess || !edits(parent.role) || parent.item.kind !== 'folder' ||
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
    const guarded = Boolean(input && typeof input === 'object' && 'expectedUpdatedAt' in input);
    const command = parseCommand(input, guarded ? ['name','expectedUpdatedAt'] as const : ['name'] as const);
    const name = workspaceName(command.name);
    const payloadDigest = sha(['item.rename', id, name, ...(guarded ? [command.expectedUpdatedAt] : [])]);
    return this.transaction(async tx => {
      const access = await this.lockItemForEdit(tx, actor, id);
      const replay = await this.replayCommand(tx, actor, access.item.workspace_id, command.commandId, 'files.item.rename', payloadDigest);
      if (replay) return replay;
      if (guarded && iso(access.item.updated_at) !== command.expectedUpdatedAt) throw conflict('item_changed', 'This item changed. Review the latest details.');
      await tx.$executeRaw`UPDATE workspace_items SET name = ${name}, updated_by = ${actor.uid}, updated_at = clock_timestamp() WHERE id = ${id}::uuid`;
      // Keep the native title in the same transaction as File metadata. As
      // with an app rename, this does not create a new content revision.
      const { nativeKindToApp, taskListKind, renameNativeContent, safeJson } = await import('../workspace-apps/workspace-apps.contract');
      if (Object.prototype.hasOwnProperty.call(nativeKindToApp, access.item.kind) || access.item.kind === taskListKind) {
        const [doc] = await tx.$queryRaw<{ app: string; content: unknown }[]>`
          SELECT app, content FROM workspace_native_documents WHERE item_id = ${id}::uuid FOR UPDATE`;
        if (doc) {
          const current = safeJson<unknown>(doc.content, null);
          if (!current || typeof current !== 'object' || Array.isArray(current)) throw unavailable();
          const renamed = renameNativeContent(current, name, doc.app);
          await tx.$executeRaw`
            UPDATE workspace_native_documents SET content = ${JSON.stringify(renamed)}::jsonb,
              updated_by = ${actor.uid}, updated_at = clock_timestamp() WHERE item_id = ${id}::uuid`;
        }
      }
      const fresh = await this.requireItem(tx, actor, id);
      const result = await this.detailValue(tx, actor, fresh);
      await this.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'files.item.rename', payloadDigest, result);
      return result;
    });
  }

  async setDescription(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const guarded = Boolean(input && typeof input === 'object' && 'expectedDescription' in input);
    const command = parseCommand(input, guarded ? ['description', 'expectedDescription'] as const : ['description'] as const);
    const previous = guarded ? fileDescription(command.expectedDescription) : undefined;
    const description = fileDescription(command.description);
    const payloadDigest = sha(['item.description', id, description, ...(guarded ? [previous] : [])]);
    return this.transaction(async tx => {
      const access = await this.lockItemForEdit(tx, actor, id);
      const replay = await this.replayCommand(tx, actor, access.item.workspace_id, command.commandId, 'files.item.description', payloadDigest);
      if (replay) return replay;
      if (guarded && previous !== access.item.description) throw conflict('description_changed', 'Review the latest description before saving.');
      await tx.$executeRaw`
        UPDATE workspace_items SET description = ${description}, updated_by = ${actor.uid}, updated_at = clock_timestamp()
        WHERE id = ${id}::uuid`;
      const result = await this.detailValue(tx, actor, await this.requireItem(tx, actor, id));
      await this.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'files.item.description', payloadDigest, result);
      return result;
    });
  }

  private async moveDestination(tx: Tx, actor: Actor, source: ItemRow, parentId: string | null) {
    if (!parentId) return;
    const parent = await this.requireItem(tx, actor, parentId);
    if (!parent.workspaceAccess || !edits(parent.role) || parent.item.kind !== 'folder' ||
        parent.item.trashed_at || parent.item.workspace_id !== actor.workspaceId) throw workspaceFileMissing();
    if (source.kind !== 'folder') return;
    const [cycle] = await tx.$queryRaw<{ cycle: boolean }[]>`
      WITH RECURSIVE ancestors AS (
        SELECT id, parent_id FROM workspace_items WHERE id = ${parentId}::uuid
        UNION SELECT p.id, p.parent_id FROM workspace_items p JOIN ancestors a ON a.parent_id = p.id
        WHERE p.workspace_id = ${actor.workspaceId}
      ) SELECT EXISTS (SELECT 1 FROM ancestors WHERE id = ${source.id}::uuid) AS cycle`;
    if (cycle?.cycle) throw conflict('folder_cycle', 'A folder cannot be moved inside itself.');
  }

  async moveReview(actor: Actor, itemId: string, rawQuery: Record<string, unknown> = {}) {
    if (Object.keys(rawQuery).some(key => key !== 'parentId')) throw invalidRequest();
    const id = fileId(itemId);
    const parentId = optionalParent(rawQuery.parentId);
    return this.transaction(async tx => {
      const access = await this.sharingManager(tx, actor, id, true);
      if (access.item.owner_uid !== actor.uid) throw permissionDenied();
      await this.moveDestination(tx, actor, access.item, parentId);
      return inspectMove(tx, actor, access.item, parentId);
    });
  }

  async moveItem(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const reviewed = Boolean(input && typeof input === 'object' && 'sourceAudience' in input);
    const guarded = Boolean(input && typeof input === 'object' && 'expectedUpdatedAt' in input);
    const command = parseCommand(input, reviewed ? ['parentId','expectedUpdatedAt','audience','sourceAudience'] as const :
      guarded ? ['parentId','expectedUpdatedAt','audience'] as const : ['parentId'] as const);
    const parentId = optionalParent(command.parentId);
    const payloadDigest = sha(['item.move', id, parentId, ...(guarded ? [command.expectedUpdatedAt, command.audience] : []),
      ...(reviewed ? [command.sourceAudience] : [])]);
    return this.transaction(async tx => {
      const membership = await this.lockWorkspaceWrite(tx, actor);
      const access = await this.requireItem(tx, actor, id);
      if (!access.workspaceAccess || !edits(access.role) || access.item.trashed_at || access.item.workspace_id !== actor.workspaceId) throw permissionDenied();
      if (reviewed && (!membership.personalOwner || access.item.owner_uid !== actor.uid)) throw permissionDenied();
      const replay = await this.replayCommand(tx, actor, actor.workspaceId, command.commandId, 'files.item.move', payloadDigest);
      if (replay) return replay;
      if (guarded && iso(access.item.updated_at) !== command.expectedUpdatedAt) throw conflict('item_changed', 'This item changed. Review the latest details.');
      await this.moveDestination(tx, actor, access.item, parentId);
      if (reviewed) {
        const latest = await inspectMove(tx, actor, access.item, parentId);
        if (latest.audience !== command.audience || latest.sourceAudience !== command.sourceAudience)
          throw conflict('audience_changed', 'Sharing or folder contents changed. Review the move again.');
      } else {
        // Older clients may still transfer private items. An omitted source
        // fingerprint must never bypass a gain, loss or downgrade, even to root.
        const parents = [access.item.parent_id, parentId].filter(Boolean);
        if (command.audience != null || (await this.folderAudiences(tx, actor.workspaceId, parents)).size)
          throw conflict('audience_changed', 'Review who will have access before moving.');
      }
      await tx.$executeRaw`UPDATE workspace_items SET parent_id = ${parentId}::uuid, updated_by = ${actor.uid}, updated_at = clock_timestamp() WHERE id = ${id}::uuid`;
      const fresh = await this.requireItem(tx, actor, id);
      const result = await this.detailValue(tx, actor, fresh);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.item.move', payloadDigest, result);
      return result;
    });
  }

  async duplicateItem(actor: Actor, itemId: string, input: unknown) {
    this.requireStorage();
    const id = fileId(itemId);
    const guarded = Boolean(input && typeof input === 'object' && 'expectedUpdatedAt' in input);
    const command = parseCommand(input, guarded ? ['parentId', 'expectedUpdatedAt', 'audience'] as const : ['parentId'] as const);
    const parentId = optionalParent(command.parentId);
    // Keep legacy private copy receipts valid. A reviewed copy binds both the
    // source version and the exact destination audience to this command.
    const payloadDigest = sha(['item.duplicate', id, parentId, ...(guarded ? [command.expectedUpdatedAt, command.audience] : [])]);
    return this.transaction(async tx => {
      const initial = await this.requireItem(tx, actor, id);
      if (!initial.workspaceAccess) await this.lockPeople(tx, actor.uid, initial.item.owner_uid);
      const { ownerUid } = await this.lockWorkspaceWrite(tx, actor);
      const access = await this.requireItem(tx, actor, id);
      if (access.item.trashed_at) throw permissionDenied();
      if (!['file', 'folder'].includes(access.item.kind)) throw invalidRequest('Open the app to make a copy of this item.');
      const replay = await this.replayCommand(tx, actor, actor.workspaceId, command.commandId, 'files.item.duplicate', payloadDigest);
      if (replay) return replay;
      if (guarded && iso(access.item.updated_at) !== command.expectedUpdatedAt)
        throw conflict('item_changed', 'This item changed. Review the latest details.');
      let audience: string | null = null;
      if (parentId) {
        const parent = await this.accessToItem(tx, actor, parentId);
        if (!parent || !parent.workspaceAccess || !edits(parent.role) || parent.item.kind !== 'folder' ||
            parent.item.trashed_at || parent.item.workspace_id !== actor.workspaceId) throw workspaceFileMissing();
        if (access.workspaceAccess && access.item.kind === 'folder') {
          const [cycle] = await tx.$queryRaw<{ cycle: boolean }[]>`
            WITH RECURSIVE ancestors AS (
              SELECT id, parent_id FROM workspace_items WHERE id = ${parentId}::uuid
              UNION SELECT p.id, p.parent_id FROM workspace_items p JOIN ancestors a ON a.parent_id = p.id
              WHERE p.workspace_id = ${actor.workspaceId}
            ) SELECT EXISTS (SELECT 1 FROM ancestors WHERE id = ${id}::uuid) AS cycle`;
          if (cycle?.cycle) throw conflict('folder_cycle', 'A folder cannot be copied inside itself.');
        }
        audience = (await this.folderAudiences(tx, actor.workspaceId, [parentId])).get(parentId)?.fingerprint ?? null;
      }
      if ((command.audience ?? null) !== audience)
        throw conflict('audience_changed', 'Review the sharing permissions of the destination before copying.');
      const rows = await tx.$queryRaw<ItemRow[]>`
        WITH RECURSIVE subtree AS (
          SELECT i.* FROM workspace_items i WHERE i.id = ${id}::uuid AND i.trashed_at IS NULL
          UNION ALL
          SELECT c.* FROM workspace_items c JOIN subtree p ON c.parent_id = p.id
          WHERE c.trashed_at IS NULL AND c.workspace_id = p.workspace_id
        ) SELECT * FROM subtree LIMIT 501`;
      const rootOld = rows.find(row => row.id === id);
      if (!rootOld) throw permissionDenied();
      if (rows.length > 500) throw invalidRequest('This folder is too large to copy at once.');
      if (rows.some(row => !['folder','file','shortcut'].includes(row.kind)))
        throw invalidRequest('Make a copy of connected items in their app before copying this folder.');
      const total = rows.reduce((sum, row) => sum + (row.kind === 'file' ? row.size_bytes : 0), 0);
      await reserveFileBytes(tx, actor.workspaceId, total);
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
        const shortcut = current.old.kind === 'shortcut';
        if (shortcut && !await this.accessToItem(tx, actor, current.old.id)) continue;
        await tx.$executeRaw`
          INSERT INTO workspace_items(id, owner_uid, workspace_id, parent_id, kind, name, mime_type, size_bytes,
            current_revision, digest, storage_key, origin_kind, origin_id, description, color, created_by, updated_by)
          VALUES (${current.nextId}::uuid, ${ownerUid}, ${actor.workspaceId}, ${current.nextParentId}::uuid, ${current.old.kind}, ${name},
            ${current.old.mime_type}, ${current.old.size_bytes}, 1, ${current.old.digest}, ${current.old.storage_key},
            ${shortcut ? 'shortcut' : 'copy'}, ${shortcut ? current.old.origin_id : current.old.id},
            ${current.old.description}, ${current.old.color}, ${actor.uid}, ${actor.uid})`;
        await tx.$executeRaw`
          INSERT INTO workspace_item_revisions(id, item_id, revision, kind, name, mime_type, size_bytes, digest, storage_key, created_by)
          VALUES (${randomUUID()}::uuid, ${current.nextId}::uuid, 1, ${current.old.kind}, ${name}, ${current.old.mime_type},
            ${current.old.size_bytes}, ${current.old.digest}, ${current.old.storage_key}, ${actor.uid})`;
        if (current.old.kind === 'file') await tx.$executeRaw`
          INSERT INTO workspace_file_search(item_id, revision, excerpt)
          SELECT ${current.nextId}::uuid, 1, excerpt FROM workspace_file_search
          WHERE item_id = ${current.old.id}::uuid AND revision = ${current.old.current_revision}`;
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
      const replay = await this.replayCommand(tx, actor, actor.workspaceId, command.commandId, 'files.item.shortcut', payloadDigest);
      if (replay) return replay;
      const access = await this.accessToItem(tx, actor, id);
      if (!access || access.item.trashed_at || ['shortcut', 'tasklist'].includes(access.item.kind)) throw workspaceFileMissing();
      if (parentId) {
        const parent = await this.accessToItem(tx, actor, parentId);
        if (!parent || !parent.workspaceAccess || !edits(parent.role) || parent.item.kind !== 'folder' ||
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
      const replay = await this.replayCommand(tx, actor, access.item.workspace_id, command.commandId, 'files.item.color', payloadDigest);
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
        SELECT id, item_id, author_uid, CASE WHEN ${access.item.kind} = 'file' THEN block_id END AS block_id,
          kind, body, parent_id, resolved_by, resolved_at, created_at, updated_at
        FROM workspace_resource_comments WHERE item_id = ${id}::uuid ORDER BY created_at ASC LIMIT 200`;
      const canComment = !access.item.trashed_at && access.role !== 'viewer';
      const preview = mimeDetails(access.item.mime_type || '')?.preview;
      return { itemId: id, canComment, comments: rows.map(mapFileComment),
        ...(canComment && access.item.kind === 'file' && (preview === 'image' || preview === 'pdf')
          && { anchorRevision: access.item.current_revision }) };
    });
    return result;
  }

  async addComment(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const replying = Boolean(input && typeof input === 'object' && 'parentId' in input);
    const anchored = Boolean(input && typeof input === 'object' && 'anchor' in input);
    const command = parseCommand(input, replying ? ['body', 'parentId'] as const
      : anchored ? ['body', 'anchor'] as const : ['body'] as const);
    const anchor = anchored ? parseFileAnchor(command.anchor) : null;
    const block = anchor && fileAnchorBlock(anchor);
    const parentId = replying ? fileId(command.parentId) : null;
    const body = typeof command.body === 'string' ? command.body.trim() : '';
    if (!body || body.length > 2000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(body)) throw invalidRequest('Write a comment before posting.');
    const payloadDigest = sha(['item.comment', id, body, ...(parentId ? [parentId] : []), ...(block ? [block] : [])]);
    return this.transaction(async tx => {
      const { item } = await this.lockItemForEdit(tx, actor, id, true, true);
      const replay = await this.replayCommand(tx, actor, actor.workspaceId, command.commandId, 'files.item.comment', payloadDigest);
      if (replay) return replay;
      if (anchor) {
        if (anchor.revision !== item.current_revision) {
          throw conflict('anchor_version_changed', 'This version changed. Choose a point on the new version.');
        }
        const preview = mimeDetails(item.mime_type || '')?.preview;
        if (item.kind !== 'file' || preview !== (anchor.page === null ? 'image' : 'pdf')) throw invalidRequest();
        // The File lock serializes replacements and restores. Only pin to a
        // concrete stored version matching the currently authorized original.
        const [revision] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM workspace_item_revisions WHERE item_id = ${id}::uuid AND revision = ${anchor.revision}
            AND mime_type = ${item.mime_type} AND digest = ${item.digest} AND storage_key = ${item.storage_key}`;
        if (!revision) throw workspaceFileMissing();
      }
      if (parentId) {
        const [thread] = await tx.$queryRaw<{ resolved_by: string | null }[]>`
          SELECT resolved_by FROM workspace_resource_comments WHERE id = ${parentId}::uuid
          AND item_id = ${id}::uuid AND parent_id IS NULL FOR UPDATE`;
        if (!thread) throw permissionDenied();
        if (thread.resolved_by) throw conflict('thread_closed', 'Reopen the conversation before replying.');
      }
      const commentId = randomUUID();
      await tx.$executeRaw`
        INSERT INTO workspace_resource_comments(id, item_id, author_uid, kind, body, parent_id, block_id)
        VALUES (${commentId}::uuid, ${id}::uuid, ${actor.uid}, 'comment', ${body}, ${parentId}::uuid, ${block})`;
      const [row] = await tx.$queryRaw<any[]>`
        SELECT id, item_id, author_uid, block_id, kind, body, parent_id, resolved_by, resolved_at, created_at, updated_at
        FROM workspace_resource_comments WHERE id = ${commentId}::uuid`;
      const result = { itemId: id, comment: mapFileComment(row) };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.item.comment', payloadDigest, result);
      return result;
    });
  }

  async resolveComment(actor: Actor, itemId: string, commentId: string, input: unknown) {
    const id = fileId(itemId);
    const thread = fileId(commentId);
    const command = parseCommand(input, ['resolved'] as const);
    if (typeof command.resolved !== 'boolean') throw invalidRequest();
    const payloadDigest = sha(['item.discussion', id, thread, command.resolved]);
    return this.transaction(async tx => {
      const access = await this.lockItemForEdit(tx, actor, id, true, true);
      const [root] = await tx.$queryRaw<{ author_uid: string }[]>`
        SELECT author_uid FROM workspace_resource_comments
        WHERE id = ${thread}::uuid AND item_id = ${id}::uuid AND parent_id IS NULL FOR UPDATE`;
      if (!root || (!edits(access.role) && root.author_uid !== actor.uid)) throw permissionDenied();
      const replay = await this.replayCommand(tx, actor, actor.workspaceId, command.commandId, 'files.item.discussion', payloadDigest);
      if (replay) return replay;
      const [row] = await tx.$queryRaw<any[]>`
        UPDATE workspace_resource_comments SET resolved_by = ${command.resolved ? actor.uid : null},
          resolved_at = CASE WHEN ${command.resolved} THEN clock_timestamp() ELSE NULL END, updated_at = clock_timestamp()
        WHERE id = ${thread}::uuid AND item_id = ${id}::uuid RETURNING *`;
      const result = { itemId: id, comment: mapFileComment(row) };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.item.discussion', payloadDigest, result);
      return result;
    });
  }

  async starItem(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const command = parseCommand(input, ['starred'] as const);
    if (typeof command.starred !== 'boolean') throw invalidRequest();
    const payloadDigest = sha(['item.star', id, command.starred]);
    return this.transaction(async tx => {
      // Serialize duplicate star commands and recheck any incoming access
      // after waiting for the owner. A receipt never reapplies an older star.
      const initial = await this.requireItem(tx, actor, id);
      if (!initial.workspaceAccess) await this.lockPeople(tx, actor.uid, initial.item.owner_uid);
      await this.lockWorkspaceWrite(tx, actor);
      const access = await this.requireItem(tx, actor, id);
      const replay = await this.replayCommand(tx, actor, access.item.workspace_id, command.commandId, 'files.item.star', payloadDigest);
      if (replay) return replay;
      if (command.starred) await tx.$executeRaw`INSERT INTO workspace_item_stars(item_id, uid) VALUES (${id}::uuid, ${actor.uid}) ON CONFLICT DO NOTHING`;
      else await tx.$executeRaw`DELETE FROM workspace_item_stars WHERE item_id = ${id}::uuid AND uid = ${actor.uid}`;
      const fresh = await this.requireItem(tx, actor, id);
      const result = await this.detailValue(tx, actor, fresh);
      await this.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'files.item.star', payloadDigest, result);
      return result;
    });
  }

  private async trashTarget(tx: Tx, actor: Actor, id: string, command: ReturnType<typeof trashCommand>) {
    // Called only after the authenticated workspace lock and receipt check.
    // Keep the compared version stable through the mutation and cleanup plan.
    if (command.guarded) await tx.$queryRaw`
      SELECT id FROM workspace_items WHERE id = ${id}::uuid AND workspace_id = ${actor.workspaceId} FOR UPDATE`;
    const access = await this.requireItem(tx, actor, id);
    if (!access.workspaceAccess || !edits(access.role) || access.item.workspace_id !== actor.workspaceId ||
        (command.action === 'delete' && access.role !== 'owner')) throw permissionDenied();
    if (command.guarded && iso(access.item.updated_at) !== command.expectedUpdatedAt)
      throw conflict('item_changed', 'This item changed. Review the latest details.');
    return access.item;
  }

  async trashItem(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const command = trashCommand('trash', id, input);
    const { payloadDigest } = command;
    return this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const replay = await this.replayCommand(tx, actor, actor.workspaceId, command.commandId, 'files.item.trash', payloadDigest);
      if (replay) return replay;
      const item = await this.trashTarget(tx, actor, id, command);
      if (item.trashed_at) throw conflict('already_trashed', 'This item is already in Trash.');
      const token = randomUUID();
      await tx.$executeRaw`
        WITH RECURSIVE subtree AS (
          SELECT id FROM workspace_items WHERE id = ${id}::uuid
          UNION ALL SELECT c.id FROM workspace_items c JOIN subtree s ON c.parent_id = s.id
          WHERE c.workspace_id = ${actor.workspaceId} AND c.trashed_at IS NULL
        )
        UPDATE workspace_items SET trashed_at = clock_timestamp(), trashed_by = ${actor.uid}, trash_token = ${token}::uuid,
          updated_by = ${actor.uid}, updated_at = ${nextTrashChange}
        WHERE id IN (SELECT id FROM subtree)`;
      const result = { id, trashed: true, ...(command.withUndo ? { trashToken: token } : {}) };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.item.trash', payloadDigest, result);
      return result;
    });
  }

  async restoreItem(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const command = trashCommand('restore', id, input);
    const { payloadDigest } = command;
    return this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const replay = await this.replayCommand(tx, actor, actor.workspaceId, command.commandId, 'files.item.restore', payloadDigest);
      if (replay) return replay;
      const item = await this.trashTarget(tx, actor, id, command);
      if (!item.trashed_at) throw conflict('not_trashed', 'This item is not in Trash.');
      const token = item.trash_token;
      if (command.withToken && command.trashToken !== token) throw conflict('item_changed', 'A later action moved this item to Trash.');
      if (item.parent_id) {
        const [parent] = await tx.$queryRaw<{ trashed_at: Date | null }[]>`SELECT trashed_at FROM workspace_items WHERE id = ${item.parent_id}::uuid`;
        if (!parent || parent.trashed_at) await tx.$executeRaw`UPDATE workspace_items SET parent_id = NULL WHERE id = ${id}::uuid`;
      }
      // Restore only this branch. Earlier independent trash operations under
      // the same folder keep their original tokens and remain recoverable.
      await tx.$executeRaw`
        WITH RECURSIVE restoring AS (
          SELECT id FROM workspace_items WHERE id = ${id}::uuid
          UNION ALL
          SELECT i.id FROM workspace_items i JOIN restoring r ON i.parent_id = r.id
          WHERE i.workspace_id = ${actor.workspaceId} AND i.trash_token = ${token}::uuid
        )
        UPDATE workspace_items SET trashed_at = NULL, trashed_by = NULL, trash_token = NULL,
          updated_by = ${actor.uid}, updated_at = ${nextTrashChange} WHERE id IN (SELECT id FROM restoring)`;
      const fresh = await this.requireItem(tx, actor, id);
      const result = await this.detailValue(tx, actor, fresh);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.item.restore', payloadDigest, result);
      return result;
    });
  }

  // A failed cleanup must not turn an already committed user command into a
  // reported failure. The durable queue permits a later request to resume it.
  private async recoverStorage() {
    if (!this.enabled()) return;
    try {
      const limit = this.storage.backend() === 'local' ? 8 : 1;
      for (let index = 0; index < limit; index++) {
        if (!await this.transaction(tx => recoverOne(tx, this.storage))) break;
      }
    } catch { Logger.warn('File storage recovery deferred.', WorkspaceFilesService.name); }
  }

  async deleteItem(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const command = trashCommand('delete', id, input);
    const { payloadDigest } = command;
    const receipt = await this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const replay = await this.replayCommand(tx, actor, actor.workspaceId, command.commandId, 'files.item.delete', payloadDigest);
      if (replay) return replay;
      const item = await this.trashTarget(tx, actor, id, command);
      if (!item.trashed_at) throw permissionDenied();
      await this.removeTrashRoot(tx, actor.workspaceId, actor.uid, id, item.trash_token);
      const result = { id, deleted: true };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.item.delete', payloadDigest, result);
      return result;
    });
    await this.recoverStorage();
    return receipt;
  }

  async emptyBin(actor: Actor, input: unknown) {
    const command = parseCommand(input, [] as const);
    const payloadDigest = sha(['trash.empty']);
    const { result, purged } = await this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const expired = await this.purgeExpiredTrash(tx, actor.workspaceId, actor.uid);
      const replay = await this.replayCommand(tx, actor, actor.workspaceId, command.commandId, 'files.trash.empty', payloadDigest);
      if (replay) return { result: replay, purged: expired };
      const roots = await tx.$queryRaw<{ id: string; trash_token: string | null }[]>`
        SELECT i.id, i.trash_token FROM workspace_items i
        WHERE i.workspace_id = ${actor.workspaceId} AND i.trashed_at IS NOT NULL
          AND (i.parent_id IS NULL OR NOT EXISTS (
            SELECT 1 FROM workspace_items p WHERE p.id = i.parent_id
              AND p.trashed_at IS NOT NULL AND p.trash_token = i.trash_token))
        ORDER BY i.id FOR UPDATE`;
      for (const root of roots) await this.removeTrashRoot(tx, actor.workspaceId, actor.uid, root.id, root.trash_token);
      const result = { deleted: roots.length };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.trash.empty', payloadDigest, result);
      return { result, purged: expired + 1 };
    });
    if (purged) await this.recoverStorage();
    return result;
  }

  private ownsFileHistory(actor: Actor, { item, role, workspaceAccess }: Access) {
    return this.enabled() && workspaceAccess && role === 'owner' && item.owner_uid === actor.uid && item.workspace_id === actor.workspaceId &&
      item.kind === 'file' && !item.trashed_at;
  }

  async versionHistory(actor: Actor, itemId: string, query: Record<string, unknown> = {}) {
    const id = fileId(itemId);
    if (Object.keys(query).some(key => key !== 'before')) throw invalidRequest();
    const before = query.before === undefined ? undefined : revisionNumber(query.before);
    return this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      const access = await this.requireItem(tx, actor, id);
      if (!this.ownsFileHistory(actor, access)) throw permissionDenied();
      return reviewVersions(tx, access.item, { before });
    });
  }

  async manageVersion(actor: Actor, itemId: string, revisionValue: unknown, input: unknown) {
    this.requireStorage();
    const id = fileId(itemId), revision = revisionNumber(revisionValue);
    const command = parseVersionChange(input);
    const { revisionId, action, expectedHead, expectedGeneration, expectedSavings } = command;
    const kind = action === 'delete' ? 'files.item.version.delete' : protectionKind;
    const digest = sha([kind, id, revision, revisionId, action, expectedHead, expectedGeneration, expectedSavings]);
    const receipt = await this.transaction(async tx => {
      const access = await this.lockItemForEdit(tx, actor, id, false);
      if (!this.ownsFileHistory(actor, access)) throw permissionDenied();
      const replay = await this.replayCommand(tx, actor, actor.workspaceId, command.commandId, kind, digest);
      if (replay) return replay;
      const { item } = access;
      if (item.current_revision !== expectedHead) throw historyChanged();
      const [version] = (await reviewVersions(tx, item, { exact: revision })).versions;
      if (version?.id !== revisionId || version.generation !== expectedGeneration ||
        version.savings !== expectedSavings || version.blocked === 'unavailable') throw historyChanged();
      if (action === 'delete') {
        if (version.blocked || revision >= item.current_revision) throw historyChanged();
        // Never remove a recoverable earlier copy if the current original is damaged.
        await this.storage.read(item.storage_key, item);
        await removeVersion(tx, item, revision, revisionId);
      } else if ((action === 'protect') === version.protected) throw historyChanged();
      const result = { itemId: id, revisionId, revision, action, generation: expectedGeneration + (action === 'delete' ? 0 : 1) };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, kind, digest, result);
      return result;
    });
    if (action === 'delete') await this.recoverStorage();
    return receipt;
  }

  async restoreVersion(actor: Actor, itemId: string, revisionValue: unknown, input: unknown) {
    this.requireStorage();
    const id = fileId(itemId);
    const revision = revisionNumber(revisionValue);
    const command = parseVersionRestore(input);
    const payloadDigest = sha(['item.version.restore', id, revision, command.expectedHead]);
    return this.transaction(async tx => {
      const access = await this.lockItemForEdit(tx, actor, id);
      if (access.item.kind !== 'file') throw invalidRequest('Folders do not have file versions.');
      const replay = await this.replayCommand(tx, actor, access.item.workspace_id, command.commandId, 'files.item.version.restore', payloadDigest);
      if (replay) return replay;
      if (access.item.current_revision !== command.expectedHead) throw historyChanged();
      const [source] = await tx.$queryRaw<RevisionRow[]>`
        SELECT * FROM workspace_item_revisions WHERE item_id = ${id}::uuid AND revision = ${revision}`;
      if (!source || !source.storage_key || !source.mime_type) throw workspaceFileMissing();
      // The retained original already counts toward this file's quota.
      const bytes = await this.storage.read(source.storage_key, source);
      const nextRevision = access.item.current_revision + 1;
      await tx.$executeRaw`
        UPDATE workspace_items SET mime_type = ${source.mime_type}, size_bytes = ${source.size_bytes}, digest = ${source.digest},
          storage_key = ${source.storage_key}, current_revision = ${nextRevision}, updated_by = ${actor.uid}, updated_at = clock_timestamp()
        WHERE id = ${id}::uuid`;
      await tx.$executeRaw`
        INSERT INTO workspace_item_revisions(id, item_id, revision, kind, name, mime_type, size_bytes, digest, storage_key, created_by)
        VALUES (${randomUUID()}::uuid, ${id}::uuid, ${nextRevision}, 'file', ${access.item.name}, ${source.mime_type},
          ${source.size_bytes}, ${source.digest}, ${source.storage_key}, ${actor.uid})`;
      await this.indexCurrentText(tx, id, nextRevision, source.mime_type, bytes);
      const fresh = await this.requireItem(tx, actor, id);
      const result = await this.detailValue(tx, actor, fresh);
      await this.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'files.item.version.restore', payloadDigest, result);
      return result;
    });
  }

  private async indexCurrentText(tx: Tx, itemId: string, revision: number, mime: string, bytes: Buffer) {
    await tx.$executeRaw`DELETE FROM workspace_file_search WHERE item_id = ${itemId}::uuid`;
    if (mimeDetails(mime)?.preview !== 'text') return;
    // Streaming decoding avoids splitting the last code point at the boundary.
    const excerpt = textExcerpt(bytes);
    await tx.$executeRaw`
      INSERT INTO workspace_file_search(item_id, revision, excerpt) VALUES (${itemId}::uuid, ${revision}, ${excerpt})`;
  }

  private async sharingManager(tx: Tx, actor: Actor, id: string, write: boolean) {
    const access = write ? await this.lockItemForEdit(tx, actor, id, false) : await this.requireItem(tx, actor, id);
    if (!access.workspaceAccess || access.role !== 'owner' || access.item.trashed_at ||
        !await this.personalOwner(tx, actor)) throw permissionDenied();
    return access;
  }

  private async verifiedRecipient(lookup: { uid: string } | { email: string }): Promise<Recipient> {
    try {
      const auth = this.admin.getAuth();
      const user = 'uid' in lookup ? await auth.getUser(lookup.uid) : await auth.getUserByEmail(lookup.email);
      if (!user.uid || !user.email || user.disabled || !user.emailVerified ||
        ('uid' in lookup ? user.uid !== lookup.uid : user.email.toLowerCase() !== lookup.email)) throw Error();
      return { uid: user.uid, email: user.email.toLowerCase() };
    } catch {
      throw new NotFoundException({ code: 'recipient_unavailable', message: 'Choose a verified Visionary account eligible for sharing.' });
    }
  }

  private async eligible(tx: Tx, owner: string, recipient: string, link = false) {
    const [result] = await tx.$queryRaw<{ allowed: boolean }[]>`
      SELECT ${eligibleRecipient(Prisma.sql`${owner}`, Prisma.sql`${recipient}`, Prisma.sql`${link}`)} AS allowed`;
    return result?.allowed === true;
  }

  private async grantDirect(tx: Tx, actor: Actor, itemId: string, recipient: Recipient, permission: Grant,
    expiry?: Date | null, approval = false) {
    if (actor.uid === recipient.uid) throw invalidRequest('You already own this item.');
    if (!await this.eligible(tx, actor.uid, recipient.uid)) {
      throw new NotFoundException({ code: 'recipient_unavailable', message: 'Choose a verified Visionary account eligible for sharing.' });
    }
    await requireFutureExpiry(tx, expiry);
    const [prior] = await tx.$queryRaw<{ id: string; expired: boolean }[]>`
      SELECT id, COALESCE(expires_at <= clock_timestamp(), FALSE) AS expired FROM workspace_item_shares
      WHERE item_id = ${itemId}::uuid AND recipient_uid = ${recipient.uid} AND link_id IS NULL AND revoked_at IS NULL
      FOR UPDATE`;
    // Legacy role edits never remove a deadline. Changing a deadline requires
    // the exact live grant id and prior values, not just a recipient address.
    if (prior && (expiry !== undefined || (prior.expired && !approval))) throw shareChanged();
    if (prior && !prior.expired) {
      const changed = await tx.$executeRaw`
        UPDATE workspace_item_shares SET capability = ${permission}, recipient_email = ${recipient.email}
        WHERE id = ${prior.id}::uuid AND (expires_at IS NULL OR expires_at > clock_timestamp())`;
      if (!changed) throw shareChanged();
    } else {
      // Explicit approval after expiration is a fresh grant. Don't reactivate
      // the expired grant id or touch any inherited or redeemed link access.
      if (prior) await tx.$executeRaw`
        UPDATE workspace_item_shares SET revoked_at = clock_timestamp(), revoked_by = ${actor.uid}
        WHERE id = ${prior.id}::uuid`;
      await tx.$executeRaw`
        INSERT INTO workspace_item_shares(id, item_id, recipient_uid, recipient_email, capability, created_by, expires_at)
        VALUES (${randomUUID()}::uuid, ${itemId}::uuid, ${recipient.uid}, ${recipient.email}, ${permission}, ${actor.uid}, ${expiry ?? null})`;
    }
    await tx.$executeRaw`
      DELETE FROM workspace_file_requests WHERE item_id = ${itemId}::uuid AND recipient_uid = ${recipient.uid}`;
  }

  async shares(actor: Actor, itemId: string) {
    const id = fileId(itemId);
    return this.transaction(async tx => {
      await this.sharingManager(tx, actor, id, false);
      return this.sharingState(tx, id);
    });
  }

  private async verifiedRecipients(ownerUid: string, addresses: string[]): Promise<Recipient[]> {
    // Only look up the explicit addresses. Firebase may return records in a
    // different order. Never disclose which account was missing or ineligible.
    try {
      const { users, notFound } = await this.admin.getAuth().getUsers(addresses.map(email => ({ email })));
      if (notFound.length || users.length !== addresses.length) throw Error();
      const expected = new Set(addresses);
      const uids = new Set([ownerUid]);
      return users.map(user => {
        const address = user.email?.toLowerCase();
        if (!user.uid || uids.has(user.uid) || user.disabled || !user.emailVerified || !address || !expected.delete(address))
          throw Error();
        uids.add(user.uid);
        return { uid: user.uid, email: address };
      });
    } catch { throw recipientsUnavailable(); }
  }

  private async addDirectShares(actor: Actor, id: string, input: unknown) {
    const command = namedShare(input, 'emails');
    const addresses = recipientEmails(command.emails);
    const permission = capability(command.capability);
    const digest = sha(['item.share.bulk', id, addresses, permission, ...(command.expiry === undefined ? [] : [command.expiry])]);
    const replay = (tx: Tx) => this.replayCommand(tx, actor, actor.workspaceId, command.commandId, 'files.item.share', digest);
    // Do not require another directory lookup to recover a lost response.
    // Release the database transaction before calling Firebase.
    const prior = await this.transaction(async tx => {
      await this.sharingManager(tx, actor, id, true);
      return await replay(tx) ? this.sharingState(tx, id) : null;
    });
    if (prior) return prior;
    const recipients = await this.verifiedRecipients(actor.uid, addresses);
    const people = [actor.uid, ...recipients.map(recipient => recipient.uid)];
    return this.transaction(async tx => {
      // Follow the same UID lock order as single grants and account deletion.
      await tx.$queryRaw`SELECT uid FROM persons WHERE uid = ANY(${people}::text[]) ORDER BY uid FOR UPDATE`;
      await this.sharingManager(tx, actor, id, true);
      if (await replay(tx)) return this.sharingState(tx, id);
      await requireFutureExpiry(tx, command.expiry);
      // Recheck all eligibility and all existing direct grants against the
      // same snapshot. An inherited or redeemed link grant stays independent.
      const values = Prisma.join(recipients.map(recipient =>
        Prisma.sql`(${randomUUID()}::uuid, ${recipient.uid}::text, ${recipient.email}::text)`));
      const [result] = await tx.$queryRaw<{ allowed: boolean; existing: boolean; granted: number }[]>`
        WITH requested(id, uid, email) AS (VALUES ${values}), checks AS (
          SELECT bool_and(${eligibleRecipient(Prisma.sql`${actor.uid}::text`, Prisma.sql`r.uid`, Prisma.sql`FALSE`)}) AS allowed,
            EXISTS (SELECT 1 FROM workspace_item_shares s JOIN requested candidate
              ON candidate.uid = s.recipient_uid OR candidate.email = lower(s.recipient_email)
              WHERE s.item_id = ${id}::uuid AND s.link_id IS NULL AND s.revoked_at IS NULL) AS existing
          FROM requested r
        ), created AS (
          INSERT INTO workspace_item_shares(id, item_id, recipient_uid, recipient_email, capability, created_by, expires_at)
          SELECT r.id, ${id}::uuid, r.uid, r.email, ${permission}, ${actor.uid}, ${command.expiry ?? null}
          FROM requested r CROSS JOIN checks c WHERE c.allowed AND NOT c.existing RETURNING recipient_uid
        ), resolved AS (
          DELETE FROM workspace_file_requests WHERE item_id = ${id}::uuid
            AND recipient_uid IN (SELECT recipient_uid FROM created)
        )
        SELECT allowed, existing, (SELECT count(*)::int FROM created) AS granted FROM checks`;
      if (!result?.allowed) throw recipientsUnavailable();
      if (result.existing)
        throw conflict('direct_share_exists', 'Someone already has direct access. Review existing permissions before sharing.');
      if (result.granted !== addresses.length) throw unavailable();
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.item.share', digest, { itemId: id });
      return this.sharingState(tx, id);
    });
  }

  async addShare(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    if (input && typeof input === 'object' && 'shareId' in input) return this.changeDirectShare(actor, id, input);
    if (input && typeof input === 'object' && 'emails' in input) return this.addDirectShares(actor, id, input);
    const command = namedShare(input, 'email');
    const recipientEmail = email(command.email);
    const permission = capability(command.capability);
    const payloadDigest = sha(['item.share', id, recipientEmail, permission, ...(command.expiry === undefined ? [] : [command.expiry])]);
    await this.transaction(tx => this.sharingManager(tx, actor, id, false));
    const recipient = await this.verifiedRecipient({ email: recipientEmail });
    return this.transaction(async tx => {
      await this.lockPeople(tx, actor.uid, recipient.uid);
      await this.sharingManager(tx, actor, id, true);
      const replay = await this.replayCommand(tx, actor, actor.workspaceId, command.commandId, 'files.item.share', payloadDigest);
      if (!replay) {
        await this.grantDirect(tx, actor, id, recipient, permission, command.expiry);
        await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.item.share', payloadDigest, { itemId: id });
      }
      return this.sharingState(tx, id);
    });
  }

  private async changeDirectShare(actor: Actor, id: string, input: unknown) {
    const command = parseCommand(input, ['shareId', 'expectedCapability', 'expectedExpiresAt', 'capability', 'expiresAt'] as const);
    const shareId = fileId(command.shareId);
    const previous = capability(command.expectedCapability), permission = capability(command.capability);
    const expected = linkExpiryInstant(command.expectedExpiresAt), expiry = linkExpiryInstant(command.expiresAt);
    const kind = 'files.item.share.change';
    const digest = sha([kind, id, shareId, previous, expected, permission, expiry]);
    const replay = (tx: Tx) => this.replayCommand(tx, actor, actor.workspaceId, command.commandId, kind, digest);
    // A name, an email or an inherited grant does not identify an editable
    // permission. Check its source before any directory lookup.
    const target = await this.transaction(async tx => {
      await this.sharingManager(tx, actor, id, false);
      if (await replay(tx)) return { prior: await this.sharingState(tx, id) };
      const [share] = await tx.$queryRaw<{ uid: string }[]>`
        SELECT recipient_uid AS uid FROM workspace_item_shares
        WHERE id = ${shareId}::uuid AND item_id = ${id}::uuid AND link_id IS NULL AND revoked_at IS NULL`;
      if (!share) throw shareChanged();
      return { uid: share.uid };
    });
    if (target.prior) return target.prior;
    const recipient = await this.verifiedRecipient({ uid: target.uid });
    return this.transaction(async tx => {
      await this.lockPeople(tx, actor.uid, recipient.uid);
      await this.sharingManager(tx, actor, id, true);
      if (await replay(tx)) return this.sharingState(tx, id);
      if (!await this.eligible(tx, actor.uid, recipient.uid)) throw recipientsUnavailable();
      await requireFutureExpiry(tx, expiry);
      const changed = await tx.$executeRaw`
        UPDATE workspace_item_shares SET expires_at = ${expiry}, capability = ${permission}
        WHERE item_id = ${id}::uuid AND id = ${shareId}::uuid AND recipient_uid = ${recipient.uid}
          AND lower(recipient_email) = ${recipient.email} AND link_id IS NULL AND revoked_at IS NULL
          AND capability = ${previous} AND expires_at IS NOT DISTINCT FROM ${expected}::timestamptz`;
      if (!changed) throw shareChanged();
      await tx.$executeRaw`
        DELETE FROM workspace_file_requests WHERE item_id = ${id}::uuid AND recipient_uid = ${recipient.uid}
          AND array_position(ARRAY['viewer','commenter','editor'], capability)
            <= array_position(ARRAY['viewer','commenter','editor'], ${permission}::text)`;
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, kind, digest, { itemId: id });
      return this.sharingState(tx, id);
    });
  }

  async requestAccess(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const command = parseCommand(input, ['capability'] as const);
    const permission = capability(command.capability);
    const payloadDigest = sha(['item.request', id, permission]);
    const requester = await this.verifiedRecipient({ uid: actor.uid });
    return this.transaction(async tx => {
      // Return the same receipt for a missing, inaccessible or already granted
      // target. A request cannot reveal a title, owner, email, or item existence.
      const [source] = await tx.$queryRaw<{ owner_uid: string }[]>`
        SELECT owner_uid FROM workspace_items WHERE id = ${id}::uuid`;
      if (source) await this.lockPeople(tx, actor.uid, source.owner_uid);
      await this.lockWorkspaceWrite(tx, actor);
      if (!await this.personalOwner(tx, actor)) throw permissionDenied();
      const replay = await this.replayCommand(tx, actor, actor.workspaceId, command.commandId, 'files.item.request', payloadDigest);
      if (replay) return replay;
      const [item] = await tx.$queryRaw<{ owner_uid: string }[]>`
        SELECT i.owner_uid FROM workspace_items i
        WHERE i.id = ${id}::uuid AND i.trashed_at IS NULL AND i.owner_uid <> ${actor.uid}
          AND ${validFileOwner(Prisma.sql`i.owner_uid`, Prisma.sql`i.workspace_id`)}`;
      if (item && await this.eligible(tx, item.owner_uid, actor.uid) && !await this.treeHasTrash(tx, id)) {
        const access = await this.accessToItem(tx, actor, id);
        if (!access || strength[access.role] < strength[permission]) {
          // Changing the requested role invalidates any stale approval dialog.
          await tx.$executeRaw`
            INSERT INTO workspace_file_requests(id, item_id, recipient_uid, recipient_email, capability)
            VALUES (${randomUUID()}::uuid, ${id}::uuid, ${actor.uid}, ${requester.email}, ${permission})
            ON CONFLICT (item_id, recipient_uid) DO UPDATE SET id = EXCLUDED.id, recipient_email = EXCLUDED.recipient_email,
              capability = EXCLUDED.capability, created_at = clock_timestamp()
            WHERE workspace_file_requests.capability <> EXCLUDED.capability OR workspace_file_requests.recipient_email <> EXCLUDED.recipient_email`;
        }
      }
      const result = { received: true };
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.item.request', payloadDigest, result);
      return result;
    });
  }

  async resolveRequest(actor: Actor, itemId: string, requestId: string, input: unknown) {
    const id = fileId(itemId), request = fileId(requestId);
    const command = parseCommand(input, ['decision'] as const);
    if (command.decision !== 'approve' && command.decision !== 'deny') throw invalidRequest();
    const payloadDigest = sha(['item.resolve', id, request, command.decision]);
    const actionable = actionableFileRequests(Prisma.sql`${id}::uuid`);
    const pending = await this.transaction(async tx => {
      await this.sharingManager(tx, actor, id, false);
      const [row] = await tx.$queryRaw<PendingRequest[]>`
        SELECT * FROM (${actionable}) pending WHERE id = ${request}::uuid`;
      return row;
    });
    const recipient = pending && command.decision === 'approve' ? await this.verifiedRecipient({ uid: pending.recipient_uid }) : null;
    return this.transaction(async tx => {
      if (recipient) await this.lockPeople(tx, actor.uid, recipient.uid);
      await this.sharingManager(tx, actor, id, true);
      const replay = await this.replayCommand(tx, actor, actor.workspaceId, command.commandId, 'files.item.resolve', payloadDigest);
      if (!replay) {
        const [row] = await tx.$queryRaw<PendingRequest[]>`
          DELETE FROM workspace_file_requests WHERE id = ${request}::uuid AND item_id = ${id}::uuid
            AND EXISTS (SELECT 1 FROM (${actionable}) pending WHERE id = ${request}::uuid)
          RETURNING *`;
        if (!row) throw workspaceFileMissing();
        if (command.decision === 'approve') {
          if (!recipient || recipient.uid !== row.recipient_uid || recipient.email !== row.recipient_email)
            throw conflict('request_changed', 'This access request has changed. Refresh and try again.');
          await this.grantDirect(tx, actor, id, recipient, row.capability, undefined, true);
        }
        await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.item.resolve', payloadDigest, { itemId: id });
      }
      return this.sharingState(tx, id);
    });
  }

  async revokeShare(actor: Actor, itemId: string, shareIdValue: unknown, input: unknown) {
    const id = fileId(itemId);
    const shareId = fileId(shareIdValue);
    const command = parseCommand(input, [] as const);
    const payloadDigest = sha(['item.share.revoke', id, shareId]);
    return this.transaction(async tx => {
      const access = await this.sharingManager(tx, actor, id, true);
      const replay = await this.replayCommand(tx, actor, access.item.workspace_id, command.commandId, 'files.item.share.revoke', payloadDigest);
      if (replay) return this.sharingState(tx, id);
      const resultRows = await tx.$queryRaw<{ id: string }[]>`
        UPDATE workspace_item_shares SET revoked_at = clock_timestamp(), revoked_by = ${actor.uid}
        WHERE id = ${shareId}::uuid AND item_id = ${id}::uuid AND revoked_at IS NULL RETURNING id`;
      if (!resultRows.length) throw workspaceFileMissing();
      await this.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'files.item.share.revoke', payloadDigest, { itemId: id });
      return this.sharingState(tx, id);
    });
  }

  async links(actor: Actor, itemId: string) {
    const id = fileId(itemId);
    return this.transaction(async tx => {
      await this.sharingManager(tx, actor, id, false);
      return { itemId: id, links: await this.activeLinks(tx, id) };
    });
  }

  async createLink(actor: Actor, itemId: string, input: unknown) {
    const id = fileId(itemId);
    const absolute = Boolean(input && typeof input === 'object' && 'expiresAt' in input);
    const command = parseCommand(input, absolute ? ['capability', 'expiresAt'] as const : ['capability', 'expiresInHours'] as const);
    const permission = capability(command.capability);
    const rawExpiry = (command as Record<string, unknown>).expiresAt;
    const hours = absolute ? undefined : linkExpiryHours((command as Record<string, unknown>).expiresInHours);
    const absoluteExpiry = absolute ? linkExpiryInstant(rawExpiry) : null;
    // Bind the stable requested value, not a freshly computed wall-clock instant,
    // so retries replay to the exact same link and token.
    const requested = absolute ? (absoluteExpiry ? absoluteExpiry.toISOString() : null) : hours;
    const payloadDigest = sha(['item.link.create', id, permission, requested]);
    const token = linkTokenFor(actor.uid, command.commandId);
    const tokenHash = createHash('sha256').update(token).digest('hex');
    return this.transaction(async tx => {
      const access = await this.sharingManager(tx, actor, id, true);
      if (!await this.eligible(tx, actor.uid, actor.uid, true)) throw permissionDenied();
      const replay = await this.replayCommand(tx, actor, access.item.workspace_id, command.commandId, 'files.item.link.create', payloadDigest);
      if (replay) {
        const [row] = await tx.$queryRaw<LinkRow[]>`SELECT * FROM workspace_item_links WHERE id = ${replay.link.id}::uuid`;
        return { itemId: id, link: row ? mapLink(row) : replay.link, url: linkPath(token) };
      }
      const [count] = await tx.$queryRaw<{ total: number }[]>`
        SELECT count(*)::int AS total FROM workspace_item_links WHERE item_id = ${id}::uuid AND revoked_at IS NULL`;
      if (count.total >= 5) throw conflict('link_limit', 'You can keep up to 5 links on an item. Revoke one first.');
      if (absoluteExpiry) await requireFutureExpiry(tx, absoluteExpiry);
      const linkId = randomUUID();
      const expiresAt = absolute ? absoluteExpiry : hours === null ? null : new Date(Date.now() + hours! * 3600 * 1000);
      await tx.$executeRaw`
        INSERT INTO workspace_item_links(id, item_id, token_hash, capability, expires_at, created_by)
        VALUES (${linkId}::uuid, ${id}::uuid, ${tokenHash}, ${permission}, ${expiresAt}, ${actor.uid})`;
      const [row] = await tx.$queryRaw<LinkRow[]>`SELECT * FROM workspace_item_links WHERE id = ${linkId}::uuid`;
      const result = { itemId: id, link: mapLink(row) };
      await this.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'files.item.link.create', payloadDigest, result);
      return { ...result, url: linkPath(token) };
    });
  }

  async updateLink(actor: Actor, itemId: string, linkIdValue: unknown, input: unknown) {
    const id = fileId(itemId), linkId = fileId(linkIdValue);
    const command = parseCommand(input, ['capability', 'expiresAt', 'expectedCapability', 'expectedExpiresAt'] as const);
    const permission = capability(command.capability);
    const expiry = linkExpiryInstant(command.expiresAt);
    const previousPermission = capability(command.expectedCapability);
    const previousExpiry = linkExpiryInstant(command.expectedExpiresAt);
    const isoOrNull = (value: Date | null) => value ? value.toISOString() : null;
    const payloadDigest = sha(['item.link.update', id, linkId, permission, isoOrNull(expiry), previousPermission, isoOrNull(previousExpiry)]);
    return this.transaction(async tx => {
      const access = await this.sharingManager(tx, actor, id, true);
      if (!await this.eligible(tx, actor.uid, actor.uid, true)) throw permissionDenied();
      const replay = await this.replayCommand(tx, actor, access.item.workspace_id, command.commandId, 'files.item.link.update', payloadDigest);
      if (replay) {
        const [row] = await tx.$queryRaw<LinkRow[]>`SELECT * FROM workspace_item_links WHERE id = ${linkId}::uuid`;
        return { itemId: id, link: row ? mapLink(row) : replay.link };
      }
      if (expiry) await requireFutureExpiry(tx, expiry);
      const [existing] = await tx.$queryRaw<LinkRow[]>`
        SELECT * FROM workspace_item_links WHERE id = ${linkId}::uuid AND item_id = ${id}::uuid FOR UPDATE`;
      if (!existing || existing.revoked_at) throw workspaceFileMissing();
      const existingExpiry = existing.expires_at ? new Date(existing.expires_at).toISOString() : null;
      if (existing.capability !== previousPermission || existingExpiry !== isoOrNull(previousExpiry)) throw linkChanged();
      const [row] = await tx.$queryRaw<LinkRow[]>`
        UPDATE workspace_item_links SET capability = ${permission}, expires_at = ${expiry}
        WHERE id = ${linkId}::uuid AND item_id = ${id}::uuid RETURNING *`;
      const result = { itemId: id, link: mapLink(row) };
      await this.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'files.item.link.update', payloadDigest, result);
      return result;
    });
  }

  async revokeLink(actor: Actor, itemId: string, linkIdValue: unknown, input: unknown) {
    const id = fileId(itemId);
    const linkId = fileId(linkIdValue);
    const command = parseCommand(input, [] as const);
    const payloadDigest = sha(['item.link.revoke', id, linkId]);
    return this.transaction(async tx => {
      const access = await this.sharingManager(tx, actor, id, true);
      const replay = await this.replayCommand(tx, actor, access.item.workspace_id, command.commandId, 'files.item.link.revoke', payloadDigest);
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
    const recipient = await this.verifiedRecipient({ uid: actor.uid });
    return this.transaction(async tx => {
      const [source] = await tx.$queryRaw<{ owner_uid: string }[]>`
        SELECT i.owner_uid FROM workspace_item_links l JOIN workspace_items i ON i.id = l.item_id
        WHERE l.token_hash = ${tokenHash} AND ${validFileOwner(Prisma.sql`i.owner_uid`, Prisma.sql`i.workspace_id`)}`;
      if (!source) throw workspaceLinkUnavailable();
      await this.lockPeople(tx, actor.uid, source.owner_uid);
      await this.lockWorkspaceWrite(tx, actor);
      if (!await this.personalOwner(tx, actor) || !await this.eligible(tx, source.owner_uid, actor.uid, true)) throw workspaceLinkUnavailable();
      const [link] = await tx.$queryRaw<LinkRow[]>`
        SELECT * FROM workspace_item_links WHERE token_hash = ${tokenHash} FOR UPDATE`;
      if (!link || link.revoked_at) throw workspaceLinkUnavailable();
      if (link.expires_at && new Date(link.expires_at).getTime() <= Date.now()) throw workspaceLinkUnavailable();
      if (await this.treeHasTrash(tx, link.item_id)) throw workspaceLinkUnavailable();
      const existingAccess = await this.accessToItem(tx, actor, link.item_id);
      const replay = await this.replayCommand(tx, actor, actor.workspaceId, command.commandId, 'files.link.redeem', payloadDigest);
      if (replay) {
        // A previous redemption never substitutes for a current grant. Return
        // current capabilities and metadata, including any access downgrade.
        if (!existingAccess) throw workspaceLinkUnavailable();
        return this.detailValue(tx, actor, existingAccess);
      }
      if (existingAccess?.workspaceAccess) {
        const result = await this.detailValue(tx, actor, existingAccess);
        await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.link.redeem', payloadDigest, result);
        return result;
      }
      const [existing] = await tx.$queryRaw<{ id: string; revoked_at: Date | null }[]>`
        SELECT id, revoked_at FROM workspace_item_shares
        WHERE item_id = ${link.item_id}::uuid AND recipient_uid = ${recipient.uid} AND link_id = ${link.id}::uuid
        ORDER BY created_at DESC LIMIT 1 FOR UPDATE`;
      if (existing?.revoked_at) throw workspaceLinkUnavailable();
      if (!existing) {
        await tx.$executeRaw`
          INSERT INTO workspace_item_shares(id, item_id, recipient_uid, recipient_email, capability, link_id, created_by)
          VALUES (${randomUUID()}::uuid, ${link.item_id}::uuid, ${recipient.uid}, ${recipient.email},
            ${capability(link.capability)}, ${link.id}::uuid, ${link.created_by})`;
      }
      const access = await this.accessToItem(tx, actor, link.item_id);
      if (!access) throw workspaceLinkUnavailable();
      const result = await this.detailValue(tx, actor, access);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.link.redeem', payloadDigest, result);
      return result;
    });
  }

  async content(actor: Actor, itemId: string, versionValue: unknown, download: boolean) {
    this.requireStorage();
    const id = fileId(itemId);
    const requested = versionValue === undefined || versionValue === null || versionValue === '' ? null : revisionNumber(versionValue);
    const { bytes, mimeType, name, missingIndex } = await this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      const access = await this.requireItem(tx, actor, id);
      if (access.item.kind === 'folder') throw invalidRequest('Folders do not have file contents.');
      let mime = access.item.mime_type;
      let storageKey = access.item.storage_key;
      let stored: ItemRow | RevisionRow = access.item;
      let name = access.item.name;
      if (requested && requested !== access.item.current_revision) {
        if (!edits(access.role)) throw permissionDenied();
        const [rev] = await tx.$queryRaw<RevisionRow[]>`
          SELECT * FROM workspace_item_revisions WHERE item_id = ${id}::uuid AND revision = ${requested}`;
        if (!rev || !rev.storage_key) throw workspaceFileMissing();
        mime = rev.mime_type; storageKey = rev.storage_key; name = rev.name; stored = rev;
      }
      if (!storageKey) throw workspaceFileMissing();
      const data = await this.storage.read(storageKey, stored);
      // Downloads can outlive a grant or a version change during object I/O.
      const fresh = await this.requireItem(tx, actor, id);
      if (fresh.item.current_revision !== access.item.current_revision || (stored !== access.item && !edits(fresh.role))) throw permissionDenied();
      let missingIndex: number | null = null;
      if (!download && stored === access.item && !fresh.item.trashed_at && mimeDetails(mime)?.preview === 'text') {
        const [index] = await tx.$queryRaw<{ revision: number }[]>`
          SELECT revision FROM workspace_file_search WHERE item_id = ${id}::uuid`;
        if (!index) missingIndex = fresh.item.current_revision;
      }
      return { bytes: data, mimeType: mime || 'application/octet-stream', name, missingIndex };
    });
    if (missingIndex) {
      // Pre-index uploads are repaired on a permitted preview. Recheck access
      // and lock the current revision so a replacement cannot revive old text.
      // A failed repair must never make an otherwise valid preview unusable.
      try {
        const excerpt = textExcerpt(bytes);
        if (!excerpt.includes('\0')) await this.transaction(async tx => {
          await this.requireWorkspaceRead(tx, actor);
          await this.requireItem(tx, actor, id);
          await tx.$executeRaw`
            INSERT INTO workspace_file_search(item_id, revision, excerpt)
            SELECT id, current_revision, ${excerpt} FROM workspace_items
            WHERE id = ${id}::uuid AND current_revision = ${missingIndex} AND trashed_at IS NULL
              AND kind = 'file' AND mime_type = ${mimeType}
            FOR SHARE ON CONFLICT DO NOTHING`;
        }, 4000);
      } catch { Logger.warn('File text indexing deferred.', WorkspaceFilesService.name); }
    }
    const info = mimeDetails(mimeType);
    return { bytes, mimeType, name, inline: !download && info && info.preview !== 'none', preview: info?.preview || 'none' };
  }

  /** Read a workspace file's bytes for a caller already authorized through a referencing native item. */
  async readEmbeddedContent(workspaceId: string, itemId: string, expectedRevision: number, expectedStorageKey: string) {
    this.requireStorage();
    const id = fileId(itemId);
    return this.transaction(async tx => {
      const [item] = await tx.$queryRaw<ItemRow[]>`
        SELECT * FROM workspace_items
        WHERE id = ${id}::uuid AND workspace_id = ${workspaceId}`;
      if (!item || item.trashed_at || item.kind === 'folder' || item.kind === 'shortcut'
        || !item.storage_key || item.current_revision !== expectedRevision || item.storage_key !== expectedStorageKey) throw workspaceFileMissing();
      const data = await this.storage.read(item.storage_key, item);
      const [fresh] = await tx.$queryRaw<{ current_revision: number; trashed_at: Date | null; storage_key: string | null }[]>`
        SELECT current_revision, trashed_at, storage_key FROM workspace_items
        WHERE id = ${id}::uuid AND workspace_id = ${workspaceId}`;
      if (!fresh || fresh.trashed_at || fresh.current_revision !== expectedRevision || fresh.storage_key !== expectedStorageKey) throw permissionDenied();
      return { bytes: data, mimeType: item.mime_type || 'application/octet-stream', name: item.name };
    });
  }

  async beginUpload(actor: Actor, input: unknown) {
    this.requireStorage();
    const fields = ['name', 'declaredType', 'declaredSize', 'expectedDigest', 'parentId', 'targetItemId'] as const;
    const command = input && typeof input === 'object' && 'expectedRevision' in input
      ? parseCommand(input, [...fields, 'expectedRevision'] as const)
      : parseCommand(input, fields);
    const expected = 'expectedRevision' in command ? revisionNumber(command.expectedRevision) : null;
    const name = workspaceName(command.name);
    const info = allowedFileType(name, command.declaredType);
    if (!info || !this.storage.supports(info.mime)) throw new BadRequestException({ code: 'unsupported_type', message: 'This file type is not supported yet.' });
    const size = declaredSize(command.declaredSize);
    const digest = fileDigest(command.expectedDigest);
    const parentId = optionalParent(command.parentId);
    const targetItemId = optionalParent(command.targetItemId);
    if (parentId && targetItemId) throw invalidRequest('Choose where to place the file.');
    if (!targetItemId && expected !== null) throw invalidRequest();
    const payloadDigest = sha(['upload.begin', name, info.mime, size, digest, parentId, targetItemId, ...(expected ? [expected] : [])]);
    const receipt = await this.transaction(async tx => {
      const target = targetItemId ? (await this.lockItemForEdit(tx, actor, targetItemId)).item : null;
      if (!target) await this.lockWorkspaceWrite(tx, actor);
      const replay = await this.replayCommand(tx, actor, actor.workspaceId, command.commandId, 'files.upload.begin', payloadDigest);
      if (replay) return replay;
      if (target) {
        if (target.kind !== 'file') throw workspaceFileMissing();
        if (expected && target.current_revision !== expected) throw this.versionConflict();
      } else if (parentId) {
        const parent = await this.accessToItem(tx, actor, parentId);
        if (!parent || !parent.workspaceAccess || !edits(parent.role) || parent.item.kind !== 'folder' ||
            parent.item.trashed_at || parent.item.workspace_id !== actor.workspaceId) throw workspaceFileMissing();
      }
      await reserveFileBytes(tx, target?.workspace_id ?? actor.workspaceId, size, target?.id, this.storage.localKey(digest));
      await expireUploads(tx, this.storage.backend());
      const uploadId = randomUUID();
      const expires = new Date(Date.now() + 60 * 60 * 1000);
      await tx.$executeRaw`
        INSERT INTO workspace_file_uploads(id, uid, workspace_id, parent_id, target_item_id, target_revision, name, declared_type,
          declared_size, bytes_received, chunk_bytes, expected_digest, state, expires_at)
        VALUES (${uploadId}::uuid, ${actor.uid}, ${actor.workspaceId}, ${parentId}::uuid, ${targetItemId}::uuid,
          ${target?.current_revision ?? null}, ${name}, ${info.mime}, ${size}, 0, ${WORKSPACE_FILE_CHUNK_BYTES}, ${digest}, 'uploading', ${expires})`;
      await trackParts(tx, this.storage.backend(), uploadId, size, expires);
      const [row] = await tx.$queryRaw<UploadRow[]>`SELECT * FROM workspace_file_uploads WHERE id = ${uploadId}::uuid`;
      const result = mapUpload(row);
      await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.upload.begin', payloadDigest, result);
      return result;
    });
    await this.recoverStorage();
    return receipt;
  }

  private versionConflict() {
    return conflict('version_conflict', 'The original changed. Reopen it before uploading a new version.');
  }
  private async lockUploadWorkspace(tx: Tx, actor: Actor, id: string) {
    // Look up the upload only in this account and workspace. The target may
    // have a different owner whose quota and permission must be locked too.
    const [target] = await tx.$queryRaw<{ owner_uid: string }[]>`
      SELECT i.owner_uid FROM workspace_file_uploads u JOIN workspace_items i ON i.id = u.target_item_id
      WHERE u.id = ${id}::uuid AND u.uid = ${actor.uid} AND u.workspace_id = ${actor.workspaceId}
        AND i.workspace_id <> ${actor.workspaceId}`;
    if (target) await this.lockPeople(tx, actor.uid, target.owner_uid);
    await this.lockWorkspaceWrite(tx, actor);
  }
  private async uploadTarget(tx: Tx, actor: Actor, row: UploadRow) {
    if (!row.target_item_id) return null;
    const target = await this.requireItem(tx, actor, row.target_item_id);
    if (!edits(target.role) || target.item.trashed_at || target.item.kind !== 'file') throw workspaceFileMissing();
    if (row.target_revision !== target.item.current_revision) throw this.versionConflict();
    return target.item;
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
    this.requireStorage();
    return this.transaction(async tx => {
      await this.requireWorkspaceRead(tx, actor);
      return mapUpload(await this.uploadRow(tx, actor, uploadId));
    });
  }
  async appendUpload(actor: Actor, uploadId: string, offsetValue: number, bytes: Buffer) {
    this.requireStorage();
    const id = fileId(uploadId);
    if (!Number.isSafeInteger(offsetValue) || offsetValue < 0) throw invalidRequest('Invalid upload offset.');
    return this.transaction(async tx => {
      await this.lockUploadWorkspace(tx, actor, id);
      const row = await this.uploadRow(tx, actor, id, true);
      await this.uploadTarget(tx, actor, row);
      if (row.state !== 'uploading') throw conflict('upload_state', 'This upload is no longer accepting parts.');
      const expected = Math.min(row.chunk_bytes, row.declared_size - offsetValue);
      if (offsetValue !== row.bytes_received || bytes.length !== expected) throw conflict('upload_offset', 'Check the upload progress and continue.');
      // Serialize the write and the acknowledged offset for this upload. A
      // competing retry cannot replace bytes after they were acknowledged.
      await this.storage.appendChunk(id, offsetValue, bytes);
      const next = offsetValue + bytes.length;
      await tx.$executeRaw`
        UPDATE workspace_file_uploads SET bytes_received = ${next}, updated_at = clock_timestamp() WHERE id = ${id}::uuid`;
      const [fresh] = await tx.$queryRaw<UploadRow[]>`SELECT * FROM workspace_file_uploads WHERE id = ${id}::uuid`;
      return mapUpload(fresh);
    });
  }
  async cancelUpload(actor: Actor, uploadId: string, input: unknown) {
    this.requireStorage();
    const id = fileId(uploadId);
    const command = parseCommand(input, [] as const);
    const result = await this.transaction(async tx => {
      await this.lockWorkspaceWrite(tx, actor);
      const row = await this.uploadRow(tx, actor, id, true);
      if (row.state === 'completed') throw conflict('upload_state', 'This upload already finished.');
      await tx.$executeRaw`UPDATE workspace_file_uploads SET state = 'cancelled', updated_at = clock_timestamp() WHERE id = ${id}::uuid`;
      await trackParts(tx, this.storage.backend(), id, row.declared_size, new Date());
      const [fresh] = await tx.$queryRaw<UploadRow[]>`SELECT * FROM workspace_file_uploads WHERE id = ${id}::uuid`;
      return mapUpload(fresh);
    });
    await this.recoverStorage();
    return result;
  }
  async completeUpload(actor: Actor, uploadId: string, input: unknown) {
    this.requireStorage();
    const id = fileId(uploadId);
    const command = parseCommand(input, [] as const);
    const payloadDigest = sha(['upload.complete', id]);
    const check = async (tx: Tx, inspecting = false) => {
      await this.lockUploadWorkspace(tx, actor, id);
      const replay = await this.replayCommand(tx, actor, actor.workspaceId, command.commandId, 'files.upload.complete', payloadDigest);
      if (replay) return { replay } as const;
      const row = await this.uploadRow(tx, actor, id, true);
      if (row.state !== 'uploading') throw conflict('upload_state', 'This upload is no longer active.');
      if (row.bytes_received !== row.declared_size) throw conflict('upload_incomplete', 'Upload every part before finishing.');
      const target = await this.uploadTarget(tx, actor, row);
      if (row.parent_id) {
        const parent = await this.accessToItem(tx, actor, row.parent_id);
        if (!parent || !parent.workspaceAccess || !edits(parent.role) || parent.item.kind !== 'folder' ||
            parent.item.trashed_at || parent.item.workspace_id !== actor.workspaceId) throw workspaceFileMissing();
      }
      await protectOriginal(tx, this.storage, row, inspecting);
      return { row, target } as const;
    };
    let inspected: UploadRow | null = null;
    let promoted: string | null = null;
    try {
      // Never keep an idle SQL transaction open during download and inspection.
      // Check identity, access, state and quota again immediately before publication.
      const before = await this.transaction(tx => check(tx, true));
      if (!before.row) return before.replay;
      const source = before.row;
      inspected = source;
      let bytes: Buffer;
      try {
        bytes = await this.storage.readUpload(id, source.declared_size);
      } catch (error) {
        // Another request using this command may have committed and cleaned up.
        // Only its authorized receipt can substitute for the missing parts.
        const after = await this.transaction(check);
        if (!after.row) return after.replay;
        throw error;
      }
      if (bytes.length !== source.declared_size) throw conflict('upload_incomplete', 'Upload every part before finishing.');
      const actualDigest = createHash('sha256').update(bytes).digest('hex');
      if (actualDigest !== source.expected_digest) throw conflict('upload_changed', 'The file changed while uploading. Start again.');
      verifyFileBytes(source.declared_type, bytes);
      const storageKey = await this.storage.promote(id, actualDigest, source.declared_type, bytes);
      promoted = storageKey;
      const result = await this.transaction(async tx => {
        const validated = await check(tx);
        if (!validated.row) return validated.replay;
        const row = validated.row;
        if (row.declared_size !== bytes.length || row.expected_digest !== actualDigest || row.declared_type !== source.declared_type)
          throw conflict('upload_changed', 'The file changed while uploading. Start again.');
        const target = validated.target;
        await reserveFileBytes(tx, target?.workspace_id ?? actor.workspaceId, bytes.length, target?.id, storageKey);
        const [workspace] = await tx.$queryRaw<{ uid: string }[]>`SELECT uid FROM workspaces WHERE id = ${actor.workspaceId}`;
        let itemId: string;
        if (row.target_item_id) {
          itemId = row.target_item_id;
          const [current] = await tx.$queryRaw<{ current_revision: number; name: string }[]>`
            SELECT current_revision, name FROM workspace_items WHERE id = ${itemId}::uuid FOR UPDATE`;
          if (!current) throw workspaceFileMissing();
          if (current.current_revision !== row.target_revision) throw this.versionConflict();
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
        await this.indexCurrentText(tx, itemId, (target?.current_revision || 0) + 1, row.declared_type, bytes);
        await tx.$executeRaw`DELETE FROM workspace_file_uploads WHERE id = ${id}::uuid`;
        await publishedOriginal(tx, this.storage.backend(), id, bytes.length);
        const access = await this.requireItem(tx, actor, itemId);
        const result = await this.detailValue(tx, actor, access);
        await this.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'files.upload.complete', payloadDigest, result);
        return result;
      }, 20000);
      await this.recoverStorage();
      return result;
    } catch (error) {
      // Keep transient or ambiguous failures retryable. Only a terminal
      // rejection after this actor's fully received session was verified can
      // release the pending original and its private parts immediately.
      if (inspected && error instanceof HttpException) {
        const code = (error.getResponse() as { code?: string }).code;
        if (error.getStatus() === 400 || error.getStatus() === 404 ||
            ['upload_state', 'version_conflict', 'storage_quota', 'upload_changed'].includes(code || '')) {
          const source = inspected;
          try {
            await this.transaction(tx => abandonedOriginal(tx, this.storage.backend(), source, promoted));
            await this.recoverStorage();
          } catch { Logger.warn('File upload cleanup deferred.', WorkspaceFilesService.name); }
        }
      }
      if (error instanceof HttpException) throw error;
      throw unavailable();
    }
  }

}

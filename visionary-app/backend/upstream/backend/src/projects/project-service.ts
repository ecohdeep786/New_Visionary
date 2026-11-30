import type { QuarantineStorage } from '../file/file-store';
import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { insertUploadIntent, lockWorkspaceWriteScope, PostgresFileStore, uploadClock } from '../file/file-store.sql';
import { FilePolicyError, prepareUploadIntent, UploadService, type UploadIntentInput } from '../file/upload.service';
import { projectUploadPage, projectUploadReceipt, type ProjectUploadReceipt } from './project-upload-receipt';
import { commandKey, contentDigest, encodePayload } from './project-lookups';
import {
  ProjectError,
  type ProjectOwner,
  type BuildProject,
  type ProjectRevision,
  type SaveRefusal,
  type SaveResult,
} from './project-types';

type Tx = Prisma.TransactionClient;
type ProjectRow = {
  id: string;
  initial_title: string;
  title: string;
  status: BuildProject['status'];
  current_revision: number;
  created_at: Date;
};
type RevisionRow = {
  project_id: string;
  revision_no: number;
  base_revision: number;
  payload_text: string;
  content_digest: string;
  restored_from: number | null;
  save_key: string;
  saved_at: Date;
};
type Edit = { projectId: string; owner: ProjectOwner; saveId: string; expectedBaseRevision: number };
type Action = { text: string } | { from: number };
const projectColumns = Prisma.sql`id, initial_title, title, status, current_revision, created_at`;
const revisionColumns = Prisma.sql`project_id, revision_no, base_revision, payload_text, content_digest, restored_from, save_key, saved_at`;
const unavailable = (): SaveRefusal => ({ ok: false, reason: 'not_owner', preservedLocal: true });

function project(row: ProjectRow, owner: ProjectOwner): BuildProject {
  return {
    projectId: row.id,
    title: row.title,
    status: row.status,
    currentRevision: row.current_revision,
    createdAt: row.created_at.toISOString(),
    owner: { ...owner },
  };
}
function revision(row: RevisionRow, owner: ProjectOwner): ProjectRevision {
  if (contentDigest(row.payload_text) !== row.content_digest) throw new ProjectError('integrity');
  const manifest = {
    contentDigest: row.content_digest,
    byteSize: Buffer.byteLength(row.payload_text),
    restoredFrom: row.restored_from,
  };
  return {
    projectId: row.project_id,
    revisionNo: row.revision_no,
    payload: JSON.parse(row.payload_text),
    manifest,
    savedBy: { ...owner },
    saveId: row.save_key,
    savedAt: row.saved_at.toISOString(),
  };
}
function pageSize(size: number) {
  if (!Number.isSafeInteger(size) || size < 1 || size > 50) throw new ProjectError('invalid_project');
  return size;
}
function projectId(id: string) {
  if (typeof id !== 'string' || !/^prj_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))
    throw new ProjectError('invalid_project');
  return id;
}

/** A verified server session supplies the UID. Every command and read checks current workspace authority. */
export class PrivateProjectService {
  constructor(private readonly db: PrismaClient, private readonly quarantine?: QuarantineStorage,
    private readonly wakeInspection?: () => Promise<void>) {}

  private scoped<T>(actor: ProjectOwner, run: (tx: Tx, owner: ProjectOwner) => Promise<T>) {
    const owner = { ...actor };
    if (
      [owner.uid, owner.workspaceId].some(
        (v) => typeof v !== 'string' || !v.length || v.length > 160 || /[\u0000-\u001f]/u.test(v),
      )
    )
      throw new ProjectError('unavailable');
    return this.db.$transaction(async (tx) => {
      if (!(await lockWorkspaceWriteScope(tx, owner.uid, owner.workspaceId)))
        throw new ProjectError('unavailable');
      return run(tx, owner);
    });
  }
  async createProject(actor: ProjectOwner, title: string, key: string) {
    commandKey(key);
    if (
      typeof title !== 'string' ||
      !title.trim() ||
      title.length > 180 ||
      /[\u0000-\u001f\u007f]/u.test(title)
    )
      throw new ProjectError('invalid_project');
    const cleanTitle = title.trim();
    return this.scoped(actor, async (tx, owner) => {
      await tx.$executeRaw`INSERT INTO build_projects(id,owner_uid,workspace_id,create_key,initial_title,title)
        VALUES (${'prj_' + randomUUID()},${owner.uid},${owner.workspaceId},${key},${cleanTitle},${cleanTitle}) ON CONFLICT(owner_uid,workspace_id,create_key) DO NOTHING`;
      const [row] = await tx.$queryRaw<ProjectRow[]>`SELECT ${projectColumns} FROM build_projects
        WHERE owner_uid=${owner.uid} AND workspace_id=${owner.workspaceId} AND create_key=${key}`;
      if (row.initial_title !== cleanTitle) throw new ProjectError('command_conflict');
      return {
        ...project(row, owner),
        title: row.initial_title,
        currentRevision: 0,
        status: 'draft' as const,
      };
    });
  }
  async list(actor: ProjectOwner, after: string | null = null, limit = 30, search = '', status = 'all') {
    if (
      typeof search !== 'string' ||
      search.length > 180 ||
      !['all', 'draft', 'in-progress', 'completed'].includes(status)
    )
      throw new ProjectError('invalid_project');
    pageSize(limit);
    if (after !== null) projectId(after);
    return this.scoped(actor, async (tx, owner) => {
      const rows = await tx.$queryRaw<ProjectRow[]>`SELECT ${projectColumns} FROM build_projects
        WHERE owner_uid=${owner.uid} AND workspace_id=${owner.workspaceId} AND id COLLATE "C" > ${after ?? ''}
        AND (${status}='all' OR status=${status}) AND strpos(lower(title), lower(${search})) > 0
        ORDER BY id COLLATE "C" LIMIT ${limit + 1}`;
      const items = rows.slice(0, limit).map((r) => project(r, owner));
      return { items, next: rows.length > limit ? items[items.length - 1].projectId : null };
    });
  }
  private async find(tx: Tx, owner: ProjectOwner, id: string) {
    const [row] = await tx.$queryRaw<ProjectRow[]>`SELECT ${projectColumns} FROM build_projects
      WHERE id=${id} AND owner_uid=${owner.uid} AND workspace_id=${owner.workspaceId} FOR UPDATE`;
    return row;
  }
  async beginUpload(
    id: string,
    actor: ProjectOwner,
    key: string,
    input: Omit<UploadIntentInput, 'uid' | 'workspaceId'>,
  ): Promise<ProjectUploadReceipt> {
    projectId(id);
    commandKey(key);
    const { name, declaredType, declaredSize, expectedDigest } = input;
    return this.scoped(actor, async (tx, owner) => {
      if (!(await this.find(tx, owner, id))) throw new ProjectError('unavailable');
      const [prior] = await tx.$queryRaw<Array<{ upload_id: string }>>`
        SELECT upload_id FROM project_file_uploads
        WHERE project_id = ${id} AND command_id = ${key}
          AND owner_uid = ${owner.uid} AND workspace_id = ${owner.workspaceId}`;
      if (prior) {
        const receipt = await projectUploadReceipt(tx, owner, id, prior.upload_id);
        if (
          receipt.name !== name ||
          receipt.declaredType !== declaredType ||
          receipt.declaredSize !== declaredSize ||
          receipt.expectedDigest !== expectedDigest
        ) throw new ProjectError('command_conflict');
        return receipt;
      }
      const upload = await prepareUploadIntent(
        { ...owner, name, declaredType, declaredSize, expectedDigest },
        () => uploadClock(tx),
      );
      await insertUploadIntent(tx, upload);
      await tx.$executeRaw`INSERT INTO project_file_uploads(upload_id, project_id, owner_uid, workspace_id, command_id)
        VALUES (${upload.id}, ${id}, ${owner.uid}, ${owner.workspaceId}, ${key})`;
      return projectUploadReceipt(tx, owner, id, upload.id);
    });
  }

  async listUploads(id: string, actor: ProjectOwner, after = '') {
    projectId(id);
    if (typeof after !== 'string' || (after !== '' && !/^file_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(after)))
      throw new ProjectError('invalid_project');
    return this.scoped(actor, async (tx, owner) => {
      if (!(await this.find(tx, owner, id))) throw new ProjectError('unavailable');
      return projectUploadPage(tx, owner, id, after);
    });
  }

  async uploadProgress(id: string, owner: ProjectOwner, uploadId: string): Promise<ProjectUploadReceipt> {
    projectId(id);
    return this.scoped(owner, (tx, scope) => projectUploadReceipt(tx, scope, id, uploadId));
  }

  private transfers(id: string, owner: ProjectOwner) {
    projectId(id);
    if (!this.quarantine) throw new Error('Project upload storage unavailable.');
    return new UploadService(new PostgresFileStore(this.db, {
      projectId: id, workspaceId: owner.workspaceId,
    }), this.quarantine);
  }

  async appendUpload(id: string, owner: ProjectOwner, uploadId: string, offset: number, bytes: Uint8Array) {
    await this.transfers(id, owner).appendChunk(uploadId, owner.uid, offset, bytes);
    return this.uploadProgress(id, owner, uploadId);
  }

  async completeUpload(id: string, owner: ProjectOwner, uploadId: string) {
    try {
      const { queued } = await this.transfers(id, owner).verifyForInspection(uploadId, owner.uid);
      if (queued && this.wakeInspection) {
        try { await this.wakeInspection(); }
        catch { console.warn(JSON.stringify({event:'project_inspection_wakeup_deferred'})); }
      }
    } catch (error) {
      if (!(error instanceof FilePolicyError) || error.code !== 'state_conflict') throw error;
      const current = await this.uploadProgress(id, owner, uploadId);
      if (['checking', 'ready', 'rejected'].includes(current.state)) return current;
      throw error;
    }
    return this.uploadProgress(id, owner, uploadId);
  }

  async cancelUpload(id: string, owner: ProjectOwner, uploadId: string) {
    await this.transfers(id, owner).cancel(uploadId, owner.uid);
    return this.uploadProgress(id, owner, uploadId);
  }

  async current(id: string, actor: ProjectOwner) {
    projectId(id);
    return this.scoped(actor, async (tx, owner) => {
      const row = await this.find(tx, owner, id);
      if (!row) throw new ProjectError('unavailable');
      const [head] = await tx.$queryRaw<RevisionRow[]>`SELECT ${revisionColumns} FROM build_revisions
        WHERE project_id=${id} AND revision_no=${row.current_revision}`;
      if (!head && row.current_revision !== 0) throw new ProjectError('integrity');
      return { project: project(row, owner), head: head ? revision(head, owner) : null };
    });
  }
  async history(
    id: string,
    actor: ProjectOwner,
    after = 0,
    limit = 30,
  ): Promise<ProjectRevision[] | SaveRefusal> {
    projectId(id);
    pageSize(limit);
    if (!Number.isSafeInteger(after) || after < 0 || after > 2147483647)
      throw new ProjectError('invalid_project');
    return this.scoped(actor, async (tx, owner) => {
      if (!(await this.find(tx, owner, id))) return unavailable();
      const rows = await tx.$queryRaw<RevisionRow[]>`SELECT ${revisionColumns} FROM build_revisions
        WHERE project_id=${id} AND revision_no>${after} ORDER BY revision_no LIMIT ${limit}`;
      return rows.map((row) => revision(row, owner));
    });
  }
  saveDraft(input: Edit & { payload: unknown }) {
    return this.commit(input, { text: encodePayload(input.payload) });
  }
  restore(input: Edit & { fromRevisionNo: number }) {
    if (
      !Number.isSafeInteger(input.fromRevisionNo) ||
      input.fromRevisionNo < 1 ||
      input.fromRevisionNo > 2147483647
    )
      throw new ProjectError('invalid_project');
    return this.commit(input, { from: input.fromRevisionNo });
  }
  private commit(input: Edit, action: Action): Promise<SaveResult | SaveRefusal> {
    const { projectId: id, saveId, expectedBaseRevision: base } = input;
    projectId(id);
    commandKey(saveId);
    if (!Number.isSafeInteger(base) || base < 0 || base >= 2147483647)
      throw new ProjectError('invalid_project');
    return this.scoped(input.owner, async (tx, owner) => {
      const row = await this.find(tx, owner, id);
      if (!row) return unavailable();
      const from = 'from' in action ? action.from : null;
      const [prior] = await tx.$queryRaw<
        RevisionRow[]
      >`SELECT ${revisionColumns} FROM build_revisions WHERE project_id=${id} AND save_key=${saveId}`;
      if (prior) {
        if (
          prior.base_revision !== base ||
          prior.restored_from !== from ||
          ('text' in action && prior.payload_text !== action.text)
        )
          throw new ProjectError('command_conflict');
        return {
          outcome: 'duplicate',
          projectId: id,
          revisionNo: prior.revision_no,
          manifest: revision(prior, owner).manifest,
        };
      }
      if (row.current_revision !== base)
        return {
          ok: false,
          reason: 'revision_conflict',
          preservedLocal: true,
          currentRevision: row.current_revision,
        };
      let text: string;
      if ('text' in action) text = action.text;
      else {
        const [source] = await tx.$queryRaw<
          RevisionRow[]
        >`SELECT ${revisionColumns} FROM build_revisions WHERE project_id=${id} AND revision_no=${action.from}`;
        if (!source) throw new ProjectError('unknown_revision');
        revision(source, owner);
        text = source.payload_text;
      }
      const no = base + 1;
      const [saved] = await tx.$queryRaw<RevisionRow[]>`INSERT INTO build_revisions
        (project_id,revision_no,base_revision,save_key,payload_text,content_digest,restored_from)
        VALUES (${id},${no},${base},${saveId},${text},${contentDigest(text)},${from}::int) RETURNING ${revisionColumns}`;
      const data = JSON.parse(text);
      const title =
        data && typeof data.title === 'string' && data.title.trim() && data.title.length <= 180
          ? data.title.trim()
          : row.title;
      const status =
        data && ['draft', 'in-progress', 'completed'].includes(data.status) ? data.status : row.status;
      const updated =
        await tx.$executeRaw`UPDATE build_projects SET current_revision=${no},title=${title},status=${status} WHERE id=${id} AND owner_uid=${owner.uid}
        AND workspace_id=${owner.workspaceId} AND current_revision=${base}`;
      if (updated !== 1) throw new ProjectError('integrity');
      return {
        outcome: 'committed',
        projectId: id,
        revisionNo: no,
        manifest: revision(saved, owner).manifest,
      };
    });
  }
  static verifyManifest(value: ProjectRevision): boolean {
    const text = encodePayload(value.payload);
    return (
      contentDigest(text) === value.manifest.contentDigest &&
      Buffer.byteLength(text) === value.manifest.byteSize
    );
  }
}

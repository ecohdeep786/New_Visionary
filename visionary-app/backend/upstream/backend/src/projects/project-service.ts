import { isConsentVersion } from '../consent/consent-types';
import { ManifestError } from '../file/manifest-types';
import type { QuarantineStorage } from '../file/file-store';
import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { insertUploadIntent, lockWorkspaceWriteScope, PostgresFileStore, uploadClock } from '../file/file-store.sql';
import { FilePolicyError, prepareUploadIntent, UploadService, type UploadIntentInput } from '../file/upload.service';
import { projectUploadPage, projectUploadReceipt, type ProjectUploadReceipt } from './project-upload-receipt';
import { filesDigest, readRevisionFiles, savedFileForDownload, resolveRevisionFiles, retainRevisionFiles, selectedFileIds, verifyStoredFiles,
  type GenerationReader, type RevisionFile } from './revision-files';
import { commandKey, contentDigest, encodePayload } from './project-lookups';
import type { projectSourceQuery, SourceCommand, SourcePin } from './project-source-contract';
import type { ProjectSources } from './project-sources';
import { ProjectRuns, type startBuildRun } from './project-runs';
import type { ProjectDeployments, prepareDeployment, confirmDeployment } from './project-deployments';
import type { ProjectCopilot } from './project-copilot';
import type { copilotApplyCommand, copilotPromptCommand, copilotRejectCommand, copilotStartCommand } from './build-copilot.contract';
import type { ProjectApps } from './project-apps';
import type { buildAppCommand, BuildAppTarget } from './project-app.contract';
import {
  ProjectError,
  type ProjectOwner,
  type BuildProject,
  type ProjectLearningOrigin,
  type ProjectLessonReference,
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
  learning_origin: ProjectLearningOrigin | null;
};
type RevisionRow = {
  project_id: string;
  revision_no: number;
  base_revision: number;
  payload_text: string;
  content_digest: string;
  files_digest: string | null;
  restored_from: number | null;
  save_key: string;
  saved_at: Date;
};
type Edit = { projectId: string; owner: ProjectOwner; saveId: string; expectedBaseRevision: number };
type Action = { text: string; fileIds?: string[]; sourcePin?: SourcePin } | { from: number };
const projectColumns = Prisma.sql`id, initial_title, title, status, current_revision, created_at, learning_origin`;
const revisionColumns = Prisma.sql`project_id, revision_no, base_revision, payload_text, content_digest, files_digest, restored_from, save_key, saved_at`;
const unavailable = (): SaveRefusal => ({ ok: false, reason: 'not_owner', preservedLocal: true });

function project(row: ProjectRow, owner: ProjectOwner): BuildProject {
  return {
    projectId: row.id,
    title: row.title,
    status: row.status,
    currentRevision: row.current_revision,
    createdAt: row.created_at.toISOString(),
    owner: { ...owner },
    ...(row.learning_origin && { learningOrigin: row.learning_origin }),
  };
}
function revision(row: RevisionRow, owner: ProjectOwner, files: RevisionFile[] = [], sourceFilesDigest?: string): ProjectRevision {
  if (filesDigest(files) !== row.files_digest) throw new ProjectError('integrity');
  if (contentDigest(row.payload_text) !== row.content_digest) throw new ProjectError('integrity');
  const manifest = {
    contentDigest: row.content_digest,
    ...(row.files_digest && { filesDigest: row.files_digest }),
    ...(sourceFilesDigest && { sourceFilesDigest }),
    byteSize: Buffer.byteLength(row.payload_text),
    restoredFrom: row.restored_from,
  };
  return {
    projectId: row.project_id,
    revisionNo: row.revision_no,
    payload: JSON.parse(row.payload_text),
    ...(files.length && { files }),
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
    private readonly wakeInspection?: () => Promise<void>, private readonly originals?: GenerationReader,
    private readonly downloadPolicyVersion?: string | (() => string | undefined), private readonly sources?: ProjectSources,
    private readonly runs?: ProjectRuns, private readonly deployments?: ProjectDeployments, private readonly copilot?: ProjectCopilot,
    private readonly apps?: ProjectApps) {}

  private scoped<T>(actor: ProjectOwner, run: (tx: Tx, owner: ProjectOwner) => Promise<T>, timeout?: number) {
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
    }, timeout ? { timeout } : undefined);
  }
  async createProject(actor: ProjectOwner, title: string, key: string,
    lesson?: ProjectLessonReference & { resolveOrigin: () => Promise<Pick<ProjectLearningOrigin, 'title' | 'brief'>> }) {
    commandKey(key);
    if (
      typeof title !== 'string' ||
      !title.trim() ||
      title.length > 180 ||
      /[\u0000-\u001f\u007f]/u.test(title)
    )
      throw new ProjectError('invalid_project');
    const cleanTitle = title.trim();
    const lookup = async (tx: Tx, owner: ProjectOwner) => {
      const [row] = await tx.$queryRaw<ProjectRow[]>`SELECT ${projectColumns} FROM build_projects
        WHERE owner_uid=${owner.uid} AND workspace_id=${owner.workspaceId} AND create_key=${key}`;
      return row;
    };
    function receipt(row: ProjectRow, owner: ProjectOwner) {
      const result = project(row, owner);
      if (row.initial_title !== cleanTitle || result.learningOrigin?.sessionId !== lesson?.sessionId ||
          result.learningOrigin?.sourceRevision !== lesson?.sourceRevision) throw new ProjectError('command_conflict');
      return { ...result, title: row.initial_title, currentRevision: 0, status: 'draft' as const };
    }
    let origin: ProjectLearningOrigin | null = null;
    if (lesson) {
      const prior = await this.scoped(actor, async (tx, owner) => {
        const row = await lookup(tx, owner);
        return row ? receipt(row, owner) : null;
      });
      if (prior) return prior;
      // The catalogue uses a separate database connection. Resolve it outside the project locks.
      const { title, brief } = await lesson.resolveOrigin();
      origin = { sessionId: lesson.sessionId, sourceRevision: lesson.sourceRevision, title, ...(brief && { brief }) };
    }
    return this.scoped(actor, async (tx, owner) => {
      await tx.$executeRaw`INSERT INTO build_projects(id,owner_uid,workspace_id,create_key,initial_title,title,learning_origin)
        VALUES (${'prj_' + randomUUID()},${owner.uid},${owner.workspaceId},${key},${cleanTitle},${cleanTitle},${origin && JSON.stringify(origin)}::jsonb)
        ON CONFLICT(owner_uid,workspace_id,create_key) DO NOTHING`;
      return receipt(await lookup(tx, owner), owner);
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

  async downloadFile(id: string, actor: ProjectOwner, version: number, uploadId: string, confirmSession: () => Promise<void>,
    signal?: AbortSignal, confirmation?: unknown) {
    projectId(id);
    selectedFileIds([uploadId]);
    if (!Number.isSafeInteger(version) || version < 1 || version >= 2147483647)
      throw new ProjectError('invalid_project');
    if (!this.originals?.read) throw Error('Private original read unavailable.');
    const currentPolicy = () => typeof this.downloadPolicyVersion === 'function'
      ? this.downloadPolicyVersion() : this.downloadPolicyVersion;
    const policy = currentPolicy();
    const input = confirmation as Record<string, unknown> | null;
    if (!isConsentVersion(policy) || !input || typeof input !== 'object' || Array.isArray(input) ||
        Object.keys(input).sort().join(',') !== 'confirmationId,confirmed,policy' ||
        input.confirmed !== true || input.policy !== policy || typeof input.confirmationId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(input.confirmationId))
      throw new ProjectError('download_permission');
    // The same decision cannot be replayed against another file, policy or revision.
    const subject = { ...actor };
    const receipt = 'once_' + contentDigest(JSON.stringify([subject.uid, input.confirmationId]));
    const resource = 'saved_' + version + '_' + contentDigest(JSON.stringify([
      receipt, subject.workspaceId, id, version, uploadId, policy,
    ]));
    // Serialize with withdrawal on the person lock, but never hold SQL open during storage I/O.
    const pin = (action: 'issue' | 'consume') => this.scoped(subject, async (tx, owner) => {
      const file = await savedFileForDownload(tx, owner, id, version, uploadId);
      if (currentPolicy() !== policy) throw new ProjectError('download_permission');
      const [result] = await tx.$queryRaw<Array<{ accepted: boolean }>>`
        SELECT saved_download_once(${owner.uid}, ${receipt}, ${resource}, ${policy}, ${action}) AS accepted`;
      if (result?.accepted !== true) throw new ProjectError('download_permission');
      return file;
    });
    signal?.throwIfAborted();
    const before = await pin('issue');
    let bytes: Uint8Array;
    try {
      bytes = await this.originals.read(before, before.storageGeneration, signal);
    } catch (error) {
      if (error instanceof ManifestError) throw new ProjectError('unavailable');
      throw error;
    }
    // The object read happens outside SQL. Recheck the session and current membership before delivering bytes.
    signal?.throwIfAborted();
    await confirmSession();
    const after = await pin('consume');
    if (currentPolicy() !== policy) throw new ProjectError('download_permission');
    signal?.throwIfAborted();
    if (before.objectId !== after.objectId || before.generation !== after.generation ||
        before.storageGeneration !== after.storageGeneration || before.digest !== after.digest ||
        before.size !== after.size || before.type !== after.type || before.bucket !== after.bucket ||
        before.objectName !== after.objectName || bytes.byteLength !== after.size)
      throw new ProjectError('unavailable');
    return bytes;
  }

  async current(id: string, actor: ProjectOwner) {
    projectId(id);
    return this.scoped(actor, async (tx, owner) => {
      const row = await this.find(tx, owner, id);
      if (!row) throw new ProjectError('unavailable');
      if (!row.current_revision) return { project: project(row, owner), head: null };
      const [head] = await tx.$queryRaw<RevisionRow[]>`SELECT ${revisionColumns} FROM build_revisions
        WHERE project_id=${id} AND revision_no=${row.current_revision}`;
      if (!head) throw new ProjectError('integrity');
      return { project: project(row, owner), head: await this.readRevision(tx, owner, head) };
    });
  }

  sourceDraft(id: string, actor: ProjectOwner, query: ReturnType<typeof projectSourceQuery>) {
    return this.withSources(id, actor, (sources, tx, scope) => sources.read(tx, scope, query));
  }

  portfolioRevisions(id: string, actor: ProjectOwner, before: number | null) {
    projectId(id);
    return this.scoped(actor, async (tx, owner) => {
      const project = await this.find(tx, owner, id);
      if (!project) throw new ProjectError('unavailable');
      const rows = await tx.$queryRaw<{ revision: number; savedAt: Date }[]>`
        SELECT revision_no AS revision,saved_at AS "savedAt" FROM build_revisions
        WHERE project_id=${id} AND (${before}::int IS NULL OR revision_no<${before}::int)
        ORDER BY revision_no DESC LIMIT 21`;
      return { title: project.title, items: rows.slice(0, 20), next: rows.length > 20 ? rows[19].revision : null };
    });
  }

  portfolioRevision(id: string, actor: ProjectOwner, version: number, includeFiles: boolean) {
    projectId(id);
    return this.scoped(actor, async (tx, owner) => {
      if (!await this.find(tx, owner, id)) throw new ProjectError('unavailable');
      const [row] = await tx.$queryRaw<Pick<RevisionRow, 'payload_text' | 'content_digest' | 'saved_at'>[]>`
        SELECT payload_text,content_digest,saved_at FROM build_revisions WHERE project_id=${id} AND revision_no=${version}`;
      if (!row) throw new ProjectError('unknown_revision');
      if (contentDigest(row.payload_text) !== row.content_digest) throw new ProjectError('integrity');
      const { title, body } = JSON.parse(row.payload_text);
      if (typeof title !== 'string' || !title.trim() || title.length > 180 || typeof body !== 'string') throw new ProjectError('integrity');
      const files = includeFiles && this.sources ? (await this.sources.atRevision(tx, id, version)).files : [];
      if (includeFiles && !this.sources) throw new ProjectError('unavailable');
      return { title, body: includeFiles ? body : '', savedAt: row.saved_at.toISOString(), files };
    });
  }

  saveSourceDraft(id: string, actor: ProjectOwner, command: SourceCommand) {
    return this.withSources(id, actor, (sources, tx, scope) => sources.command(tx, scope, command));
  }

  copilotState(id: string, actor: ProjectOwner, selected: string | null) {
    const copilot = this.copilotStore();
    return this.withSources(id, actor, (sources, tx, scope) => copilot.state(tx, scope, sources, selected));
  }

  saveCopilotPrompt(id: string, actor: ProjectOwner, command: ReturnType<typeof copilotPromptCommand>) {
    const copilot = this.copilotStore();
    return this.withSources(id, actor, (_sources, tx, scope) => copilot.savePrompt(tx, scope, command));
  }

  startCopilot(id: string, actor: ProjectOwner, command: ReturnType<typeof copilotStartCommand>, profile: Record<string, unknown>) {
    const copilot = this.copilotStore();
    return this.withSources(id, actor, (sources, tx, scope) => copilot.start(tx, scope, sources, command, profile));
  }

  readCopilot(id: string, actor: ProjectOwner, runId: string, after: number | null) {
    const copilot = this.copilotStore();
    return this.withSources(id, actor, (_sources, tx, scope) => copilot.read(tx, scope, runId, after));
  }

  cancelCopilot(id: string, actor: ProjectOwner, runId: string) {
    const copilot = this.copilotStore();
    return this.withSources(id, actor, (_sources, tx, scope) => copilot.cancel(tx, scope, runId));
  }

  rejectCopilot(id: string, actor: ProjectOwner, runId: string, command: ReturnType<typeof copilotRejectCommand>) {
    const copilot = this.copilotStore();
    return this.withSources(id, actor, (_sources, tx, scope) => copilot.reject(tx, scope, runId, command));
  }

  applyCopilot(id: string, actor: ProjectOwner, runId: string, command: ReturnType<typeof copilotApplyCommand>) {
    const copilot = this.copilotStore();
    return this.withSources(id, actor, (sources, tx, scope) => copilot.apply(tx, scope, sources, runId, command));
  }

  private copilotStore() {
    if (!this.copilot) throw new ProjectError('unavailable');
    return this.copilot;
  }

  listRuns(id: string, actor: ProjectOwner) {
    const runs = this.runStore();
    return this.withSources(id, actor, (_sources, tx, scope) => runs.list(tx, scope));
  }

  startRun(id: string, actor: ProjectOwner, input: ReturnType<typeof startBuildRun>) {
    const runs = this.runStore();
    return this.withSources(id, actor, (sources, tx, scope) => runs.start(tx, scope, sources, input));
  }

  readRun(id: string, actor: ProjectOwner, runId: string) {
    const runs = this.runStore();
    return this.withSources(id, actor, (_sources, tx, scope) => runs.detail(tx, scope, runId));
  }

  buildAppFrame(id: string, actor: ProjectOwner, target: BuildAppTarget) {
    const apps = this.apps;
    if (!apps) throw new ProjectError('unavailable');
    return this.withSources(id, actor, (_sources, tx, scope) => apps.frame(tx, scope, target));
  }

  async buildAppAction(id: string, actor: ProjectOwner, target: BuildAppTarget, command: ReturnType<typeof buildAppCommand>, confirmSession: () => Promise<void>) {
    const apps = this.apps;
    if (!apps) throw new ProjectError('unavailable');
    const binding = { version: 1, ...actor, projectId: id, targetId: target.id, kind: target.kind, commandId: command.commandId };
    const prepared = await this.withSources(id, actor, (sources, tx, scope) => apps.prepare(tx, scope, sources, target, command));
    if (prepared.kind === 'replay') return { ...binding, ...prepared.receipt };
    const { initialDigest, sourceDigest, sources, state } = prepared;
    const rendered = await apps.runtime.step({ sourceDigest, sources, state, commandId: command.commandId, action: command.action });
    await confirmSession();
    const receipt = await this.withSources(id, actor, (_sources, tx, scope) => apps.commit(tx, scope, target, command, initialDigest, rendered));
    return { ...binding, ...receipt };
  }

  runEvents(id: string, actor: ProjectOwner, runId: string, after: number) {
    const runs = this.runStore();
    return this.withSources(id, actor, (_sources, tx, scope) => runs.events(tx, scope, runId, after));
  }

  cancelRun(id: string, actor: ProjectOwner, runId: string) {
    const runs = this.runStore();
    return this.withSources(id, actor, (_sources, tx, scope) => runs.cancel(tx, scope, runId));
  }

  private runStore() {
    if (!this.runs) throw new ProjectError('unavailable');
    return this.runs;
  }

  listDeployments(id: string, actor: ProjectOwner, before: number | null) {
    const deployments = this.deploymentStore();
    return this.withSources(id, actor, (_sources, tx, scope) => deployments.list(tx, scope, before));
  }

  readDeployment(id: string, actor: ProjectOwner, deploymentId: string | null) {
    const deployments = this.deploymentStore();
    return this.withSources(id, actor, (_sources, tx, scope) => deployments.read(tx, scope, deploymentId));
  }

  prepareDeployment(id: string, actor: ProjectOwner, input: ReturnType<typeof prepareDeployment>) {
    const deployments = this.deploymentStore();
    return this.withSources(id, actor, (_sources, tx, scope) => deployments.prepare(tx, scope, input));
  }

  readDeploymentReview(id: string, actor: ProjectOwner, reviewId: string) {
    const deployments = this.deploymentStore();
    return this.withSources(id, actor, (_sources, tx, scope) => deployments.review(tx, scope, reviewId));
  }

  confirmDeployment(id: string, actor: ProjectOwner, input: ReturnType<typeof confirmDeployment>) {
    const deployments = this.deploymentStore();
    return this.withSources(id, actor, (_sources, tx, scope) => deployments.confirm(tx, scope, input));
  }

  private deploymentStore() {
    if (!this.deployments) throw new ProjectError('unavailable');
    return this.deployments;
  }

  private withSources<T>(id: string, actor: ProjectOwner,
    run: (sources: ProjectSources, tx: Tx, scope: ProjectOwner & { projectId: string; headRevision: number }) => Promise<T>) {
    projectId(id);
    const sources = this.sources;
    if (!sources) throw new ProjectError('unavailable');
    return this.scoped(actor, async (tx, owner) => {
      const row = await this.find(tx, owner, id);
      if (!row) throw new ProjectError('unavailable');
      return run(sources, tx, { ...owner, projectId: id, headRevision: row.current_revision });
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
      const files = await readRevisionFiles(tx, id, rows.filter(r => r.files_digest).map(r => r.revision_no));
      const links = this.sources && rows.length ? await tx.buildRevisionSource.findMany({
        where: { projectId: id, revisionNo: { in: rows.map(row => row.revision_no) } },
        select: { revisionNo: true, snapshotDigest: true },
      }) : [];
      const digests = new Map(links.map(link => [link.revisionNo, link.snapshotDigest]));
      return rows.map(row => revision(row, owner, files.get(row.revision_no), digests.get(row.revision_no)));
    });
  }
  private async readRevision(tx: Tx, owner: ProjectOwner, row: RevisionRow) {
    const files = row.files_digest ? (await readRevisionFiles(tx, row.project_id, [row.revision_no])).get(row.revision_no) : [];
    const sources = await this.sources?.link(tx, row.project_id, row.revision_no);
    return revision(row, owner, files, sources?.snapshotDigest);
  }
  private async versionAt(tx: Tx, owner: ProjectOwner, id: string, no: number) {
    const [row] = await tx.$queryRaw<RevisionRow[]>`SELECT ${revisionColumns} FROM build_revisions
      WHERE project_id=${id} AND revision_no=${no}`;
    if (!row) throw new ProjectError('unknown_revision');
    return this.readRevision(tx, owner, row);
  }

  saveDraft(input: Edit & { payload: unknown; fileIds?: unknown; sourcePin?: SourcePin }) {
    const fileIds = input.fileIds === undefined ? undefined : selectedFileIds(input.fileIds);
    return this.commit(input, { text: encodePayload(input.payload), fileIds, sourcePin: input.sourcePin });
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
      const sourcePin = 'text' in action ? action.sourcePin : undefined;
      if (sourcePin && !this.sources) throw new ProjectError('unavailable');
      const [prior] = await tx.$queryRaw<
        RevisionRow[]
      >`SELECT ${revisionColumns} FROM build_revisions WHERE project_id=${id} AND save_key=${saveId}`;
      if (prior) {
        const original = await this.readRevision(tx, owner, prior);
        if (this.sources && !this.sources.ownsPin(await this.sources.link(tx, id, prior.revision_no), sourcePin))
          throw new ProjectError('command_conflict');
        if (
          prior.base_revision !== base ||
          prior.restored_from !== from ||
          ('text' in action && prior.payload_text !== action.text)
        )
          throw new ProjectError('command_conflict');
        if ('text' in action) {
          // Older clients omit fileIds. Their command means inherit the base version's files.
          const baseVersion = action.fileIds === undefined && base > 0
            ? await this.versionAt(tx, owner, id, base) : undefined;
          const ids = action.fileIds ?? (baseVersion?.files ?? []).map(f => f.uploadId);
          if (JSON.stringify(ids) !== JSON.stringify((original.files ?? []).map(f => f.uploadId)))
            throw new ProjectError('command_conflict');
        }
        return {
          outcome: 'duplicate',
          projectId: id,
          revisionNo: prior.revision_no,
          manifest: original.manifest,
        };
      }
      if (row.current_revision !== base)
        return {
          ok: false,
          reason: 'revision_conflict',
          preservedLocal: true,
          currentRevision: row.current_revision,
        };
      const sourceNo = 'from' in action ? action.from : action.fileIds === undefined ? base : 0;
      const source = sourceNo ? await this.versionAt(tx, owner, id, sourceNo) : undefined;
      if ('from' in action && (source?.payload as { deviceTextOnly?: unknown } | undefined)?.deviceTextOnly === true)
        throw new ProjectError('invalid_project');
      const text = 'text' in action ? action.text : encodePayload(source!.payload);
      const data = JSON.parse(text);
      // A restore preserves its original evidence and status. New completion
      // claims require all three self-review steps, including from older clients.
      if ('text' in action && data?.status === 'completed' && (!Array.isArray(data.milestones) ||
          data.milestones.length !== 3 || !data.milestones.every((step: unknown) => step === true)))
        throw new ProjectError('invalid_project');
      const ids = ('text' in action ? action.fileIds : undefined) ?? (source?.files ?? []).map(f => f.uploadId);
      const files = await resolveRevisionFiles(tx, owner, id, ids);
      const digest = filesDigest(files);
      if (source && digest !== (source.manifest.filesDigest ?? null)) throw new ProjectError('file_unavailable');
      const sources = await this.sources?.prepare(tx, id, base, from, sourcePin);
      const no = base + 1;
      const [saved] = await tx.$queryRaw<RevisionRow[]>`INSERT INTO build_revisions
        (project_id,revision_no,base_revision,save_key,payload_text,content_digest,restored_from,files_digest)
        VALUES (${id},${no},${base},${saveId},${text},${contentDigest(text)},${from}::int,${digest}) RETURNING ${revisionColumns}`;
      await retainRevisionFiles(tx, id, no, files);
      if (sources) await this.sources!.attach(tx, id, base, no, sources);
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
      await verifyStoredFiles(files, this.originals);
      return {
        outcome: 'committed',
        projectId: id,
        revisionNo: no,
        manifest: revision(saved, owner, files, sources?.manifest.digest).manifest,
      };
    }, 18_000);
  }
  static verifyManifest(value: ProjectRevision): boolean {
    const text = encodePayload(value.payload);
    return (
      filesDigest(value.files ?? []) === (value.manifest.filesDigest ?? null) &&
      contentDigest(text) === value.manifest.contentDigest &&
      Buffer.byteLength(text) === value.manifest.byteSize
    );
  }
}

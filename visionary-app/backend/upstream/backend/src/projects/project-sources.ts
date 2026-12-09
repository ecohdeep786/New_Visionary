import type { Prisma, ProjectDraft } from '@prisma/client';
import { contentDigest } from './project-lookups';
import { emptySourceManifest, maximumSourceRevision, normalizeSources, startOfFile } from './project-source-contract';
import type { projectSourceQuery, SourceCommand, SourceFile, SourceManifest, SourcePin, SourceSelection } from './project-source-contract';
import { ProjectError, type ProjectOwner } from './project-types';

type Tx = Prisma.TransactionClient;
export type ProjectSourceScope = ProjectOwner & { projectId: string; headRevision: number };
type DraftState = { baseRevision: number; revision: number; manifest: SourceManifest; selectedPath: string | null;
  selection: SourceSelection; updatedAt: Date | null };
type VersionSource = { manifest: SourceManifest; pin: SourcePin | null };
const conflict = () => new ProjectError('draft_conflict');
const findFile = (manifest: SourceManifest, path: string | null) => manifest.files.find(entry => entry.path === path);

function verify(files: unknown, expected: string) {
  const manifest = normalizeSources(files, true);
  if (manifest.digest !== expected) throw new ProjectError('integrity');
  return manifest;
}

function sourceReceipt(scope: ProjectSourceScope, commandId: string, revision: number, manifestDigest: string, replayed: boolean) {
  const { uid, workspaceId, projectId } = scope;
  return { version: 1, uid, workspaceId, projectId, commandId, revision, manifestDigest, replayed };
}

/** Commands and snapshots use the caller's locked private-project transaction. */
export class ProjectSources {
  private async snapshot(tx: Tx, projectId: string, digest: string) {
    const row = await tx.projectSourceSnapshot.findUnique({ where: { projectId_digest: { projectId, digest } }, select: { sourceFiles: true } });
    if (!row) throw new ProjectError('integrity');
    return verify(row.sourceFiles, digest);
  }

  async atRevision(tx: Tx, projectId: string, revision: number): Promise<SourceManifest> {
    if (revision === 0) return emptySourceManifest;
    // Revisions written by older releases inherit from their base or their
    // explicit restore target. Follow that lineage until a source pin is found.
    const [visible] = await tx.$queryRaw<{ digest: string | null }[]>`
      WITH RECURSIVE lineage AS (
        SELECT r.revision_no, COALESCE(r.restored_from, r.base_revision) AS parent, s.snapshot_digest
        FROM build_revisions r LEFT JOIN build_revision_sources s USING (project_id, revision_no)
        WHERE r.project_id=${projectId} AND r.revision_no=${revision}
        UNION ALL
        SELECT r.revision_no, COALESCE(r.restored_from, r.base_revision), s.snapshot_digest
        FROM lineage l JOIN build_revisions r ON r.project_id=${projectId} AND r.revision_no=l.parent AND r.revision_no<l.revision_no
        LEFT JOIN build_revision_sources s ON s.project_id=r.project_id AND s.revision_no=r.revision_no
        WHERE l.snapshot_digest IS NULL
      )
      SELECT snapshot_digest AS digest FROM lineage ORDER BY revision_no ASC LIMIT 1`;
    if (!visible) throw new ProjectError('unknown_revision');
    return visible.digest ? this.snapshot(tx, projectId, visible.digest) : emptySourceManifest;
  }

  private savedDraft(tx: Tx, projectId: string) {
    return tx.projectDraft.findUnique({ where: { projectId } });
  }

  private fromRow(row: ProjectDraft): DraftState {
    const manifest = verify(row.sourceFiles, row.manifestDigest);
    const text = findFile(manifest, row.selectedPath)?.text;
    if (row.selectedPath !== null && (text === undefined || row.selectionEnd > text.length)) throw new ProjectError('integrity');
    return { baseRevision: row.baseRevision, revision: row.revision, manifest, selectedPath: row.selectedPath,
      selection: { start: row.selectionStart, end: row.selectionEnd, scrollTop: row.scrollTop }, updatedAt: row.updatedAt };
  }

  async workingDraft(tx: Tx, scope: ProjectSourceScope): Promise<DraftState> {
    const row = await this.savedDraft(tx, scope.projectId);
    if (row) return this.fromRow(row);
    const manifest = await this.atRevision(tx, scope.projectId, scope.headRevision);
    return { manifest, baseRevision: scope.headRevision, revision: 0, updatedAt: null,
      selectedPath: manifest.files[0]?.path ?? null, selection: startOfFile };
  }

  async read(tx: Tx, scope: ProjectSourceScope, query: ReturnType<typeof projectSourceQuery>) {
    const { projectId, headRevision } = scope;
    if (query.revision !== null && query.revision > headRevision) throw new ProjectError('unknown_revision');
    const draft = query.revision === null ? await this.workingDraft(tx, scope) : null;
    const baseRevision = draft?.baseRevision ?? query.revision!;
    const base = draft?.revision === 0 ? draft.manifest : await this.atRevision(tx, projectId, baseRevision);
    const manifest = draft?.manifest ?? base;
    const requestedPath = query.path ?? draft?.selectedPath ?? manifest.files[0]?.path ?? null;
    const file = findFile(manifest, requestedPath) ?? null;
    const baseFile = findFile(base, requestedPath) ?? null;
    if (query.path && !file && !baseFile) throw new ProjectError('source_path_unavailable');
    const revision = draft?.revision ?? 0;
    const document = {
      version: 1, ...scope, baseRevision, revision, manifestDigest: manifest.digest,
      mode: draft ? 'draft' as const : 'revision' as const,
      selectedPath: draft?.selectedPath ?? null, selection: draft?.selection ?? startOfFile,
      updatedAt: draft?.updatedAt?.toISOString() ?? null,
      changed: manifest.digest !== base.digest,
      files: manifest.entries, removed: base.entries.filter(entry => !findFile(manifest, entry.path)),
      file, baseFile,
    };
    return document;
  }

  async command(tx: Tx, scope: ProjectSourceScope, command: SourceCommand) {
    const { projectId, headRevision } = scope;
    const { commandId, expectedDraftRevision, expectedHeadRevision, operation } = command;
    const payloadDigest = contentDigest(JSON.stringify(command));
    const prior = await tx.projectDraftCommand.findUnique({ where: { projectId_commandId: { projectId, commandId } } });
    if (prior) {
      if (prior.payloadDigest !== payloadDigest) throw new ProjectError('command_conflict');
      return sourceReceipt(scope, commandId, prior.revision, prior.manifestDigest, true);
    }
    const draft = await this.workingDraft(tx, scope);
    if (draft.revision !== expectedDraftRevision || headRevision !== expectedHeadRevision ||
        draft.revision >= maximumSourceRevision || draft.baseRevision > headRevision) throw conflict();
    let manifest = draft.manifest;
    let selectedPath = draft.selectedPath;
    let selection = draft.selection;
    if (operation === 'reset' || operation === 'rebase') {
      const head = await this.atRevision(tx, projectId, headRevision);
      if (operation === 'reset') manifest = head;
      else {
        const base = await this.atRevision(tx, projectId, draft.baseRevision);
        manifest = this.rebase(base, head, draft.manifest);
      }
      if (findFile(manifest, selectedPath)?.text !== findFile(draft.manifest, selectedPath)?.text) selection = startOfFile;
    } else {
      if (draft.baseRevision !== headRevision) throw conflict();
      switch (command.operation) {
        case 'create':
        case 'write': {
          selectedPath = command.file.path;
          const exists = Boolean(findFile(manifest, selectedPath));
          if (command.operation === 'create' && exists) throw new ProjectError('source_path_conflict');
          if (command.operation === 'write' && !exists) throw conflict();
          const files = manifest.files.filter(file => file.path !== selectedPath);
          manifest = normalizeSources([...files, command.file]);
          selection = command.selection;
          break;
        }
        case 'remove': {
          if (!findFile(manifest, command.path)) throw conflict();
          manifest = normalizeSources(manifest.files.filter(file => file.path !== command.path));
          break;
        }
        case 'select': {
          const file = findFile(manifest, command.path);
          if (!file || command.selection.end > file.text.length) throw conflict();
          selectedPath = command.path;
          selection = command.selection;
          break;
        }
      }
    }
    if (!findFile(manifest, selectedPath)) {
      selectedPath = manifest.files[0]?.path ?? null;
      selection = startOfFile;
    }
    const revision = await this.writeDraft(tx, scope, { ...draft, manifest, selectedPath, selection });
    await tx.projectDraftCommand.create({ data: { projectId, commandId, payloadDigest, revision, manifestDigest: manifest.digest }, select: { revision: true } });
    return sourceReceipt(scope, commandId, revision, manifest.digest, false);
  }

  async applyProposal(tx: Tx, scope: ProjectSourceScope, draft: DraftState, manifest: SourceManifest) {
    if (draft.revision >= maximumSourceRevision || draft.baseRevision !== scope.headRevision) throw conflict();
    const oldFile = findFile(draft.manifest, draft.selectedPath);
    const newFile = findFile(manifest, draft.selectedPath);
    const selectedPath = newFile?.path ?? manifest.files[0]?.path ?? null;
    const selection = oldFile && newFile && oldFile.text === newFile.text ? draft.selection : startOfFile;
    const revision = await this.writeDraft(tx, scope, { ...draft, manifest, selectedPath, selection });
    return { revision, digest: manifest.digest };
  }

  private async writeDraft(tx: Tx, scope: ProjectSourceScope, next: DraftState) {
    const { projectId, headRevision } = scope;
    const { manifest, selection, selectedPath } = next;
    const revision = next.revision + 1;
    const data = { baseRevision: headRevision, revision, manifestDigest: manifest.digest, sourceFiles: manifest.files as unknown as Prisma.InputJsonValue,
      selectedPath, selectionStart: selection.start, selectionEnd: selection.end, scrollTop: selection.scrollTop, updatedAt: new Date() };
    await tx.projectDraft.upsert({ where: { projectId }, create: { projectId, ...data }, update: data, select: { revision: true } });
    return revision;
  }

  /** Keep only the unpublished paths when a different version became the head. */
  private rebase(base: SourceManifest, head: SourceManifest, draft: SourceManifest) {
    const merged = new Map(head.files.map(file => [file.path, file]));
    const old = new Map(base.files.map(file => [file.path, file]));
    const edits = new Map(draft.files.map(file => [file.path, file]));
    for (const path of old.keys()) if (!edits.has(path)) merged.delete(path);
    for (const [path, file] of edits) if (old.get(path)?.text !== file.text) merged.set(path, file);
    return normalizeSources([...merged.values()]);
  }

  async prepare(tx: Tx, projectId: string, baseRevision: number, restoreFrom: number | null, pin?: SourcePin): Promise<VersionSource> {
    if (!pin) return { manifest: await this.atRevision(tx, projectId, restoreFrom ?? baseRevision), pin: null };
    const row = await this.savedDraft(tx, projectId);
    if (!row || row.revision !== pin.revision || row.baseRevision !== baseRevision || row.manifestDigest !== pin.digest) throw conflict();
    return { manifest: this.fromRow(row).manifest, pin };
  }

  async attach(tx: Tx, projectId: string, baseRevision: number, revisionNo: number, { manifest, pin }: VersionSource) {
    const { digest, files } = manifest;
    const where = { projectId_digest: { projectId, digest } };
    const existing = await tx.projectSourceSnapshot.findUnique({ where, select: { sourceFiles: true } });
    if (existing) verify(existing.sourceFiles, digest);
    else await tx.projectSourceSnapshot.create({ data: { projectId, digest, sourceFiles: files as unknown as Prisma.InputJsonValue }, select: { digest: true } });
    await tx.buildRevisionSource.create({ data: { projectId, revisionNo, snapshotDigest: digest, draftRevision: pin?.revision },
      select: { snapshotDigest: true } });
    const saved = await this.savedDraft(tx, projectId);
    if (!saved || saved.baseRevision !== baseRevision) return;
    const same = saved.manifestDigest === digest;
    if (!same && saved.manifestDigest !== (await this.atRevision(tx, projectId, baseRevision)).digest) return;
    if (saved.revision >= maximumSourceRevision) throw conflict();
    const previous = this.fromRow(saved);
    const selected = findFile(manifest, saved.selectedPath) ?? files[0] ?? null;
    const selection = selected && selected.path === previous.selectedPath &&
      selected.text === findFile(previous.manifest, saved.selectedPath)?.text ? previous.selection : startOfFile;
    await tx.projectDraft.update({ where: { projectId }, data: { baseRevision: revisionNo, revision: saved.revision + 1, updatedAt: new Date(),
      ...(!same && { manifestDigest: digest, sourceFiles: files as unknown as Prisma.InputJsonValue, selectedPath: selected?.path ?? null,
        selectionStart: selection.start, selectionEnd: selection.end, scrollTop: selection.scrollTop }) },
      select: { revision: true } });
  }

  async link(tx: Tx, projectId: string, revisionNo: number) {
    return tx.buildRevisionSource.findUnique({ where: { projectId_revisionNo: { projectId, revisionNo } },
      select: { snapshotDigest: true, draftRevision: true } });
  }

  ownsPin(link: Awaited<ReturnType<ProjectSources['link']>>, pin?: SourcePin) {
    if (!pin) return !link?.draftRevision;
    return link?.draftRevision === pin.revision && link.snapshotDigest === pin.digest;
  }
}

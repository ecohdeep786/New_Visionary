import { ConflictException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import { lockWorkspaceWriteScope } from '../file/file-store.sql';
import { contentDigest, encodePayload } from '../projects/project-lookups';
import { ProductProjects } from '../projects/product-projects';
import type { ProjectOwner } from '../projects/project-types';
import { earlierProjectVersionLimit, type LegacyProjectDraft } from './local-migration.contract';

type Tx = Prisma.TransactionClient;
type ImportedProject = { id: string; fingerprint: string };
type Receipt = { activityId: string; draftId: string; baseDigest: string | null; draftDigest: string; historyDigests?: string[] };

const operation = 'device_transfer.project_draft';
const changed = () => new ConflictException('This project draft changed. Your device copy was kept.');
const unavailable = () => new NotFoundException('This project draft is unavailable.');

@Injectable()
export class DeviceProjectTransfer {
  constructor(private readonly config: ConfigService, private readonly projects: ProductProjects) {}

  available() {
    return this.config.get('DATA_BUILD_PROJECTS_ENABLED') === 'true' && this.config.get('DATA_CONTINUITY_ENABLED') === 'true';
  }

  private async scoped<T>(owner: ProjectOwner, run: (tx: Tx) => Promise<T>) {
    if (!this.available()) throw unavailable();
    try {
      const client = await this.projects.continuityConnection();
      return await client.$transaction(async tx => {
        if (!await lockWorkspaceWriteScope(tx, owner.uid, owner.workspaceId)) throw unavailable();
        const personal = await tx.workspace.findFirst({ where: {
          id: owner.workspaceId, uid: owner.uid, isPersonal: true,
          memberships: { some: { uid: owner.uid, role: 'OWNER' } },
        }, select: { id: true } });
        if (!personal) throw unavailable();
        return run(tx);
      }, { maxWait: 3000, timeout: 6000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Your copied project could not be confirmed. Your device copy was kept.');
    }
  }

  private async readReceipt(tx: Tx, owner: ProjectOwner, { id, fingerprint }: ImportedProject) {
    const prior = await tx.commandResult.findUnique({ where: { commandId: id.slice(4) },
      select: { uid: true, workspaceId: true, kind: true, payloadDigest: true, resultJson: true, status: true } });
    if (!prior) return null;
    if (prior.uid !== owner.uid || prior.workspaceId !== owner.workspaceId) throw unavailable();
    if (prior.kind !== operation ||
        prior.payloadDigest !== fingerprint || prior.status !== 'COMMITTED') throw changed();
    const receipt = prior.resultJson as unknown as Receipt;
    if (!receipt || typeof receipt.activityId !== 'string' || typeof receipt.draftId !== 'string' ||
        (receipt.baseDigest !== null && typeof receipt.baseDigest !== 'string') || typeof receipt.draftDigest !== 'string' ||
        (receipt.historyDigests !== undefined && (receipt.baseDigest === null || !Array.isArray(receipt.historyDigests) ||
          receipt.historyDigests.length > earlierProjectVersionLimit ||
          receipt.historyDigests.some(value => typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value))))) throw changed();
    return receipt;
  }

  private async verify(tx: Tx, owner: ProjectOwner, id: string, receipt: Receipt, completed: boolean) {
    const project = await tx.buildProject.findFirst({
      where: { id, ownerUid: owner.uid, workspaceId: owner.workspaceId, createKey: operation + ':' + id },
      select: { currentRevision: true },
    });
    const activity = await tx.activity.findFirst({
      where: { id: receipt.activityId, ...owner, kind: 'BUILD', objectType: 'project', objectId: id },
      select: { id: true, revision: true, lastCheckpointId: true },
    });
    if (!project || !activity) throw unavailable();
    const digests = receipt.baseDigest === null ? [] : [...(receipt.historyDigests ?? []), receipt.baseDigest];
    const baseRevision = digests.length;
    if (project.currentRevision < baseRevision) throw changed();
    if (baseRevision) {
      const revisions = await tx.buildRevision.findMany({ where: { projectId: id, revisionNo: { lte: baseRevision } },
        orderBy: { revisionNo: 'asc' }, select: { revisionNo: true, payloadText: true, contentDigest: true } });
      if (revisions.length !== baseRevision || revisions.some((row, index) => row.revisionNo !== index + 1 ||
          row.contentDigest !== digests[index] || contentDigest(row.payloadText) !== digests[index])) throw changed();
    }
    if (completed) return;
    const selected = await tx.activityCheckpoint.findUnique({ where: {
      activityId_revision: { activityId: activity.id, revision: activity.revision },
    }, select: { id: true, draftRef: true } });
    if (selected?.id !== activity.lastCheckpointId || selected?.draftRef !== receipt.draftId) throw changed();
    const draft = await tx.activityDraft.findFirst({
      where: { id: receipt.draftId, activityId: receipt.activityId, ...owner, kind: 'BUILD' }, select: { content: true },
    });
    if (!draft || project.currentRevision !== baseRevision || contentDigest(encodePayload(draft.content)) !== receipt.draftDigest) throw changed();
  }

  import(owner: ProjectOwner, item: ImportedProject & { draft: LegacyProjectDraft }) {
    return this.scoped(owner, async tx => {
      const prior = await this.readReceipt(tx, owner, item);
      if (prior) {
        // A standalone saved copy is fully represented by immutable versions. Its active draft can move on.
        await this.verify(tx, owner, item.id, prior, prior.historyDigests !== undefined);
        return;
      }
      const { id, draft: source, fingerprint } = item;
      const key = operation + ':' + id;
      const base = source.base?.payload;
      const title = (base?.title ?? source.originalTitle).trim();
      const now = new Date();
      await tx.$executeRaw`INSERT INTO build_projects (id, owner_uid, workspace_id, create_key, initial_title, title)
        VALUES (${id}, ${owner.uid}, ${owner.workspaceId}, ${key}, ${title}, ${title})`;
      const history = source.history?.map(version => encodePayload({
        body: version.body, deviceSavedAt: version.savedAt, deviceTextOnly: true,
      })) ?? [];
      const historyDigests = history.map(contentDigest);
      const baseRevision = base ? history.length + 1 : 0;
      const baseText = source.base ? encodePayload({ ...source.base.payload, deviceSavedAt: source.base.savedAt }) : null;
      const baseDigest = baseText === null ? null : contentDigest(baseText);
      if (base && baseText !== null && baseDigest) {
        const versions = history.map((payloadText, index) => ({ projectId: id, revisionNo: index + 1,
          baseRevision: index, saveKey: key + ':' + (index + 1), payloadText, contentDigest: historyDigests[index] }));
        versions.push({ projectId: id, revisionNo: baseRevision, baseRevision: baseRevision - 1,
          saveKey: key, payloadText: baseText, contentDigest: baseDigest });
        await tx.buildRevision.createMany({ data: versions });
        await tx.buildProject.update({ where: { id }, data: { currentRevision: baseRevision, status: base.status }, select: { id: true } });
      }
      const activity = await tx.activity.create({ data: { ...owner, kind: 'BUILD', objectType: 'project', objectId: id, title,
        route: '/dashboard/build?artifact=' + encodeURIComponent(id), currentStep: 'editor', lastOpenedAt: now }, select: { id: true } });
      const content = { title: source.draft.title, body: source.draft.body, sourceRevision: baseRevision,
        milestones: source.draft.milestones, status: source.draft.status };
      const draft = await tx.activityDraft.create({ data: { ...owner, activityId: activity.id, kind: 'BUILD', content,
        contentDigest: contentDigest(JSON.stringify(content)), revision: 1 }, select: { id: true } });
      const checkpoint = await tx.activityCheckpoint.create({ data: { activityId: activity.id, revision: 1,
        stepKey: 'editor', position: {}, draftRef: draft.id }, select: { id: true } });
      await tx.activity.update({ where: { id: activity.id }, data: { revision: 1, lastCheckpointId: checkpoint.id }, select: { id: true } });
      const receipt = { activityId: activity.id, draftId: draft.id, baseDigest, draftDigest: contentDigest(encodePayload(content)),
        ...(source.history !== undefined && { historyDigests }) };
      await tx.commandResult.create({ data: { ...owner, commandId: id.slice(4), kind: operation, objectType: 'project',
        objectId: id, payloadDigest: fingerprint, status: 'COMMITTED', revision: 1, committedAt: now,
        resultJson: { ...receipt, deviceDraftSavedAt: source.savedAt } }, select: { id: true } });
      await this.verify(tx, owner, id, receipt, false);
    });
  }

  readback(owner: ProjectOwner, items: ImportedProject[], completed = false) {
    return this.scoped(owner, async tx => {
      for (const item of items) {
        const receipt = await this.readReceipt(tx, owner, item);
        if (!receipt) throw unavailable();
        await this.verify(tx, owner, item.id, receipt, completed || receipt.historyDigests !== undefined);
      }
    });
  }
}

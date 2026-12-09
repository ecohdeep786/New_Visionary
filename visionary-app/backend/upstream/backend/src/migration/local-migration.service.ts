import { ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { type LocalMigration, type Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { LearningWorkspaceAccess } from '../learning/learning-workspace-access';
import { LearningService } from '../learning/learning.service';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { DeviceProjectTransfer } from './device-project-transfer';
import { migrationDigest, migrationManifestEntry, migrationObjectId, type LocalMigrationBatchCommand, type LocalMigrationCommit,
  type LocalMigrationPlan } from './local-migration.contract';

const changed = () => new ConflictException('This transfer changed. Your device records were kept.');
const lessonKind = 'learningUnits' as const;

function manifest(row: LocalMigration): LocalMigrationPlan['batches'] {
  if (!Array.isArray(row.manifest) || !row.manifest.length) throw new ServiceUnavailableException('Your transfer manifest could not be confirmed.');
  // JSONB can reorder keys. Rebuild each entry in the digest's canonical order.
  return (row.manifest as LocalMigrationPlan['batches']).map(migrationManifestEntry);
}

function status(row: LocalMigration) {
  const totals = manifest(row).reduce((counts, batch) => {
    counts[batch.kind ?? lessonKind] += batch.count;
    return counts;
  }, { learningUnits: 0, projectDrafts: 0 });
  const counts = totals.projectDrafts ? totals : { learningUnits: totals.learningUnits };
  return { version: 1, uid: row.uid, workspaceId: row.workspaceId, migrationId: row.id, sourceDigest: row.sourceDigest,
    status: row.completedAt ? 'complete' as const : 'in_progress' as const,
    createdAt: row.createdAt.toISOString(), counts,
    ...(row.completedAt ? { completedAt: row.completedAt.toISOString(), receiptDigest: row.receiptDigest } : {}) };
}

@Injectable()
export class LocalMigrationService {
  constructor(private readonly connection: WorkspaceRuntimeConnection, private readonly workspaces: LearningWorkspaceAccess,
    private readonly learning: LearningService, private readonly projects: DeviceProjectTransfer) {}

  private async transaction<T>(uid: string, operation: (tx: Prisma.TransactionClient) => Promise<T>, write = false) {
    try {
      const { client, identity } = this.connection.connect();
      return await client.$transaction(async tx => {
        await assertWorkspaceRuntimeIdentity(tx, identity);
        if (write) await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('device-transfer:' || ${uid}::text, 0))`;
        return operation(tx);
      }, { maxWait: 3000, timeout: 6000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Your device transfer could not be confirmed. Your device copy was kept.');
    }
  }

  private async owner(tx: Prisma.TransactionClient, uid: string, workspaceId: string) {
    const [owner] = await tx.$queryRaw<{ allowed: boolean }[]>`
      SELECT EXISTS(SELECT 1 FROM workspaces w JOIN workspace_memberships m
        ON m."workspaceId"=w.id AND m.uid=${uid} AND m.role='OWNER'
        WHERE w.id=${workspaceId} AND w.uid=${uid} AND w."isPersonal"
        AND NOT EXISTS (SELECT 1 FROM deletion_tombstones d WHERE
          (d."resourceType"='person' AND d.uid=${uid}) OR (d."resourceType"='workspace' AND d."resourceId"=w.id))) AS allowed`;
    if (!owner?.allowed) throw new NotFoundException('This personal workspace is unavailable.');
  }

  private async find(tx: Prisma.TransactionClient, uid: string, role: string, id: string, sourceDigest: string) {
    const row = await tx.localMigration.findFirst({ where: { id, uid, role } });
    if (!row) throw new NotFoundException('This transfer is unavailable.');
    await this.owner(tx, uid, row.workspaceId);
    if (row.sourceDigest !== sourceDigest) throw changed();
    return row;
  }

  private audit(tx: Prisma.TransactionClient, migration: LocalMigration, operation: string) {
    return tx.auditEvent.create({ data: { uid: migration.uid, workspaceId: migration.workspaceId, operation, actorType: 'user',
      resourceType: 'local_migration', resourceId: migration.id, outcome: 'SUCCESS' }, select: { id: true } });
  }

  read(uid: string, role: string, { workspaceId, sourceDigest }: { workspaceId: string; sourceDigest?: string }) {
    return this.transaction(uid, async tx => {
      await this.owner(tx, uid, workspaceId);
      const transfer = await tx.localMigration.findFirst({ where: { uid, role, workspaceId, sourceDigest },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      await this.owner(tx, uid, workspaceId);
      return { version: 1, uid, workspaceId, transfer: transfer ? status(transfer) : null,
        supported: { projectDrafts: this.projects.available() } };
    });
  }

  begin(uid: string, plan: LocalMigrationPlan) {
    if (plan.batches.some(entry => entry.kind === 'projectDrafts') && !this.projects.available()) {
      throw new NotFoundException('Project draft transfer is unavailable.');
    }
    return this.transaction(uid, async tx => {
      const { targetWorkspaceId: workspaceId, sourceWorkspaceId, commandId, sourceDigest, role, batches } = plan;
      await this.owner(tx, uid, workspaceId);
      const prior = await tx.localMigration.findFirst({ where: { uid, OR: [{ sourceDigest }, { commandId }] } });
      if (prior) {
        if (prior.sourceDigest !== sourceDigest || prior.workspaceId !== workspaceId || prior.sourceWorkspaceId !== sourceWorkspaceId ||
            prior.role !== role || prior.commandId !== commandId || migrationDigest(manifest(prior)) !== migrationDigest(batches)) throw changed();
        return { ...status(prior), acceptedTargets: 1, blockers: [] };
      }
      const row = await tx.localMigration.create({ data: { id: randomUUID(), uid, workspaceId, sourceWorkspaceId, commandId,
        sourceDigest, role, manifest: batches } });
      await this.audit(tx, row, 'device_transfer.consented');
      await this.owner(tx, uid, workspaceId);
      return { ...status(row), acceptedTargets: 1, blockers: [] };
    }, true);
  }

  async batch(uid: string, role: string, migrationId: string, request: LocalMigrationBatchCommand) {
    const { batchIndex, commandId, sourceDigest, sourceWorkspaceId, targetWorkspaceId, kind } = request;
    const keys = { migrationId, batchIndex };
    const records = request.kind === 'projectDrafts' ? request.projects : request.units;
    const entries = records.map(record => ({ sourceId: record.id,
      id: migrationObjectId(uid, sourceWorkspaceId, record.id, kind), fingerprint: migrationDigest(record) }));
    if (kind === 'projectDrafts' && !this.projects.available()) throw new NotFoundException('Project draft transfer is unavailable.');
    const completed = await this.transaction(uid, async tx => {
      const row = await this.find(tx, uid, role, migrationId, sourceDigest);
      const confirmed = manifest(row)[batchIndex];
      if (row.workspaceId !== targetWorkspaceId || row.sourceWorkspaceId !== sourceWorkspaceId) throw new ForbiddenException('Use the workspace approved for this transfer.');
      if (!confirmed || (confirmed.kind ?? lessonKind) !== kind || confirmed.count !== records.length || confirmed.digest !== migrationDigest(records)) throw changed();
      const prior = await tx.localMigrationBatch.findUnique({ where: { migrationId_batchIndex: keys } });
      if (prior) {
        if (prior.commandId !== commandId) throw changed();
        return Boolean(row.completedAt);
      }
      const repeat = await tx.localMigrationItem.findFirst({ where: { migrationId, kind, sourceId: { in: entries.map(entry => entry.sourceId) } } });
      if (row.completedAt || repeat || await tx.localMigrationBatch.findUnique({ where: { migrationId_commandId: { migrationId, commandId } } })) throw changed();
      await tx.localMigrationBatch.create({ data: { ...keys, commandId } });
      await tx.localMigrationItem.createMany({ data: entries.map(entry => ({ ...keys, kind, sourceId: entry.sourceId,
        objectId: entry.id, fingerprint: entry.fingerprint })) });
      return false;
    }, true);

    if (request.kind === 'projectDrafts') {
      const owner = { uid, workspaceId: targetWorkspaceId };
      if (completed) await this.projects.readback(owner, entries, true);
      else await this.projects.import(owner, { ...entries[0], draft: request.projects[0] });
    } else {
      const lessons = entries.map((entry, index) => ({ ...entry, unit: request.units[index] }));
      await this.workspaces.withOwner(uid, targetWorkspaceId, async () => {
        // Firestore owns the lesson. The stable object ID and content digest
        // let a retry recover a write between the two SQL transactions.
        await this.learning.importDeviceLessons(uid, targetWorkspaceId, lessons);
        await this.learning.verifyDeviceLessons(uid, targetWorkspaceId, lessons);
      });
    }

    const replayed = await this.transaction(uid, async tx => {
      const row = await this.find(tx, uid, role, migrationId, sourceDigest);
      const prior = await tx.localMigrationBatch.findUnique({ where: { migrationId_batchIndex: keys } });
      if (!prior || prior.commandId !== commandId) throw changed();
      if (prior.appliedAt) return true;
      await tx.localMigrationBatch.update({ where: { migrationId_batchIndex: keys }, data: { appliedAt: new Date() }, select: { appliedAt: true } });
      await this.audit(tx, row, 'device_transfer.batch_applied');
      await this.owner(tx, uid, targetWorkspaceId);
      return false;
    }, true);
    return { version: 1, uid, workspaceId: targetWorkspaceId, migrationId, sourceDigest, batchIndex, status: 'applied' as const,
      counts: { [kind]: entries.length }, mapping: Object.fromEntries(entries.map(entry => [entry.sourceId, entry.id])), replayed };
  }

  async commit(uid: string, role: string, migrationId: string, { commandId, sourceDigest }: LocalMigrationCommit) {
    const candidate = await this.transaction(uid, async tx => {
      const row = await this.find(tx, uid, role, migrationId, sourceDigest);
      if (row.completedAt && row.commitCommandId !== commandId) throw changed();
      const batches = manifest(row);
      const applied = await tx.localMigrationBatch.findMany({ where: { migrationId, appliedAt: { not: null } },
        orderBy: { batchIndex: 'asc' }, select: { batchIndex: true, _count: { select: { items: true } } } });
      if (applied.length !== batches.length || applied.some(({ batchIndex, _count }) => batches[batchIndex]?.count !== _count.items)) {
        throw new ConflictException('Finish moving every reviewed draft before confirming this transfer.');
      }
      const items = await tx.localMigrationItem.findMany({ where: { migrationId }, orderBy: [{ batchIndex: 'asc' }, { sourceId: 'asc' }],
        select: { objectId: true, fingerprint: true, sourceId: true, kind: true, batchIndex: true } });
      if (items.some(item => (batches[item.batchIndex]?.kind ?? lessonKind) !== item.kind)) throw changed();
      return { row, items };
    });
    const owner = { uid, workspaceId: candidate.row.workspaceId };
    const lessons = candidate.items.filter(item => item.kind === lessonKind);
    const projects = candidate.items.filter(item => item.kind === 'projectDrafts');
    if (lessons.length) await this.workspaces.withOwner(uid, owner.workspaceId, () =>
      this.learning.verifyDeviceLessons(uid, owner.workspaceId, lessons.map(item => ({ id: item.objectId, fingerprint: item.fingerprint }))));
    if (projects.length) await this.projects.readback(owner,
      projects.map(item => ({ id: item.objectId, fingerprint: item.fingerprint })), Boolean(candidate.row.completedAt));
    return this.transaction(uid, async tx => {
      const row = await this.find(tx, uid, role, migrationId, sourceDigest);
      if (row.completedAt) {
        if (row.commitCommandId !== commandId) throw changed();
        return status(row);
      }
      const mapping = candidate.items.map(item => projects.length
        ? [item.kind, item.sourceId, item.objectId, item.fingerprint] : [item.sourceId, item.objectId, item.fingerprint]);
      const receiptDigest = migrationDigest([1, uid, migrationId, sourceDigest, mapping]);
      const complete = await tx.localMigration.update({ where: { id: migrationId },
        data: { commitCommandId: commandId, receiptDigest, completedAt: new Date() } });
      await this.audit(tx, row, 'device_transfer.completed');
      await this.owner(tx, uid, row.workspaceId);
      return status(complete);
    }, true);
  }
}

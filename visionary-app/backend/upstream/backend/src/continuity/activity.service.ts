import {
  ConflictException, HttpException, Injectable, Logger, NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import { Activity, ActivityStatus, Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { fileScope, lockWorkspaceWriteScope } from '../file/file-store.sql';
import { ProductProjects } from '../projects/product-projects';
import { activityCommand, Operation, projectRunPosition } from './activity.contract';

type Scope = Readonly<{ uid: string; workspaceId: string }>;
type Tx = Prisma.TransactionClient;
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const unavailable = () => new NotFoundException('This activity is unavailable.');
const pending: ActivityStatus[] = [ActivityStatus.IN_PROGRESS, ActivityStatus.WAITING];
const json = (value: unknown): Prisma.InputJsonObject => JSON.parse(JSON.stringify(value));

@Injectable()
export class ActivityService {
  private readonly logger = new Logger(ActivityService.name);
  constructor(private readonly projects: ProductProjects) {}

  private async confirmScope(tx: Tx, { uid, workspaceId }: Scope) {
    if (!await lockWorkspaceWriteScope(tx, uid, workspaceId)) throw unavailable();
    const membership = await tx.workspaceMembership.findUnique({
      where: { uid_workspaceId: { uid, workspaceId } }, select: { role: true },
    });
    if (!membership || membership.role === 'GUEST') throw unavailable();
  }

  private async scoped<T>(scope: Scope, run: (tx: Tx) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        const client = await this.projects.continuityConnection();
        return await client.$transaction(async tx => {
          await this.confirmScope(tx, scope);
          return run(tx);
        });
      } catch (error) {
        if (error instanceof HttpException) throw error;
        if (error instanceof Prisma.PrismaClientKnownRequestError &&
            (error.code === 'P2034' || error.code === 'P2002') && attempt < 2) continue;
        throw new ServiceUnavailableException('Your saved activity could not be confirmed. Try again when connected.');
      }
    }
  }

  private async project(tx: Tx, scope: Scope, id: string) {
    const project = await tx.buildProject.findFirst({
      where: { id, workspaceId: scope.workspaceId, ownerUid: scope.uid },
      select: { id: true, title: true, currentRevision: true },
    });
    if (!project) throw unavailable();
    return project;
  }

  private async activity(tx: Tx, scope: Scope, id: string) {
    const activity = await tx.activity.findFirst({
      where: { ...scope, id, kind: 'BUILD', objectType: 'project' },
    });
    if (!activity) throw unavailable();
    return activity;
  }

  private async snapshot(tx: Tx, activity: Activity, project: { id: string; title: string; currentRevision: number }) {
    const checkpoint = await tx.activityCheckpoint.findUnique({
      where: { activityId_revision: { activityId: activity.id, revision: activity.revision } },
    });
    if (!checkpoint || checkpoint.id !== activity.lastCheckpointId) {
      throw new ServiceUnavailableException('Your saved position could not be confirmed. Try again.');
    }
    return { version: 1, activity: { ...activity, title: project.title }, checkpoint, object: project, revision: activity.revision };
  }

  async read(scope: Scope, id: string) {
    const result = await this.scoped(scope, async tx => {
      const activity = await this.activity(tx, scope, id);
      return this.snapshot(tx, activity, await this.project(tx, scope, activity.objectId));
    });
    this.logger.log('continuity.activity.read');
    return result;
  }

  readDraft(scope: Scope, id: string, draftId: string) {
    return this.scoped(scope, async tx => {
      const activity = await this.activity(tx, scope, id);
      await this.project(tx, scope, activity.objectId);
      const draft = await tx.activityDraft.findFirst({ where: { ...scope, id: draftId, activityId: id } });
      if (!draft) throw unavailable();
      return { version: 1, draft };
    });
  }

  list(scope: Scope, filters: { status?: ActivityStatus; kind?: string; objectId?: string; after?: string; limit: number }) {
    return this.scoped(scope, async tx => {
      if (filters.kind !== undefined && filters.kind !== 'BUILD') return { version: 1, items: [], nextCursor: null };
      const rows = await tx.activity.findMany({
        where: { ...scope, kind: 'BUILD', objectType: 'project', status: filters.status, objectId: filters.objectId,
          ...(filters.after ? { id: { gt: filters.after } } : {}) },
        orderBy: { id: 'asc' }, take: filters.limit + 1,
      });
      const page = rows.slice(0, filters.limit);
      const projects = await tx.buildProject.findMany({
        where: { ownerUid: scope.uid, workspaceId: scope.workspaceId, id: { in: page.map(row => row.objectId) } },
        select: { id: true, title: true },
      });
      const titles = new Map(projects.map(project => [project.id, project.title]));
      return { version: 1, items: page.filter(row => titles.has(row.objectId))
        .map(row => ({ ...row, title: titles.get(row.objectId) })),
        nextCursor: rows.length > filters.limit ? page.at(-1)?.id ?? null : null };
    });
  }

  latestProject(scope: Scope, includeSources = false) {
    return this.scoped(scope, async tx => {
      const sourceDraft = includeSources ? Prisma.sql`LEFT JOIN project_drafts source ON source.project_id = project.id` : Prisma.empty;
      const changed = includeSources ? Prisma.sql`(activity.revision > 1 OR source.revision > 0)` : Prisma.sql`activity.revision > 1`;
      const openedAt = includeSources ? Prisma.sql`GREATEST(activity."updatedAt", source.updated_at)` : Prisma.sql`activity."updatedAt"`;
      const [latest] = await tx.$queryRaw<{ activityId: string | null; projectId: string; workspaceId: string; openedAt: Date }[]>`
        SELECT project.id AS "projectId", project.workspace_id AS "workspaceId", activity.id AS "activityId", ${openedAt} AS "openedAt"
        FROM build_projects project
        JOIN workspace_memberships membership ON membership."workspaceId" = project.workspace_id
          AND membership.uid = project.owner_uid AND membership.role IN ('OWNER', 'ADMIN', 'MEMBER')
        LEFT JOIN activities activity ON activity."objectId"=project.id
          AND activity."workspaceId"=project.workspace_id AND activity.uid=project.owner_uid
          AND activity.kind='BUILD' AND activity."objectType"='project'
          AND activity.status IN ('IN_PROGRESS', 'WAITING')
          AND (activity."currentStep" <> 'history' OR project.current_revision > 0)
        ${sourceDraft}
        WHERE project.owner_uid = ${scope.uid} AND project.status <> 'completed'
          AND (${fileScope(Prisma.sql`project.owner_uid`, Prisma.sql`project.workspace_id`)})
          AND ${changed}
        ORDER BY (project.workspace_id = ${scope.workspaceId}) DESC, "openedAt" DESC, project.id DESC LIMIT 1`;
      if (!latest) return null;
      const target = { uid: scope.uid, workspaceId: latest.workspaceId };
      if (target.workspaceId !== scope.workspaceId) await this.confirmScope(tx, target);
      const object = await this.project(tx, target, latest.projectId);
      const position = latest.activityId ? await this.snapshot(tx, await this.activity(tx, target, latest.activityId), object)
        : { activity: null, checkpoint: null, object };
      return { ...position, workspaceId: latest.workspaceId, openedAt: latest.openedAt };
    });
  }

  async command(scope: Scope, operation: Operation, input: unknown, activityId?: string) {
    const command = activityCommand(operation, input, scope.workspaceId);
    const kind = 'continuity:' + operation;
    const payloadDigest = digest([kind, activityId ?? null, command]);
    let result: Prisma.JsonObject;
    try {
      result = await this.scoped(scope, async tx => {
        const project = await this.project(tx, scope, command.objectId);
        const identity = { ...scope, kind: 'BUILD' as const, objectType: 'project', objectId: project.id };
        const current = activityId ? await this.activity(tx, scope, activityId)
          : await tx.activity.findUnique({ where: { uid_workspaceId_kind_objectType_objectId: identity } });
        if (current && current.objectId !== project.id) throw unavailable();

        const previous = await tx.commandResult.findUnique({ where: { commandId: command.commandId },
          select: { uid: true, workspaceId: true, kind: true, payloadDigest: true, status: true, resultJson: true } });
        if (previous) {
          const saved = previous.resultJson;
          if (previous.uid !== scope.uid || previous.workspaceId !== scope.workspaceId || previous.kind !== kind ||
              previous.payloadDigest !== payloadDigest || previous.status !== 'COMMITTED' ||
              !saved || typeof saved !== 'object' || Array.isArray(saved)) {
            throw new ConflictException({ error: 'command_conflict', message: 'This save was already used for another change.' });
          }
          return { ...saved, replayed: true };
        }

        if (operation !== 'ensure' && !current) throw unavailable();
        if (current && operation !== 'ensure' && (current.revision !== command.expectedRevision || !pending.includes(current.status))) {
          const saved = await this.snapshot(tx, current, project);
          throw new ConflictException({ error: 'revision_conflict', message: 'This changed on another device.',
            currentRevision: current.revision, currentActivity: saved.activity, currentObject: project,
            currentCheckpoint: saved.checkpoint, resolution: ['reload_latest', 'keep_my_draft'] });
        }

        const at = new Date();
        let activity = current ?? await tx.activity.create({ data: {
          ...identity, title: project.title, route: '/dashboard/build?artifact=' + encodeURIComponent(project.id),
          currentStep: 'editor', lastOpenedAt: at,
        } });
        if (!current || operation !== 'ensure') {
          const prior = current ? (await this.snapshot(tx, current, project)).checkpoint : null;
          const revision = (current?.revision ?? 0) + 1;
          let draftRef = prior?.draftRef;
          if (command.payload.stepKey === 'run') {
            const { runId, revision: pinnedRevision, sequence } = projectRunPosition(command.payload.position?.run);
            const event = await tx.buildRunEvent.findUnique({
              where: { projectId_runId_seq: { projectId: project.id, runId, seq: sequence } },
              select: { run: { select: { revisionNo: true } } },
            });
            if (!event || event.run.revisionNo !== pinnedRevision) throw unavailable();
          }
          if ('content' in command.payload) {
            const content = command.payload.content;
            if (content.sourceRevision !== project.currentRevision) {
              throw new ConflictException({ error: 'source_revision_conflict', message: 'This project has a newer saved version.',
                currentRevision: project.currentRevision, resolution: ['reload_latest', 'keep_my_draft'] });
            }
            if (content.fileIds?.length) {
              const matching = await tx.projectFileUpload.count({ where: {
                projectId: project.id, ownerUid: scope.uid, workspaceId: scope.workspaceId, uploadId: { in: content.fileIds },
              } });
              if (matching !== content.fileIds.length) throw unavailable();
            }
            const draft = await tx.activityDraft.upsert({
              where: { activityId: activity.id },
              create: { ...scope, activityId: activity.id, kind: identity.kind, content, contentDigest: digest(content), revision },
              update: { content, contentDigest: digest(content), revision },
            });
            draftRef = draft.id;
          }
          const stepKey = command.payload.stepKey ?? activity.currentStep;
          const checkpoint = await tx.activityCheckpoint.create({ data: {
            activityId: activity.id, revision, stepKey,
            position: command.payload.position ?? (prior?.position as Prisma.InputJsonObject | undefined) ?? {},
            draftRef, clientId: command.client?.tabId,
          } });
          const status = operation === 'complete' ? 'COMPLETED' : operation === 'abandon' ? 'CANCELLED' : activity.status;
          activity = await tx.activity.update({ where: { id: activity.id }, data: {
            revision, status, currentStep: stepKey, lastCheckpointId: checkpoint.id, lastOpenedAt: at,
            ...(status === 'COMPLETED' ? { completedAt: at } : {}),
          } });
        }

        const saved = json({ ...await this.snapshot(tx, activity, project), committedAt: at.toISOString(), replayed: false });
        await tx.commandResult.create({ select: { commandId: true }, data: {
          ...scope, commandId: command.commandId, kind, payloadDigest, status: 'COMMITTED', resultJson: saved,
          objectType: identity.objectType, objectId: project.id, expectedRevision: command.expectedRevision,
          revision: activity.revision, committedAt: at,
        } });
        return saved as Prisma.JsonObject;
      });
    } catch (error) {
      if (error instanceof ConflictException) this.logger.log('continuity.command.conflict');
      throw error;
    }
    this.logger.log(result.replayed ? 'continuity.command.replay' : 'continuity.checkpoint.commit');
    return result;
  }
}

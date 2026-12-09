import { ConflictException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, type GuideConversation } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { classroomConflict, classroomRevisionConflict, type ClassroomActor, type studyGuide } from '../classroom/classroom-contract';
import { assignmentVersion, classRole, classroomCommand, scopedSubmission } from '../classroom/classroom-scope';
import { LearningWorkspaceAccess } from '../learning/learning-workspace-access';
import { LearningService } from '../learning/learning.service';
import { PersonalCurriculumService } from '../learning/personal-curriculum.service';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { classworkGuideContext, visibleGuideContext } from './classwork-guide-source';
import { guideDraftTextLimit, type archiveInput, type createConversation, type draftInput, type GuideContextInput, type historyQuery } from './guide.contract';

type Actor = { uid: string; workspaceId: string };
type Tx = Prisma.TransactionClient;
type Command = { uid: string; workspaceId: string; conversationId: string; commandId: string; kind: string; payloadDigest: string };
const PAGE_SIZE = 20;
const unavailable = () => new NotFoundException({ code: 'guide_unavailable', message: 'This conversation or workspace is unavailable.' });
const changed = () => new ConflictException({ code: 'revision_conflict', message: 'This conversation changed on another device.' });
const versionChanged = () => classroomConflict('study_version_changed', 'Open the current assignment version to continue in Ask.');
const hash = (parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

type HistoryRow = Pick<GuideConversation, 'id' | 'title' | 'contextKind' | 'createdAt' | 'updatedAt' | 'archivedAt'>;
const runSelect = { id: true, status: true, adapterVersion: true, createdAt: true, updatedAt: true } satisfies Prisma.GuideRunSelect;
const TURN_PAGE_SIZE = 8;

function runView(run: Prisma.GuideRunGetPayload<{ select: typeof runSelect }> | null) {
  return run && { ...run, createdAt: run.createdAt.toISOString(), updatedAt: run.updatedAt.toISOString() };
}

function item(row: HistoryRow) {
  return { id: row.id, ...(row.title !== null && { title: row.title }), hasContext: row.contextKind !== null, createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(), archivedAt: row.archivedAt?.toISOString() ?? null };
}

async function authorize(tx: Tx, { uid, workspaceId }: Actor) {
  const grants = await tx.$queryRaw<{ id: string }[]>`
    SELECT w.id FROM workspaces w
    JOIN workspace_memberships m ON m."workspaceId"=w.id AND m.uid=${uid}
    WHERE w.id=${workspaceId} AND
      ((w.uid=${uid} AND m.role='OWNER') OR (w.uid<>${uid} AND m.role IN ('ADMIN','MEMBER','GUEST')))
      AND NOT EXISTS (SELECT 1 FROM deletion_tombstones d WHERE
        (d."resourceType"='workspace' AND d."resourceId"=w.id) OR
        (d."resourceType"='person' AND d.uid IN (w.uid, ${uid})))
  `;
  if (grants.length !== 1) throw unavailable();
}

@Injectable()
export class GuideService {
  constructor(private readonly connection: WorkspaceRuntimeConnection, private readonly lessons: LearningService,
    private readonly learningAccess: LearningWorkspaceAccess, private readonly curriculum: PersonalCurriculumService,
    private readonly config: ConfigService) {}

  private get classroomEnabled() { return this.config.get('DATA_CLASSROOM_ENABLED') === 'true'; }

  private async scoped<T>(actor: Actor, read: (tx: Tx) => Promise<T>, write = false) {
    try {
      const { client, identity } = this.connection.connect();
      return await client.$transaction(async tx => {
        await tx.$queryRaw`SELECT set_config('statement_timeout','4500',true)`;
        await assertWorkspaceRuntimeIdentity(tx, identity);
        if (write) {
          await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(
            hashtextextended(current_schema() || ':guide:' || ${actor.uid}::text, 0))`;
        }
        await authorize(tx, actor);
        const result = await read(tx);
        await authorize(tx, actor);
        return result;
      }, { isolationLevel: write ? 'ReadCommitted' : 'RepeatableRead', timeout: 6000, maxWait: 3000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if ((error as { code?: string })?.code === 'P2002') throw changed();
      throw new ServiceUnavailableException({ code: 'guide_store_unavailable', message: 'Your saved conversations could not be checked.' });
    }
  }

  private async context(actor: Actor, { kind, id }: GuideContextInput) {
    const { uid, workspaceId } = actor;
    if (kind === 'curriculum') {
      const view = await this.curriculum.node(uid, workspaceId, id);
      return { kind, id, title: view.node.title, sourceRevision: view.release.id };
    }
    return this.learningAccess.withOwner(uid, workspaceId, async () => {
      const { session, imported } = await this.lessons.readResume(uid, workspaceId, id);
      const parts = typeof session.concept.conceptId === 'string' ? session.concept.conceptId.split(':').filter(Boolean) : [];
      const label = parts.at(-2) ?? parts[0];
      const generated = label?.replace(/[-_]+/g, ' ').replace(/\b[a-z]/g, letter => letter.toUpperCase()).trim().slice(0, 80);
      const title = imported?.title ?? (generated || 'Saved lesson');
      return { kind, id, title, sourceRevision: session.concept.sourceVersion as string };
    });
  }

  private async savedContext(actor: Actor, row: GuideConversation) {
    if (!row.contextId || (row.contextKind !== 'lesson' && row.contextKind !== 'curriculum')) return null;
    try {
      const view = await this.context(actor, { kind: row.contextKind, id: row.contextId });
      if (view.sourceRevision === row.sourceRevision) return { state: 'ready' as const, ...view };
    } catch {
      // A retired source or unreadable lesson cannot be used as context.
    }
    return { state: 'unavailable' as const };
  }

  private async conversation(tx: Tx, actor: Actor, id: string, write = false) {
    const row = await tx.guideConversation.findFirst({ where: { ...actor, id } });
    if (!row) throw unavailable();
    if (row.contextKind !== 'classwork') return { row, classwork: null };
    if (!this.classroomEnabled || !row.contextId || !row.sourceRevision) throw unavailable();
    // Admission requires a learner profile. Subsequent access is tied to the owner and active enrollment.
    if (write) await scopedSubmission(tx, { ...actor, role: 'learner', name: '' }, row.contextId, true);
    const classwork = await classworkGuideContext(tx, actor, row.contextId, row.sourceRevision);
    if (!classwork) throw unavailable();
    return { row, classwork };
  }

  list(actor: Actor, { cursor, archived }: ReturnType<typeof historyQuery>) {
    return this.scoped(actor, async tx => {
      const boundary = cursor?.updatedAt.toISOString();
      const rows = await tx.$queryRaw<HistoryRow[]>`
        SELECT g.id, g."title", g."contextKind", g."createdAt", g."updatedAt", g."archivedAt"
        FROM guide_conversations g WHERE g.uid=${actor.uid} AND g."workspaceId"=${actor.workspaceId}
          AND ${archived ? Prisma.sql`g."archivedAt" IS NOT NULL` : Prisma.sql`g."archivedAt" IS NULL`}
          AND ${visibleGuideContext(actor, this.classroomEnabled)}
          ${cursor ? Prisma.sql`AND (g."updatedAt", g.id)<(${boundary}::timestamp, ${cursor.id})` : Prisma.empty}
        ORDER BY g."updatedAt" DESC, g.id DESC LIMIT ${PAGE_SIZE + 1}`;
      const items = rows.slice(0, PAGE_SIZE).map(item);
      const last = items.at(-1);
      return { version: 1, ...actor, items, nextCursor: rows.length > PAGE_SIZE && last ? last.updatedAt + '~' + last.id : null };
    });
  }

  async detail(actor: Actor, id: string, before: number | null) {
    const { row, classwork, ...view } = await this.scoped(actor, async tx => {
      const { row, classwork } = await this.conversation(tx, actor, id);
      const [draft, turns, run] = await Promise.all([
        tx.guideDraft.findUnique({ where: { conversationId: id },
          select: { text: true, revision: true, selectionStart: true, selectionEnd: true, scrollTop: true, updatedAt: true } }),
        tx.$queryRaw<Array<{ sequence: number; role: string; text: string; origin: string; sources: Prisma.JsonValue; runId: string | null; createdAt: Date }>>`
          WITH earlier AS (
            SELECT sequence, role, text, "createdAt" FROM guide_device_turns WHERE "conversationId" = ${id}
          ), history AS (
            SELECT sequence, role, text, "createdAt", 'device' AS origin, '[]'::jsonb AS sources, NULL::text AS "runId"
            FROM earlier
            UNION ALL
            SELECT t.sequence + COALESCE((SELECT max(sequence) FROM earlier), 0), t.role, t.text, t."createdAt",
              'server', t.sources, t."runId"
            FROM guide_turns t WHERE t."conversationId" = ${id}
          )
          SELECT * FROM history
          ${before ? Prisma.sql`WHERE sequence < ${before}` : Prisma.empty}
          ORDER BY sequence DESC LIMIT ${TURN_PAGE_SIZE + 1}
        `,
        tx.guideRun.findFirst({ where: { conversationId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: runSelect }),
      ]);
      const ordered = turns.slice(0, TURN_PAGE_SIZE).reverse().map(turn => ({ ...turn, createdAt: turn.createdAt.toISOString() }));
      return { row, classwork, draft: draft && { ...draft, updatedAt: draft.updatedAt.toISOString() },
        turns: ordered, before: turns.length > TURN_PAGE_SIZE ? ordered[0].sequence : null, run: runView(run) };
    });
    const context = classwork ?? await this.savedContext(actor, row);
    if (context && !classwork) await this.scoped(actor, tx => this.conversation(tx, actor, id));
    return { version: 1, ...actor, conversation: item(row), context, ...view };
  }

  async events(actor: Actor, runId: string, after: number | null) {
    return this.scoped(actor, async tx => {
      const run = await tx.guideRun.findFirst({ where: { id: runId, conversation: actor },
        select: { ...runSelect, conversationId: true } });
      if (!run) throw unavailable();
      const { conversationId, ...view } = run;
      await this.conversation(tx, actor, conversationId);
      const events = await tx.guideRunEvent.findMany({ where: { runId, ...(after && { sequence: { gt: after } }) },
        orderBy: { sequence: 'asc' }, take: PAGE_SIZE + 1, select: { sequence: true, state: true, createdAt: true } });
      const items = events.slice(0, PAGE_SIZE).map(event => ({ ...event, createdAt: event.createdAt.toISOString() }));
      return { version: 1, ...actor, run: runView(view), items, nextCursor: items.at(-1)?.sequence ?? after, more: events.length > PAGE_SIZE };
    });
  }

  latestDraft(actor: Actor) {
    return this.scoped(actor, async tx => {
      const [row] = await tx.$queryRaw<{ id: string; updatedAt: Date }[]>`
        SELECT g.id, g."updatedAt" FROM guide_conversations g
        JOIN guide_drafts d ON d."conversationId"=g.id
        WHERE g.uid=${actor.uid} AND g."workspaceId"=${actor.workspaceId} AND g."archivedAt" IS NULL
          AND d.text ~ '[^[:space:]]' AND ${visibleGuideContext(actor, this.classroomEnabled, true)}
        ORDER BY g."updatedAt" DESC, g.id DESC LIMIT 1`;
      return row ?? null;
    });
  }

  private newCommand(actor: Actor, kind: string, conversationId: string, commandId: string, payload: unknown): Command {
    return { ...actor, kind, conversationId, commandId, payloadDigest: hash([actor.workspaceId, kind, conversationId, payload]) };
  }

  private key(command: Command) { return 'guide-v1-' + hash([command.uid, command.commandId]); }

  private async prior(tx: Tx, command: Command) {
    const prior = await tx.commandResult.findUnique({ where: { commandId: this.key(command) },
      select: { uid: true, workspaceId: true, kind: true, payloadDigest: true, status: true, revision: true } });
    if (!prior) return null;
    if (prior.uid !== command.uid || prior.workspaceId !== command.workspaceId || prior.kind !== command.kind ||
        prior.payloadDigest !== command.payloadDigest || prior.status !== 'COMMITTED') {
      throw new ConflictException({ code: 'command_conflict', message: 'This command was already used for another change.' });
    }
    return this.receipt(command, prior.revision, true);
  }

  private receipt(command: Command, revision: number, replayed: boolean) {
    const { uid, workspaceId, conversationId, commandId, kind } = command;
    return { version: 1, uid, workspaceId, conversationId, commandId, kind, revision, replayed };
  }

  private async commit(tx: Tx, command: Command, revision: number) {
    const receipt = this.receipt(command, revision, false);
    await tx.commandResult.create({ select: { id: true }, data: { uid: command.uid, workspaceId: command.workspaceId,
      commandId: this.key(command), kind: command.kind, status: 'COMMITTED',
      payloadDigest: command.payloadDigest, revision, committedAt: new Date(), resultJson: receipt } });
    return receipt;
  }

  async create(actor: Actor, { conversationId, commandId, context: input }: ReturnType<typeof createConversation>) {
    const command = this.newCommand(actor, 'guide.conversation.created', conversationId, commandId, input);
    const prior = await this.scoped(actor, tx => this.prior(tx, command));
    if (prior) return prior;
    const context = input ? await this.context(actor, input) : null;
    return this.scoped(actor, async tx => {
      const replay = await this.prior(tx, command);
      if (replay) return replay;
      await tx.guideConversation.create({ data: { ...actor, id: conversationId,
        contextKind: context?.kind, contextId: context?.id, sourceRevision: context?.sourceRevision }, select: { id: true } });
      return this.commit(tx, command, 1);
    }, true);
  }

  openClasswork(actor: ClassroomActor, submissionId: string, input: ReturnType<typeof studyGuide>) {
    classRole(actor, 'learner');
    const { uid, workspaceId } = actor;
    const { assignmentVersion: version, expectedRevision } = input;
    return this.scoped({ uid, workspaceId }, async tx => {
      const { submission } = await scopedSubmission(tx, actor, submissionId, true);
      return classroomCommand(tx, actor, 'open_classwork_guide', submissionId, input, async () => {
        if (version !== submission.assignment_version) throw versionChanged();
        const scope = { uid, workspaceId, contextKind: 'classwork', contextId: submissionId, sourceRevision: String(version) };
        const existing = await tx.guideConversation.findFirst({ where: { ...scope, archivedAt: null }, select: { id: true } });
        if (existing) return { id: existing.id, assignmentVersion: version };
        await assignmentVersion(tx, submission.assignment_id, version);
        const [draft] = await tx.$queryRaw<{ question: string; revision: number }[]>`
          SELECT question,revision FROM classwork_studies WHERE submission_id=${submissionId}::uuid AND assignment_version=${version}`;
        if ((draft?.revision ?? 0) !== expectedRevision) throw classroomRevisionConflict();
        const id = randomUUID();
        await tx.guideConversation.create({ data: { ...scope, id }, select: { id: true } });
        if (draft?.question && draft.question.length <= guideDraftTextLimit) {
          const end = draft.question.length;
          await tx.guideDraft.create({ data: { conversationId: id, text: draft.question, revision: 1,
            selectionStart: end, selectionEnd: end, scrollTop: 0 }, select: { revision: true } });
        }
        return { id, assignmentVersion: version };
      });
    }, true);
  }

  save(actor: Actor, id: string, { commandId, expectedRevision, ...draft }: ReturnType<typeof draftInput>) {
    const command = this.newCommand(actor, 'guide.draft.saved', id, commandId, { expectedRevision, ...draft });
    return this.scoped(actor, async tx => {
      const { row, classwork } = await this.conversation(tx, actor, id, true);
      const prior = await this.prior(tx, command);
      if (prior) return prior;
      if (row.archivedAt) throw changed();
      if (classwork?.historical) throw versionChanged();
      const current = await tx.guideDraft.findUnique({ where: { conversationId: id }, select: { revision: true } });
      if ((current?.revision ?? 0) !== expectedRevision) throw changed();
      const updatedAt = new Date();
      const revision = expectedRevision + 1;
      const data = { ...draft, revision, updatedAt };
      await tx.guideDraft.upsert({ where: { conversationId: id }, update: data, create: { conversationId: id, ...data },
        select: { revision: true } });
      await tx.guideConversation.update({ where: { id }, data: { updatedAt }, select: { id: true } });
      return this.commit(tx, command, revision);
    }, true);
  }

  archive(actor: Actor, id: string, { commandId, expectedRevision }: ReturnType<typeof archiveInput>) {
    const command = this.newCommand(actor, 'guide.conversation.archived', id, commandId, expectedRevision);
    return this.scoped(actor, async tx => {
      const { row } = await this.conversation(tx, actor, id, true);
      const prior = await this.prior(tx, command);
      if (prior) return prior;
      const [draft, active] = await Promise.all([
        tx.guideDraft.findUnique({ where: { conversationId: id }, select: { revision: true } }),
        tx.guideRun.findFirst({ where: { conversationId: id, status: { in: ['pending', 'running'] } }, select: { id: true } }),
      ]);
      if (row.archivedAt || active || (draft?.revision ?? 0) !== expectedRevision) throw changed();
      const updatedAt = new Date();
      await tx.guideConversation.update({ where: { id }, data: { updatedAt, archivedAt: updatedAt }, select: { id: true } });
      return this.commit(tx, command, Math.max(1, expectedRevision));
    }, true);
  }

  async requireWritable(actor: Actor, id: string) {
    await this.scoped(actor, async tx => {
      const { row, classwork } = await this.conversation(tx, actor, id);
      if (row.archivedAt) throw changed();
      if (classwork?.historical) throw versionChanged();
      if (classwork?.curriculum?.status === 'unavailable')
        throw classroomConflict('curriculum_source_changed', 'The pinned curriculum is unavailable for a new reply.');
    });
  }

  async requireWorkspace(actor: Actor) { await this.scoped(actor, async () => undefined); }
}

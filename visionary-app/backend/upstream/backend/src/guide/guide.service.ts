import { ConflictException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { GuideConversation, Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { LearningWorkspaceAccess } from '../learning/learning-workspace-access';
import { LearningService } from '../learning/learning.service';
import { PersonalCurriculumService } from '../learning/personal-curriculum.service';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import type { archiveInput, createConversation, draftInput, GuideContextInput, historyQuery } from './guide.contract';

type Actor = { uid: string; workspaceId: string };
type Tx = Prisma.TransactionClient;
type Command = { uid: string; workspaceId: string; conversationId: string; commandId: string; kind: string; payloadDigest: string };
const PAGE_SIZE = 20;
const unavailable = () => new NotFoundException({ code: 'guide_unavailable', message: 'This conversation or workspace is unavailable.' });
const changed = () => new ConflictException({ code: 'revision_conflict', message: 'This conversation changed on another device.' });
const hash = (parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

const historySelect = {
  id: true, contextKind: true, createdAt: true, updatedAt: true, archivedAt: true,
} satisfies Prisma.GuideConversationSelect;
const runSelect = { id: true, status: true, adapterVersion: true, createdAt: true, updatedAt: true } satisfies Prisma.GuideRunSelect;
const TURN_PAGE_SIZE = 8;

function runView(run: Prisma.GuideRunGetPayload<{ select: typeof runSelect }> | null) {
  return run && { ...run, createdAt: run.createdAt.toISOString(), updatedAt: run.updatedAt.toISOString() };
}

function item(row: Pick<GuideConversation, keyof typeof historySelect>) {
  return { id: row.id, hasContext: row.contextKind !== null, createdAt: row.createdAt.toISOString(),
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
    private readonly learningAccess: LearningWorkspaceAccess, private readonly curriculum: PersonalCurriculumService) {}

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

  private async conversation(tx: Tx, actor: Actor, id: string) {
    const found = await tx.guideConversation.findFirst({ where: { ...actor, id } });
    if (!found) throw unavailable();
    return found;
  }

  list(actor: Actor, { cursor, archived }: ReturnType<typeof historyQuery>) {
    return this.scoped(actor, async tx => {
      const rows = await tx.guideConversation.findMany({
        where: { ...actor, archivedAt: archived ? { not: null } : null, ...(cursor && { OR: [
          { updatedAt: { lt: cursor.updatedAt } }, { updatedAt: cursor.updatedAt, id: { lt: cursor.id } },
        ] }) },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], select: historySelect, take: PAGE_SIZE + 1,
      });
      const items = rows.slice(0, PAGE_SIZE).map(item);
      const last = items.at(-1);
      return { version: 1, ...actor, items, nextCursor: rows.length > PAGE_SIZE && last ? last.updatedAt + '~' + last.id : null };
    });
  }

  async detail(actor: Actor, id: string, before: number | null) {
    const { row, ...view } = await this.scoped(actor, async tx => {
      const row = await this.conversation(tx, actor, id);
      const [draft, turns, run] = await Promise.all([
        tx.guideDraft.findUnique({ where: { conversationId: id },
          select: { text: true, revision: true, selectionStart: true, selectionEnd: true, scrollTop: true, updatedAt: true } }),
        tx.guideTurn.findMany({ where: { conversationId: id, ...(before && { sequence: { lt: before } }) },
          orderBy: { sequence: 'desc' }, take: TURN_PAGE_SIZE + 1,
          select: { sequence: true, role: true, text: true, sources: true, runId: true, createdAt: true } }),
        tx.guideRun.findFirst({ where: { conversationId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: runSelect }),
      ]);
      const ordered = turns.slice(0, TURN_PAGE_SIZE).reverse().map(turn => ({ ...turn, createdAt: turn.createdAt.toISOString() }));
      return { row, draft: draft && { ...draft, updatedAt: draft.updatedAt.toISOString() },
        turns: ordered, before: turns.length > TURN_PAGE_SIZE ? ordered[0].sequence : null, run: runView(run) };
    });
    const context = await this.savedContext(actor, row);
    if (context) await this.scoped(actor, tx => this.conversation(tx, actor, id));
    return { version: 1, ...actor, conversation: item(row), context, ...view };
  }

  async events(actor: Actor, runId: string, after: number | null) {
    return this.scoped(actor, async tx => {
      const run = await tx.guideRun.findFirst({ where: { id: runId, conversation: actor }, select: runSelect });
      if (!run) throw unavailable();
      const events = await tx.guideRunEvent.findMany({ where: { runId, ...(after && { sequence: { gt: after } }) },
        orderBy: { sequence: 'asc' }, take: PAGE_SIZE + 1, select: { sequence: true, state: true, createdAt: true } });
      const items = events.slice(0, PAGE_SIZE).map(event => ({ ...event, createdAt: event.createdAt.toISOString() }));
      return { version: 1, ...actor, run: runView(run), items, nextCursor: items.at(-1)?.sequence ?? after, more: events.length > PAGE_SIZE };
    });
  }

  latestDraft(actor: Actor) {
    return this.scoped(actor, async tx => {
      const [row] = await tx.$queryRaw<{ id: string; updatedAt: Date }[]>`
        SELECT c.id, c."updatedAt" FROM guide_conversations c
        JOIN guide_drafts d ON d."conversationId"=c.id
        WHERE c.uid=${actor.uid} AND c."workspaceId"=${actor.workspaceId} AND c."archivedAt" IS NULL
          AND d.text ~ '[^[:space:]]'
        ORDER BY c."updatedAt" DESC, c.id DESC LIMIT 1`;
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

  save(actor: Actor, id: string, { commandId, expectedRevision, ...draft }: ReturnType<typeof draftInput>) {
    const command = this.newCommand(actor, 'guide.draft.saved', id, commandId, { expectedRevision, ...draft });
    return this.scoped(actor, async tx => {
      const conversation = await this.conversation(tx, actor, id);
      const prior = await this.prior(tx, command);
      if (prior) return prior;
      if (conversation.archivedAt) throw changed();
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
      const conversation = await this.conversation(tx, actor, id);
      const prior = await this.prior(tx, command);
      if (prior) return prior;
      const [draft, active] = await Promise.all([
        tx.guideDraft.findUnique({ where: { conversationId: id }, select: { revision: true } }),
        tx.guideRun.findFirst({ where: { conversationId: id, status: { in: ['pending', 'running'] } }, select: { id: true } }),
      ]);
      if (conversation.archivedAt || active || (draft?.revision ?? 0) !== expectedRevision) throw changed();
      const updatedAt = new Date();
      await tx.guideConversation.update({ where: { id }, data: { updatedAt, archivedAt: updatedAt }, select: { id: true } });
      return this.commit(tx, command, Math.max(1, expectedRevision));
    }, true);
  }

  async requireWritable(actor: Actor, id: string) {
    await this.scoped(actor, async tx => {
      if ((await this.conversation(tx, actor, id)).archivedAt) throw changed();
    });
  }

  async requireWorkspace(actor: Actor) { await this.scoped(actor, async () => undefined); }
}

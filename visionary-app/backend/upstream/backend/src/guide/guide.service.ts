import { ConflictException, HttpException, Injectable, NotFoundException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, type GuideConversation } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { careerKindForProfile, type CareerGoalKind } from '../career/career-contract';
import { careerMentoringEnabled, careerMentoringGoal, visibleCareerMentoring } from '../career/career-mentoring';
import { classroomConflict, classroomRevisionConflict, type ClassroomActor, type studyGuide } from '../classroom/classroom-contract';
import { assignmentVersion, classRole, classroomCommand, scopedSubmission } from '../classroom/classroom-scope';
import { fileScope, lockWorkspaceWriteScope } from '../file/file-store.sql';
import { LearningWorkspaceAccess } from '../learning/learning-workspace-access';
import { LearningService } from '../learning/learning.service';
import { PersonalCurriculumService } from '../learning/personal-curriculum.service';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { classworkGuideContext, visibleGuideContext } from './classwork-guide-source';
import { askCard, askInput, type AskSource } from './ask-adapter.contract';
import { guideClipModelContext, guideClipsEnabled, type GuideClipReview, type GuideClipUpload } from './guide-clip.contract';
import { guideClipAvailability, guideClipEnqueue, guideClipRead, guideClipResolve, guideClipView } from './guide-clip-store';
import { guideAskEnabled } from './intelligence-gateway';
import { readLessons, lessonChange, changeLesson } from './teacher-history';
import { modelProfile } from './model-profile';
import { emptyGuidePosition, guideDraftTextLimit, historyCursor, readGuidePosition, type archiveInput, type createConversation,
  type draftInput, type GuideContextInput, type GuidePosition, type guideTitleInput, type guideViewInput, type historyQuery, type turnInput } from './guide.contract';

type Actor = { uid: string; workspaceId: string };
type Tx = Prisma.TransactionClient;
type Command = { uid: string; workspaceId: string; conversationId: string | null; commandId: string; kind: string; payloadDigest: string };
const PAGE_SIZE = 20;
const unavailable = () => new NotFoundException({ code: 'guide_unavailable', message: 'This conversation or workspace is unavailable.' });
const changed = () => new ConflictException({ code: 'revision_conflict', message: 'This conversation changed on another device.' });
const versionChanged = () => classroomConflict('study_version_changed', 'Open the current assignment version to continue in Ask.');
const runActive = () => new ConflictException({ code: 'guide_run_active', message: 'A reply is already in progress for this question.' });
const contextChanged = () => new ConflictException({ code: 'curriculum_source_changed', message: 'Open the current lesson to send a question about it.' });
const careerContextChanged = () => new ConflictException({ code: 'career_goal_changed', message: 'Open the saved goal to continue mentoring with its current direction.' });
const hash = (parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

type HistoryRow = Pick<GuideConversation, 'id' | 'title' | 'titleRevision' | 'contextKind' | 'createdAt' | 'updatedAt' | 'archivedAt'>;
const runSelect = { id: true, status: true, adapterVersion: true, createdAt: true, updatedAt: true } satisfies Prisma.GuideRunSelect;
const TURN_PAGE_SIZE = 8;

function runView(run: (Prisma.GuideRunGetPayload<{ select: typeof runSelect }> & { draftRevision?: number | null }) | null) {
  return run && { ...run, createdAt: run.createdAt.toISOString(), updatedAt: run.updatedAt.toISOString() };
}

function item(row: HistoryRow) {
  return { id: row.id, ...(row.title !== null && { title: row.title }), titleRevision: row.titleRevision,
    contextKind: row.contextKind, hasContext: row.contextKind !== null, createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(), archivedAt: row.archivedAt?.toISOString() ?? null };
}

function sourceTitle(title: string) {
  return title.replace(/\p{Cc}/gu, ' ').trim().normalize('NFC').slice(0, 180).replace(/\p{Surrogate}/gu, '').trim() || null;
}

function modelSource(id: string, title: string, officialUrl: string): AskSource {
  try {
    const url = new URL(officialUrl);
    if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 2048) throw Error();
    return { id, title: [...title].slice(0, 75).join(''), url: url.href };
  } catch {
    throw contextChanged();
  }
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

async function canSpeak(tx: Tx, { uid, workspaceId }: Actor) {
  const [membership] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT EXISTS (
    SELECT 1 FROM workspace_memberships WHERE uid=${uid} AND "workspaceId"=${workspaceId}
      AND role IN ('OWNER','MEMBER','ADMIN')) AS ok`;
  return membership?.ok === true;
}

@Injectable()
export class GuideService {
  constructor(private readonly connection: WorkspaceRuntimeConnection, private readonly lessons: LearningService,
    private readonly learningAccess: LearningWorkspaceAccess, private readonly curriculum: PersonalCurriculumService,
    private readonly config: ConfigService, private readonly accounts?: FirebaseProductService) {}

  async requireAgentOwner(actor: Actor) {
    const profile = await this.accounts?.me(actor.uid);
    if (!profile || (profile.identity !== 'student' && profile.identity !== 'teacher') ||
        profile.onboarding_complete !== true) throw unavailable();
    await this.scoped(actor, async tx => {
      const member = await tx.$queryRaw<{id: string}[]>`
        SELECT id FROM workspaces WHERE id=${actor.workspaceId} AND uid=${actor.uid}`;
      if (member.length !== 1) throw unavailable();
    });
    return profile.identity;
  }

  async teacherHistory(actor: Actor, query: unknown) {
    if (await this.requireAgentOwner(actor)!=='teacher') throw unavailable();
    return this.scoped(actor,tx=>readLessons(tx,actor,query));
  }

  async saveTeacherLesson(actor: Actor, body: unknown) {
    const change=lessonChange(body);
    if (await this.requireAgentOwner(actor)!=='teacher') throw unavailable();
    return this.scoped(actor,tx=>changeLesson(tx,actor,change),true);
  }

  private async mentoringKind(actor: Actor) {
    return careerMentoringEnabled(this.config) && this.accounts ? careerKindForProfile(await this.accounts.me(actor.uid)) : null;
  }

  private visibility(actor: Actor, mentoring: CareerGoalKind | null, activeVersionOnly = false, workspace?: Prisma.Sql) {
    return Prisma.sql`${visibleGuideContext(actor, this.classroomEnabled, activeVersionOnly, workspace)}
      AND ${visibleCareerMentoring(actor, mentoring, activeVersionOnly, workspace)}`;
  }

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

  private async context(actor: Actor, { kind, id }: GuideContextInput, forModel = false) {
    const { uid, workspaceId } = actor;
    if (kind === 'curriculum') {
      const view = await this.curriculum.node(uid, workspaceId, id);
      return { kind, id, title: view.node.title, sourceRevision: view.release.id,
        source: forModel ? modelSource(view.source.sha256, view.source.provider, view.source.officialUrl) : null };
    }
    return this.learningAccess.withOwner(uid, workspaceId, async () => {
      const lesson = await this.lessons.readResume(uid, workspaceId, id);
      const { session } = lesson;
      const parts = typeof session.concept.conceptId === 'string' ? session.concept.conceptId.split(':').filter(Boolean) : [];
      const label = parts.at(-2) ?? parts[0];
      const generated = label?.replace(/[-_]+/g, ' ').replace(/\b[a-z]/g, letter => letter.toUpperCase()).trim().slice(0, 80);
      const title = session.title ?? (generated || 'Saved lesson');
      const material = forModel && 'publishedLesson' in lesson ? lesson.publishedLesson : null;
      return { kind, id, title, sourceRevision: session.concept.sourceVersion as string,
        source: material ? modelSource(material.pin.digest, material.source.provider, material.source.officialUrl) : null };
    });
  }

  private async savedContext(actor: Actor, row: GuideConversation) {
    if (!row.contextId || (row.contextKind !== 'lesson' && row.contextKind !== 'curriculum')) return null;
    try {
      const view = await this.context(actor, { kind: row.contextKind, id: row.contextId });
      if (view.sourceRevision === row.sourceRevision) return {
        state: 'ready' as const, kind: view.kind, id: view.id, title: view.title, sourceRevision: view.sourceRevision,
      };
    } catch {
      // A retired source or unreadable lesson cannot be used as context.
    }
    return { state: 'unavailable' as const };
  }

  private async conversation(tx: Tx, actor: Actor, id: string, write = false) {
    const row = await tx.guideConversation.findFirst({ where: { ...actor, id } });
    if (!row) throw unavailable();
    if (row.contextKind === 'career') {
      const goalKind = await this.mentoringKind(actor);
      if (!row.contextId || !row.sourceRevision || !goalKind ||
          write && !await lockWorkspaceWriteScope(tx, actor.uid, actor.workspaceId)) throw unavailable();
      const career = await careerMentoringGoal(tx, { ...actor, goalKind }, row.contextId);
      if (!career) throw unavailable();
      return { row, classwork: null, career };
    }
    if (row.contextKind !== 'classwork') return { row, classwork: null, career: null };
    if (!this.classroomEnabled || !row.contextId || !row.sourceRevision) throw unavailable();
    // Admission requires a learner profile. Subsequent access is tied to the owner and active enrollment.
    if (write) await scopedSubmission(tx, { ...actor, role: 'learner', name: '', photo: '' }, row.contextId, 'study');
    const classwork = await classworkGuideContext(tx, actor, row.contextId, row.sourceRevision);
    if (!classwork) throw unavailable();
    return { row, classwork, career: null };
  }

  private async savedView(tx: Tx, actor: Actor, mentoring: CareerGoalKind | null) {
    const row = await tx.guideWorkspaceView.findUnique({ where: { uid_workspaceId: actor },
      select: { revision: true, position: true } });
    if (!row) return { revision: 0, position: emptyGuidePosition() };
    let position: GuidePosition;
    try { position = readGuidePosition(row.position); }
    catch { throw new ServiceUnavailableException('Your saved conversation view could not be checked.'); }
    if (!guideAskEnabled(this.config)) delete position.modelView;
    if (position.conversationId) {
      const [visible] = await tx.$queryRaw<{ id: string }[]>`
        SELECT g.id FROM guide_conversations g WHERE g.id=${position.conversationId}
          AND g.uid=${actor.uid} AND g."workspaceId"=${actor.workspaceId}
          AND ${this.visibility(actor, mentoring)}`;
      if (!visible) {
        delete position.modelView;
        position = { ...position, conversationId: null, before: null, anchor: null, offset: 0 };
      }
    }
    return { revision: row.revision, position };
  }

  async readView(actor: Actor) {
    const mentoring = await this.mentoringKind(actor);
    return this.scoped(actor, async tx => ({ version: 1, ...actor, view: await this.savedView(tx, actor, mentoring) }));
  }

  saveView(actor: Actor, { commandId, expectedRevision, position }: ReturnType<typeof guideViewInput>) {
    const command = this.newCommand(actor, 'guide.view.saved', null, commandId, { expectedRevision, position });
    return this.scoped(actor, async tx => {
      if (position.conversationId) {
        await this.conversation(tx, actor, position.conversationId, true);
        const model = position.modelView;
        if (model) {
          if (!guideAskEnabled(this.config)) throw unavailable();
          const [row] = await tx.$queryRaw<{ card: Prisma.JsonValue }[]>`SELECT cards -> ${model.cardIndex}::integer AS card
            FROM guide_turns WHERE "conversationId"=${position.conversationId} AND "runId"=${model.runId} AND role='guide'`;
          if (!row?.card) throw changed();
          const attachment = askCard(row.card).attachment;
          if (attachment?.kind !== 'scene' || model.hotspot && !attachment.scene.hotspots.some(spot => spot.id === model.hotspot)) {
            throw changed();
          }
        }
        if (position.anchor !== null) {
          const [present] = await tx.$queryRaw<{ allowed: boolean }[]>`
            WITH earlier AS (SELECT sequence FROM guide_device_turns WHERE "conversationId"=${position.conversationId}),
            boundary AS (SELECT COALESCE(max(sequence),0) AS last FROM earlier)
            SELECT (EXISTS (SELECT 1 FROM earlier WHERE sequence=${position.anchor}) OR
              EXISTS (SELECT 1 FROM guide_turns t CROSS JOIN boundary
                WHERE t."conversationId"=${position.conversationId} AND t.sequence=${position.anchor}-boundary.last)) AS allowed`;
          if (!present?.allowed) throw changed();
        }
      }
      const prior = await this.prior(tx, command);
      if (prior) return prior;
      const current = await tx.guideWorkspaceView.findUnique({ where: { uid_workspaceId: actor }, select: { revision: true, position: true } });
      if ((current?.revision ?? 0) !== expectedRevision) throw changed();
      // Older clients send the reading position without the model controls.
      const previous = current && !position.modelView ? readGuidePosition(current.position) : null;
      const modelView = position.modelView ?? (previous?.conversationId === position.conversationId ? previous?.modelView : undefined);
      const saved = { revision: expectedRevision + 1, position: { ...position, ...(modelView && { modelView }) }, updatedAt: new Date() };
      await tx.guideWorkspaceView.upsert({ where: { uid_workspaceId: actor },
        update: saved, create: { ...actor, ...saved }, select: { revision: true } });
      return this.commit(tx, command, saved.revision);
    }, true);
  }

  async list(actor: Actor, query: ReturnType<typeof historyQuery>) {
    const mentoring = await this.mentoringKind(actor);
    return this.scoped(actor, async tx => {
      const view = await this.savedView(tx, actor, mentoring);
      const { cursor, archived, filter } = query.resume
        ? { cursor: historyCursor(view.position.after), archived: view.position.archived, filter: view.position.filter } : query;
      const q = query.resume || query.search ? view.position.q : '';
      const boundary = cursor?.updatedAt.toISOString();
      const rows = await tx.$queryRaw<HistoryRow[]>`
        SELECT g.id, g."title", g."titleRevision", g."contextKind", g."createdAt", g."updatedAt", g."archivedAt"
        FROM guide_conversations g WHERE g.uid=${actor.uid} AND g."workspaceId"=${actor.workspaceId}
          AND ${archived ? Prisma.sql`g."archivedAt" IS NOT NULL` : Prisma.sql`g."archivedAt" IS NULL`}
          AND ${this.visibility(actor, mentoring)}
          ${q ? Prisma.sql`AND strpos(lower(COALESCE(g.title,'')),lower(${q}))>0` : Prisma.empty}
          ${filter !== 'all' ? Prisma.sql`AND g."contextKind" IS NOT DISTINCT FROM ${filter === 'general' ? null : filter}::text` : Prisma.empty}
          ${cursor ? Prisma.sql`AND (g."updatedAt", g.id)<(${boundary}::timestamp, ${cursor.id})` : Prisma.empty}
        ORDER BY g."updatedAt" DESC, g.id DESC LIMIT ${PAGE_SIZE + 1}`;
      const items = rows.slice(0, PAGE_SIZE).map(item);
      const last = items.at(-1);
      return { version: 1, ...actor, view, items, nextCursor: rows.length > PAGE_SIZE && last ? last.updatedAt + '~' + last.id : null };
    });
  }

  async detail(actor: Actor, id: string, before: number | null) {
    const runsEnabled = guideAskEnabled(this.config);
    const { row, classwork, career, ...view } = await this.scoped(actor, async tx => {
      const { row, classwork, career } = await this.conversation(tx, actor, id);
      const [draft, turns, run] = await Promise.all([
        tx.guideDraft.findUnique({ where: { conversationId: id },
          select: { text: true, revision: true, selectionStart: true, selectionEnd: true, scrollTop: true, updatedAt: true } }),
        tx.$queryRaw<Array<{ sequence: number; role: string; text: string; origin: string; sources: Prisma.JsonValue;
          cards: Prisma.JsonValue; runId: string | null; createdAt: Date }>>`
          WITH earlier AS (
            SELECT sequence, role, text, "createdAt" FROM guide_device_turns WHERE "conversationId" = ${id}
          ), history AS (
            SELECT sequence, role, text, "createdAt", 'device' AS origin, '[]'::jsonb AS sources, NULL::jsonb AS cards, NULL::text AS "runId"
            FROM earlier
            UNION ALL
            SELECT t.sequence + COALESCE((SELECT max(sequence) FROM earlier), 0), t.role, t.text, t."createdAt",
              'server', t.sources, ${runsEnabled ? Prisma.sql`t.cards` : Prisma.sql`NULL::jsonb`}, t."runId"
            FROM guide_turns t WHERE t."conversationId" = ${id}
          )
          SELECT * FROM history
          ${before ? Prisma.sql`WHERE sequence < ${before}` : Prisma.empty}
          ORDER BY sequence DESC LIMIT ${TURN_PAGE_SIZE + 1}
        `,
        tx.guideRun.findFirst({ where: { conversationId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { ...runSelect, ...(runsEnabled && { draftRevision: true }) } }),
      ]);
      const ordered = turns.slice(0, TURN_PAGE_SIZE).reverse().map(({ cards, ...turn }) =>
        ({ ...turn, ...(cards !== null && { cards }), createdAt: turn.createdAt.toISOString() }));
      const [control] = runsEnabled && run && ['pending', 'running'].includes(run.status)
        ? await tx.$queryRaw<{ cancelling: boolean }[]>`SELECT cancel_requested AS cancelling FROM guide_ask_jobs WHERE run_id=${run.id}`
        : [];
      const voiceClips = !before && guideClipsEnabled(this.config) && await canSpeak(tx, actor)
        ? { ...await guideClipAvailability(tx), clip: guideClipView(await guideClipRead(tx, id)) }
        : null;
      return { row, classwork, career, draft: draft && { ...draft, updatedAt: draft.updatedAt.toISOString() },
        turns: ordered, before: turns.length > TURN_PAGE_SIZE ? ordered[0].sequence : null,
        run: run && { ...runView(run), ...(control?.cancelling && { cancelling: true }) },
        ...(voiceClips && { voiceClips }) };
    });
    const context = career ? (career.sourceRevision === row.sourceRevision
      ? { state: 'ready' as const, kind: career.kind, id: career.id, title: career.title, sourceRevision: career.sourceRevision }
      : { state: 'unavailable' as const, kind: career.kind, id: career.id })
      : classwork ?? await this.savedContext(actor, row);
    if (context && !classwork && !career) await this.scoped(actor, tx => this.conversation(tx, actor, id));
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

  async latestDraft(actor: Actor) {
    const mentoring = await this.mentoringKind(actor);
    return this.scoped(actor, async tx => {
      const workspace = Prisma.sql`g."workspaceId"`;
      const [row] = await tx.$queryRaw<{ id: string; workspaceId: string; updatedAt: Date }[]>`
        SELECT g.id, g."workspaceId", g."updatedAt" FROM guide_conversations g
        JOIN guide_drafts d ON d."conversationId"=g.id
        JOIN workspaces w ON w.id=g."workspaceId"
        JOIN workspace_memberships m ON m."workspaceId"=g."workspaceId" AND m.uid=g.uid
          AND ((w.uid=g.uid AND m.role='OWNER') OR (w.uid<>g.uid AND m.role IN ('ADMIN','MEMBER')))
        WHERE g.uid=${actor.uid} AND g."archivedAt" IS NULL AND ${fileScope(Prisma.sql`g.uid`, workspace)}
          AND d.text ~ '[^[:space:]]' AND ${this.visibility(actor, mentoring, true, workspace)}
        ORDER BY (g."workspaceId"=${actor.workspaceId}) DESC, g."updatedAt" DESC, g.id DESC LIMIT 1`;
      return row ?? null;
    });
  }

  private newCommand(actor: Actor, kind: string, conversationId: string | null, commandId: string, payload: unknown): Command {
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
        title: context ? sourceTitle(context.title) : null,
        contextKind: context?.kind, contextId: context?.id, sourceRevision: context?.sourceRevision }, select: { id: true } });
      return this.commit(tx, command, 1);
    }, true);
  }

  openClasswork(actor: ClassroomActor, submissionId: string, input: ReturnType<typeof studyGuide>) {
    classRole(actor, 'learner');
    const { uid, workspaceId } = actor;
    const { assignmentVersion: version, expectedRevision } = input;
    return this.scoped({ uid, workspaceId }, async tx => {
      const { submission } = await scopedSubmission(tx, actor, submissionId, 'study');
      return classroomCommand(tx, actor, 'open_classwork_guide', submissionId, input, async () => {
        if (version !== submission.assignment_version) throw versionChanged();
        const scope = { uid, workspaceId, contextKind: 'classwork', contextId: submissionId, sourceRevision: String(version) };
        const existing = await tx.guideConversation.findFirst({ where: { ...scope, archivedAt: null }, select: { id: true } });
        if (existing) return { id: existing.id, assignmentVersion: version };
        const assigned = await assignmentVersion(tx, submission.assignment_id, version);
        const [draft] = await tx.$queryRaw<{ question: string; revision: number }[]>`
          SELECT question,revision FROM classwork_studies WHERE submission_id=${submissionId}::uuid AND assignment_version=${version}`;
        if ((draft?.revision ?? 0) !== expectedRevision) throw classroomRevisionConflict();
        const id = randomUUID();
        await tx.guideConversation.create({ data: { ...scope, id, title: sourceTitle(assigned.title) }, select: { id: true } });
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
      const { row, classwork, career } = await this.conversation(tx, actor, id, true);
      const prior = await this.prior(tx, command);
      if (prior) return prior;
      if (row.archivedAt) throw changed();
      if (career && career.sourceRevision !== row.sourceRevision) throw careerContextChanged();
      if (classwork?.historical) throw versionChanged();
      if (guideAskEnabled(this.config) && await tx.guideRun.findFirst({ where: { conversationId: id,
        status: { in: ['pending', 'running'] } }, select: { id: true } })) throw runActive();
      const current = await tx.guideDraft.findUnique({ where: { conversationId: id }, select: { revision: true } });
      if ((current?.revision ?? 0) !== expectedRevision) throw changed();
      const revision = expectedRevision + 1;
      await this.writeDraft(tx, id, revision, draft);
      return this.commit(tx, command, revision);
    }, true);
  }

  private async writeDraft(tx: Tx, id: string, revision: number, draft: Omit<ReturnType<typeof draftInput>, 'commandId' | 'expectedRevision'>) {
    const updatedAt = new Date();
    const data = { ...draft, revision, updatedAt };
    await tx.guideDraft.upsert({ where: { conversationId: id }, update: data, create: { conversationId: id, ...data },
      select: { revision: true } });
    await tx.guideConversation.update({ where: { id }, data: { updatedAt }, select: { id: true } });
  }

  queueClip(actor: Actor, upload: GuideClipUpload, source: string | null, pcm: Buffer, account: Record<string, unknown>) {
    const digest = createHash('sha256').update(pcm).digest('hex');
    const profile = modelProfile(account);
    guideClipModelContext(actor, upload.conversationId, upload.clipId, source, profile);
    return this.scoped(actor, async tx => {
      const { row, classwork, career } = await this.conversation(tx, actor, upload.conversationId, true);
      if (career && career.sourceRevision !== source) throw careerContextChanged();
      if (!await canSpeak(tx, actor) || row.archivedAt || classwork?.historical) throw unavailable();
      if (row.sourceRevision !== source || classwork?.curriculum?.status === 'unavailable') throw contextChanged();
      return { version: 1, ...actor, conversationId: row.id,
        ...await guideClipEnqueue(tx, actor.uid, upload, source, pcm, digest, profile) };
    }, true);
  }

  async reviewClip(actor: Actor, clipId: string, review: GuideClipReview) {
    const { decision, expectedRevision, conversationId: id, commandId } = review;
    const source = decision === 'apply' ? await this.voiceContext(actor, id) : null;
    const command = this.newCommand(actor, 'guide.clip.' + decision, id, commandId, [clipId, expectedRevision]);
    return this.scoped(actor, async tx => {
      const { row, classwork, career } = await this.conversation(tx, actor, id, true);
      if (!await canSpeak(tx, actor)) throw unavailable();
      const prior = await this.prior(tx, command);
      if (prior) return { ...prior, clipId };
      const clip = await guideClipRead(tx, id, clipId, true);
      if (!clip) throw unavailable();
      let revision = 1;
      if (decision === 'apply') {
        if (row.archivedAt || classwork?.historical) throw changed();
        if (career && career.sourceRevision !== source) throw careerContextChanged();
        if (clip.source_revision !== source || row.sourceRevision !== source) throw contextChanged();
        if (clip.status !== 'ready' || !clip.transcript) throw changed();
        if (guideAskEnabled(this.config) && await tx.guideRun.findFirst({ where: { conversationId: id,
          status: { in: ['pending', 'running'] } }, select: { id: true } })) throw runActive();
        const draft = await tx.guideDraft.findUnique({ where: { conversationId: id }, select: { text: true, revision: true } });
        if ((draft?.revision ?? 0) !== expectedRevision) throw changed();
        const text = (draft?.text ? draft.text + '\n\n' : '') + clip.transcript;
        if (text.length > guideDraftTextLimit) throw new UnprocessableEntityException({
          code: 'guide_clip_draft_limit', message: 'Shorten your draft before adding this transcript.',
        });
        revision = (expectedRevision ?? 0) + 1;
        await this.writeDraft(tx, id, revision, { text, selectionStart: text.length, selectionEnd: text.length, scrollTop: 0 });
      }
      await guideClipResolve(tx, id, clipId, decision === 'apply' ? 'applied' : 'discarded');
      return { ...await this.commit(tx, command, revision), clipId };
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

  rename(actor: Actor, id: string, { commandId, expectedRevision, title }: ReturnType<typeof guideTitleInput>) {
    const command = this.newCommand(actor, 'guide.conversation.renamed', id, commandId, { expectedRevision, title });
    return this.scoped(actor, async tx => {
      const { row, classwork, career } = await this.conversation(tx, actor, id, true);
      const prior = await this.prior(tx, command);
      if (prior) return prior;
      if (row.archivedAt || row.titleRevision !== expectedRevision) throw changed();
      if (career && career.sourceRevision !== row.sourceRevision) throw careerContextChanged();
      if (classwork?.historical) throw versionChanged();
      const revision = expectedRevision + 1;
      await tx.guideConversation.update({ where: { id }, data: { title, titleRevision: revision }, select: { id: true } });
      return this.commit(tx, command, revision);
    }, true);
  }

  async requireWritable(actor: Actor, id: string) {
    await this.scoped(actor, async tx => {
      const { row, classwork, career } = await this.conversation(tx, actor, id);
      if (career && career.sourceRevision !== row.sourceRevision) throw careerContextChanged();
      if (row.archivedAt) throw changed();
      if (classwork?.historical) throw versionChanged();
      if (classwork?.curriculum?.status === 'unavailable')
        throw classroomConflict('curriculum_source_changed', 'The pinned curriculum is unavailable for a new reply.');
    });
  }

  async voiceContext(actor: Actor, id: string) {
    const { row, classwork, career } = await this.scoped(actor, async tx => {
      if (!await canSpeak(tx, actor)) throw unavailable();
      return this.conversation(tx, actor, id, true);
    });
    if (row.archivedAt || classwork?.historical || classwork?.curriculum?.status === 'unavailable') throw unavailable();
    if (career && career.sourceRevision !== row.sourceRevision) throw careerContextChanged();
    if (row.sourceRevision && !classwork && !career && (await this.savedContext(actor, row))?.state !== 'ready') throw contextChanged();
    return row.sourceRevision;
  }

  async voiceAnswer(actor: Actor, id: string, runId: string) {
    return this.scoped(actor, async tx => {
      const { row, classwork, career } = await this.conversation(tx, actor, id, true);
      if (career && career.sourceRevision !== row.sourceRevision) throw careerContextChanged();
      if (row.archivedAt || classwork?.historical || classwork?.curriculum?.status === 'unavailable') throw unavailable();
      const run = await tx.guideRun.findFirst({ where: { id: runId, conversationId: id, draftRevision: null },
        select: { status: true } });
      if (!run) return null;
      if (run.status !== 'completed') return { status: run.status, text: null };
      const [reply] = await tx.$queryRaw<{ text: string }[]>`SELECT "text" FROM guide_turns
        WHERE "conversationId"=${id} AND "runId"=${runId} AND role='guide'`;
      if (!reply?.text) throw unavailable();
      return { status: run.status, text: reply.text };
    });
  }

  submitVoiceTurn(actor: Actor, id: string, runId: string, question: string, sourceRevision: string | null,
    runtime: () => Promise<{ adapterVersion: string; profile: Record<string, unknown> }>, retryCommandId?: string) {
    return this.submit(actor, id, { commandId: retryCommandId ?? runId, expectedRevision: null,
      retryRunId: retryCommandId ? runId : null }, runtime, { question, sourceRevision });
  }

  submitTurn(actor: Actor, id: string, input: ReturnType<typeof turnInput>,
    runtime: () => Promise<{ adapterVersion: string; profile: Record<string, unknown> }>) {
    return this.submit(actor, id, input, runtime);
  }

  private async submit(actor: Actor, id: string, { commandId, expectedRevision, retryRunId }:
    Omit<ReturnType<typeof turnInput>, 'expectedRevision'> & { expectedRevision: number | null },
    runtime: () => Promise<{ adapterVersion: string; profile: Record<string, unknown> }>,
    voice?: { question: string; sourceRevision: string | null }) {
    const runId = retryRunId ?? commandId;
    const command = this.newCommand(actor, voice ? 'guide.voice.submitted' : 'guide.turn.submitted', id, commandId,
      voice ? { ...voice, ...(retryRunId && { retryRunId }) } : { expectedRevision, retryRunId });
    const initial = await this.scoped(actor, async tx => {
      const { row, classwork, career } = await this.conversation(tx, actor, id, true);
      const receipt = await this.prior(tx, command);
      if (receipt) return { receipt };
      if (row.archivedAt) throw changed();
      if (career && career.sourceRevision !== row.sourceRevision) throw careerContextChanged();
      if (voice && voice.sourceRevision !== row.sourceRevision) throw contextChanged();
      if (classwork?.historical) throw versionChanged();
      if (classwork?.curriculum?.status === 'unavailable') throw contextChanged();
      return { row, classwork, career };
    });
    if (initial.receipt) return { ...initial.receipt, runId };
    const { row, classwork, career } = initial;
    const model = await runtime();
    const context = classwork ?? career ?? (row.contextId && (row.contextKind === 'lesson' || row.contextKind === 'curriculum')
      ? await this.context(actor, { kind: row.contextKind, id: row.contextId }, true) : null);
    if ((context?.sourceRevision ?? null) !== row.sourceRevision) throw contextChanged();
    const sources = context && 'source' in context && context.source ? [context.source] : [];
    return this.scoped(actor, async tx => {
      const current = await this.conversation(tx, actor, id, true);
      const prior = await this.prior(tx, command);
      if (prior) return { ...prior, runId };
      if (current.career && current.career.sourceRevision !== row.sourceRevision) throw careerContextChanged();
      if (current.row.archivedAt || current.row.contextKind !== row.contextKind || current.row.contextId !== row.contextId ||
          current.row.sourceRevision !== row.sourceRevision || current.classwork?.historical ||
          current.classwork?.curriculum?.status === 'unavailable') throw changed();
      const [draft, active, history] = await Promise.all([
        tx.guideDraft.findUnique({ where: { conversationId: id }, select: { text: true, revision: true } }),
        tx.guideRun.findFirst({ where: { conversationId: id, status: { in: ['pending', 'running'] } }, select: { id: true } }),
        tx.$queryRaw<{ role: string; text: string }[]>`SELECT role, "text" FROM guide_turns WHERE "conversationId"=${id}
          AND "runId" IS NOT NULL ORDER BY sequence DESC LIMIT 8`,
      ]);
      const question = voice?.question ?? draft?.text;
      if (!question?.trim() || !voice && draft?.revision !== expectedRevision) throw changed();
      if (active) throw runActive();
      const [membership] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT EXISTS (
        SELECT 1 FROM workspace_memberships WHERE uid=${actor.uid} AND "workspaceId"=${actor.workspaceId}
          AND role IN ('OWNER','MEMBER','ADMIN')) AS ok`;
      if (!membership?.ok) throw unavailable();
      let snapshot;
      try {
        snapshot = askInput({ version: 1, requestId: runId, runId, ...actor,
          ...modelProfile(model.profile), sourceRevision: row.sourceRevision,
          context: context && { kind: context.kind, id: context.id, title: context.title,
            ...(context.kind === 'career' && { category: context.category, skill: context.skill, outcome: context.outcome }) }, sources,
          history: history.reverse().map(turn => ({ role: turn.role, text: [...turn.text].slice(0, 1000).join('') })),
          question });
      } catch {
        throw new ServiceUnavailableException({ code: 'guide_context_unavailable', message: 'Your question is saved. The conversation context could not be confirmed.' });
      }
      const digest = hash(voice ? [snapshot, 'voice'] : [snapshot]);
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(current_schema() || ':guide-ask-admission', 0))`;
      const [capacity] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT count(*) < 3 AND
        (SELECT count(run_id) < 80 FROM guide_ask_jobs) AS ok FROM guide_runs r
        JOIN guide_conversations g ON g.id=r."conversationId"
        WHERE g.uid=${actor.uid} AND r.status IN ('pending','running')`;
      if (!capacity?.ok) throw runActive();
      if (retryRunId) {
        const changedRun = await tx.$executeRaw`UPDATE guide_runs SET status='pending', "updatedAt"=clock_timestamp()
          WHERE id=${runId} AND "conversationId"=${id} AND "draftRevision" IS NOT DISTINCT FROM ${expectedRevision}::integer
            AND "requestDigest"=${digest}
            AND status='failed' AND "adapterVersion"=${model.adapterVersion} AND id=(
              SELECT id FROM guide_runs WHERE "conversationId"=${id} ORDER BY "createdAt" DESC,id DESC LIMIT 1
            )`;
        if (!changedRun) throw changed();
      } else {
        await tx.$executeRaw`INSERT INTO guide_runs (id, "conversationId", status, "adapterVersion", "draftRevision", "requestDigest")
          VALUES (${runId},${id},'pending',${model.adapterVersion},${expectedRevision},${digest})`;
      }
      await tx.$executeRaw`INSERT INTO guide_ask_jobs (run_id,request) VALUES (${runId},${JSON.stringify(snapshot)}::jsonb)`;
      await tx.$executeRaw`INSERT INTO guide_run_events ("runId",sequence,state)
        SELECT ${runId}, COALESCE(max(sequence),0)+1, 'pending' FROM guide_run_events WHERE "runId"=${runId}`;
      const receipt = await this.commit(tx, command, expectedRevision ?? 1);
      return { ...receipt, runId };
    }, true);
  }

  async cancelRun(actor: Actor, runId: string, commandId: string) {
    return this.scoped(actor, async tx => {
      const run = await tx.guideRun.findFirst({ where: { id: runId, conversation: actor }, select: { conversationId: true } });
      if (!run) throw unavailable();
      await this.conversation(tx, actor, run.conversationId);
      const command = this.newCommand(actor, 'guide.run.cancelled', run.conversationId, commandId, runId);
      const prior = await this.prior(tx, command);
      if (prior) return { ...prior, runId };
      const updated = await tx.$executeRaw`UPDATE guide_ask_jobs SET cancel_requested=true WHERE run_id=${runId}`;
      if (!updated) throw changed();
      return { ...await this.commit(tx, command, 1), runId };
    }, true);
  }

  async requireWorkspace(actor: Actor) { await this.scoped(actor, async () => undefined); }
}

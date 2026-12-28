import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { LearningWorkspaceAccess } from '../learning/learning-workspace-access';
import { LearningService } from '../learning/learning.service';
import { ProductProjects } from '../projects/product-projects';
import { ProjectError } from '../projects/project-types';
import { CareerDatabase, careerWorkspaceAuthority, type CareerTx } from './career-database';
import { careerChanged, careerDirectionData, careerEnvelope, careerUnavailable, goalData, type CareerActor, type EvidenceSource, type GoalDraft,
  type ProjectPin, type careerDirectionCommand, type evidenceCommand, type goalCommand, type goalQuery,
  type mentoringCommand, type pinQuery, type reviewCommand, type reviewVersionCommand, type reviewVersionsQuery,
  type trackQuery } from './career-contract';
import { confirmedCareerDirection, readCareerDirections } from './career-direction-store';
import { careerMentoringEnabled, careerMentoringGoal } from './career-mentoring';
import { confirmCareerTrack, readCareerTracks } from './career-tracks';

type Goal = { id: string; revision: number; data: GoalDraft; updatedAt: Date };
type Evidence = { id: string; kind: string; sourceId: string; sourceRevision: string; title: string; note: string; createdAt: Date };
const goalColumns = Prisma.sql`id,revision,data,updated_at AS "updatedAt"`;
export const careerGoalView = (row: Goal) => ({ ...row, data: goalData(row.data), updatedAt: row.updatedAt.toISOString() });
const careerRoute = (id: string, step: string, teaching: boolean) =>
  (teaching ? '/dashboard/growth?' : '/dashboard/career?') + new URLSearchParams({ goal: id, step });
export const projectUnavailable = () => new ServiceUnavailableException({ code: 'career_source_unavailable', message: 'The source could not be checked.' });

export async function ownedGoal(tx: CareerTx, actor: CareerActor, id: string) {
  const [goal] = await tx.$queryRaw<Goal[]>`SELECT ${goalColumns} FROM career_goals
    WHERE uid=${actor.uid} AND workspace_id=${actor.workspaceId} AND goal_kind=${actor.goalKind ?? 'professional'} AND id=${id}::uuid`;
  if (!goal) throw careerUnavailable();
  return goal;
}

export async function touchGoal(tx: CareerTx, id: string) {
  await tx.$executeRaw`UPDATE career_goals SET updated_at=clock_timestamp() WHERE id=${id}::uuid`;
}

async function insertCareerGoal(tx: CareerTx, actor: CareerActor, id: string, data: GoalDraft) {
  if (data.track) await confirmCareerTrack(tx, actor, data.track);
  const created = await tx.$executeRaw`
    INSERT INTO career_goals(id,uid,workspace_id,goal_kind,revision,data)
    VALUES (${id}::uuid,${actor.uid},${actor.workspaceId},${actor.goalKind ?? 'professional'},1,${JSON.stringify(data)}::jsonb)
    ON CONFLICT (id) DO NOTHING`;
  if (!created) throw careerChanged();
}

export function projectReadFailure(error: unknown): never {
  if (error instanceof ProjectError && ['unknown_revision','unavailable'].includes(error.code)) throw careerUnavailable();
  throw projectUnavailable();
}

@Injectable()
export class CareerService {
  constructor(private readonly db: CareerDatabase, private readonly config: ConfigService,
    private readonly projects: ProductProjects, private readonly access: LearningWorkspaceAccess, private readonly learning: LearningService) {}

  goals(actor: CareerActor, { goal, after, direction = null, directionAfter = null }: ReturnType<typeof goalQuery>) {
    return this.db.scoped(actor, async (tx, workspace) => {
      if (!workspace.personal && (direction || directionAfter)) throw careerUnavailable();
      const directions = workspace.personal ? await readCareerDirections(tx, actor, direction, directionAfter) : null;
      const anchor = after ? await ownedGoal(tx, actor, after) : null;
      const rows = await tx.$queryRaw<Goal[]>`SELECT ${goalColumns} FROM career_goals
        WHERE uid=${actor.uid} AND workspace_id=${actor.workspaceId} AND goal_kind=${actor.goalKind ?? 'professional'}
          ${anchor ? Prisma.sql`AND (updated_at,id)<(${anchor.updatedAt},${anchor.id}::uuid)` : Prisma.empty}
        ORDER BY updated_at DESC,id DESC LIMIT 21`;
      const selected = goal ? await ownedGoal(tx, actor, goal) : rows[0];
      return { ...careerEnvelope(actor), personal: workspace.personal, mentoring: careerMentoringEnabled(this.config),
        ...(actor.trackSelection && { trackCatalogue: true }),
        selected: selected ? careerGoalView(selected) : null, directions,
        items: rows.slice(0, 20).map(row => ({ id: row.id, title: row.data.title, category: row.data.category,
          skill: row.data.skill, step: row.data.step, updatedAt: row.updatedAt.toISOString() })),
        next: rows.length > 20 ? rows[19].id : null };
    });
  }

  tracks(actor: CareerActor, query: ReturnType<typeof trackQuery>) {
    if (!actor.trackSelection) throw careerUnavailable();
    return this.db.scoped(actor, tx => readCareerTracks(tx, actor, query));
  }

  latest(actor: CareerActor) {
    return this.db.scoped(actor, async tx => {
      const [row] = await tx.$queryRaw<Array<Goal & { workspaceId: string }>>`
        SELECT ${goalColumns},workspace_id AS "workspaceId" FROM career_goals
        WHERE uid=${actor.uid} AND goal_kind=${actor.goalKind ?? 'professional'}
          AND ${careerWorkspaceAuthority(Prisma.sql`career_goals.uid`, Prisma.sql`career_goals.workspace_id`, Prisma.sql`goal_kind='teaching'`)}
        ORDER BY (workspace_id=${actor.workspaceId}) DESC,updated_at DESC,id DESC LIMIT 1`;
      if (!row) return null;
      const view = careerGoalView(row);
      const teaching = actor.goalKind === 'teaching';
      return { activityId: view.id, kind: 'CAREER' as const, title: view.data.title, step: view.data.step, updatedAt: view.updatedAt,
        route: careerRoute(view.id, view.data.step, teaching), reason: teaching ? 'Your teaching goal is saved.' : 'Your career goal is saved.',
        primaryLabel: teaching ? 'Continue teaching goal' : 'Continue career goal',
        ...(row.workspaceId !== actor.workspaceId && { targetWorkspaceId: row.workspaceId }) };
    });
  }

  save(actor: CareerActor, input: ReturnType<typeof goalCommand>) {
    const { id, expectedRevision, data } = input;
    return this.db.command(actor, 'save_goal', input, async tx => {
      const revision = expectedRevision + 1;
      if (expectedRevision === 0) {
        await insertCareerGoal(tx, actor, id, data);
      } else {
        const goal = await ownedGoal(tx, actor, id);
        if (goal.revision !== expectedRevision) throw careerChanged();
        const previousTrack = goalData(goal.data).track;
        if (data.track && JSON.stringify(data.track) !== JSON.stringify(previousTrack)) await confirmCareerTrack(tx, actor, data.track);
        const confirmed = data.track === undefined && previousTrack !== undefined ? { ...data, track: previousTrack } : data;
        await tx.$executeRaw`UPDATE career_goals SET data=${JSON.stringify(confirmed)}::jsonb,revision=${revision},
          updated_at=clock_timestamp() WHERE id=${id}::uuid`;
      }
      return { id, revision };
    });
  }

  saveDirection(actor: CareerActor, id: string, input: ReturnType<typeof careerDirectionCommand>) {
    const command = { ...input, id };
    return this.db.command(actor, 'save_earlier_direction', command, async (tx, workspace) => {
      if (!workspace.personal) throw careerUnavailable();
      const row = await confirmedCareerDirection(tx, actor, id);
      if (row.revision !== input.expectedRevision || row.convertedAt) throw careerChanged();
      const revision = row.revision + 1;
      await tx.$executeRaw`UPDATE career_direction_drafts SET data=${JSON.stringify(input.data)}::jsonb,
        revision=${revision},updated_at=clock_timestamp() WHERE resource_id=${id}::uuid`;
      return { id, revision };
    });
  }

  createGoalFromDirection(actor: CareerActor, id: string, input: ReturnType<typeof mentoringCommand>) {
    const command = { ...input, id };
    return this.db.command(actor, 'create_goal_from_earlier_direction', command, async (tx, workspace) => {
      if (!workspace.personal) throw careerUnavailable();
      const row = await confirmedCareerDirection(tx, actor, id);
      if (row.revision !== input.expectedRevision || row.convertedAt) throw careerChanged();
      const data = goalData({ ...careerDirectionData(row.data), step: 'direction',
        evidence: { source: null, note: '' }, portfolio: null, recipient: '' });
      await insertCareerGoal(tx, actor, id, data);
      const revision = row.revision + 1;
      await tx.$executeRaw`UPDATE career_direction_drafts SET revision=${revision},
        converted_at=clock_timestamp(),updated_at=clock_timestamp() WHERE resource_id=${id}::uuid`;
      return { id, revision };
    });
  }

  openMentoring(actor: CareerActor, goalId: string, input: ReturnType<typeof mentoringCommand>) {
    if (!careerMentoringEnabled(this.config)) throw careerUnavailable();
    const command = { ...input, goalId };
    return this.db.command(actor, 'open_mentoring', command, async tx => {
      const goal = await careerMentoringGoal(tx, actor, goalId);
      if (!goal) throw careerUnavailable();
      if (goal.revision !== input.expectedRevision) throw careerChanged();
      const scope = { uid: actor.uid, workspaceId: actor.workspaceId, contextKind: goal.kind, contextId: goal.id, sourceRevision: goal.sourceRevision };
      const existing = await tx.guideConversation.findFirst({ where: { ...scope, archivedAt: null }, select: { id: true } });
      if (existing) return existing;
      return tx.guideConversation.create({ data: { ...scope, id: randomUUID(), title: goal.title }, select: { id: true } });
    });
  }

  evidence(actor: CareerActor, id: string, after: string | null) {
    return this.db.scoped(actor, async tx => {
      await ownedGoal(tx, actor, id);
      const rows = await tx.$queryRaw<Evidence[]>`
        SELECT e.id,e.kind,e.source_id AS "sourceId",e.source_revision AS "sourceRevision",e.title,e.note,e.created_at AS "createdAt"
        FROM career_evidence e WHERE e.goal_id=${id}::uuid
          AND (${after}::uuid IS NULL OR (e.created_at,e.id) < (SELECT created_at,id FROM career_evidence
            WHERE id=${after}::uuid AND goal_id=e.goal_id))
        ORDER BY e.created_at DESC,e.id DESC LIMIT 21`;
      return { ...careerEnvelope(actor), goalId: id, items: rows.slice(0, 20).map(row => ({ ...row, createdAt: row.createdAt.toISOString() })),
        next: rows.length > 20 ? rows[19].id : null };
    });
  }

  private async evidencePin(actor: CareerActor, source: EvidenceSource) {
    if (source.kind === 'project') {
      try {
        const version = await (await this.projects.open()).portfolioRevision(source.id, actor, source.revision, false);
        return { title: version.title, revision: String(source.revision) };
      } catch (error) { projectReadFailure(error); }
    }
    return this.access.withOwner(actor.uid, actor.workspaceId, async () => {
      const { session, imported } = await this.learning.readResume(actor.uid, actor.workspaceId, source.id);
      if (session.status === 'cancelled') throw careerUnavailable();
      const label = session.concept.conceptId.split(':').at(-2)?.replace(/[-_]/g, ' ');
      return { title: (imported?.title || label || 'Saved lesson').slice(0, 300),
        revision: String(session.concept.sourceVersion) };
    });
  }

  async addEvidence(actor: CareerActor, goalId: string, input: ReturnType<typeof evidenceCommand>) {
    const command = { ...input, goalId };
    const prior = await this.db.replay(actor, 'add_evidence', command);
    if (prior) return prior;
    await this.db.scoped(actor, tx => ownedGoal(tx, actor, goalId));
    const source = await this.evidencePin(actor, input.source);
    return this.db.command(actor, 'add_evidence', command, async tx => {
      const goal = await ownedGoal(tx, actor, goalId);
      const { evidence } = goal.data;
      if (goal.revision !== input.expectedRevision || JSON.stringify(goalData(goal.data).evidence.source) !== JSON.stringify(input.source) ||
          evidence.note !== input.note) throw careerChanged();
      const id = randomUUID();
      await tx.$executeRaw`INSERT INTO career_evidence(id,goal_id,kind,source_id,source_revision,title,note)
        VALUES (${id}::uuid,${goalId}::uuid,${input.source.kind},${input.source.id},${source.revision},${source.title},${input.note})`;
      const revision = goal.revision + 1;
      const value = { ...goal.data, evidence: { source: null, note: '' } };
      await tx.$executeRaw`UPDATE career_goals SET data=${JSON.stringify(value)}::jsonb,revision=${revision},
        updated_at=clock_timestamp() WHERE id=${goalId}::uuid`;
      return { id, revision };
    });
  }

  private reviewVersionsEnabled(actor: CareerActor, personal: boolean) {
    return actor.goalKind === 'professional' && personal === true && this.config.get('DATA_CAREER_REVIEW_VERSIONS_ENABLED') === 'true';
  }

  review(actor: CareerActor, id: string) {
    return this.db.scoped(actor, async (tx, workspace) => {
      await ownedGoal(tx, actor, id);
      const [row] = await tx.$queryRaw<{ revision: number; body: string; updatedAt: Date }[]>`
        SELECT revision,body,updated_at AS "updatedAt" FROM self_reviews WHERE goal_id=${id}::uuid`;
      const view = { ...careerEnvelope(actor), goalId: id, draft: row
        ? { ...row, updatedAt: row.updatedAt.toISOString() } : { revision: 0, body: '', updatedAt: null } };
      if (!this.reviewVersionsEnabled(actor, workspace.personal)) return view;
      const [latest] = await tx.$queryRaw<{ latestVersionRevision: number | null }[]>`
        SELECT MAX(revision) AS "latestVersionRevision" FROM self_review_versions WHERE goal_id=${id}::uuid`;
      return { ...view, canSaveVersions: true, latestVersionRevision: latest.latestVersionRevision };
    });
  }

  saveReview(actor: CareerActor, input: ReturnType<typeof reviewCommand>) {
    return this.db.command(actor, 'save_review', input, async tx => {
      const { goalId, expectedRevision, body } = input;
      await ownedGoal(tx, actor, goalId);
      const [row] = await tx.$queryRaw<{ revision: number }[]>`SELECT revision FROM self_reviews WHERE goal_id=${goalId}::uuid`;
      if ((row?.revision ?? 0) !== expectedRevision) throw careerChanged();
      const revision = expectedRevision + 1;
      await tx.$executeRaw`INSERT INTO self_reviews(goal_id,revision,body) VALUES (${goalId}::uuid,${revision},${body})
        ON CONFLICT(goal_id) DO UPDATE SET revision=EXCLUDED.revision,body=EXCLUDED.body,updated_at=clock_timestamp()`;
      await touchGoal(tx, goalId);
      return { id: goalId, revision };
    });
  }

  saveReviewVersion(actor: CareerActor, { goalId, expectedRevision }: ReturnType<typeof reviewVersionCommand>) {
    return this.db.scoped(actor, async (tx, workspace) => {
      if (!this.reviewVersionsEnabled(actor, workspace.personal)) throw careerUnavailable();
      await ownedGoal(tx, actor, goalId);
      // The workspace write lock serializes autosave and explicit saves. A retry
      // still names the original version after the working draft has advanced.
      const [prior] = await tx.$queryRaw<{ savedAt: Date }[]>`
        SELECT saved_at AS "savedAt" FROM self_review_versions WHERE goal_id=${goalId}::uuid AND revision=${expectedRevision}`;
      const receipt = { ...careerEnvelope(actor), goalId, revision: expectedRevision };
      if (prior) return { ...receipt, savedAt: prior.savedAt.toISOString() };
      const [draft] = await tx.$queryRaw<{ body: string }[]>`
        SELECT body FROM self_reviews WHERE goal_id=${goalId}::uuid AND revision=${expectedRevision} FOR UPDATE`;
      if (!draft?.body.trim()) throw careerChanged();
      const [version] = await tx.$queryRaw<{ savedAt: Date }[]>`
        INSERT INTO self_review_versions(goal_id,revision,body) VALUES (${goalId}::uuid,${expectedRevision},${draft.body})
        RETURNING saved_at AS "savedAt"`;
      return { ...receipt, savedAt: version.savedAt.toISOString() };
    }, true);
  }

  reviewVersions(actor: CareerActor, { goalId, before }: ReturnType<typeof reviewVersionsQuery>) {
    return this.db.scoped(actor, async (tx, workspace) => {
      if (!this.reviewVersionsEnabled(actor, workspace.personal)) throw careerUnavailable();
      await ownedGoal(tx, actor, goalId);
      const rows = await tx.$queryRaw<{ revision: number; body: string; savedAt: Date }[]>`
        SELECT revision,body,saved_at AS "savedAt" FROM self_review_versions WHERE goal_id=${goalId}::uuid
        ${before === null ? Prisma.empty : Prisma.sql`AND revision<${before}`}
        ORDER BY revision DESC LIMIT 11`;
      return { ...careerEnvelope(actor), goalId,
        items: rows.slice(0, 10).map(row => ({ ...row, savedAt: row.savedAt.toISOString() })),
        next: rows.length > 10 ? rows[9].revision : null };
    });
  }

  async sources(actor: CareerActor, { project, lesson }: { project: string | null; lesson: string | null }) {
    const { personal } = await this.db.scoped(actor, async (_tx, workspace) => workspace);
    const projects = this.config.get('DATA_BUILD_PROJECTS_ENABLED') === 'true'
      ? await (await this.projects.open()).list(actor, project, 20) : { items: [], next: null };
    const lessons = personal ? await this.access.withOwner(actor.uid, actor.workspaceId,
      () => this.learning.list(actor.uid, { workspaceId: actor.workspaceId, after: lesson ?? undefined, limit: 20 })) : null;
    return this.db.scoped(actor, async () => ({ ...careerEnvelope(actor),
      projects: projects.items.map(item => ({ id: item.projectId, title: item.title, revision: item.currentRevision })),
      nextProject: projects.next,
      lessons: (lessons?.items ?? []).filter(item => item.status !== 'cancelled').map(item => ({
        id: item.sessionId, title: item.title ?? 'Saved lesson',
      })), nextLesson: lessons?.nextCursor ?? null }));
  }

  async revisions(actor: CareerActor, query: ReturnType<typeof pinQuery>) {
    await this.db.scoped(actor, async () => undefined);
    try {
      const versions = await (await this.projects.open()).portfolioRevisions(query.projectId, actor, query.after);
      return { ...careerEnvelope(actor), projectId: query.projectId, title: versions.title, next: versions.next,
        items: versions.items.map(item => ({ ...item, savedAt: item.savedAt.toISOString() })) };
    } catch (error) { projectReadFailure(error); }
  }

  async pinnedProject(actor: CareerActor, pin: ProjectPin) {
    try { return await (await this.projects.open()).portfolioRevision(pin.projectId, actor, pin.revision, true); }
    catch (error) { projectReadFailure(error); }
  }
}

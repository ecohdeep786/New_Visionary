import type { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { careerWorkspaceAuthority, type CareerTx } from './career-database';
import type { CareerActor, CareerGoalKind } from './career-contract';

export const careerMentoringEnabled = (config: ConfigService) =>
  config.get('DATA_CAREER_ENABLED') === 'true' && config.get('DATA_GUIDE_ENABLED') === 'true';

type GoalDirection = {
  title: string; category: string; skill: string; outcome: string; revision: number; sourceRevision: string;
};

function goalScope(actor: CareerActor, id: Prisma.Sql, workspace = Prisma.sql`${actor.workspaceId}`) {
  return Prisma.sql`cg.id=${id} AND cg.uid=${actor.uid} AND cg.workspace_id=${workspace}
    AND cg.mentoring_source_revision IS NOT NULL
    AND ${careerWorkspaceAuthority(Prisma.sql`cg.uid`, Prisma.sql`cg.workspace_id`, Prisma.sql`cg.goal_kind='teaching'`)}`;
}

export async function careerMentoringGoal(tx: CareerTx, actor: CareerActor, id: string) {
  const [direction] = await tx.$queryRaw<GoalDirection[]>`
    SELECT cg.data->>'title' AS title,cg.data->>'category' AS category,cg.data->>'skill' AS skill,
      cg.data->>'outcome' AS outcome,cg.revision,cg.mentoring_source_revision AS "sourceRevision"
    FROM career_goals cg
    WHERE ${goalScope(actor, Prisma.sql`${id}::uuid`)} AND cg.goal_kind=${actor.goalKind ?? 'professional'}`;
  return direction ? { kind: 'career' as const, id, ...direction } : null;
}

export async function currentCareerMentoringGoal(tx: CareerTx, actor: CareerActor, id: string, sourceRevision: string) {
  const [row] = await tx.$queryRaw<{ current: boolean }[]>`SELECT EXISTS (
    SELECT 1 FROM career_goals cg WHERE ${goalScope(actor, Prisma.sql`${id}::uuid`)}
      AND cg.mentoring_source_revision=${sourceRevision}) AS current`;
  return row?.current === true;
}

export function visibleCareerMentoring(actor: CareerActor, goalKind: CareerGoalKind | null, activeVersionOnly = false, workspace?: Prisma.Sql) {
  const otherContext = Prisma.sql`g."contextKind" IS DISTINCT FROM 'career'`;
  if (!goalKind) return otherContext;
  const goal = Prisma.sql`CASE WHEN g."contextKind"='career' THEN g."contextId"::uuid END`;
  return Prisma.sql`(${otherContext} OR EXISTS (SELECT 1 FROM career_goals cg
    WHERE ${goalScope(actor, goal, workspace)} AND cg.goal_kind=${goalKind}
    ${activeVersionOnly ? Prisma.sql`AND cg.mentoring_source_revision=g."sourceRevision"` : Prisma.empty}))`;
}

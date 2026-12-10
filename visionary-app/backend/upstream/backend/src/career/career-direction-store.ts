import { Prisma } from '@prisma/client';
import { earlierCareerDirection } from '../migration/career-direction-transfer.contract';
import { careerDirectionData, careerUnavailable, type CareerActor, type CareerGoalKind } from './career-contract';
import type { CareerTx } from './career-database';

export const careerDirectionKind = (goal: CareerGoalKind | undefined) =>
  goal === 'teaching' ? 'teaching-direction' : 'career-direction';

export type CareerDirectionRow = {
  id: string; revision: number; data: unknown; original: unknown; fingerprint: string;
  confirmedAt: Date | null; convertedAt: Date | null; updatedAt: Date;
};

const columns = Prisma.sql`r.id,d.revision,d.data,d.original,d.fingerprint,
  d.confirmed_at AS "confirmedAt",d.converted_at AS "convertedAt",d.updated_at AS "updatedAt"`;
const scope = (actor: CareerActor) => Prisma.sql`
  r.uid=${actor.uid} AND r.workspace_id=${actor.workspaceId} AND r.kind=${careerDirectionKind(actor.goalKind)}`;

export async function findCareerDirection(tx: CareerTx, actor: CareerActor, id: string) {
  const [row] = await tx.$queryRaw<CareerDirectionRow[]>`SELECT ${columns}
    FROM resources r JOIN career_direction_drafts d ON d.resource_id=r.id
    WHERE ${scope(actor)} AND r.id=${id}::uuid`;
  return row;
}

export async function confirmedCareerDirection(tx: CareerTx, actor: CareerActor, id: string) {
  const row = await findCareerDirection(tx, actor, id);
  if (!row?.confirmedAt) throw careerUnavailable();
  return row;
}

export function careerDirectionView(row: CareerDirectionRow) {
  return { id: row.id, revision: row.revision, data: careerDirectionData(row.data),
    original: earlierCareerDirection(row.original), updatedAt: row.updatedAt.toISOString(),
    goalId: row.convertedAt ? row.id : null };
}

export async function readCareerDirections(tx: CareerTx, actor: CareerActor, direction: string | null, after: string | null) {
  const anchor = after ? await confirmedCareerDirection(tx, actor, after) : null;
  const rows = await tx.$queryRaw<{ id: string; title: string; updatedAt: Date }[]>`
    SELECT r.id,COALESCE(NULLIF(btrim(d.data->>'title'),''),d.original->'base'->>'title','') AS title,d.updated_at AS "updatedAt"
    FROM resources r JOIN career_direction_drafts d ON d.resource_id=r.id
    WHERE ${scope(actor)} AND d.confirmed_at IS NOT NULL AND d.converted_at IS NULL
      ${anchor ? Prisma.sql`AND (d.updated_at,r.id)<(${anchor.updatedAt},${anchor.id}::uuid)` : Prisma.empty}
    ORDER BY d.updated_at DESC,r.id DESC LIMIT 21`;
  return {
    selected: direction ? careerDirectionView(await confirmedCareerDirection(tx, actor, direction)) : null,
    items: rows.slice(0, 20).map(row => ({ ...row, updatedAt: row.updatedAt.toISOString() })),
    next: rows.length > 20 ? rows[19].id : null,
  };
}

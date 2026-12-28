import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { careerDirectionData, type CareerActor } from '../career/career-contract';
import { careerDirectionKind, findCareerDirection } from '../career/career-direction-store';
import type { CareerTx } from '../career/career-database';
import { earlierCareerDirection, type EarlierCareerDirection } from './career-direction-transfer.contract';
import { migrationDigest } from './local-migration.contract';

type Entry = { id: string; sourceId: string; fingerprint: string };
type Owner = { uid: string; workspaceId: string };
const changed = () => new ConflictException('This earlier direction changed. The device copy was kept.');
const actorFor = (owner: Owner, role: string): CareerActor => ({ ...owner, goalKind: role === 'teacher' ? 'teaching' : 'professional' });
const initialData = ({ draft }: EarlierCareerDirection) =>
  careerDirectionData({ title: draft.title, outcome: draft.outcome, category: '', skill: '' });

export async function verifyCareerDirections(tx: CareerTx, owner: Owner, role: string, entries: Entry[]) {
  const actor = actorFor(owner, role);
  const result = [];
  for (const entry of entries) {
    const row = await findCareerDirection(tx, actor, entry.id);
    if (!row || row.fingerprint !== entry.fingerprint) throw changed();
    const original = earlierCareerDirection(row.original);
    if (original.id !== entry.sourceId || migrationDigest(original) !== entry.fingerprint ||
        !row.confirmedAt && (row.revision !== 1 || JSON.stringify(careerDirectionData(row.data)) !== JSON.stringify(initialData(original)))) {
      throw changed();
    }
    result.push({ id: entry.id, sourceId: entry.sourceId, fingerprint: entry.fingerprint });
  }
  return result;
}

export async function importCareerDirection(tx: CareerTx, owner: Owner, role: string, entry: Entry, direction: EarlierCareerDirection) {
  const actor = actorFor(owner, role);
  const start = role === 'teacher' ? 'new:goal' : 'new:career-direction';
  if (direction.id.startsWith('new:') && direction.id !== start && !direction.id.startsWith(start + ':tab:')) throw changed();
  const same = await findCareerDirection(tx, actor, entry.id);
  if (!same) {
    const added = await tx.$executeRaw`INSERT INTO resources(id,uid,workspace_id,kind)
      VALUES (${entry.id}::uuid,${owner.uid},${owner.workspaceId},${careerDirectionKind(actor.goalKind)}) ON CONFLICT DO NOTHING`;
    if (!added) throw changed();
    await tx.$executeRaw`INSERT INTO career_direction_drafts(resource_id,original,fingerprint,data)
      VALUES (${entry.id}::uuid,${JSON.stringify(direction)}::jsonb,${entry.fingerprint},${JSON.stringify(initialData(direction))}::jsonb)`;
  }
  await verifyCareerDirections(tx, owner, role, [entry]);
}

export async function confirmCareerDirections(tx: CareerTx, entries: Entry[], at: Date) {
  if (!entries.length) return;
  const ids = Prisma.join(entries.map(entry => Prisma.sql`${entry.id}::uuid`));
  await tx.$executeRaw`UPDATE career_direction_drafts SET confirmed_at=${at}
    WHERE resource_id IN (${ids}) AND confirmed_at IS NULL`;
}

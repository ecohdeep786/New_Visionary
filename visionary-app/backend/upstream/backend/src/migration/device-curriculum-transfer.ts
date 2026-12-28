import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { curriculumDraftLabels, earlierCurriculumDraft, type curriculumDraftCommand, type curriculumDraftQuery } from './curriculum-draft.contract';
import { migrationDigest } from './local-migration.contract';

type Owner = { uid: string; workspaceId: string };
type Entry = { id: string; sourceId: string; fingerprint: string };
type Draft = { id: string; revision: number; original: Prisma.JsonValue; labels: Prisma.JsonValue; updatedAt: Date };
const changed = () => new ConflictException('This curriculum draft changed. Reload the saved draft before continuing.');
const unavailable = () => new NotFoundException('This curriculum draft is unavailable.');

function view(row: Draft) {
  const { selection, recordedAt, mappedConcept } = earlierCurriculumDraft(row.original);
  return { id: row.id, revision: row.revision, selection, labels: curriculumDraftLabels(row.labels),
    recordedAt, updatedAt: row.updatedAt.toISOString(), ...(mappedConcept && { mappedConcept }) };
}

export async function verifyCurriculumDrafts(tx: Prisma.TransactionClient, owner: Owner, entries: readonly Entry[]) {
  if (!entries.length) return;
  const stored = await tx.curriculumDraft.findMany({ where: { ...owner, id: { in: entries.map(entry => entry.id) } },
    select: { id: true, original: true } });
  const originals = new Map(stored.map(row => [row.id, earlierCurriculumDraft(row.original)]));
  for (const entry of entries) {
    const original = originals.get(entry.id);
    if (!original || original.id !== entry.sourceId || migrationDigest(original) !== entry.fingerprint) throw changed();
  }
}

export async function importCurriculumDrafts(tx: Prisma.TransactionClient, owner: Owner, entries: readonly Entry[],
  outlines: readonly ReturnType<typeof earlierCurriculumDraft>[]) {
  await tx.curriculumDraft.createMany({ skipDuplicates: true, data: entries.map((entry, index) => ({
    id: entry.id, ...owner, original: outlines[index], labels: outlines[index].labels,
  })) });
  await verifyCurriculumDrafts(tx, owner, entries);
}

export async function confirmCurriculumDrafts(tx: Prisma.TransactionClient, owner: Owner, entries: readonly Entry[], confirmedAt: Date) {
  if (entries.length) await tx.curriculumDraft.updateMany({
    where: { ...owner, confirmedAt: null, id: { in: entries.map(entry => entry.id) } },
    data: { confirmedAt },
  });
}

export async function readCurriculumDrafts(tx: Prisma.TransactionClient, owner: Owner, { draft, after }: ReturnType<typeof curriculumDraftQuery>) {
  const scope = { ...owner, confirmedAt: { not: null } };
  if (draft) {
    const saved = await tx.curriculumDraft.findFirst({ where: { ...scope, id: draft } });
    if (!saved) throw unavailable();
    return { draft: view(saved) };
  }
  if (after && !await tx.curriculumDraft.findFirst({ where: { ...scope, id: after }, select: { id: true } })) throw unavailable();
  const rows = await tx.curriculumDraft.findMany({ where: { ...scope, ...(after && { id: { gt: after } }) },
    orderBy: { id: 'asc' }, take: 21 });
  return { items: rows.slice(0, 20).map(view), after: rows.length > 20 ? rows[19].id : null };
}

export async function writeCurriculumDraft(tx: Prisma.TransactionClient, owner: Owner, command: ReturnType<typeof curriculumDraftCommand>) {
  const where = { ...owner, confirmedAt: { not: null }, id: command.draft };
  const current = await tx.curriculumDraft.findFirst({ where });
  if (!current) throw unavailable();
  const fingerprint = migrationDigest([command.expectedRevision, command.labels]);
  if (current.lastCommandId === command.commandId) {
    if (fingerprint !== current.lastFingerprint) throw changed();
    return view(current);
  }
  if (current.revision !== command.expectedRevision) throw changed();
  const next = { revision: current.revision + 1, labels: command.labels, updatedAt: new Date() };
  const result = await tx.curriculumDraft.updateMany({ where: { ...where, revision: current.revision },
    data: { ...next, lastCommandId: command.commandId, lastFingerprint: fingerprint } });
  if (result.count !== 1) throw changed();
  return view({ ...current, ...next });
}

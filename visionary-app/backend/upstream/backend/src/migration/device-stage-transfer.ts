import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { migrationDigest } from './local-migration.contract';
import { stageDraftFields, stageTransferRecord, type stageDraftCommand, type StageTransferRecord } from './stage-transfer.contract';

type Owner = { uid: string; workspaceId: string };
type Entry = { id: string; sourceId: string; fingerprint: string };
type Draft = { id: string; original: Prisma.JsonValue; fields: Prisma.JsonValue; revision: number };
const changed = () => new ConflictException('This learning-stage record changed. Review your saved copy before continuing.');

function draftView(draft: Draft) {
  const original = stageTransferRecord(draft.original);
  if (original.kind !== 'draft') throw changed();
  return { id: draft.id, base: original.base, fields: stageDraftFields(draft.fields), revision: draft.revision };
}

export async function confirmStageRecords(tx: Prisma.TransactionClient, owner: Owner, entries: Entry[]) {
  if (!entries.length) return [];
  const where = { ...owner, id: { in: entries.map(entry => entry.id) } };
  const [drafts, transitions] = await Promise.all([
    tx.stageProfileDraft.findMany({ where, select: { id: true, original: true } }),
    tx.stageTransition.findMany({ where, select: { id: true, original: true } }),
  ]);
  const originals = new Map([...drafts, ...transitions].map(row => [row.id, stageTransferRecord(row.original)]));
  return entries.map(({ id, sourceId, fingerprint }) => {
    const original = originals.get(id);
    if (!original || original.id !== sourceId || migrationDigest(original) !== fingerprint) throw changed();
    return { id, sourceId, fingerprint };
  });
}

export async function importStageRecords(tx: Prisma.TransactionClient, owner: Owner, entries: Entry[], records: StageTransferRecord[]) {
  for (const [index, entry] of entries.entries()) {
    const original = records[index];
    const identity = { ...owner, id: entry.id };
    if (original.kind === 'draft') {
      const existing = await tx.stageProfileDraft.findUnique({ where: { uid_workspaceId: owner }, select: { id: true } });
      if (existing && existing.id !== entry.id) throw changed();
      if (!existing) await tx.stageProfileDraft.create({ data: { ...identity, original, fields: original.fields } });
    } else if (!await tx.stageTransition.findFirst({ where: identity, select: { id: true } })) {
      await tx.stageTransition.create({ data: { ...identity, original, recordedAt: new Date(original.notifiedAt) } });
    }
  }
  await confirmStageRecords(tx, owner, entries);
}

export async function readStageProfile(tx: Prisma.TransactionClient, owner: Owner, after?: string) {
  const cursor = after && await tx.stageTransition.findFirst({ where: { ...owner, id: after }, select: { id: true } });
  if (after && !cursor) throw new NotFoundException('This learning-stage history page is unavailable.');
  const [draft, history] = await Promise.all([
    tx.stageProfileDraft.findUnique({ where: { uid_workspaceId: owner } }),
    tx.stageTransition.findMany({ where: owner, orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }],
      ...(cursor ? { cursor, skip: 1 } : {}), take: 21, select: { id: true, original: true } }),
  ]);
  const transitions = history.slice(0, 20).map(row => {
    const record = stageTransferRecord(row.original);
    if (record.kind !== 'transition') throw changed();
    // Legacy counters have no authoritative assessment or promotion receipt.
    const { evidence: _evidence, id: _sourceId, kind: _kind, ...value } = record;
    return { id: row.id, ...value, verification: 'unverified' as const };
  });
  return { draft: draft ? draftView(draft) : null, transitions, after: history.length > 20 ? transitions.at(-1)!.id : null };
}

export async function writeStageProfileDraft(tx: Prisma.TransactionClient, owner: Owner, command: ReturnType<typeof stageDraftCommand>) {
  const draft = await tx.stageProfileDraft.findUnique({ where: { uid_workspaceId: owner } });
  if (!draft) throw new NotFoundException('This learning-stage draft is unavailable.');
  const fingerprint = migrationDigest([command.expectedRevision, command.fields]);
  if (draft.lastCommandId === command.commandId) {
    if (draft.lastFingerprint !== fingerprint) throw changed();
    return draftView(draft);
  }
  if (draft.revision !== command.expectedRevision) throw changed();
  const next = { fields: command.fields, revision: draft.revision + 1 };
  const result = await tx.stageProfileDraft.updateMany({ where: { ...owner, id: draft.id, revision: draft.revision },
    data: { ...next, lastCommandId: command.commandId, lastFingerprint: fingerprint, updatedAt: new Date() } });
  if (result.count !== 1) throw changed();
  return draftView({ ...draft, ...next });
}

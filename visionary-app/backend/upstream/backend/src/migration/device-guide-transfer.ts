
import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { deviceGuideTurnLimit, migrationDigest, type LegacyGuideConversation } from './local-migration.contract';

type Owner = { uid: string; workspaceId: string };
type Entry = { id: string; sourceId: string; fingerprint: string };
type Tx = Prisma.TransactionClient;

const changed = () => new ConflictException('This saved conversation changed. Your device copy was kept.');

export async function verifyDeviceConversation(tx: Tx, owner: Owner, entry: Entry, completed = false) {
  const row = await tx.guideConversation.findFirst({
    where: { ...owner, id: entry.id }, select: { title: true, deviceFingerprint: true, createdAt: true, updatedAt: true, archivedAt: true },
  });
  if (!row) throw new NotFoundException('This saved conversation is unavailable.');
  if (!row.title || row.deviceFingerprint !== entry.fingerprint) throw changed();
  if (completed) return;
  const [draft, turns] = await Promise.all([
    tx.guideDraft.findUnique({ where: { conversationId: entry.id }, select: { text: true, revision: true } }),
    tx.guideDeviceTurn.findMany({ where: { conversationId: entry.id, deviceFingerprint: entry.fingerprint }, orderBy: { sequence: 'asc' },
      take: deviceGuideTurnLimit + 1, select: { sequence: true, role: true, text: true, createdAt: true } }),
  ]);
  if (row.archivedAt || (draft && draft.revision !== 1) || turns.some((turn, index) => turn.sequence !== index + 1)) throw changed();
  const restored = { id: entry.sourceId, title: row.title, createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(), draft: draft?.text ?? '',
    turns: turns.map(({ role, text, createdAt }) => ({ role, text, createdAt: createdAt.toISOString() })) };
  if (migrationDigest(restored) !== entry.fingerprint) throw changed();
}

export async function importDeviceConversation(tx: Tx, owner: Owner, entry: Entry, source: LegacyGuideConversation) {
  const prior = await tx.guideConversation.findFirst({ where: { ...owner, id: entry.id }, select: { id: true } });
  if (!prior) {
    await tx.guideConversation.create({ data: { ...owner, id: entry.id, title: source.title,
      deviceFingerprint: entry.fingerprint, createdAt: new Date(source.createdAt), updatedAt: new Date(source.updatedAt) },
    select: { id: true } });
    if (source.draft) {
      await tx.guideDraft.create({ data: { conversationId: entry.id, text: source.draft, revision: 1,
        selectionStart: 0, selectionEnd: 0, scrollTop: 0, updatedAt: new Date(source.updatedAt) }, select: { conversationId: true } });
    }
    if (source.turns.length) {
      await tx.guideDeviceTurn.createMany({ data: source.turns.map((turn, index) => ({
        conversationId: entry.id, deviceFingerprint: entry.fingerprint, sequence: index + 1,
        role: turn.role, text: turn.text, createdAt: new Date(turn.createdAt),
      })) });
    }
  }
  await verifyDeviceConversation(tx, owner, entry);
}

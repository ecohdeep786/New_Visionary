import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { migrationDigest } from './local-migration.contract';
import { mentorClassroomIds, mentorHistoryRecord, type MentorHistoryRecord, type mentorHistoryCommand, type mentorHistoryQuery } from './mentor-history.contract';
import { deviceClassroomMatches } from './device-classroom-scope';

type Owner = { uid: string; workspaceId: string };
type Tx = Prisma.TransactionClient;
type Entry = { id: string; sourceId: string; fingerprint: string };
type Settings = { restoreEnabled: boolean; revision: number; memoryClearedAt: Date | null; lastCommandId: string; lastFingerprint: string };
const changed = () => new ConflictException('Your earlier Guide history changed. Your device records were kept.');

async function settings(tx: Tx, { uid, workspaceId }: Owner) {
  const [row] = await tx.$queryRaw<Settings[]>`
    SELECT restore_enabled AS "restoreEnabled", revision, memory_cleared_at AS "memoryClearedAt",
      last_command_id AS "lastCommandId", last_fingerprint AS "lastFingerprint"
    FROM mentor_history_settings WHERE uid=${uid} AND workspace_id=${workspaceId}`;
  return row;
}

const view = (row?: Settings) => ({
  restoreEnabled: row?.restoreEnabled ?? false, revision: row?.revision ?? 0,
  memoryClearedAt: row?.memoryClearedAt?.toISOString() ?? null,
});

export async function mentorRestoreSettings(tx: Tx, owner: Owner) {
  return view(await settings(tx, owner));
}

export async function requireMentorRestore(tx: Tx, owner: Owner) {
  const current = await settings(tx, owner);
  if (!current?.restoreEnabled) throw new ConflictException('Allow earlier Guide history in this workspace before moving it.');
  return current;
}

export async function updateMentorRestoreSettings(tx: Tx, owner: Owner, command: ReturnType<typeof mentorHistoryCommand>) {
  const current = await settings(tx, owner);
  const fingerprint = migrationDigest([command.expectedRevision, command.action]);
  if (current?.lastCommandId === command.commandId) {
    if (current.lastFingerprint !== fingerprint) throw changed();
    return { settings: view(current), replayed: true };
  }
  if ((current?.revision ?? 0) !== command.expectedRevision) throw changed();
  const revision = command.expectedRevision + 1;
  const clearMemory = command.action === 'clear-memory';
  const restoreEnabled = clearMemory ? current?.restoreEnabled ?? false : command.action === 'allow-restore';
  const memoryClearedAt = clearMemory ? new Date() : current?.memoryClearedAt ?? null;
  const { uid, workspaceId } = owner;
  if (clearMemory) await tx.$executeRaw`UPDATE earlier_mentor_records SET memory_record=NULL
    WHERE uid=${uid} AND workspace_id=${workspaceId} AND kind='memory' AND memory_record IS NOT NULL`;
  await tx.$executeRaw`INSERT INTO mentor_history_settings
    (uid,workspace_id,restore_enabled,revision,memory_cleared_at,last_command_id,last_fingerprint)
    VALUES (${uid},${workspaceId},${restoreEnabled},${revision},${memoryClearedAt},${command.commandId}::uuid,${fingerprint})
    ON CONFLICT (uid,workspace_id) DO UPDATE SET restore_enabled=EXCLUDED.restore_enabled,revision=EXCLUDED.revision,
      memory_cleared_at=EXCLUDED.memory_cleared_at,last_command_id=EXCLUDED.last_command_id,last_fingerprint=EXCLUDED.last_fingerprint`;
  return { settings: { restoreEnabled, revision, memoryClearedAt: memoryClearedAt?.toISOString() ?? null }, replayed: false };
}

export async function verifyMentorRecords(tx: Tx, { uid, workspaceId }: Owner, entries: Entry[]) {
  if (!entries.length) return [];
  const ids = Prisma.join(entries.map(entry => Prisma.sql`${entry.id}::uuid`));
  const rows = await tx.$queryRaw<{ id: string; record: unknown }[]>`SELECT id,COALESCE(record,memory_record) AS record
    FROM earlier_mentor_records WHERE uid=${uid} AND workspace_id=${workspaceId} AND id IN (${ids})
    AND COALESCE(record,memory_record) IS NOT NULL`;
  const records = new Map(rows.map(row => [row.id, mentorHistoryRecord(row.record)]));
  return entries.map(entry => {
    const record = records.get(entry.id);
    if (!record || record.id !== entry.sourceId || migrationDigest(record) !== entry.fingerprint) throw changed();
    return { ...entry, record };
  });
}

export async function importMentorRecords(tx: Tx, owner: Owner, entries: Entry[], records: MentorHistoryRecord[]) {
  const consent = await requireMentorRestore(tx, owner);
  const { uid, workspaceId } = owner;
  for (const [index, record] of records.entries()) {
    const at = new Date(record.at);
    if (record.kind === 'memory' && consent.memoryClearedAt && at <= consent.memoryClearedAt) {
      throw new ConflictException('This Guide memory was cleared. Review the remaining records before transferring.');
    }
    const serialized = JSON.stringify(record);
    await tx.$executeRaw`INSERT INTO earlier_mentor_records(id,uid,workspace_id,source_id,kind,recorded_at,record,memory_record)
      VALUES (${entries[index].id}::uuid,${uid},${workspaceId},${record.id},${record.kind},${at},
        ${record.kind === 'memory' ? null : serialized}::jsonb,${record.kind === 'memory' ? serialized : null}::jsonb)
      ON CONFLICT (id) DO NOTHING`;
  }
  await verifyMentorRecords(tx, owner, entries);
}

export async function confirmMentorRecords(tx: Tx, owner: Owner, entries: Entry[]) {
  if (!entries.length) return;
  await requireMentorRestore(tx, owner);
  const ids = Prisma.join(entries.map(entry => Prisma.sql`${entry.id}::uuid`));
  await tx.$executeRaw`UPDATE earlier_mentor_records SET confirmed_at=CURRENT_TIMESTAMP
    WHERE uid=${owner.uid} AND workspace_id=${owner.workspaceId} AND id IN (${ids}) AND confirmed_at IS NULL`;
}

export async function earlierMentorHistory(tx: Tx, owner: Owner, { after, kind }: ReturnType<typeof mentorHistoryQuery>, classroomEnabled: boolean) {
  const { uid, workspaceId } = owner;
  const scope = Prisma.sql`uid=${uid} AND workspace_id=${workspaceId} AND confirmed_at IS NOT NULL AND COALESCE(record,memory_record) IS NOT NULL
    ${kind ? Prisma.sql`AND kind=${kind}` : Prisma.empty}`;
  let position = Prisma.empty;
  if (after) {
    const [cursor] = await tx.$queryRaw<{ at: Date }[]>`SELECT recorded_at AS at FROM earlier_mentor_records
      WHERE ${scope} AND id=${after}::uuid`;
    if (!cursor) throw new NotFoundException('This earlier history page is unavailable.');
    position = Prisma.sql`AND (recorded_at,id)<(${cursor.at},${after}::uuid)`;
  }
  const rows = await tx.$queryRaw<{ id: string; record: unknown }[]>`SELECT id,COALESCE(record,memory_record) AS record FROM earlier_mentor_records
    WHERE ${scope} ${position} ORDER BY recorded_at DESC,id DESC LIMIT 21`;
  const records = rows.slice(0, 20).map(({ id, record }) => ({ id, detail: mentorHistoryRecord(record) }));
  const matches = classroomEnabled ? await deviceClassroomMatches(tx, owner, mentorClassroomIds(records.map(row => row.detail))) : [];
  const names = new Map(matches.map(({ id, name }) => [id, name]));
  const items = records.map(row => {
    const classId = row.detail.kind === 'evidence' ? row.detail.classId : undefined;
    const name = classId && names.get(classId);
    return { ...row, ...(classId && { classroom: name ? { id: classId, name } : null }) };
  });
  return { records: items, after: rows.length > 20 ? records.at(-1)!.id : null, settings: await mentorRestoreSettings(tx, owner) };
}

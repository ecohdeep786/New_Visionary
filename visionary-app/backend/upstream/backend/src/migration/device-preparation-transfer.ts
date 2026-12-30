import { ConflictException } from '@nestjs/common';
import { findPreparationDraft, insertPreparationDraft } from '../classroom/classroom-preparation.service';
import { lockClassroomScopes, type ClassroomScope, type ClassroomTx } from '../classroom/classroom-database';
import { migrationDigest, type LegacyPreparationDraft } from './local-migration.contract';

type Entry = { sourceId: string; objectId: string; fingerprint: string };
const changed = () => new ConflictException('This lesson draft differs from the earlier copy. Your device copy was kept.');

async function confirmPreparation(tx: ClassroomTx, scope: ClassroomScope, entry: Entry, completed: boolean) {
  const draft = await findPreparationDraft(tx, scope, entry.objectId);
  if (!draft || !completed && (draft.revision !== 1 || draft.curriculum !== null || draft.editorPosition !== null ||
      migrationDigest({ id: entry.sourceId, title: draft.title, instructions: draft.instructions,
        ...(draft.checks.length > 0 && { checks: draft.checks }) }) !== entry.fingerprint)) throw changed();
}

export async function verifyDevicePreparation(tx: ClassroomTx, scope: ClassroomScope, entry: Entry, completed: boolean) {
  await lockClassroomScopes(tx, [{ ...scope, role: 'teacher' }]);
  await confirmPreparation(tx, scope, entry, completed);
}

export async function importDevicePreparation(tx: ClassroomTx, scope: ClassroomScope, entry: Entry, source: LegacyPreparationDraft) {
  await lockClassroomScopes(tx, [{ ...scope, role: 'teacher' }]);
  const prior = await tx.localMigrationItem.findFirst({
    where: { kind: 'preparationDrafts', sourceId: entry.sourceId, migration: { uid: scope.uid, role: 'teacher' } },
    select: { objectId: true, fingerprint: true, migration: { select: { workspaceId: true } } },
  });
  if (prior) {
    if (prior.objectId !== entry.objectId || prior.fingerprint !== entry.fingerprint || prior.migration.workspaceId !== scope.workspaceId) {
      throw changed();
    }
  } else {
    await insertPreparationDraft(tx, scope, entry.objectId, { title: source.title, instructions: source.instructions,
      curriculum: null, editorPosition: null, checks: source.checks });
  }
  await confirmPreparation(tx, scope, entry, false);
}

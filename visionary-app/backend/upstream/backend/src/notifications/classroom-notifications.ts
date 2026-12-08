import { randomUUID } from 'node:crypto';
import type { ClassroomActor } from '../classroom/classroom-contract';
import type { ClassroomTx } from '../classroom/classroom-database';

export type ClassroomNotificationKind = 'classwork_submitted' | 'classwork_returned' | 'classwork_graded';

export async function recordClassroomNotification(tx: ClassroomTx, recipient: Pick<ClassroomActor, 'uid' | 'workspaceId'>,
  submissionId: string, revision: number, kind: ClassroomNotificationKind) {
  await tx.$executeRaw`INSERT INTO notifications(id,uid,workspace_id,submission_id,submission_revision,kind)
    VALUES (${randomUUID()}::uuid,${recipient.uid},${recipient.workspaceId},${submissionId}::uuid,${revision},${kind})
    ON CONFLICT(uid,submission_id,submission_revision,kind) DO NOTHING`;
}

import { Prisma } from '@prisma/client';
import { classroomConflict, classroomRevisionConflict, type assignmentLifecycle } from './classroom-contract';
import type { ClassroomTx } from './classroom-database';

type State = 'open' | 'closed' | 'archived';
export type LifecycleRow = { lifecycle_state: State; lifecycle_revision: number; released: boolean };
type Command = ReturnType<typeof assignmentLifecycle>;

// The class lock serializes publication, manual transitions and learner writes.
// Use the same database clock for lists, direct reads and the final state change.
export const assignmentReleased = Prisma.sql`a.current_version>0
  AND ((a.plan->>'releaseAt') IS NULL OR (a.plan->>'releaseAt')::timestamptz <= statement_timestamp())
  AND EXISTS (SELECT 1 FROM assignment_versions published
    WHERE published.assignment_id=a.id AND published.version_no=a.current_version)`;
export const lifecycleFields = Prisma.sql`a.lifecycle_state,a.lifecycle_revision,(${assignmentReleased}) AS released`;

export function lifecycleView(row: LifecycleRow) {
  return { state: row.lifecycle_state, revision: row.lifecycle_revision, released: row.released };
}

export function requireAssignmentOpen(row: LifecycleRow) {
  if (row.lifecycle_state !== 'open') {
    throw classroomConflict('assignment_closed', 'This assignment is closed. Your saved work is still available.');
  }
}

const transitions: Record<State, Partial<Record<Command['action'], State>>> = {
  open: { close: 'closed', archive: 'archived' },
  closed: { archive: 'archived', reopen: 'open' },
  archived: { restore: 'closed' },
};

export async function changeAssignmentLifecycle(tx: ClassroomTx,
  row: LifecycleRow & { id: string; classroom_id: string; current_version: number }, input: Command) {
  if (!row.released || row.current_version < 1) {
    throw classroomConflict('assignment_not_released', 'This assignment has not been released yet.');
  }
  if (row.lifecycle_revision !== input.expectedRevision || row.current_version !== input.expectedVersion) throw classroomRevisionConflict();
  const state = transitions[row.lifecycle_state][input.action];
  if (!state) throw classroomConflict('assignment_lifecycle_changed', 'Check the current assignment status and try again.');
  const changed = await tx.$executeRaw`UPDATE assignments a SET lifecycle_state=${state},lifecycle_revision=lifecycle_revision+1
    WHERE a.id=${row.id}::uuid AND a.classroom_id=${row.classroom_id}::uuid AND a.lifecycle_state=${row.lifecycle_state}
      AND a.lifecycle_revision=${input.expectedRevision} AND a.current_version=${input.expectedVersion}
      AND (${assignmentReleased})`;
  if (changed !== 1) throw classroomRevisionConflict();
  return { id: row.id, lifecycle: { state, revision: input.expectedRevision + 1, released: true } };
}

import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { fileScope } from '../file/file-store.sql';
import { classroomConflict, classroomUnavailable, type ClassroomActor, type CurriculumReference, type PracticeQuestion,
  type RubricCriterion, type WrittenQuestion } from './classroom-contract';
import { lockClassroomScopes, type ClassroomScope, type ClassroomTx } from './classroom-database';

export type ClassroomRow = {
  id: string; workspace_id: string; teacher_uid: string; name: string; subject: string; join_code: string; created_at: Date;
};
export type AssignmentRow = {
  id: string; classroom_id: string; title: string; instructions: string; max_points: number;
  draft_revision: number; current_version: number; practice_questions: PracticeQuestion[]; curriculum_link: CurriculumReference | null;
  due_date: string | null; rubric: RubricCriterion[]; checks: WrittenQuestion[];
};
export type SubmissionRow = { id: string; classroom_id: string; assignment_id: string; learner_uid: string; learner_workspace_id: string;
  assignment_version: number; current_revision: number; state: 'draft' | 'submitted' | 'returned' | 'graded' };
export type AssignmentVersionRow = {
  assignment_id: string; version_no: number; draft_revision: number; title: string; instructions: string;
  max_points: number; published_at: Date; curriculum_link: CurriculumReference | null;
  due_date: string | null; rubric: RubricCriterion[]; checks: WrittenQuestion[];
};
type Receipt = { id: string; revision?: number; assignmentVersion?: number; state?: string };
const classFields = Prisma.sql`id,workspace_id,teacher_uid,name,subject,join_code,created_at`;
export const classHostAuthority = fileScope(Prisma.sql`c.teacher_uid`, Prisma.sql`c.workspace_id`);
export const enrollmentAuthority = fileScope(Prisma.sql`e.learner_uid`, Prisma.sql`e.learner_workspace_id`);
export const classEnvelope = (actor: ClassroomActor) => ({ version: 1, uid: actor.uid, workspaceId: actor.workspaceId, role: actor.role });

export function classRole(actor: ClassroomActor, role: ClassroomActor['role']) {
  if (actor.role !== role) throw classroomUnavailable();
}

export function classView(actor: ClassroomActor, row: ClassroomRow) {
  return { classId: row.id, name: row.name, subject: row.subject, createdAt: row.created_at.toISOString(),
    ...(actor.role === 'teacher' && { joinCode: row.join_code }) };
}

export async function lockClassroom(tx: ClassroomTx, actor: ClassroomActor, candidate: ClassroomRow | undefined,
  write: boolean, additional: ClassroomScope[] = []) {
  if (!candidate || actor.role === 'teacher' &&
      (candidate.teacher_uid !== actor.uid || candidate.workspace_id !== actor.workspaceId)) throw classroomUnavailable();
  await lockClassroomScopes(tx, [actor, { uid: candidate.teacher_uid, workspaceId: candidate.workspace_id }, ...additional]);
  const [current] = await tx.$queryRaw<ClassroomRow[]>`SELECT ${classFields} FROM classrooms
    WHERE id=${candidate.id}::uuid AND teacher_uid=${candidate.teacher_uid} AND workspace_id=${candidate.workspace_id}
    ${write ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`}`;
  if (!current) throw classroomUnavailable();
  return current;
}

export async function enrollment(tx: ClassroomTx, classId: string, actor: ClassroomScope) {
  const [row] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM classroom_enrollments WHERE classroom_id=${classId}::uuid
    AND learner_uid=${actor.uid} AND learner_workspace_id=${actor.workspaceId} AND revoked_at IS NULL`;
  if (!row) throw classroomUnavailable();
  return row;
}

export async function scopedClassroom(tx: ClassroomTx, actor: ClassroomActor, id: string, write: boolean, additional: ClassroomScope[] = []) {
  const [candidate] = await tx.$queryRaw<ClassroomRow[]>`SELECT ${classFields} FROM classrooms WHERE id=${id}::uuid`;
  const classroom = await lockClassroom(tx, actor, candidate, write, additional);
  if (actor.role === 'learner') await enrollment(tx, id, actor);
  return classroom;
}

export async function assignmentById(tx: ClassroomTx, id: string) {
  const [row] = await tx.$queryRaw<AssignmentRow[]>`SELECT id,classroom_id,title,instructions,max_points,draft_revision,
      current_version,practice_questions,curriculum_link,to_char(due_date,'YYYY-MM-DD') AS due_date,rubric,checks
    FROM assignments WHERE id=${id}::uuid`;
  if (!row) throw classroomUnavailable();
  return row;
}

async function submissionById(tx: ClassroomTx, id: string) {
  const [row] = await tx.$queryRaw<SubmissionRow[]>`SELECT * FROM submissions WHERE id=${id}::uuid`;
  if (!row) throw classroomUnavailable();
  return row;
}

export async function scopedSubmission(tx: ClassroomTx, actor: ClassroomActor, id: string, write: boolean) {
  const initial = await submissionById(tx, id);
  if (actor.role === 'learner' && (initial.learner_uid !== actor.uid || initial.learner_workspace_id !== actor.workspaceId))
    throw classroomUnavailable();
  const learner = { uid: initial.learner_uid, workspaceId: initial.learner_workspace_id };
  const classroom = await scopedClassroom(tx, actor, initial.classroom_id, write, [learner]);
  await enrollment(tx, classroom.id, learner);
  const submission = await submissionById(tx, id);
  if (actor.role === 'teacher' && !submission.current_revision) throw classroomUnavailable();
  return { classroom, submission };
}

export async function scopedAssignment(tx: ClassroomTx, actor: ClassroomActor, id: string, write: boolean) {
  const initial = await assignmentById(tx, id);
  const classroom = await scopedClassroom(tx, actor, initial.classroom_id, write);
  const assignment = await assignmentById(tx, id);
  if (actor.role === 'learner' && !assignment.current_version) throw classroomUnavailable();
  return { classroom, assignment };
}

export async function assignmentVersion(tx: ClassroomTx, id: string, version: number) {
  const [row] = await tx.$queryRaw<AssignmentVersionRow[]>`SELECT assignment_id,version_no,draft_revision,title,instructions,
      max_points,published_at,curriculum_link,to_char(due_date,'YYYY-MM-DD') AS due_date,rubric,checks
    FROM assignment_versions WHERE assignment_id=${id}::uuid AND version_no=${version}`;
  if (!row) throw classroomUnavailable();
  return { assignmentId: row.assignment_id, version: row.version_no, draftRevision: row.draft_revision,
    title: row.title, instructions: row.instructions, maxPoints: row.max_points, publishedAt: row.published_at.toISOString(),
    curriculumReference: row.curriculum_link, dueDate: row.due_date, rubric: row.rubric, checks: row.checks };
}

// Call only after current authority is confirmed. Receipts contain record coordinates, never private draft text.
export async function classroomCommand(tx: ClassroomTx, actor: ClassroomActor, action: string, target: string | null,
  command: { commandId: string }, perform: () => Promise<Receipt>) {
  const digest = createHash('sha256').update(JSON.stringify([action, target, command])).digest('hex');
  const [saved] = await tx.$queryRaw<{ request_digest: string; receipt: Receipt }[]>`
    SELECT request_digest,receipt FROM classroom_commands WHERE uid=${actor.uid} AND workspace_id=${actor.workspaceId}
      AND command_id=${command.commandId}::uuid`;
  if (saved && saved.request_digest !== digest) throw classroomConflict('command_conflict', 'This command ID was used for different work.');
  const receipt = saved?.receipt ?? await perform();
  if (!saved) await tx.$executeRaw`INSERT INTO classroom_commands(uid,workspace_id,command_id,request_digest,receipt)
    VALUES (${actor.uid},${actor.workspaceId},${command.commandId}::uuid,${digest},${JSON.stringify(receipt)}::jsonb)`;
  return { ...classEnvelope(actor), ...receipt, commandId: command.commandId };
}

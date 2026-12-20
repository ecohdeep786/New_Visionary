import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { assignedCurriculum, requireCurriculum, sameCurriculumReference } from './classroom-curriculum';
import { classroomConflict, classroomRevisionConflict, classroomUnavailable,
  type ClassroomActor, type ClassroomEditorPosition, type CurriculumReference, type WrittenQuestion,
  type preparationAssignment, type preparationDraft } from './classroom-contract';
import { ClassroomDatabase, lockClassroomScopes, type ClassroomTx } from './classroom-database';
import { classEnvelope, classRole, classroomCommand, scopedClassroom } from './classroom-scope';
import { insertAssignmentDraft } from './classroom.service';

type Draft = ReturnType<typeof preparationDraft>;
type Scope = Pick<ClassroomActor, 'uid' | 'workspaceId'>;
type StoredDraft = { id: string; revision: number; title: string; instructions: string; curriculum: CurriculumReference | null;
  checks: WrittenQuestion[]; editorPosition: ClassroomEditorPosition | null; updatedAt: Date };
const scopeSql = (actor: Scope) => Prisma.sql`r.uid=${actor.uid} AND r.workspace_id=${actor.workspaceId} AND r.kind='teacher-lesson'`;
const pageSize = 20;

export async function findPreparationDraft(tx: ClassroomTx, actor: Scope, id: string) {
  const [draft] = await tx.$queryRaw<StoredDraft[]>`
    SELECT r.id,d.revision,d.title,d.instructions,d.curriculum_link AS curriculum,d.editor_position AS "editorPosition",
      d.checks,d.updated_at AS "updatedAt"
      FROM resources r JOIN resource_drafts d ON d.resource_id=r.id
      WHERE ${scopeSql(actor)} AND r.id=${id}::uuid`;
  return draft;
}

async function scopedDraft(tx: ClassroomTx, actor: Scope, id: string) {
  const draft = await findPreparationDraft(tx, actor, id);
  if (!draft) throw classroomUnavailable();
  return draft;
}

export async function insertPreparationDraft(tx: ClassroomTx, actor: Scope, id: string,
  draft: Pick<Draft, 'title' | 'instructions' | 'curriculum' | 'editorPosition' | 'checks'>) {
  await requireCurriculum(tx, draft.curriculum, true);
  await tx.$executeRaw`INSERT INTO resources(id,uid,workspace_id,kind)
    VALUES (${id}::uuid,${actor.uid},${actor.workspaceId},'teacher-lesson')`;
  await tx.$executeRaw`INSERT INTO resource_drafts(resource_id,title,instructions,curriculum_link,editor_position,checks)
    VALUES (${id}::uuid,${draft.title},${draft.instructions},
      ${draft.curriculum ? JSON.stringify(draft.curriculum) : null}::jsonb,
      ${draft.editorPosition ? JSON.stringify(draft.editorPosition) : null}::jsonb,${JSON.stringify(draft.checks ?? [])}::jsonb)`;
  return { id, revision: 1 };
}

export async function latestPreparation(tx: ClassroomTx, actor: Scope) {
  const [draft] = await tx.$queryRaw<Pick<StoredDraft, 'id' | 'title' | 'updatedAt'>[]>`
    SELECT r.id,d.title,d.updated_at AS "updatedAt" FROM resources r
      JOIN resource_drafts d ON d.resource_id=r.id WHERE ${scopeSql(actor)}
      ORDER BY d.updated_at DESC,r.id DESC LIMIT 1`;
  return draft;
}

@Injectable()
export class ClassroomPreparationService {
  constructor(private readonly db: ClassroomDatabase) {}

  list(actor: ClassroomActor, after: string | null) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await lockClassroomScopes(tx, [actor]);
      const rows = await tx.$queryRaw<Pick<StoredDraft, 'id' | 'title' | 'revision' | 'updatedAt'>[]>`
        SELECT r.id,d.title,d.revision,d.updated_at AS "updatedAt" FROM resources r
          JOIN resource_drafts d ON d.resource_id=r.id WHERE ${scopeSql(actor)}
          ${after ? Prisma.sql`AND r.id>${after}::uuid` : Prisma.sql``}
          ORDER BY r.id LIMIT ${pageSize + 1}`;
      return { ...classEnvelope(actor), items: rows.slice(0, pageSize).map(draft => ({ ...draft, updatedAt: draft.updatedAt.toISOString() })),
        nextAfter: rows.length > pageSize ? rows[pageSize - 1].id : null };
    });
  }

  read(actor: ClassroomActor, id: string) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await lockClassroomScopes(tx, [actor]);
      const draft = await scopedDraft(tx, actor, id);
      return { ...classEnvelope(actor), id, draft: { revision: draft.revision, updatedAt: draft.updatedAt.toISOString(),
        value: { title: draft.title, instructions: draft.instructions, curriculum: draft.curriculum, editorPosition: draft.editorPosition,
          ...(draft.checks.length > 0 && { checks: draft.checks }) } },
        curriculum: await assignedCurriculum(tx, draft.curriculum) };
    });
  }

  create(actor: ClassroomActor, draft: Draft) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await lockClassroomScopes(tx, [actor]);
      return classroomCommand(tx, actor, 'create_preparation', null, draft, () => insertPreparationDraft(tx, actor, randomUUID(), draft));
    });
  }

  save(actor: ClassroomActor, id: string, draft: Draft) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await lockClassroomScopes(tx, [actor]);
      const current = await scopedDraft(tx, actor, id);
      return classroomCommand(tx, actor, 'save_preparation', id, draft, async () => {
        if (current.revision !== draft.expectedRevision) throw classroomRevisionConflict();
        if (!sameCurriculumReference(draft.curriculum, current.curriculum)) await requireCurriculum(tx, draft.curriculum, true);
        const revision = current.revision + 1;
        await tx.$executeRaw`UPDATE resource_drafts SET revision=${revision},title=${draft.title},instructions=${draft.instructions},
          curriculum_link=${draft.curriculum ? JSON.stringify(draft.curriculum) : null}::jsonb,
          editor_position=${draft.editorPosition ? JSON.stringify(draft.editorPosition) : null}::jsonb,
          checks=${JSON.stringify(draft.checks ?? current.checks)}::jsonb,updated_at=clock_timestamp()
          WHERE resource_id=${id}::uuid`;
        return { id, revision };
      });
    });
  }

  copyToClass(actor: ClassroomActor, id: string, input: ReturnType<typeof preparationAssignment>) {
    classRole(actor, 'teacher');
    return this.db.transaction(async tx => {
      await scopedClassroom(tx, actor, input.classId, true);
      const current = await scopedDraft(tx, actor, id);
      return classroomCommand(tx, actor, 'copy_preparation', id, input, () => {
        if (current.revision !== input.expectedRevision) throw classroomRevisionConflict();
        if (!current.instructions.trim()) throw classroomConflict('preparation_incomplete', 'Add lesson instructions before creating a class assignment.');
        return insertAssignmentDraft(tx, input.classId, { title: current.title, instructions: current.instructions,
          maxPoints: 10, curriculum: current.curriculum, practice: [], rubric: [], materials: [], plan: undefined, dueDate: null, checks: current.checks });
      });
    });
  }
}

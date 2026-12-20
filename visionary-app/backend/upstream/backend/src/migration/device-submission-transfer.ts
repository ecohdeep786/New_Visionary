import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { ClassroomScope, ClassroomTx } from '../classroom/classroom-database';
import { classHostAuthority, releasedForEnrollment, enrollmentAuthority } from '../classroom/classroom-scope';
import { deviceClassroomMatches } from './device-classroom-scope';
import { earlierClassroomSubmission, type EarlierClassroomSubmission, type EarlierSubmissionReference } from './classroom-submission-transfer.contract';
import { migrationDigest } from './local-migration.contract';

type Receipt = { id: string; sourceId: string; fingerprint: string };
type Match = { sourceId: string; title: string; assignmentVersion: number; questions: string[] };
type Stored = Receipt & { title: string; classId: string; assignmentId: string; assignmentVersion: number;
  snapshot: unknown; importedAt: Date; confirmedAt: Date | null };
const changed = () => new ConflictException('This earlier submission or its assignment changed. Your device copy was kept.');
const unavailable = () => new NotFoundException('This earlier classroom submission is unavailable.');
const ownerScope = (owner: ClassroomScope) => Prisma.sql`uid=${owner.uid} AND workspace_id=${owner.workspaceId}`;

async function matchPublishedVersions(tx: ClassroomTx, owner: ClassroomScope, references: readonly EarlierSubmissionReference[]) {
  if (!references.length) return [];
  const inputs = references.map(({ id, classId, assignmentId, sourceFingerprint }) =>
    ({ id, class_id: classId, assignment_id: assignmentId, fingerprint: sourceFingerprint }));
  // Both sides hash a compact JSON array of strings. The written question ID and
  // prompt pairs follow their published order.
  return tx.$queryRaw<Match[]>`
    SELECT d.id AS "sourceId",v.title,v.version_no AS "assignmentVersion",
      ARRAY(SELECT q->>'id' FROM jsonb_array_elements(v.checks) q) AS questions
    FROM jsonb_to_recordset(${JSON.stringify(inputs)}::jsonb) d(id uuid,class_id uuid,assignment_id uuid,fingerprint text)
    JOIN assignments a ON a.id=d.assignment_id AND a.classroom_id=d.class_id
    JOIN classrooms c ON c.id=d.class_id
    JOIN classroom_enrollments e ON e.classroom_id=c.id AND e.learner_uid=${owner.uid}
      AND e.learner_workspace_id=${owner.workspaceId} AND e.revoked_at IS NULL
    JOIN LATERAL (
      SELECT version_no,title,checks FROM assignment_versions x
      WHERE x.assignment_id=a.id AND x.version_no<=a.current_version AND d.fingerprint='sha256:' ||
        encode(sha256(convert_to(array_to_json(ARRAY[a.id::text,c.id::text,c.teacher_uid,x.title,x.instructions,x.max_points::text]
          || ARRAY(SELECT field.value FROM jsonb_array_elements(x.checks) WITH ORDINALITY AS q(item,position)
            CROSS JOIN LATERAL (VALUES (1,q.item->>'id'),(2,q.item->>'prompt')) AS field(ordinal,value)
            ORDER BY q.position,field.ordinal))::text,'UTF8')),'hex')
      ORDER BY version_no LIMIT 2
    ) v ON TRUE
    WHERE (${classHostAuthority}) AND (${enrollmentAuthority}) AND (${releasedForEnrollment})`;
}

export async function previewEarlierSubmissions(tx: ClassroomTx, owner: ClassroomScope, references: EarlierSubmissionReference[]) {
  const confirmed = await tx.$queryRaw<(Omit<Match, 'questions'> & { snapshot: unknown })[]>`
    SELECT source_id AS "sourceId",title,assignment_version AS "assignmentVersion",snapshot FROM earlier_classroom_submissions
    WHERE ${ownerScope(owner)} AND confirmed_at IS NOT NULL AND source_id IN
      (${Prisma.join(references.map(row => Prisma.sql`${row.id}::uuid`))})`;
  const byId = new Map(confirmed.map(row => [row.sourceId, row]));
  const matches = await matchPublishedVersions(tx, owner, references.filter(row => !byId.has(row.id)));
  return references.flatMap(reference => {
    const prior = byId.get(reference.id);
    if (prior) {
      const snapshot = earlierClassroomSubmission(prior.snapshot);
      return snapshot.classId === reference.classId && snapshot.assignmentId === reference.assignmentId &&
        snapshot.sourceFingerprint === reference.sourceFingerprint
        ? [{ id: reference.id, title: prior.title, assignmentVersion: prior.assignmentVersion }] : [];
    }
    const options = matches.filter(match => match.sourceId === reference.id);
    return options.length === 1
      ? [{ id: reference.id, title: options[0].title, assignmentVersion: options[0].assignmentVersion }] : [];
  });
}

async function original(tx: ClassroomTx, owner: ClassroomScope, id: string, confirmedOnly = false) {
  const [row] = await tx.$queryRaw<Stored[]>`
    SELECT id,source_id AS "sourceId",classroom_id AS "classId",assignment_id AS "assignmentId",
      assignment_version AS "assignmentVersion",title,snapshot,fingerprint,imported_at AS "importedAt",confirmed_at AS "confirmedAt"
    FROM earlier_classroom_submissions WHERE ${ownerScope(owner)} AND id=${id}::uuid
      ${confirmedOnly ? Prisma.sql`AND confirmed_at IS NOT NULL` : Prisma.empty}`;
  if (!row) return null;
  const snapshot = earlierClassroomSubmission(row.snapshot);
  if (snapshot.id !== row.sourceId || snapshot.classId !== row.classId || snapshot.assignmentId !== row.assignmentId ||
      snapshot.assignmentVersion !== row.assignmentVersion || migrationDigest(snapshot) !== row.fingerprint) throw changed();
  return { ...row, snapshot };
}

async function exactPublishedVersion(tx: ClassroomTx, owner: ClassroomScope, snapshot: EarlierClassroomSubmission) {
  const versions = await matchPublishedVersions(tx, owner, [snapshot]);
  if (versions.length !== 1 || versions[0].assignmentVersion !== snapshot.assignmentVersion) throw changed();
  const { title, questions } = versions[0];
  const signed = snapshot.attempts.at(-1)!;
  if (questions.length !== signed.responses.length ||
      questions.some((questionId, index) => questionId !== signed.responses[index].questionId)) throw changed();
  return title;
}

export async function verifyEarlierSubmissions(tx: ClassroomTx, owner: ClassroomScope, entries: Receipt[], confirmedOnly = false) {
  return Promise.all(entries.map(async entry => {
    const saved = await original(tx, owner, entry.id, confirmedOnly);
    if (!saved || saved.sourceId !== entry.sourceId || saved.fingerprint !== entry.fingerprint) throw changed();
    return saved;
  }));
}

export async function importEarlierSubmission(tx: ClassroomTx, owner: ClassroomScope, entry: Receipt, snapshot: EarlierClassroomSubmission) {
  const saved = await original(tx, owner, entry.id);
  if (!saved) {
    const title = await exactPublishedVersion(tx, owner, snapshot);
    await tx.$executeRaw`INSERT INTO earlier_classroom_submissions
      (id,uid,workspace_id,source_id,classroom_id,assignment_id,assignment_version,title,fingerprint,snapshot)
      VALUES (${entry.id}::uuid,${owner.uid},${owner.workspaceId},${entry.sourceId}::uuid,${snapshot.classId}::uuid,
        ${snapshot.assignmentId}::uuid,${snapshot.assignmentVersion},${title},${entry.fingerprint},${JSON.stringify(snapshot)}::jsonb)
      ON CONFLICT DO NOTHING`;
  }
  await verifyEarlierSubmissions(tx, owner, [entry]);
}

export async function confirmEarlierSubmissions(tx: ClassroomTx, owner: ClassroomScope,
  originals: Awaited<ReturnType<typeof verifyEarlierSubmissions>>, at: Date) {
  const pending = originals.filter(row => !row.confirmedAt);
  if (!pending.length) return;
  for (const row of pending) {
    if (await exactPublishedVersion(tx, owner, row.snapshot) !== row.title) throw changed();
  }
  await tx.$executeRaw`UPDATE earlier_classroom_submissions SET confirmed_at=${at}
    WHERE ${ownerScope(owner)} AND id IN (${Prisma.join(pending.map(row => Prisma.sql`${row.id}::uuid`))}) AND confirmed_at IS NULL`;
}

export async function readEarlierSubmissions(tx: ClassroomTx, owner: ClassroomScope,
  { record, after }: { record: string | null; after: string | null }) {
  if (record) {
    const saved = await original(tx, owner, record, true);
    if (!saved) throw unavailable();
    const [classroom] = await deviceClassroomMatches(tx, owner, [saved.classId]);
    const latest = saved.snapshot.attempts.at(-1)!;
    // The active class link and current submitted attempt are determined from
    // Classroom records. The transferred writing carries no publishing authority.
    const [submitted] = classroom ? await tx.$queryRaw<{ id: string; state: string }[]>`
      SELECT s.id,s.state FROM submissions s JOIN submission_revisions r
        ON r.submission_id=s.id AND r.revision_no=s.current_revision
      WHERE s.assignment_id=${saved.assignmentId}::uuid AND s.classroom_id=${classroom.id}::uuid
        AND s.learner_uid=${owner.uid} AND s.learner_workspace_id=${owner.workspaceId}
        AND r.assignment_version=${saved.assignmentVersion}
        AND r.answer=${latest.responses.length ? '' : latest.answer}
        AND r.responses=${JSON.stringify(latest.responses)}::jsonb` : [];
    return { item: { id: saved.id, title: saved.title, fingerprint: saved.fingerprint,
      snapshot: saved.snapshot, importedAt: saved.importedAt.toISOString(),
      classroom: classroom ? { id: classroom.id, name: classroom.name, submitted: submitted ?? null } : null } };
  }
  const rows = await tx.$queryRaw<{ id: string; title: string; importedAt: Date; submittedOn: string }[]>`
    SELECT id,title,imported_at AS "importedAt",snapshot->'attempts'->-1->>'at' AS "submittedOn"
    FROM earlier_classroom_submissions WHERE ${ownerScope(owner)} AND confirmed_at IS NOT NULL
      ${after ? Prisma.sql`AND (imported_at,id)<(SELECT imported_at,id FROM earlier_classroom_submissions
        WHERE ${ownerScope(owner)} AND id=${after}::uuid AND confirmed_at IS NOT NULL)` : Prisma.empty}
    ORDER BY imported_at DESC,id DESC LIMIT 21`;
  return { items: rows.slice(0, 20).map(row => ({ ...row, importedAt: row.importedAt.toISOString() })),
    nextAfter: rows.length > 20 ? rows[19].id : null };
}

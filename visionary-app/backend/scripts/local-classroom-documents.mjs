// Private computer storage only. A reference identifies an attachment, never
// a bearer grant. The host resolves the caller's actual assignment on each use.
import { randomUUID } from 'node:crypto';
import { requireBackend } from './local-files.database.mjs';
import { liveClassroomTab } from '../../frontend/src/services/classroomDocumentCopy.js';

const { HttpException } = requireBackend('@nestjs/common');
const uuid = value => typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const unavailable = () => new HttpException({ code: 'classroom_document_unavailable', message: 'Live document unavailable.' }, 404);
const positive = value => Number.isSafeInteger(value) && value > 0;
const contains = (value, reference) => Array.isArray(value?.materials) &&
  value.materials.some(row => row?.kind === 'note' && row.content === 'Visionary live document · ' + reference);

async function assignmentFor(principal, user, assignmentId) {
  const teacher = principal.role === 'teacher';
  if (!uuid(assignmentId) || !user.canShare || (!teacher && principal.role !== 'student') ||
      typeof principal.readAssignment !== 'function') throw unavailable();
  let reply;
  try { reply = await principal.readAssignment(assignmentId); }
  catch (error) {
    if (error?.status === 429) throw new HttpException('Try again shortly.', 429);
    if ([401, 403, 404, 409].includes(error?.status)) throw unavailable();
    throw error;
  }
  if (reply?.version !== 1 || reply.uid !== user.uid || reply.workspaceId !== user.workspaceId ||
      reply.role !== (teacher ? 'teacher' : 'learner') || reply.assignmentId !== assignmentId ||
      !uuid(reply.classroom?.classId) || (teacher ? !positive(reply.draft?.revision) : reply.draft !== undefined)) throw unavailable();
  return reply;
}

async function project(authority, tx, owner, selection) {
  await authority.requireWorkspaceRead(tx, owner);
  const { access, doc } = await authority.requireNative(tx, owner, selection.documentId, 'documents');
  if (!access.workspaceAccess || access.role !== 'owner' || access.item.owner_uid !== owner.uid ||
      access.item.current_revision !== doc.revision) throw unavailable();
  const detail = await authority.nativeDetailValue(tx, owner, access, doc);
  const tab = liveClassroomTab(detail, { personId: owner.uid, workspaceId: owner.workspaceId, role: 'teacher' }, selection);
  if (!tab) throw unavailable();
  return tab;
}

export async function classroomDocument(authority, user, principal, { action, args: [assignmentId, reference] }, input) {
  const teacher = principal.role === 'teacher';
  if (action === 'attach') {
    if (!teacher || !input || Object.keys(input).sort().join(',') !== 'documentId,revision,tabIndex' ||
        !uuid(input.documentId) || !positive(input.revision) ||
        !Number.isSafeInteger(input.tabIndex) || input.tabIndex < 0 || input.tabIndex >= 50) throw unavailable();
  } else if (!uuid(reference) || !['read','revoke'].includes(action) ||
      (action === 'revoke' && (!teacher || (input !== undefined && (!input || Array.isArray(input) || Object.keys(input).length))))) {
    throw unavailable();
  }
  const assignment = await assignmentFor(principal, user, assignmentId);
  const classId = assignment.classroom.classId;
  const published = assignment.published;
  if (action === 'read' && !(teacher && contains(assignment.draft, reference)) &&
      !(published?.assignmentId === assignmentId && positive(published.version) && contains(published, reference))) {
    throw unavailable();
  }
  return authority.transaction(async tx => {
    await authority.requireWorkspaceRead(tx, user);
    if (action === 'attach') {
      const { tabId } = await project(authority, tx, user, input);
      const id = randomUUID();
      await tx.$executeRaw`
        INSERT INTO local_classroom_documents(reference, assignment_id, classroom_id, owner_uid, document_id, tab_id)
        VALUES (${id}::uuid, ${assignmentId}::uuid, ${classId}::uuid, ${user.uid}, ${input.documentId}::uuid, ${tabId})`;
      return { reference: id };
    }
    if (action === 'revoke') {
      const count = await tx.$executeRaw`
        UPDATE local_classroom_documents SET revoked_at = coalesce(revoked_at, clock_timestamp())
        WHERE reference = ${reference}::uuid AND assignment_id = ${assignmentId}::uuid
          AND classroom_id = ${classId}::uuid AND owner_uid = ${user.uid}`;
      if (count !== 1) throw unavailable();
      return { revoked: true };
    }
    // The authenticated teacher bound these coordinates before publication.
    // Neither the learner nor a copied marker can choose a different source.
    const [binding] = await tx.$queryRaw`
      SELECT l.owner_uid, a.workspace_id, l.document_id, l.tab_id
      FROM local_classroom_documents l JOIN local_file_accounts a ON l.owner_uid = a.uid
      WHERE l.reference = ${reference}::uuid AND l.assignment_id = ${assignmentId}::uuid
        AND l.classroom_id = ${classId}::uuid AND l.revoked_at IS NULL
        AND a.adult AND a.email IS NOT NULL FOR SHARE OF l`;
    if (!binding || (teacher && binding.owner_uid !== user.uid)) throw unavailable();
    const owner = { uid: binding.owner_uid, workspaceId: binding.workspace_id };
    const { text, revision, omitted } = await project(authority, tx, owner, {
      documentId: binding.document_id, tabId: binding.tab_id,
    });
    return { text, revision, omitted };
  });
}

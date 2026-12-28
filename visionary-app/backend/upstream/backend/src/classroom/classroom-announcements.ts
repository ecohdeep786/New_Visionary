import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { classroomRevisionConflict, classroomUnavailable, type ClassroomActor,
  type changeAnnouncement, type newAnnouncement } from './classroom-contract';
import { type ClassroomTx } from './classroom-database';
import { classEnvelope, classRole, classroomCommand, scopedClassroom } from './classroom-scope';

type Reply = { id: string; message: string; postedAt: string; edited: boolean };
type Post = { id: string; message: string; publish_at: Date; scheduled: boolean; replies: Reply[]; revision: number };

export async function announcements(tx: ClassroomTx, actor: ClassroomActor, classId: string, after: string | null) {
  await scopedClassroom(tx, actor, classId, false);
  // Publication is a server-side read boundary, including the pagination cursor.
  const scope = Prisma.sql`classroom_id=${classId}::uuid AND NOT removed
    ${actor.role === 'teacher' ? Prisma.empty : Prisma.sql`AND publish_at <= now()`}`;
  const rows = await tx.$queryRaw<Post[]>`
    SELECT id,message,publish_at,publish_at > now() AS scheduled,replies,revision
    FROM classroom_announcements WHERE ${scope}
      ${after ? Prisma.sql`AND (sort_at,id) < (SELECT sort_at,id FROM classroom_announcements
        WHERE id=${after}::uuid AND ${scope})` : Prisma.empty}
    ORDER BY sort_at DESC,id DESC LIMIT 21`;
  return { ...classEnvelope(actor), classId, items: rows.slice(0, 20).map(row => ({
    id: row.id, message: row.message, publishAt: row.publish_at.toISOString(), scheduled: row.scheduled,
    replies: row.replies, revision: row.revision,
  })), nextAfter: rows.length > 20 ? rows[19].id : null };
}

export async function postAnnouncement(tx: ClassroomTx, actor: ClassroomActor, classId: string, input: ReturnType<typeof newAnnouncement>) {
  classRole(actor, 'teacher');
  await scopedClassroom(tx, actor, classId, true);
  return classroomCommand(tx, actor, 'post_announcement', classId, input, async () => {
    const id = randomUUID();
    const when = input.publishAt ? new Date(input.publishAt) : null;
    const count = await tx.$executeRaw`INSERT INTO classroom_announcements(id,classroom_id,message,publish_at,sort_at)
      SELECT ${id}::uuid,${classId}::uuid,${input.message},coalesce(${when}::timestamptz,now()),coalesce(${when}::timestamptz,now())
      WHERE ${when}::timestamptz IS NULL OR ${when}::timestamptz > now()`;
    if (count !== 1) throw classroomRevisionConflict();
    return { id, revision: 1 };
  });
}

// Only the owner can add a public follow-up. Learner feedback stays in the
// separate, private submission review path and never enters a class thread.
export async function updateAnnouncement(tx: ClassroomTx, actor: ClassroomActor, classId: string, id: string,
  input: ReturnType<typeof changeAnnouncement>) {
  classRole(actor, 'teacher');
  await scopedClassroom(tx, actor, classId, true);
  return classroomCommand(tx, actor, 'update_announcement', classId + ':' + id, input, async () => {
    const [post] = await tx.$queryRaw<Pick<Post, 'revision' | 'scheduled' | 'replies'>[]>`
      SELECT revision,publish_at>now() AS scheduled,replies FROM classroom_announcements
      WHERE id=${id}::uuid AND classroom_id=${classId}::uuid AND NOT removed FOR UPDATE`;
    if (!post || (post.scheduled && input.action !== 'remove')) throw classroomUnavailable();
    if (post.revision !== input.expectedRevision) throw classroomRevisionConflict();
    if (input.action === 'remove') {
      await tx.$executeRaw`UPDATE classroom_announcements SET removed=true,message='',replies='[]',revision=revision+1 WHERE id=${id}::uuid`;
    } else if (input.action === 'move') {
      await tx.$executeRaw`UPDATE classroom_announcements SET previous_sort_at=sort_at,sort_at=now(),revision=revision+1 WHERE id=${id}::uuid`;
    } else if (input.action === 'undoMove') {
      const count = await tx.$executeRaw`UPDATE classroom_announcements SET sort_at=previous_sort_at,previous_sort_at=NULL,revision=revision+1
        WHERE id=${id}::uuid AND previous_sort_at IS NOT NULL`;
      if (!count) throw classroomRevisionConflict();
    } else {
      const replies = post.replies;
      if (input.action === 'reply') {
        if (replies.length >= 24) throw classroomRevisionConflict();
        replies.push({ id: randomUUID(), message: input.message!, postedAt: new Date().toISOString(), edited: false });
      } else {
        const index = replies.findIndex(reply => reply.id === input.replyId);
        if (index === -1) throw classroomUnavailable();
        if (input.action === 'removeReply') replies.splice(index, 1);
        else replies[index] = { ...replies[index], message: input.message!, edited: true };
      }
      await tx.$executeRaw`UPDATE classroom_announcements SET replies=${JSON.stringify(replies)}::jsonb,revision=revision+1 WHERE id=${id}::uuid`;
    }
    return { id, revision: input.expectedRevision + 1 };
  });
}

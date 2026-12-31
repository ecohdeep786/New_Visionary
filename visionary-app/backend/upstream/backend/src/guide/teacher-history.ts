import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

type Scope = {uid:string; workspaceId:string};
type Tx = Prisma.TransactionClient;
type Row = {id:string; revision:number; snapshot:unknown};
type Change = {id:string; base:number; snapshot:unknown};
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;
const invalid = ():never => { throw new BadRequestException('Invalid lesson history.'); };
const validText = (v:unknown,max=12000) => typeof v==='string' && v.length<=max && !/[\u0000\p{Surrogate}]/u.test(v);
const exact = (value:any, keys:string[])=> value && typeof value==='object' && !Array.isArray(value)
  && Object.keys(value).every(k=>keys.includes(k));

export function lessonChange(input:any): Change {
  if (!exact(input,['id','base','snapshot']) || typeof input.id!=='string' || !uuid.test(input.id) ||
      !Number.isSafeInteger(input.base) || input.base<0 || input.base>=2147483647) invalid();
  const plan=input.snapshot;
  if (plan===null) return {id:input.id,base:input.base,snapshot:null};
  if (!exact(plan,['draft','messages','updatedAt']) || !validText(plan.draft) ||
      !Number.isSafeInteger(plan.updatedAt) || plan.updatedAt<=0 || plan.updatedAt>8640000000000000 ||
      !Array.isArray(plan.messages) || plan.messages.length%2 || plan.messages.length>512 ||
      Buffer.byteLength(JSON.stringify(plan))>240000) invalid();
  for (const [index,m] of plan.messages.entries()) {
    const user=index%2===0;
    if (!exact(m,user?['role','content']:['role','content','status','error']) ||
        m.role!==(user?'user':'assistant') || !validText(m.content) ||
        ((user || m.status==='complete') && !m.content.trim()) ||
        (!user && !['complete','failed','stopped'].includes(m.status)) ||
        ('error' in m && (m.status!=='failed' || !validText(m.error,500)))) invalid();
  }
  return {id:input.id,base:input.base,snapshot:plan};
}

async function owner(tx:Tx, scope:Scope) {
  const [record]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM workspaces
    WHERE id=${scope.workspaceId} AND uid=${scope.uid} AND "isPersonal"`;
  if (!record) throw new NotFoundException();
}

export async function readLessons(tx:Tx,scope:Scope,query:any) {
  if (!exact(query,['after']) || ('after' in query && (typeof query.after!=='string' || !uuid.test(query.after)))) invalid();
  await owner(tx,scope);
  const rows=await tx.$queryRaw<Row[]>`SELECT thread_id::text AS id,revision,snapshot
    FROM teacher_lesson_history WHERE workspace_id=${scope.workspaceId} AND uid=${scope.uid}
    ${query.after ? Prisma.sql`AND thread_id>${query.after}::uuid` : Prisma.empty}
    ORDER BY thread_id LIMIT 9`;
  return {items:rows.slice(0,8),after:rows.length>8?rows[7].id:null};
}

// Guide serializes the owner's writes. A repeated acknowledgement is safe
// after a connection loss, while a stale device cannot overwrite a newer copy.
export async function changeLesson(tx:Tx,scope:Scope,change:Change) {
  await owner(tx,scope);
  const {id,base,snapshot}=change;
  const json=snapshot===null?null:JSON.stringify(snapshot);
  const [row]=await tx.$queryRaw<{revision:number; identical:boolean; deleted:boolean}[]>`
    SELECT revision,snapshot IS NOT DISTINCT FROM ${json}::jsonb AS identical,snapshot IS NULL AS deleted
    FROM teacher_lesson_history WHERE workspace_id=${scope.workspaceId} AND uid=${scope.uid} AND thread_id=${id}::uuid`;
  if (row?.identical) return {id,revision:row.revision};
  if (row?.deleted || (row?.revision??0)!==base) throw new ConflictException({code:'revision_conflict'});
  if (row) {
    await tx.$executeRaw`UPDATE teacher_lesson_history SET snapshot=${json}::jsonb,revision=revision+1,updated_at=clock_timestamp()
      WHERE workspace_id=${scope.workspaceId} AND uid=${scope.uid} AND thread_id=${id}::uuid AND revision=${base}`;
  } else {
    await tx.$executeRaw`INSERT INTO teacher_lesson_history (workspace_id,uid,thread_id,revision,snapshot)
      VALUES (${scope.workspaceId},${scope.uid},${id}::uuid,1,${json}::jsonb)`;
  }
  return {id,revision:base+1};
}

import {BadRequestException, ConflictException} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import {Prisma} from '@prisma/client';
import {classroomId, classroomUnavailable, type ClassroomActor} from './classroom-contract';
import {classEnvelope, enrollment, enrollmentAuthority, releasedForEnrollment, scopedClassroom} from './classroom-scope';
import type {ClassroomDatabase, ClassroomTx} from './classroom-database';

type Group={id:string;name:string;members:string[]};
type Member={id:string;name:string;photo:string;device:string};
type Control={paused?:boolean; muted?:boolean; request?:string; declined?:boolean; destination?:string; cue?:string};
type Seen={at:number;area:string;device:string;visible:boolean};
type Wire={peer:string; offer:string; answer?:string; viewing?:boolean; call:string; at:number};
type State={
  peers:Map<string,Seen>; controls:Map<string,Control>; started:number;
  usage:Map<string,Record<string,number>>; calls:Map<string,Wire>; touched:number;
};
// Only short-lived connection data lives here. No screen frames, audio,
// browser URLs or tab titles are collected. Reauthorize on every poll.
const rooms=new Map<string,State>();
const lease=26000;
const areas=['Classroom','Assignments','Classwork','Library','Feedback'];
const invalid=():never=>{throw new BadRequestException('Check this classroom action.');};
const conflict=():never=>{throw new ConflictException('Refresh the classroom and try again.');};
export function endStudio(id:string) { rooms.delete(id); }
export function classroomPresence(id:string,enrollmentId:string) {
  const peer=rooms.get(id)?.peers.get(enrollmentId);
  return Boolean(peer && Date.now()-peer.at<=lease);
}
function prune(room:State,now:number) {
  for (const [id,peer] of room.peers) if (now-peer.at>lease) {
    room.peers.delete(id);
    if (id==='teacher') {room.started=0;room.controls.clear();room.calls.clear();}
    else {room.controls.delete(id);room.calls.delete(id);}
  }
  for (const [id,call] of room.calls) if (now-call.at>45000 && !call.answer) room.calls.delete(id);
}
const timer=setInterval(()=>{
  const now=Date.now();
  for (const [id,room] of rooms) {
    prune(room,now);
    if (now-room.touched>60000) rooms.delete(id);
  }
},10000);
timer.unref();

function audience(ids:unknown, members:Member[]) {
  if (!Array.isArray(ids) || !ids.length || ids.length>500) return invalid();
  const selected=[...new Set<string>(ids.map(classroomId))];
  const available=new Set(members.map(row=>row.id));
  if (selected.some(id=>!available.has(id))) conflict();
  return selected;
}
function studioState(id:string) {
  let state=rooms.get(id);
  if (!state) {
    state={peers:new Map(),controls:new Map(),calls:new Map(),usage:new Map(),started:0,touched:Date.now()};
    rooms.set(id,state);
  }
  return state;
}

async function groups(tx:ClassroomTx,classId:string,input:any,students:Member[]) {
  const [row]=await tx.$queryRaw<{revision:number;groups:Group[]}[]>`SELECT studio_revision AS revision,studio_groups AS groups
    FROM classrooms WHERE id=${classId}::uuid`;
  const active=new Set(students.map(s=>s.id));
  row.groups=row.groups.map(g=>({...g,members:g.members.filter(id=>active.has(id))}));
  if (input.action==='group' || input.action==='ungroup') {
    const id=classroomId(input.id);
    if (input.revision!==row.revision) conflict();
    const next=row.groups.filter(g=>g.id!==id);
    if (input.action==='group') {
      if (typeof input.name!=='string' || !input.name.trim() || input.name.length>54 ||
          /[\p{Cc}\p{Surrogate}]/u.test(input.name) || next.length>=48) invalid();
      const name=input.name.trim();
      if (next.some(g=>g.name.toLowerCase()===name.toLowerCase())) conflict();
      next.push({id,name,members:audience(input.ids,students)});
    }
    await tx.$executeRaw`UPDATE classrooms SET studio_groups=${JSON.stringify(next)}::jsonb,studio_revision=studio_revision+1
      WHERE id=${classId}::uuid`;
    return {groups:next,revision:row.revision+1};
  }
  return row;
}

async function exchange(tx:ClassroomTx,classId:string,me:string,input:any,students:Member[]) {
  const owner=me==='teacher';
  const myId=owner?null:me;
  const access=owner?Prisma.sql`(d.sender IS NULL OR EXISTS (SELECT 1 FROM classroom_enrollments e WHERE e.id=d.sender
    AND e.classroom_id=d.classroom_id AND e.status='active' AND e.revoked_at IS NULL AND (${enrollmentAuthority})))`:
    Prisma.sql`(d.sender=${me}::uuid OR (d.sender IS NULL AND jsonb_exists(d.recipients,${me})))`;
  if (input.action==='share') {
    const id=classroomId(input.id);
    const recipients=owner?audience(input.ids,students):[];
    if (typeof input.name!=='string'||!input.name.trim()||input.name.length>128||
      /[\p{Cc}\p{Cf}\p{Surrogate}/\\:]/u.test(input.name)||!/[.](txt|csv|md|pdf|jpe?g|png|webp|docx|pptx|xlsx)$/i.test(input.name)||
      typeof input.data!=='string'||input.data.length>1398104) invalid();
    const data=Buffer.from(input.data,'base64');
    if (!data.length || data.length>1048576 || data.toString('base64')!==input.data) invalid();
    const [existing]=await tx.$queryRaw<{same:boolean}[]>`SELECT
      (classroom_id=${classId}::uuid AND sender IS NOT DISTINCT FROM ${myId}::uuid AND filename=${input.name}
        AND recipients=${JSON.stringify(recipients)}::jsonb AND payload=${data}) AS same
      FROM classroom_drops WHERE id=${id}::uuid`;
    if (existing && !existing.same) conflict();
    const [count]=await tx.$queryRaw<{n:number;mine:number}[]>`SELECT count(*)::int n,
      (count(*) FILTER(WHERE sender IS NOT DISTINCT FROM ${myId}::uuid))::int mine FROM classroom_drops
      WHERE classroom_id=${classId}::uuid AND payload IS NOT NULL`;
    if (!existing && (count.n>=200 || count.mine>=(owner?60:8))) conflict();
    if (!existing) await tx.$executeRaw`INSERT INTO classroom_drops(id,classroom_id,sender,recipients,filename,payload)
      VALUES(${id}::uuid,${classId}::uuid,${myId}::uuid,${JSON.stringify(recipients)}::jsonb,${input.name},${data})`;
  }
  if (input.action==='unshare') {
    const n=await tx.$executeRaw`UPDATE classroom_drops SET payload=NULL WHERE id=${classroomId(input.id)}::uuid
      AND classroom_id=${classId}::uuid AND sender IS NOT DISTINCT FROM ${myId}::uuid`;
    if (!n) throw classroomUnavailable();
  }
  if (input.action==='download') {
    const [row]=await tx.$queryRaw<{filename:string;payload:Buffer}[]>`SELECT filename,payload FROM classroom_drops d
      WHERE classroom_id=${classId}::uuid AND d.id=${classroomId(input.id)}::uuid AND payload IS NOT NULL AND ${access}`;
    if (!row) throw classroomUnavailable();
    return {file:{name:row.filename,data:Buffer.from(row.payload).toString('base64')}};
  }
  const files=await tx.$queryRaw`SELECT d.id,filename AS name,octet_length(payload) AS size,
      (sender IS NOT DISTINCT FROM ${myId}::uuid) AS mine,shared_at AS "sharedAt",
      ${owner?Prisma.sql`sender,jsonb_array_length(recipients) AS recipients`:Prisma.sql`NULL AS sender`}
    FROM classroom_drops d WHERE d.classroom_id=${classId}::uuid AND payload IS NOT NULL AND ${access} ORDER BY shared_at DESC`;
  return {files};
}

// Only called with a server-resolved actor and the authorized class roster.
export function updateClassroomSession(classId:string,me:string,input:any,students:Member[],now=Date.now()) {
  const room=studioState(classId);
  prune(room,now);
  const owner=me==='teacher';
  const device=classroomId(input.device);
  const online=(id:string)=>room.peers.has(id);
  const prior=room.peers.get(me);
  const wasPresent=Boolean(prior && prior.device===device);
  const area=areas.includes(input.area)?input.area:'Classroom';
  room.touched=now;
  if (owner) {
    const active=new Set(students.map(row=>row.id));
    for (const id of room.peers.keys()) if (id!=='teacher' && !active.has(id)) {
      room.peers.delete(id);room.calls.delete(id);room.controls.delete(id);room.usage.delete(id);
    }
  }
  if (input.action==='leave') {
    if (wasPresent) { prior!.at=0; prune(room,now); }
    return {left:true};
  }
  if (prior && !wasPresent && input.action!=='take' && !(input.action==='pulse' && input.previous===prior.device)) return {elsewhere:true};
  if (prior && !wasPresent) {
    if (owner) {
      room.calls.clear();
      if (input.action==='take') {room.controls.clear();room.started=0;}
    }
    else room.calls.delete(me);
  }
  if (!owner && room.started && wasPresent && prior!.visible) {
    const usage=room.usage.get(me)??{};
    const previous=prior!.area;
    usage[previous]=(usage[previous]??0)+Math.max(0,now-Math.max(room.started,prior!.at));
    room.usage.set(me,usage);
  }
  room.peers.set(me,{at:now,area,device,visible:input.visible!==false});
  if (input.action==='start') {
    if (!owner) throw classroomUnavailable();
    if (!room.started) {room.started=now;room.usage.clear();}
  } else if (input.action==='end') {
    if (!owner) throw classroomUnavailable();
    if (input.session!==undefined && input.session!==room.started) conflict();
    room.started=0;room.controls.clear();room.calls.clear();
  } else if (input.action==='control') {
    if (!owner || !room.started || room.started!==input.session) conflict();
    const ids=audience(input.ids,students);
    if (!ids.some(online)) conflict();
    for (const id of ids.filter(online)) {
      const state=room.controls.get(id)??{};
      if (input.command==='pause' || input.command==='resume') state.paused=input.command==='pause';
      else if (input.command==='mute' || input.command==='unmute') state.muted=input.command==='mute';
      else if (input.command==='request') {
        if (room.calls.has(id) || state.request) continue;
        state.request=randomUUID();delete state.declined;
      } else if (input.command==='hide') {
        // A teacher can be presenting to one group while viewing another.
        if (room.calls.get(id)?.peer!==id) continue;
        room.calls.delete(id);
      }
      else if (input.command==='open') {
        state.destination=['library','assignments'].includes(input.destination)?input.destination:classroomId(input.destination);
        state.cue=randomUUID();
      } else invalid();
      room.controls.set(id,state);
    }
  } else if (input.action==='decline') {
    const control=room.controls.get(me);
    if (owner || !room.started || room.started!==input.session || !control?.request || control.request!==input.request) return conflict();
    delete control.request;
    control.declined=true;
  } else if (input.action==='media') {
    if (!room.started || room.started!==input.session) conflict();
    if (!Array.isArray(input.signals) || !input.signals.length || input.signals.length>20) invalid();
    for (const packet of input.signals) {
      if (!packet || typeof packet!=='object') invalid();
      const id=owner?classroomId(packet.id):me;
      if (!online(id) || !online('teacher') || (owner && !students.some(row=>row.id===id))) continue;
      const call=classroomId(packet.call);
      const wire=room.calls.get(id);
      if (packet.type==='stop') {
        if (wire?.call===call) room.calls.delete(id);
        continue;
      }
      // An answer means negotiation succeeded. Only the receiver can
      // confirm a decoded frame for this particular presentation.
      if (packet.type==='viewing') {
        if (wire?.call===call && wire.peer!==me && wire.answer) wire.viewing=true;
        continue;
      }
      const sdp=packet.sdp;
      if (typeof sdp!=='string' || sdp.length>20000 || !sdp.startsWith('v=0') || !sdp.includes('m=video ') || sdp.includes('m=audio ') ||
          sdp.includes('m=application ') || /\0/.test(sdp)) invalid();
      if (packet.type==='offer') {
        if (wire && wire.peer!==me) conflict();
        room.calls.set(id,{call,peer:me,offer:sdp,at:now});
        const control=room.controls.get(id);
        if (!owner && control) {delete control.request;delete control.declined;}
      } else if (packet.type==='answer' && wire?.call===call && wire.peer!==me) {
        wire.answer=sdp;
      } else conflict();
    }
  }
  const calls=[...room.calls].flatMap(([id,wire])=>owner || id===me ?
    [{id,call:wire.call,outgoing:wire.peer===me,viewing:wire.viewing===true,sdp:wire.peer===me?wire.answer:wire.offer}]:[]);
  return {session:room.started,calls,me,
    ...(owner ? {students:students.map(member=>({...member,online:online(member.id),
      ...room.controls.get(member.id),usage:room.usage.get(member.id)??{},
      area:room.started?room.peers.get(member.id)?.area:undefined}))}
      : {control:room.controls.get(me)??{},teacherPresent:online('teacher')})};
}

export async function classroomStudio(db:ClassroomDatabase, actor:ClassroomActor,classId:string,body:unknown) {
  const input=body as Record<string,any>;
  if (!input || input.version!==1 || typeof input!=='object' || !['pulse','take','leave','start','end','group','ungroup','control','decline','media','share','unshare','download'].includes(input.action)) invalid();
  const owner=actor.role==='teacher';
  if (!owner && actor.role!=='learner') throw classroomUnavailable();
  if (!owner && ['start','end','control','group','ungroup'].includes(input.action)) throw classroomUnavailable();
  classroomId(input.device);
  const response=await db.transaction(async tx=>{
    await scopedClassroom(tx,actor,classId,['group','ungroup','share','unshare'].includes(input.action));
    const me=owner?'teacher':(await enrollment(tx,classId,actor)).id;
    const students=owner?await tx.$queryRaw<Member[]>`SELECT e.id,e.learner_name AS name,e.learner_photo AS photo,e.device
      FROM classroom_enrollments e WHERE e.classroom_id=${classId}::uuid AND e.status='active'
      AND e.revoked_at IS NULL AND (${enrollmentAuthority}) ORDER BY e.learner_name,e.id LIMIT 500`:[];
    const peer=rooms.get(classId)?.peers.get(me);
    if (peer && Date.now()-peer.at<=lease && peer.device!==input.device &&
        !['take','leave','pulse'].includes(input.action)) conflict();
    if (input.action==='control' && input.command==='open' && !['library','assignments'].includes(input.destination)) {
      const ids=audience(input.ids,students);
      const [available]=await tx.$queryRaw<{n:number}[]>`SELECT count(*)::int AS n FROM assignments a
        JOIN classroom_enrollments e ON e.classroom_id=a.classroom_id
        WHERE a.classroom_id=${classId}::uuid AND a.id=${classroomId(input.destination)}::uuid
        AND e.id::text IN (${Prisma.join(ids)}) AND a.lifecycle_state<>'archived' AND (${releasedForEnrollment})`;
      if (available.n!==ids.length) conflict();
    }
    const saved=owner?await groups(tx,classId,input,students):{};
    const drops=await exchange(tx,classId,me,input,students);
    return {students,saved,drops,me};
  });
  const {students,saved,drops,me}=response;
  return {...classEnvelope(actor),classId,...saved,...drops,...updateClassroomSession(classId,me,input,students)};
}

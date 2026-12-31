// Run after compiling tsconfig.worktree.json. No database writes or network listeners.
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {updateClassroomSession,endStudio}=require('../upstream/backend/dist-worktree/src/classroom/classroom-studio');

function classroom(t) {
  const id=randomUUID();
  t.after(()=>endStudio(id));
  const learners=[randomUUID(),randomUUID()];
  const roster=learners.map(id=>({id}));
  const devices=new Map(['teacher',...learners].map(person=>[person,randomUUID()]));
  let now=Date.now();
  const update=(person,action='pulse',details={})=>updateClassroomSession(id,person,
    {action,device:devices.get(person),...details},person==='teacher'?roster:[],now);
  for (const learner of learners) update(learner);
  const {session}=update('teacher','start');
  const control=(command,ids)=>update('teacher','control',{command,ids,session});
  return {learners,devices,session,update,control,advance:ms=>{now+=ms;}};
}

test('individual control, decline and content cues remain scoped to the selected student',t=>{
  const {learners:[first,second],control,session,update}=classroom(t);
  for (const command of ['pause','mute','request']) control(command,[first]);
  const mine=update(first);
  assert.ok(mine.control.muted && mine.control.paused && mine.control.request);
  assert.equal(mine.students,undefined);
  assert.deepEqual(update(second).control,{});
  assert.throws(()=>update(second,'decline',{request:mine.control.request,session}));
  update(first,'decline',{request:mine.control.request,session});
  const report=update('teacher');
  assert.equal(report.students[0].declined,true);
  assert.equal(report.students[1].declined,undefined);
  update('teacher','control',{command:'open',destination:'library',ids:[first],session});
  assert.equal(update(first).control.destination,'library');
  assert.deepEqual(update(second).control,{});
  assert.throws(()=>control('mute',[randomUUID()]));
  assert.throws(()=>update(first,'control',{command:'mute',session,ids:[second]}));
});
test('end releases everyone and prevents stale classroom commands',t=>{
  const {learners,control,update}=classroom(t);
  control('pause',learners);
  for(const id of learners) assert.equal(update(id).control.paused,true);
  update('teacher','end');
  for(const id of learners) assert.deepEqual(update(id).control,{});
  assert.throws(()=>control('pause',learners));
});
test('group screen actions preserve pending consent and existing presentations in both directions',t=>{
  const {learners:[first,second],session,control,update}=classroom(t);
  const ids=[first,second];
  control('request',ids);
  const pending=update(first).control.request;
  control('request',ids);
  assert.equal(update(first).control.request,pending);
  update(first,'decline',{session,request:pending});
  const media=(sender,id)=>update(sender,'media',{session,signals:[
    {id,type:'offer',call:randomUUID(),sdp:'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n'}
  ]});
  media('teacher',first);
  media(second,second);
  control('request',ids);
  assert.equal(update(first).control.request,undefined);
  assert.equal(update(second).control.request,undefined);
  control('hide',ids);
  const remaining=update('teacher').calls;
  assert.equal(remaining.length,1);
  assert.equal(remaining[0].id,first);
  assert.equal(remaining[0].outgoing,true);
  assert.throws(()=>update('teacher','end',{session:session-1}));
  assert.equal(update('teacher').session,session);
});

test('a reload replaces its own lease only, other devices require an explicit handoff',t=>{
  const {learners,devices,control,session,update}=classroom(t);
  control('mute',learners);
  const old=devices.get('teacher');
  const device=randomUUID();
  assert.equal(update('teacher','pulse',{device}).elsewhere,true);
  assert.equal(update('teacher','pulse',{device,previous:old}).session,session);
  update('teacher','leave');
  assert.equal(update(learners[0]).control.muted,true);
  assert.equal(update('teacher').elsewhere,true);
  update('teacher','take');
  assert.equal(update(learners[0]).session,0);
  assert.deepEqual(update(learners[0]).control,{});
});
test('expired teacher lease releases controls and hidden sections add no activity time',t=>{
  const {learners:[first],control,advance,update}=classroom(t);
  control('pause',[first]);
  update(first,'pulse',{area:'Library'});
  advance(2000);
  update(first,'pulse',{visible:false,area:'Library'});
  advance(12000);
  update(first);
  assert.equal(update('teacher').students[0].usage.Library,2000);
  advance(15000);update(first);
  advance(12000);
  assert.deepEqual(update(first).control,{});
  assert.equal(update(first).session,0);
});

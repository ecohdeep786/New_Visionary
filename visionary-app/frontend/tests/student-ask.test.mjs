import test, {after,before} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {screenRoot,screenServer} from './helpers/reactScreen.mjs';
import {
  askHistory, askTitle, completeTurns, deleteAskThread, newAskThread, readAskThread,
  startAskTurn, updateAskTurn, writeAskThread,
} from '../src/lib/askThreads.js';
import {readAskHandoff,saveAskHandoff} from '../src/lib/askHandoff.js';
import {askCopy} from '../src/lib/askCopy.js';
import {restoreLesson} from '../src/services/teacherLessonHistory.js';

const scope={accountId:'sample',workspaceId:'personal'};
function storage() {
  const map=new Map();
  return {get length(){return map.size;},key:i=>[...map.keys()][i],getItem:k=>map.get(k)??null,
    setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
}
const pair=(thread,text,reply)=>updateAskTurn(startAskTurn(thread,text).thread,'complete',reply);

test('Ask stores and reopens real messages and unsent drafts in only the originating scope',()=>{
  const db=storage();
  const first={...pair(newAskThread('curriculum=biology'),'Explain cells','Cells have membranes.'),draft:'What about plants?'};
  assert.equal(askTitle(first),'Explain cells');
  const saved=writeAskThread(scope,first,db);
  const opened=readAskThread(scope,first.id,db);
  assert.deepEqual(opened,{...first,...saved});
  assert.equal(askHistory(scope,db).rows[0].draft,true);
  for(const other of [{...scope,workspaceId:'another'},{...scope,accountId:'someone'},{}]){
    assert.equal(readAskThread(other,first.id,db),null);
    assert.deepEqual(askHistory(other,db).rows,[]);
    assert.equal(deleteAskThread(other,opened,db),false);
  }
  const newer=pair(opened,'What is a cell wall?','A protective layer.');
  assert.equal(writeAskThread(scope,newer,db).revision,2);
  assert.equal(writeAskThread(scope,opened,db).issue,'conflict');
  assert.equal(deleteAskThread(scope,opened,db),false);
  assert.equal(readAskThread(scope,first.id,db).messages.length,4);
  assert.equal(deleteAskThread(scope,askHistory(scope,db).rows[0],db),true);
  assert.equal(askHistory(scope,db).rows.length,0);
});

test('A partial reply survives reload as stopped and retries the same turn exactly once',()=>{
  const db=storage();
  const first=pair(newAskThread(),'A','B');
  const next=startAskTurn(first,'C');
  const partial=updateAskTurn(next.thread,'streaming','D…');
  assert.equal(startAskTurn(partial,'new'),null);
  writeAskThread(scope,partial,db);
  const interrupted=readAskThread(scope,first.id,db);
  assert.equal(interrupted.messages.at(-1).status,'stopped');
  assert.equal(interrupted.messages.at(-1).content,'D…');
  const retry=startAskTurn(interrupted,'',true);
  assert.deepEqual(retry.request,next.request);
  const failed=updateAskTurn(retry.thread,'failed','D…','Sample error');
  assert.equal(failed.messages.at(-1).error,'Sample error');
  assert.deepEqual(completeTurns(failed.messages),completeTurns(first.messages));
  assert.equal(updateAskTurn(failed,'complete','late'),failed);
  assert.equal(startAskTurn(failed,'X'.repeat(12001)),null);
  assert.equal(startAskTurn(failed,'   '),null);
  assert.equal(startAskTurn({...first,draft:'Unsent'},'Earlier').thread.draft,'Unsent');
});

test('Blocked storage and malformed data never replace older work or create phantom saved records',()=>{
  const db=storage();
  const thread=pair(newAskThread(),'A','B');
  writeAskThread(scope,thread,db);
  db.setItem(db.key(0),'{broken');
  assert.equal(readAskThread(scope,thread.id,db),null);
  assert.deepEqual(askHistory(scope,db),{rows:[],issue:true});
  assert.equal(writeAskThread(scope,thread,db).issue,'storage');
  assert.equal(db.getItem(db.key(0)),'{broken');
  const full=storage();
  full.setItem=()=>{throw Error('Quota exceeded');};
  assert.equal(writeAskThread(scope,thread,full).issue,'storage');
  assert.equal(writeAskThread({},thread,full).issue,'storage');
});

test('Build receives only completed turns under an opaque, tab-local, expiring reference',()=>{
  const db=storage();
  const thread=pair(newAskThread(),'Test idea','Try this');
  const input={...scope,threadId:thread.id,title:askTitle(thread),locale:'bn',subject:'Science',nodeKey:'chapter',
    messages:completeTurns(thread.messages),draft:'Do not transfer'};
  const key=saveAskHandoff(input,db);
  assert.ok(key && !key.includes('idea'));
  const read=readAskHandoff({...scope,key},db);
  assert.deepEqual(read.messages,input.messages);
  assert.equal(read.threadId,thread.id);
  assert.equal(read.locale,'bn');
  assert.equal(read.draft,undefined);
  assert.equal(readAskHandoff({...scope,key,workspaceId:'other'},db),null);
  assert.equal(readAskHandoff({...scope,key,accountId:'other'},db),null);
  assert.equal(readAskHandoff({...scope,key},storage()),null);
  const record=db.key(0);
  db.setItem(record,JSON.stringify({...JSON.parse(db.getItem(record)),expiresAt:1}));
  assert.equal(readAskHandoff({...scope,key},db),null);
  assert.equal(db.length,0);
});

let server,useAskConversation,AskAnswer;
before(async()=>{
  server=await screenServer({
    'services/studentAgent.js':'export const streamAsk=(...args)=>window.stream(...args);',
    'components/student/StudentLive.jsx':'export function useStudentLive(opts){window.surface=opts;return window.live;}',
  });
  ({useAskConversation}=await server.ssrLoadModule('/src/hooks/useAskConversation.js'));
  ({default:AskAnswer}=await server.ssrLoadModule('/src/components/student/AskAnswer.jsx'));
});
after(()=>server?.close());

test('Markdown renders code, tables, equations and lists without activating raw HTML or remote images',()=>{
  const answer=['# Lab','- First','- Second','','|Item|Count|','|---|---|','|A|2|','',
    'Use \\(x^2\\) and $y$.','','~~~js','console.log("value")','~~~','',
    '![alt](https://example.invalid/image.png)','<script>test</script>'].join('\n');
  const html=renderToStaticMarkup(createElement(AskAnswer,{content:answer,t:askCopy('en')}));
  for(const expected of ['<table>','<li>First</li>','katex','Copy code','console.log'])assert.ok(html.includes(expected),expected);
  assert.doesNotMatch(html,/<script|<img|example\.invalid/);
});

test('An open teacher plan adopts a newer restored revision only while clean',async t=>{
  const root=screenRoot(t);
  const db=window.localStorage=storage();
  window.live={open:false};
  const {id}=newAskThread('plan=1');
  let active;
  function Harness({initial}){
    active=useAskConversation({...scope,initial,locale:'en',t:askCopy('en'),onStarted(){},onSend(){}});
    return null;
  }
  function open(revision,draft) {
    restoreLesson(db,scope,{id,revision,snapshot:{draft,updatedAt:Date.now(),messages:[]}});
    root.render(createElement(Harness,{initial:readAskThread(scope,id,db)}));
  }
  await act(async()=>open(1,'First version'));
  await act(async()=>open(2,'Edited on another device'));
  assert.equal(active.thread.draft,'Edited on another device');
  await act(async()=>{active.edit('Continue');assert.equal(active.save(),true);});
  assert.equal(readAskThread(scope,id,db).draft,'Continue');
  const saved=readAskThread(scope,id,db);
  restoreLesson(db,scope,{id,revision:3,snapshot:{draft:saved.draft,updatedAt:saved.updatedAt,messages:[]}});
  await act(async()=>{active.edit('Unsaved typing');open(4,'Newer saved version');});
  assert.equal(active.thread.draft,'Unsaved typing');
  await act(async()=>{assert.equal(active.save(),false);});
  assert.equal(active.issue,'conflict');
  assert.equal(readAskThread(scope,id,db).draft,'Newer saved version');
});

test('One hook handles text, a streamed spoken follow-up, cancellation, late arrival and retry',async t=>{
  const root=screenRoot(t);
  const initial=newAskThread();
  window.localStorage=storage();
  window.live={open:false};
  const calls=[];
  window.stream=(input,options)=>new Promise((resolve,reject)=>calls.push({input,options,resolve,reject}));
  let active;
  function Harness(){
    active=useAskConversation({...scope,initial,context:'A verified topic',locale:'en',t:askCopy('en'),onStarted(){},onSend(){}});
    return null;
  }
  await act(async()=>root.render(createElement(Harness)));
  await act(async()=>{active.edit('One');active.send();});
  assert.equal(window.surface.contextKey,'ask:'+initial.id);
  assert.equal(window.surface.direct,true);
  assert.equal(calls[0].options.accountId,scope.accountId);
  assert.equal(calls[0].options.workspaceId,scope.workspaceId);
  assert.equal(calls[0].input.context,'A verified topic');
  await act(async()=>calls[0].options.onDelta('Part'));
  assert.equal(active.thread.messages.at(-1).content,'Part');
  await act(async()=>calls[0].resolve('Part one'));
  const controller=new AbortController();
  let spoken;
  await act(async()=>{
    active.edit('Unsent');
    spoken=window.surface.onTurn('Spoken two',{spoken:true,signal:controller.signal});
  });
  assert.equal(active.thread.draft,'Unsent');
  assert.deepEqual(calls[1].input.messages.map(m=>m.content),['One','Part one','Spoken two']);
  await act(async()=>controller.abort());
  assert.ok(calls[1].options.signal.aborted);
  await act(async()=>active.retry());
  assert.deepEqual(calls[2].input.messages,calls[1].input.messages);
  await act(async()=>{calls[1].options.onDelta('stale');calls[1].resolve('late');await spoken;});
  assert.equal(active.thread.messages.at(-1).content,'');
  await act(async()=>calls[2].reject(new Error('A readable error')));
  assert.equal(active.thread.messages.at(-1).error,'A readable error');
  await act(async()=>active.retry());
  await act(async()=>calls[3].resolve('Done'));
  assert.equal(active.thread.messages.length,4);
  assert.equal(readAskThread(scope,initial.id).messages.at(-1).content,'Done');
  assert.equal(active.thread.draft,'Unsent');
  const beforeOpen=readAskThread(scope,initial.id).revision;
  await act(async()=>{active.save();});
  assert.equal(readAskThread(scope,initial.id).revision,beforeOpen,'Opening history leaves saved turns unchanged');
});

test('a trolley link resolves only for the requested verified Physics subject',async()=>{
  const {subjectExample}=await import('../src/lib/chapterExamples.js');
  const {requestedCurriculum,exampleParams,examplePath}=await import('../src/lib/curriculumLinks.js');
  const params=new URLSearchParams('curriculum=abc:subject:physics&explore=1&lab=trolley');
  const id=requestedCurriculum(params);
  const node={id,kind:'subject',title:'Physics'};
  const data={node,status:'ready',trail:[node],source:{medium:'en'}};
  const {lab}=exampleParams(params);
  assert.equal(subjectExample(data,id,lab).model,'trolley');
  const learn=new URL(examplePath('learn',id,{lab}),'http://student.localhost:5197');
  assert.equal(learn.pathname,'/dashboard/learn');
  assert.equal(subjectExample(data,learn.searchParams.get('node'),exampleParams(learn.searchParams).lab).model,'trolley');
  assert.equal(subjectExample(data,id),null);
  assert.equal(subjectExample({...data,status:'unavailable'},id,lab),null);
  assert.equal(subjectExample(data,'another',lab),null);
  assert.equal(subjectExample({...data,node:{...node,title:'English'}},id,lab),null);
});

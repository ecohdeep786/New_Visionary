import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askHistory, deleteAskThread, newAskThread, readAskThread, recordKey, writeAskThread } from '../src/lib/askThreads.js';
import { planDraft } from '../src/lib/teacherTools.js';
import { acknowledgeLesson, lessonOutbox, pendingLesson, restoreLesson } from '../src/services/teacherLessonHistory.js';

const scope={accountId:'teacher',workspaceId:'personal'};
function storage() {
  const data=new Map();
  return {get length(){return data.size;},key:i=>[...data.keys()][i],
    getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
}
function draft(db) {
  const thread={...newAskThread('plan=1'),draft:'Light and shadows'};
  const {id}=thread;
  writeAskThread(scope,thread,db);
  return {key:recordKey(scope,id),id};
}

test('An unreadable record cannot hide a subsequent valid plan or chat',()=>{
  const db=storage();
  const corrupt=draft(db);
  db.setItem(corrupt.key,'{');
  const plan=draft(db);
  const chat=newAskThread();
  writeAskThread(scope,{...chat,draft:'Personal note'},db);
  const {rows,issue}=askHistory(scope,db);
  assert.equal(issue,true);
  assert.deepEqual(new Set(rows.map(row=>row.id)),new Set([plan.id,chat.id]));
});

test('Only private plans in the selected workspace enter the outbox, with no local identity fields',()=>{
  const db=storage();
  const {key,id}=draft(db);
  writeAskThread(scope,{...newAskThread(),draft:'General question'},db);
  for (const other of [{...scope,accountId:'other'},{...scope,workspaceId:'other'}]) {
    writeAskThread(other,{...newAskThread('plan=1'),draft:'Other plan'},db);
  }
  const pending=lessonOutbox(db,scope).map(key=>pendingLesson(db,key)).filter(Boolean);
  assert.equal(pending.length,1);
  const [sent]=pending;
  assert.deepEqual(sent.body,{id,base:0,snapshot:{draft:'Light and shadows',messages:[],updatedAt:readAskThread(scope,id,db).updatedAt}});
  acknowledgeLesson(db,key,sent,{id,revision:1});
  assert.equal(pendingLesson(db,key),null);
});

test('Remote restore is idempotent and cannot overwrite edits or resurrect a pending deletion',()=>{
  const db=storage();
  const {key,id}=draft(db);
  const item={id,revision:1,snapshot:pendingLesson(db,key).body.snapshot};
  const other=storage();
  assert.equal(restoreLesson(other,scope,item),true);
  assert.equal(restoreLesson(other,scope,item),false);
  assert.deepEqual(readAskThread(scope,id,other),readAskThread(scope,id,db));
  assert.equal(restoreLesson(db,scope,item),false);
  assert.equal(pendingLesson(db,key),null);
  const row=askHistory(scope,other).rows[0];
  writeAskThread(scope,{...readAskThread(scope,id,other),draft:'Rays'},other);
  assert.equal(deleteAskThread(scope,row,other),false);
  const newer={...item,revision:2,snapshot:{...item.snapshot,draft:'Angles'}};
  assert.equal(restoreLesson(other,scope,newer),false);
  assert.equal(readAskThread(scope,id,other).draft,'Rays');
  assert.equal(deleteAskThread(scope,askHistory(scope,other).rows[0],other),true);
  assert.deepEqual(askHistory(scope,other),{rows:[],issue:false});
  assert.equal(restoreLesson(other,scope,newer),false);
  const deletion=pendingLesson(other,key);
  assert.deepEqual(deletion.body,{id,base:1,snapshot:null});
  assert.equal(restoreLesson(db,scope,{id,revision:2,snapshot:null}),true);
  assert.equal(readAskThread(scope,id,db),null);
});

test('An edit made during a save survives acknowledgement and resumes at the new server revision',()=>{
  const db=storage();
  const {key,id}=draft(db);
  const sent=pendingLesson(db,key);
  writeAskThread(scope,{...readAskThread(scope,id,db),draft:'New title'},db);
  acknowledgeLesson(db,key,sent,{id,revision:1});
  const later=pendingLesson(db,key);
  assert.equal(later.body.base,1);
  assert.equal(later.body.snapshot.draft,'New title');
  deleteAskThread(scope,askHistory(scope,db).rows[0],db);
  acknowledgeLesson(db,key,later,{id,revision:2});
  const deletion=pendingLesson(db,key);
  assert.equal(deletion.body.base,2);
  acknowledgeLesson(db,key,deletion,{id,revision:3});
  assert.equal(db.length,0);
});

test('Clearing an unsent draft hides it and preserves the next revision if typing continues',()=>{
  const db=storage();
  const {key,id}=draft(db);
  writeAskThread(scope,{...readAskThread(scope,id,db),draft:''},db);
  assert.equal(askHistory(scope,db).rows.length,0);
  const cleared=pendingLesson(db,key);
  assert.equal(cleared.body.snapshot.draft,'');
  acknowledgeLesson(db,key,cleared,{id,revision:1});
  writeAskThread(scope,{...readAskThread(scope,id,db),draft:'New title'},db);
  assert.equal(pendingLesson(db,key).body.base,1);
  assert.equal(askHistory(scope,db).rows[0].title,'New title');
});

test('Prepare rejects unavailable replies, stale selections and unrelated accounts',()=>{
  const db=storage();
  const {id}=draft(db);
  const params=new URLSearchParams({planDraft:id,reply:'1',at:String(readAskThread(scope,id,db).updatedAt)});
  assert.equal(planDraft(scope,params,db),null);
  assert.equal(planDraft({...scope,accountId:'other'},params,db),null);
  params.set('at','1');
  assert.equal(planDraft(scope,params,db),null);
});

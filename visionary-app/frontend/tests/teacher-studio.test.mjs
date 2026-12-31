import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askTitle, readAskThread, startAskTurn } from '../src/lib/askThreads.js';
import { teacherAction, teacherContext, saveLiveLesson } from '../src/lib/teacherTools.js';

test('Teacher Live passes only route categories and allows only product destinations',()=>{
  const {area,destinations}=teacherContext({pathname:'/dashboard/class/private',search:'?name=private'});
  assert.equal(area,'classes');
  assert.ok(destinations.includes('prepare') && destinations.includes('learners'));
  assert.ok(!JSON.stringify(destinations).includes('private'));
  const navigate=target=>teacherAction({version:1,plan:{action:'navigate',target,reply:'Open'}});
  for (const value of ['../admin','https://example.org','constructor','classes?class=private',7]) {
    assert.equal(navigate(value),null);
  }
  assert.equal(navigate('review').to,'/dashboard/classes?view=review');
  for (const action of ['publish','grade','approve','invite','remove']) {
    assert.equal(teacherAction({version:1,plan:{action,reply:'x'}}),null);
  }
});

test('Private lesson handoff preserves exactly one pair, workspace scope and follow-up context',()=>{
  const store=new Map();
  const storage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  const scope={accountId:'teacher',workspaceId:'personal'};
  const request='Prepare a private 15 minute lesson plan on simple electric circuits for class 8.';
  const excerpt='## Simple Electric Circuits\n\n- Show a battery, bulb and two wires.';
  const id=saveLiveLesson(scope,request,excerpt,storage);
  assert.ok(id);
  assert.equal(store.size,1);
  for (const other of [{...scope,accountId:'other'},{...scope,workspaceId:'other'}]) {
    assert.equal(readAskThread(other,id,storage),null);
  }
  const thread=readAskThread(scope,id,storage);
  assert.equal(thread.lesson,'plan=1');
  assert.equal(askTitle(thread),'Simple Electric Circuits');
  const next=startAskTurn(thread,'Add a quick quiz.');
  assert.deepEqual(next.request.map(turn=>turn.content),[request,excerpt,'Add a quick quiz.']);
  assert.equal(saveLiveLesson(scope,request,excerpt,{getItem(){ throw Error(); }}),null);
});

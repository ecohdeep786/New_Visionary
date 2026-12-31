import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askTitle, readAskThread, startAskTurn } from '../src/lib/askThreads.js';
import { teacherAction, teacherContext, saveLiveLesson, planDraft } from '../src/lib/teacherTools.js';
import { projectBuildLink } from '../src/lib/projectBuildLink.js';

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
  assert.deepEqual(teacherAction({version:1,plan:{action:'overview'}}),{action:'overview'});
  assert.equal(teacherAction({version:1,plan:{action:'overview',target:'other'}}),null);
  assert.equal(teacherAction({version:1,plan:{action:'overview',workspaceId:'other'}}),null);
  assert.equal(teacherAction({version:1,plan:{action:'lesson'}}),null);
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
  const selection=new URLSearchParams({planDraft:id,at:String(thread.updatedAt),reply:'1'});
  assert.deepEqual(planDraft(scope,selection,storage),{title:'Simple Electric Circuits',instructions:'- Show a battery, bulb and two wires.'});
  assert.equal(planDraft({...scope,workspaceId:'other'},selection,storage),null);
  selection.set('at',String(thread.updatedAt+1));
  assert.equal(planDraft(scope,selection,storage),null);
  const next=startAskTurn(thread,'Add a quick quiz.');
  assert.deepEqual(next.request.map(turn=>turn.content),[request,excerpt,'Add a quick quiz.']);
  assert.equal(saveLiveLesson(scope,request,excerpt,{getItem(){ throw Error(); }}),null);
});

test('Projects opens the exact saved app without a device draft, only for an authorized teacher editor',()=>{
  const account={id:'teacher',identity:'teacher'};
  const ctx={personId:account.id,role:'teacher',workspaceId:'private'};
  const active={id:ctx.workspaceId,role:'OWNER',isPersonal:true};
  const workspace={ctx,active,status:'ready'};
  const id='62088211-8c40-4e94-a7fd-a88cfe247c8a';
  const content={buildFiles:{'index.html':'<p>Simple Circuit</p>'}};
  const guided={build:{version:1,kind:'circuit',title:'Circuit',description:'Lights',
    values:[9,3],items:[],color:'blue',dark:false,reset:true}};
  const link=(data,scope=workspace,capabilities={edit:true},owner=account)=>
    projectBuildLink(scope,owner,id,capabilities,data);
  assert.equal(link(content),'/dashboard/build?buildApp='+id);
  assert.equal(link(guided),'/dashboard/build?app='+id);
  for (const item of [content,guided]) {
    assert.equal(link(item,workspace,{}),null);
    assert.equal(link(item,workspace,{edit:false}),null);
    assert.equal(link(item,workspace,{edit:true},{...account,id:'other'}),null);
    for (const change of [{stale:true},{selectionLost:true},{status:'pending'},
      {active:{...active,id:'other'}},{active:{...active,isPersonal:false}},{active:{...active,role:'MEMBER'}}]) {
      assert.equal(link(item,{...workspace,...change}),null);
    }
  }
  assert.equal(link({buildFiles:{'index.html':' '}}),null);
  assert.equal(link({buildFiles:{...content.buildFiles,'unrelated.txt':'x'}}),null);
  assert.equal(link({build:{...guided.build,kind:'invalid'}}),null);
});

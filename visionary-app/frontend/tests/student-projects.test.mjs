import test from 'node:test';
import assert from 'node:assert/strict';
import { blueprints, planSketch, sketchDocument, validSketch } from '../src/lib/buildSketch.js';
import { studentProjects, saveBuildProject, openBuildProject } from '../src/services/studentProjects.js';
import { exampleContent } from '../src/lib/chapterExamples.js';
import { compileFormula } from '../src/lib/buildFormula.js';

test('every supported plan produces valid editable data and a meaningful check', () => {
  for(const [kind,[label]] of Object.entries(blueprints)) {
    const result=planSketch(label);
    assert.equal(result.spec?.kind,kind);
    assert.equal(validSketch(result.spec),true);
    assert.equal(validSketch({...result.spec,kind:'unknown'}),false);
    assert.equal(validSketch({...result.spec,color:'url(test)'}),false);
    assert.ok(planSketch('please do something else',{previous:result.spec}).question);
  }
  assert.ok(planSketch('make it cool').question);
});

test('lesson plans and clarification use the current authorized example',()=>{
  const lesson=exampleContent('plates','en');
  const context={model:'plates',topic:'Electrostatic Potential and Capacitance',lesson};
  const lab=planSketch('Make something for this lesson',context).spec;
  assert.equal(lab.kind,'capacitor');
  const cards=planSketch('quiz me on this chapter',context).spec;
  assert.ok(cards.items.some(([question,answer])=>question===lesson.question && answer.includes(lesson.why)));
  assert.ok(planSketch('Set voltage to 110',{previous:lab}).question);
  const next=planSketch('Make it green and add a reset button. Increase the voltage to 9',{previous:lab}).spec;
  assert.equal(next.color,'green');
  assert.equal(next.reset,true);
  assert.deepEqual(next.values,[100,2,9]);
  assert.equal(lab.color,'blue');
  assert.deepEqual(lab.values,[100,2,6]);
  const tasks=planSketch('Add a task to review physics',{previous:planSketch('make a planner',context).spec}).spec;
  assert.deepEqual(tasks.items.at(-1),['review physics','Task']);
});

test('student data is inert in both preview and standalone files',()=>{
  const spec=planSketch('Make a calculator').spec;
  const html=sketchDocument({...spec,title:'</script><img src="test">',description:'A & B'},'/* reviewed runtime */');
  assert.equal(html.includes('<img'),false);
  assert.ok(html.includes('default-src \'none\''));
  assert.ok(html.includes('\\u003c/script\\u003e'));
  assert.throws(()=>sketchDocument({...spec,extra:'invalid'},''));
});

test('custom formulas preserve precedence and are restricted to named inputs and arithmetic',()=>{
  const request=planSketch('Please create a calculator where distance equals speed times time');
  assert.deepEqual(compileFormula(request.spec.formula),{result:'distance',names:['speed','time'],program:[{input:0},{input:1},'*']});
  const next=planSketch('Try cost = (price + tax) * quantity - discount',{previous:request.spec});
  assert.deepEqual(compileFormula(next.spec.formula).program,[{input:0},{input:1},'+',{input:2},'*',{input:3},'-']);
  assert.match(planSketch('Build a Fahrenheit to Celsius converter').spec.formula,/Celsius =/);
  assert.ok(planSketch('Use distance = speed *').question);
  for(const value of ['x = x + 2','x = sqrt(100)','x = y.constructor','x = 7','x = 2 + ((y)', 'x = 1 / y; alert()'])
    assert.equal(compileFormula(value),null);
});

const memory=()=>{
  const entries=new Map();
  return {get length(){return entries.size;},getItem:key=>entries.get(key),setItem:(key,value)=>entries.set(key,value),
    key:i=>[...entries.keys()][i],removeItem:key=>entries.delete(key)};
};

test('device drafts resume, retain previous changes, isolate account and workspace, and detect stale saves',()=>{
  const storage=memory();
  const scope={personId:'p1',workspaceId:'w1'};
  const book=studentProjects(scope,storage);
  const old=book.save({id:crypto.randomUUID(),revision:0,spec:planSketch('counter').spec,history:['Make a counter']});
  assert.equal(studentProjects(scope,storage).get(old.id).spec.kind,'counter');
  const next=book.save({...old,history:[...old.history,'Make it red'],spec:planSketch('red',{previous:old.spec}).spec});
  assert.equal(studentProjects(scope,storage).list().length,1);
  assert.equal(studentProjects(scope,storage).get(old.id).spec.color,'red');
  assert.deepEqual(studentProjects(scope,storage).get(old.id).history,['Make a counter','Make it red']);
  assert.throws(()=>book.save(old),/changed/);
  assert.equal(studentProjects({...scope,personId:'p2'},storage).list().length,0);
  assert.equal(studentProjects({...scope,workspaceId:'w2'},storage).get(old.id),null);
  book.remove(next);
  assert.deepEqual(book.list(),[]);
});

test('workspace export keeps the editable source, excludes private context, and requires exact revisions',async()=>{
  const spec=planSketch('trolley simulator').spec;
  const id=crypto.randomUUID();
  const item={id,kind:'project'};
  const result={item,revision:2,capabilities:{edit:true},content:{build:spec,notes:'Keep this'}};
  const client={
    async appCreate(app,title,content){
      assert.equal(app,'projects'); assert.equal(title,spec.title);
      assert.doesNotMatch(JSON.stringify(content),/private note/);
      return {...result,content};
    },
    async detail(){return result;},
    async save(key,content,revision){
      assert.equal(key,id);
      assert.equal(content.notes,'Keep this');
      assert.equal(revision,2);
      return {...result,revision:3,content};
    },
  };
  assert.equal((await saveBuildProject(client,{spec,history:['private note'],origin:{title:'private note'}})).item.id,id);
  await assert.rejects(()=>saveBuildProject(client,{spec,remote:{id,revision:1}}),{code:'revision_conflict'});
  const changed=planSketch('Make it purple',{previous:spec}).spec;
  assert.equal((await saveBuildProject(client,{spec:changed,remote:{id,revision:2}})).content.build.color,'purple');
  await assert.rejects(()=>openBuildProject({...client,detail:async()=>({...result,capabilities:{edit:false}})},id));
});

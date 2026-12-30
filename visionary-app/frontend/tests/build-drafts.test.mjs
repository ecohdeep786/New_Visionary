import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDrafts, buildInput, hasIndex, matchingBuild, newBuild, readBuildApp, reviewBuildFiles, runBuildTurn, sameFiles, saveBuildApp } from '../src/services/buildDrafts.js';

const scope={personId:'learner',workspaceId:'class'};
const files={'index.html':'<title>Orbital lab</title><button>Run</button>','main.js':'let speed = 1;'};
const checked=[{click:'button',expect:'Running'}];
const handoff={threadId:crypto.randomUUID(),subject:'Physics',nodeKey:'unit:1',locale:'hi',title:'Private question',messages:[
  {role:'user',content:'How does gravity work?'},{role:'assistant',content:'Consider a planet.'},
]};
const initial=()=>newBuild({title:'My project',locale:'en',handoff,origin:{title:'Lesson',to:'/dashboard/learn?node=physics'}});
function memory(){
  const entries=new Map();
  return {
    get length(){return entries.size;},key:i=>[...entries.keys()][i],
    getItem:key=>entries.get(key)||null,setItem:(key,text)=>entries.set(key,text),removeItem:key=>entries.delete(key),
  };
}
function session(seed=initial()){
  const storage=memory(), store=buildDrafts(scope,storage);
  let project=seed;
  const patch=changes=>{project=store.save({...project,...changes});};
  return {
    get project(){return project;},patch,store,storage,
    send: (runner,extra={})=>runBuildTurn({project,runner,patch,signal:new AbortController().signal,
      text:'Build a simulator',context:'Current lesson: Elements',accountId:scope.personId,workspaceId:scope.workspaceId,...extra}),
  };
}
test('Build keeps the scoped Ask history and lesson context through a conversation with verified files',async()=>{
  const state=session();
  const reply=await state.send(async(input,options)=>{
    assert.equal(options.workspaceId,scope.workspaceId);
    assert.equal(options.accountId,scope.personId);
    assert.equal(input.locale,'hi');
    assert.deepEqual(input.messages.slice(0,2),handoff.messages);
    assert.match(input.context,/Elements.*\n.*Physics/);
    options.onProgress('Make an orbit');
    options.onProgress('Make an orbit');
    options.onFiles(files,checked,'Done');
    assert.equal(state.store.get(state.project.id).status,'stopped');
    assert.equal(state.project.preview,null);
    return {files,reply:'Done',verified:true};
  });
  assert.equal(reply,'Done');
  const saved=state.store.get(state.project.id);
  assert.equal(saved.title,'Orbital lab');
  assert.deepEqual(saved.preview,files);
  assert.deepEqual(saved.messages.at(-1).progress,['Make an orbit']);
  assert.equal(saved.checkpoint,null);
  assert.equal(state.store.list().length,1);
  assert.deepEqual(buildDrafts({...scope,workspaceId:'elsewhere'},state.storage).list(),[]);
  assert.equal(buildDrafts({...scope,personId:'other'},state.storage).get(saved.id),null);
  await state.send(async input=>{
    assert.deepEqual(input.files,files);
    assert.equal(input.messages.at(-2).content,'Done');
    assert.equal(input.messages.at(-1).content,'What does Run do?');
    return {files,reply:'It shows the orbit.',verified:false};
  },{text:'What does Run do?'});
  assert.deepEqual(state.project.preview,files);
  assert.throws(()=>state.store.save(saved),{code:'revision_conflict'});
  assert.throws(()=>state.store.remove(saved),{code:'revision_conflict'});
  state.store.remove(state.project);
  assert.deepEqual(state.store.list(),[]);
});

test('Stopping after an edit checkpoints exact checks and resumes validation without applying a second edit',async()=>{
  const state=session({...initial(),files,preview:files});
  const controller=new AbortController();
  const edited={...files,'main.js':'let speed = 2;'};
  let stale;
  await state.send(async(_,options)=>{
    stale=options;
    options.onProgress('Edit speed');
    options.onFiles(edited,checked,'Doubled speed.');
    controller.abort();
    options.onFiles(files);
    return {files,reply:'Stale turn',verified:true};
  },{signal:controller.signal});
  const restored=state.store.get(state.project.id);
  assert.equal(restored.status,'stopped');
  assert.deepEqual(restored.files,edited);
  assert.deepEqual(restored.preview,files);
  assert.equal(restored.messages.length,1);
  const resumed=session(restored.revision?{...restored,revision:0}:restored);
  await reviewBuildFiles({project:resumed.project,signal:new AbortController().signal,patch:resumed.patch,
    check:async(source,signal,assertions)=>{
      assert.deepEqual(assertions,checked);
      assert.equal(signal.aborted,false);
      assert.deepEqual(source,edited);
      return {ok:true};
    }});
  stale.onProgress('Late previous task');
  assert.deepEqual(resumed.project.preview,edited);
  assert.equal(resumed.project.messages.at(-1).content,'Doubled speed.');
  assert.equal(resumed.project.checkpoint,null);
});

test('Failed turns and manual edits retain the working version and errors for retry',async()=>{
  const state=session({...initial(),files,preview:files});
  const attempted={...files,'main.js':'invalid'};
  await state.send(async(_,{onFiles})=>{
    onFiles(attempted,checked,'New code');
    throw Error('No working button.');
  });
  assert.equal(state.project.status,'failed');
  assert.deepEqual(state.project.preview,files);
  assert.deepEqual(state.project.files,attempted);
  await state.send(async input=>{
    assert.equal(input.messages.filter(message=>message.content==='Build a simulator').length,1);
    assert.match(input.context,/No working button/);
    assert.match(input.context,/without repeating/);
    return {files,verified:true,reply:'Fixed.'};
  },{text:'',retry:true});
  assert.equal(state.project.messages.length,2);
  state.patch({files:attempted});
  await reviewBuildFiles({project:state.project,patch:state.patch,signal:new AbortController().signal,
    check:async()=>({ok:false,detail:'Syntax error.'})});
  assert.equal(state.project.error,'Syntax error.');
  assert.deepEqual(state.project.preview,files);
  await assert.rejects(saveBuildApp({},state.project),/Check your files/);
});

test('Unconfirmed, oversized or malformed changes do not replace a verified app',async()=>{
  const state=session({...initial(),files,preview:files});
  const input=buildInput({...state.project,messages:Array.from({length:41},()=>({role:'user',content:'x'.repeat(12010)}))},'a'.repeat(9000));
  assert.equal(input.messages.length,24);
  assert.ok(input.messages.every(row=>row.content.length<=12000));
  assert.ok(input.context.length<=4000);
  assert.equal(hasIndex({'main.js':'a'}),false);
  assert.equal(sameFiles(files,{'index.html':files['index.html']}),false);
  await state.send(async(_,options)=>{
    options.onFiles({'bad/file.js':'abc'});
  });
  assert.equal(state.project.status,'failed');
  assert.deepEqual(state.project.files,files);
  assert.throws(()=>state.patch({files:{'index.html':'x'.repeat(24001)}}),/Invalid project/);
  assert.throws(()=>state.patch({origin:{title:'not a lesson',to:'/dashboard/projects'}}),/Invalid project/);
});

test('Projects round-trip includes only approved files and retains existing project metadata',async()=>{
  const project={...initial(),preview:files,files,messages:[{role:'user',content:'Sensitive prompt'}]};
  const id=crypto.randomUUID();
  const item={kind:'project',id};
  let result;
  const client={
    appCreate:async(app,title,content)=>{
      assert.equal(app,'projects');
      assert.equal(title,project.title);
      assert.deepEqual(content.buildFiles,files);
      assert.doesNotMatch(JSON.stringify(content),/Private question|Sensitive prompt|gravity|Lesson|threadId/);
      result={item,revision:1,capabilities:{edit:true},content:{...content,notes:'Existing note.'}};
      return result;
    },
    detail:async()=>result,
    save:async(key,content,revision)=>{
      assert.equal(key,id);
      assert.equal(content.notes,'Existing note.');
      assert.equal(revision,1);
      return result={item,content,revision:2,capabilities:{edit:true}};
    },
  };
  await saveBuildApp(client,project);
  const remote={id,revision:1};
  assert.equal((await readBuildApp(client,id)).revision,1);
  const state=session(project);
  state.patch({remote});
  assert.deepEqual(matchingBuild(state.store,result).messages,project.messages);
  assert.equal(matchingBuild(buildDrafts({...scope,personId:'other'},state.storage),result),undefined);
  assert.equal(matchingBuild(state.store,{...result,revision:2}),undefined);
  state.patch({files:{...files,'main.js':'unsaved'}});
  assert.equal(matchingBuild(state.store,result),undefined);
  await saveBuildApp(client,{...project,remote});
  await assert.rejects(saveBuildApp(client,{...project,remote}),{code:'revision_conflict'});
  result.capabilities.edit=false;
  await assert.rejects(readBuildApp(client,id),/unavailable/);
  result.capabilities.edit=true;
  result.item.trashedAt='2026-12-01';
  await assert.rejects(readBuildApp(client,id),/unavailable/);
});

test('a spoken question preserves an unrelated draft and a typed submission clears only its own text',async()=>{
  const state=session({...initial(),draft:'A pending edit'});
  const runner=async()=>({files:{},verified:false,reply:'It changes the speed.'});
  await state.send(runner,{spoken:true,text:'Explain the control.'});
  assert.equal(state.project.draft,'A pending edit');
  await state.send(runner,{text:'A pending edit'});
  assert.equal(state.project.draft,'');
});

test('Project copies retain validated runnable files but oversized creates and edits remain local',async()=>{
  const {normalizeProjectContent}=await import('../src/lib/projectFormat.js');
  const saved=normalizeProjectContent({title:'Lab',buildFiles:files});
  assert.deepEqual(saved.buildFiles,files);
  assert.equal(normalizeProjectContent({buildFiles:{...files,'../bad.js':'bad'}}).buildFiles,undefined);
  const large={'index.html':'<p>'+'अ'.repeat(9000)+'</p>'};
  const project={...initial(),files:large,preview:large};
  const id=crypto.randomUUID();
  const client={detail:async()=>({item:{id,kind:'project'},revision:1,content:{buildFiles:files},capabilities:{edit:true}})};
  await assert.rejects(saveBuildApp(client,project),{code:'project_size'});
  await assert.rejects(saveBuildApp(client,{...project,remote:{id,revision:1}}),{code:'project_size'});
});

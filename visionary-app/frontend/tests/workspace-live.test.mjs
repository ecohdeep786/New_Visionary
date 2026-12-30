import test from 'node:test';
import assert from 'node:assert/strict';
import { executeLiveLearning } from '../src/lib/workspaceLive.js';

const user = 'student', workspace = 'personal';
const subject = {id:'sample:subject:physics',kind:'subject',title:'Physics',preferred:true};
const book = {id:'sample:book:main',kind:'book',title:'Class 12 physics'};
const node = {id:'sample:chapter:two',kind:'chapter',title:'Electrostatic Potential and Capacitance'};
const release = {manifestDigest:'edition1'};
const position = {nodeId:node.id,trail:[subject,book,node],title:node.title};
const evidence = () => ({model:'plates',version:release.manifestDigest,step:3,locale:'hi',passed:[0,1,1,3,100]});
const home = {pathname:'/dashboard/home',search:''};
const lesson = {pathname:'/dashboard/learn',search:'?node='+node.id+'&explore=1&frame=3'};
function setup({location=home,chapters=[node],saved=position,locale='en'} = {}) {
  const paths = [];
  const calls = [];
  const controller = new AbortController();
  const outline = new Map([
    [subject.id,{ node:subject,children:[book],trail:[subject] }],
    [book.id,{ node:book,children:chapters,trail:[subject,book] }],
    [node.id,{ node,children:[],trail:[subject,book,node] }],
  ]);
  function record(kind,uid,workspaceId,signal,id) {
    assert.equal(uid,user);
    assert.equal(workspaceId,workspace);
    assert.equal(signal,controller.signal);
    calls.push({kind,id});
  }
  const curriculum = {
    async overview(...args) {
      assert.equal(args.length,3);
      record('overview',...args);
      return {status:'ready',release,subjects:[subject]};
    },
    async progress(...args) {
      assert.equal(args.length,3);
      record('progress',...args);
      return {progress:saved};
    },
    async node(...args) {
      assert.equal(args.length,4);
      const [uid,workspaceId,id,signal] = args;
      record('node',uid,workspaceId,signal,id);
      return { status:'ready',release,...outline.get(id) };
    },
  };
  const context = {
    accountId:user,workspaceId:workspace,location,locale,signal:controller.signal,
    current:()=>true, navigate:to=>paths.push(to), curriculum, evidence,
    recent:async()=>({items:[]}),
  };
  const run = intent => executeLiveLearning(intent,context);
  return {context,run,paths,calls,controller};
}

test('choose uses the authorized saved chapter and subjects offers alternatives without opening a lesson', async () => {
  const {context,run,paths,calls} = setup();
  context.history = [{from:'Visionary',text:'private record',memory:'private memory'}];
  assert.match(await run({kind:'choose'}),/continue Electrostatic Potential and Capacitance in Physics/);
  assert.deepEqual(paths,['/dashboard/learn']);
  assert.match(await run({kind:'subjects'}),/Your subjects include Physics/);
  assert.deepEqual(paths,['/dashboard/learn','/dashboard/learn']);
  assert.deepEqual(calls.map(call=>call.kind),['overview','progress','overview']);
  for (const saved of [null, {...position,trail:[{id:'unavailable'}]}]) {
    const empty = setup({saved});
    assert.equal(await empty.run({kind:'choose'}),'What would you like to learn?');
    assert.deepEqual(empty.paths,['/dashboard/learn']);
  }
});

test('only structured curriculum tools can read a workspace, independent of previous dialogue', async () => {
  const {context,run,paths,calls} = setup();
  context.history = [{from:'Visionary',contextKey:'workspace',text:'Would you like to continue a private chapter?'}];
  for (const invalid of [null, 'yes', 'resume', {kind:'answer'}, {kind:'navigate',target:'learn'},
    {kind:'progress',open:true}, {kind:'resume',node:'unverified'}, {kind:'topic',request:' '},
    {kind:'topic',request:'a'.repeat(121)}, {kind:'topic',request:'physics',practice:'yes'}]) {
    assert.equal(await run(invalid),null);
  }
  assert.deepEqual(calls,[]);
  assert.deepEqual(paths,[]);
});

test('topic resolves only released identifiers without passing the label or transcript to curriculum readers', async () => {
  for (const practice of [false,true]) {
    const {context,run,paths,calls} = setup();
    context.history = [{from:'You',text:'unrelated private input'}];
    assert.match(await run({kind:'topic',request:'capacitance',practice}), /Electrostatic Potential/);
    assert.equal(paths.length,1);
    const [route,search] = paths[0].split('?');
    assert.equal(route,practice?'/dashboard/practice':'/dashboard/learn');
    assert.deepEqual(Object.fromEntries(new URLSearchParams(search)),{
      [practice?'curriculum':'node']:node.id, explore:'1', teach:'en',
    });
    assert.deepEqual(calls.map(call=>call.id),[undefined,subject.id,book.id]);
    assert.doesNotMatch(JSON.stringify({paths,calls}),/private|capacitance/i);
  }
});

test('resume and progress use scoped device evidence for the matching model and release only', async () => {
  const {context,run,paths} = setup();
  const reads = [];
  context.evidence = (...args)=>{reads.push(args);return evidence();};
  assert.match(await run({kind:'resume'}),/Capacitance/);
  assert.equal(paths[0],'/dashboard/learn?node=sample%3Achapter%3Atwo&explore=1&frame=3&teach=hi');
  assert.match(await run({kind:'progress'}),/On this device, you’ve passed 3 of 5 lesson checks/);
  assert.deepEqual(reads,[[user,workspace,node.id],[user,workspace,node.id]]);
  assert.equal(paths.length,1);
  for (const mismatch of [{version:'old'}, {model:'other'}]) {
    context.evidence = () => ({...evidence(),...mismatch});
    assert.doesNotMatch(await run({kind:'progress'}),/checks|passed|%/);
    await run({kind:'resume'});
    assert.doesNotMatch(paths.at(-1),/frame=|teach=hi/);
  }
  context.evidence = () => ({...evidence(),step:99,locale:'invalid'});
  await run({kind:'resume'});
  assert.match(paths.at(-1),/explore=1&teach=en$/);
});

test('missing reading checks active sessions only, ignoring cancelled, archived and invalid records',async()=>{
  const {context,run,paths} = setup({saved:null});
  assert.match(await run({kind:'progress'}),/don’t see a saved reading place/);
  assert.equal(await run({kind:'resume'}),'What would you like to learn?');
  assert.deepEqual(paths.splice(0),['/dashboard/learn']);
  context.recent=async(uid,options)=>{
    assert.equal(uid,user);
    assert.deepEqual(options,{workspaceId:workspace,signal:context.signal});
    return {items:[
      {id:'old',status:'active',archivedExample:true},
      {id:'cancelled',status:'cancelled'},
      {id:'bad/path',status:'active'},
      {id:'recent',status:'active',title:'Linear equations'},
    ]};
  };
  assert.match(await run({kind:'progress'}),/in progress.*Linear equations/);
  assert.deepEqual(paths,[]);
  assert.match(await run({kind:'resume'}),/Linear equations/);
  assert.deepEqual(paths,['/dashboard/learn?session=recent']);
});

test('where uses the current area, reading a chapter only for an explicit selection',async()=>{
  const {run,paths,calls} = setup({location:lesson});
  assert.match(await run({kind:'where'}),/Learn.*Physics.*Capacitance/);
  assert.deepEqual(calls,[{kind:'node',id:node.id}]);
  assert.deepEqual(paths,[]);
  for (const area of ['home','learn','ask','practice','build','progress']) {
    const screen=setup({location:{pathname:'/dashboard/'+area,search:''}});
    assert.equal((await screen.run({kind:'where'})).toLowerCase(),'you’re in '+area+'.');
    assert.deepEqual(screen.calls,[]);
    assert.deepEqual(screen.paths,[]);
  }
});

test('a forces topic needs a released motion chapter, never a subject-only lab',async()=>{
  const current = setup();
  assert.match(await current.run({kind:'topic',request:'forces'}),/couldn’t find a forces lesson/);
  assert.deepEqual(current.paths,['/dashboard/learn']);
  const chapters = [{...node,id:'motion',title:'Force and laws of motion'}];
  for (const practice of [false,true]) {
    const found = setup({chapters});
    assert.match(await found.run({kind:'topic',request:'forces',practice}),/laws of motion/);
    assert.equal(found.paths[0],practice ? '/dashboard/practice?curriculum=motion&explore=1&teach=en'
      : '/dashboard/learn?node=motion&explore=1&teach=en');
  }
  const changed = setup({chapters});
  const read = changed.context.curriculum.node;
  changed.context.curriculum.node = async (...args) => ({...await read(...args),release:{manifestDigest:'other'}});
  await changed.run({kind:'topic',request:'forces'});
  assert.deepEqual(changed.paths,['/dashboard/learn']);
});

test('aborted turns and workspace changes never navigate or disclose a stale chapter',async()=>{
  for(const change of ['abort','role']) {
    const {context,run,paths,controller,calls}=setup();
    let current = true;
    context.current = ()=>current;
    const get = context.curriculum.node;
    context.curriculum.node=async (...args)=>{
      const row = await get(...args);
      if(change==='abort') controller.abort();
      else current=false;
      return row;
    };
    assert.equal(await run({kind:'resume'}),null);
    assert.equal(await run({kind:'topic',request:'capacitance'}),null);
    assert.deepEqual(calls.map(row=>row.kind),['progress','node']);
    assert.deepEqual(paths,[]);
  }
});

test('denied, mismatched and expired reads never reveal the saved chapter or inspect device progress',async()=>{
  for(const condition of ['denied','node','trail','unavailable']) {
    const {context,run,paths}=setup();
    const get = context.curriculum.node;
    let reads = 0;
    context.evidence = () => {reads++;return evidence();};
    context.curriculum.node=async (...args)=>{
      if(condition==='denied') throw Object.assign(Error('sensitive service detail'),{status:403});
      const row = await get(...args);
      if (condition==='node') return {...row,node:{...node,id:'another'}};
      if (condition==='trail') return {...row,trail:[{id:'another'}]};
      return {...row,status:'unavailable'};
    };
    const reply = await run({kind:'resume'});
    assert.match(reply,condition==='denied' ? /workspace/ : /couldn’t check/);
    assert.doesNotMatch(reply,/Capacitance|sensitive/);
    assert.equal(reads,0);
    assert.deepEqual(paths,[]);
  }
});

test('localized tools and missing curricula provide recovery without invented scores',async()=>{
  const hi=setup({locale:'hi'});
  assert.match(await hi.run({kind:'subjects'}),/विषय/);
  const bn=setup({locale:'bn'});
  assert.match(await bn.run({kind:'progress'}),/ডিভাইসে/);
  const empty=setup();
  empty.context.curriculum.overview=async()=>({status:'preparing'});
  assert.match(await empty.run({kind:'topic',request:'physics'}),/syllabus isn’t available/);
  assert.deepEqual(empty.paths,['/dashboard/learn']);
});

test('an explicit topic changes a lesson, while ambiguous matches ask for a choice',async()=>{
  const other={...node,id:'charge',title:'Electric Charges and Fields'};
  const {run,paths}=setup({location:lesson,chapters:[node,other]});
  assert.match(await run({kind:'topic',request:'electric fields'}), /Electric Charges and Fields/);
  assert.match(paths.at(-1),/node=charge&explore=1/);
  assert.match(await run({kind:'subjects'}), /your subjects/i);
  assert.equal(paths.at(-1),'/dashboard/learn');
  assert.match(await run({kind:'progress'}), /viewing.*3 of 5/);
  const ambiguous=setup({chapters:[
    {...node,id:'length',title:'Measurement of length'},
    {...node,id:'time',title:'Measurement of time'},
  ]});
  assert.match(await ambiguous.run({kind:'topic',request:'measurement'}),/Which one do you mean.*length.*time/);
  assert.deepEqual(ambiguous.paths,[]);
});

test('resume uses the selected chapter and explicit learning tools work across workspace areas',async()=>{
  const reading=setup({location:{pathname:'/dashboard/learn',search:'?node='+node.id},saved:null});
  assert.match(await reading.run({kind:'resume'}),/Capacitance/);
  assert.match(reading.paths.at(-1),/explore=1/);
  assert.deepEqual(reading.calls,[{kind:'node',id:node.id}]);
  const fromClasses=setup({location:{pathname:'/dashboard/classes',search:''}});
  assert.match(await fromClasses.run({kind:'progress'}),/3 of 5/);
  assert.deepEqual(fromClasses.paths,[]);
  assert.match(await fromClasses.run({kind:'choose'}),/continue Electrostatic/);
  assert.deepEqual(fromClasses.paths,['/dashboard/learn']);
});

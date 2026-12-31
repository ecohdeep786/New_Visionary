import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { productHeaders } from '../scripts/worktree-rendering.mjs';
import { worktreeLessonModel } from '../scripts/worktree-lesson-model.mjs';
import { agentProvider, validAgentInput } from '../../backend/upstream/backend/src/guide/student-agent.ts';
import { kimiProvider } from '../scripts/worktree-coach.mjs';
import { applyProjectTool, validProjectFiles } from '../src/lib/agentFiles.js';
import { readAgentResponse, runBuild } from '../src/services/studentAgent.js';

const host = 'student.localhost:5197';
const input = {version:1,mode:'ask',locale:'en',context:'Algebra',messages:[
  {role:'user',content:'What is x?'},{role:'assistant',content:'A variable.'},{role:'user',content:'Give an example.'},
]};
const build = {...input,mode:'build',context:'',files:{},feedback:''};
const example = {'index.html':'<output>0</output>'};
const tool = {name:'edit',writes:example,plan:'Make a counter',checks:[{selector:'output',expect:'0'}],reply:'Created a counter.'};
const signal = new AbortController().signal;
function fakeProvider(chunks=['Two ','π'],complete=true) {
  const delta=content=>({index:0,delta:{content},finish_reason:null});
  const frames=[...chunks.map(content=>({choices:[delta(content)]})),
    {choices:[{index:0,delta:{},finish_reason:'stop'}]},{choices:[],usage:{completion_tokens:22}}];
  const sse=frames.map(row=>'data: '+JSON.stringify({...row,model:kimiProvider.model})+'\r\n\r\n').join('')+(complete?'data: [DONE]\r\n':'');
  return new Response(new ReadableStream({start(c){
    for (const byte of new TextEncoder().encode(sse)) c.enqueue(new Uint8Array([byte]));
    c.close();
  }}),{headers:{'content-type':'text/event-stream; charset=utf-8'}});
}

async function relay({body=input,account='qa',after='qa',key='test-only',tier=true,env={},provider=()=>fakeProvider()}={}) {
  let profiles=0,paid=0;
  const requests=[];
  const handler=worktreeLessonModel({host,productHeaders,revision:'https://review---visionary-staging-x37rmldtdq-el.a.run.app',
    invoker:async()=>'test-invoker',keyForCoach:async()=>key,serverEnv:env,
    reserve:async()=>{paid++;return {allowed:tier,maxTokens:512,remaining:2};},
    fetch:async url=>url.includes('/auth/me') ? Response.json({id:profiles++?after:'qa',onboarding_complete:true,identity:'student'})
      :Response.json({uid:'qa'}),
    providerFetch:async(url,options)=>{requests.push({url,...options});return provider();},
  });
  const request=Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{
    url:'/__visionary/agent/turn',method:'POST',socket:{remoteAddress:'127.0.0.1'},
    headers:{host,origin:'http://'+host,'content-type':'application/json','x-visionary-account':account,
      cookie:'__Host-visionary-session=private; __Host-visionary-device=private'},
  });
  let written='',headers,status;
  const response=Object.assign(new EventEmitter(),{
    writeHead(code,h){status=code;headers=h;this.headersSent=true;},
    write(value){written+=value;},end(value){written+=value;},
  });
  await handler(request,response,()=>assert.fail('Unexpected fallthrough'));
  return {paid,requests,status,written,read:(mode='ask',delta)=>readAgentResponse(new Response(written,{status,headers}),signal,mode,delta)};
}

test('Ask carries prior text and authorized context through the metered relay and streams split UTF-8 exactly once',async()=>{
  assert.deepEqual(agentProvider(),kimiProvider);
  const result=await relay();
  const chunks=[];
  assert.equal(await result.read('ask',s=>chunks.push(s)),'Two π');
  assert.deepEqual(chunks,['Two ','π']);
  assert.equal(result.paid,1);
  const req=result.requests[0];
  assert.equal(req.url,kimiProvider.endpoint);
  assert.equal(req.redirect,'error');
  assert.deepEqual(Object.keys(req.headers),['content-type','authorization']);
  assert.doesNotMatch(req.body,/test-only|private|test-invoker/);
  const body=JSON.parse(req.body);
  assert.equal(body.stream,true);
  assert.deepEqual(body.messages.slice(1,-1),input.messages.slice(0,-1));
  assert.match(body.messages.at(-1).content,/Algebra.*\nCurrent request:\nGive an example/);
  assert.doesNotMatch(result.written,/test-only|test-invoker/);
});

test('no cross-account, system, credential override or unmetered fallback turns',async()=>{
  assert.equal(validAgentInput({...input,messages:[{role:'system',content:'x'}]}),false);
  for (const [options,code] of [[{account:'other'},403],[{key:null},503],[{body:{...input,apiKey:'x'}},400],
    [{body:{...build,files:{'../bad.js':'x'}}},400],[{tier:false},429],
    [{env:{VISIONARY_LIVE_ENDPOINT:'https://example.org',VISIONARY_LIVE_MODEL:'other'}},503]]) {
    const result=await relay(options);
    assert.equal(result.status,code);
    assert.equal(result.requests.length,0);
  }
  await assert.rejects((await relay({after:'someone-else'})).read());
  await assert.rejects((await relay({provider:()=>fakeProvider(['partial'],false)})).read());
});

test('custom provider uses its own credentials and only a complete structured result reaches Build',async()=>{
  const custom={VISIONARY_LIVE_ENDPOINT:'https://models.example.org/chat',VISIONARY_LIVE_MODEL:'next',VISIONARY_LIVE_API_KEY:'custom-only'};
  const result=await relay({body:build,env:custom,provider:()=>Response.json({
    choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(tool)}}],
  })});
  assert.deepEqual(await result.read('build'),tool);
  assert.equal(result.requests[0].headers.authorization,'Bearer custom-only');
  assert.equal(result.requests[0].url,custom.VISIONARY_LIVE_ENDPOINT);
  assert.doesNotMatch(result.written,/custom-only/);
  const incomplete=await relay({body:build,env:custom,provider:()=>Response.json({
    choices:[{finish_reason:'length',message:{role:'assistant',content:JSON.stringify(tool)}}],
  })});
  assert.equal(incomplete.status,503);
  assert.doesNotMatch(incomplete.written,/counter/);
});

test('validated tools reject invalid paths, oversized trees, ambiguous edits and non-declarative checks atomically',()=>{
  for (const path of ['../script.js','//host/site.css','one/two.js','app.ts','index.html?']) assert.ok(!validProjectFiles({[path]:'abc'}));
  assert.equal(validProjectFiles({'a.js':'a'.repeat(24001)}),false);
  for (const changes of [{writes:{'../page.html':'bad'}},{remove:['unknown.js']},{checks:[{script:'x',expect:'x'}]},
    {patches:[{path:'index.html',find:'output',replace:'div'}]}]) {
    assert.throws(()=>applyProjectTool(example,{...tool,...changes}));
  }
  assert.equal(example['index.html'],'<output>0</output>');
});

test('a real failed check is fed into a bounded repair round with current files, preserving earlier work',async()=>{
  const seen=[],drafts=[],progress=[];
  const result=await runBuild(build,{signal,onFiles:f=>drafts.push(f),onProgress:p=>progress.push(p)},async(_,data)=>{
    seen.push(data);
    return seen.length===1?tool:{name:'edit',reply:'Fixed.',patches:[{path:'index.html',find:'0',replace:'1'}]};
  },async files=>({ok:files['index.html'].includes('1'),detail:'Expected one'}));
  assert.equal(seen.length,2);
  assert.deepEqual(seen[1].files,example);
  assert.match(seen[1].feedback,/Expected one/);
  assert.equal(drafts.length,2);
  assert.equal(result.verified,true);
  assert.equal(result.files['index.html'],'<output>1</output>');
  assert.ok(progress.some(line=>line.includes('index.html')));
});

test('stop during a check discards late results and never starts a second tool run',async()=>{
  const controller=new AbortController();
  let calls=0;
  await assert.rejects(runBuild(build,{signal:controller.signal},async()=>{calls++;return tool;},async()=>{
    controller.abort(); return {ok:true};
  }),{name:'AbortError'});
  assert.equal(calls,1);
  calls=0;
  await assert.rejects(runBuild(build,{signal},async()=>{calls++;return tool;},async()=>({ok:false,detail:'Not visible'})),/Not visible/);
  assert.equal(calls,3);
});

test('hosted Live accepts bounded turns without client identity or system instructions', () => {
  const turn = {role:'user',content:'Explain this step.'};
  const live = {version:1,mode:'live',locale:'en',context:'{}',messages:Array(9).fill(turn)};
  assert.equal(validAgentInput(live),true);
  for (const invalid of [
    {workspaceId:'other'}, {accountId:'other'}, {files:{}}, {messages:Array(10).fill(turn)},
    {messages:[{...turn,role:'system'},turn]}, {messages:[{...turn,content:'x'.repeat(501)},turn]},
    {messages:[{...turn,content:'x'.repeat(3501)}]}, {messages:[{...turn,role:'assistant'}]},
  ]) assert.equal(validAgentInput({...live,...invalid}),false);
});

import { createAuthTransport } from '../api/firebase/authTransport.js';
import { hostedWorktree } from '../lib/workspaceProvider.js';
import { applyProjectTool, validProjectFiles } from '../lib/agentFiles.js';

const hosted = createAuthTransport({basePath:'/api/workspaces'});
const failed = () => Error('The response ended unexpectedly. Try again.');
function requestBody(mode, input) {
  const messages = [];
  let remaining = 32000;
  for (const row of input.messages.slice(-24).reverse()) {
    const content = row.content.trim().slice(0,12000);
    if (remaining < content.length) break;
    if (!content) continue;
    messages.unshift({role:row.role,content});
    remaining -= content.length;
  }
  const body = {version:1,mode,messages,locale:['bn','hi'].includes(input.locale)?input.locale:'en',
    context:(input.context || '').slice(0,4000)};
  if (mode==='build') Object.assign(body,{files:input.files,feedback:(input.feedback || '').slice(0,1400)});
  while (messages.length>1 && new TextEncoder().encode(JSON.stringify(body)).length > 256*1024) messages.shift();
  return body;
}

export async function readAgentResponse(response,signal,mode,onDelta) {
  if (!response.body || response.headers.get('content-type')?.split(';')[0]!=='application/x-ndjson') throw failed();
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8',{fatal:true});
  let bytes=0, pending='', done=false, answer='', tool;
  const cancel=()=>{void reader.cancel().catch(()=>{});};
  signal.addEventListener('abort',cancel,{once:true});
  try {
    for (;;) {
      signal.throwIfAborted();
      const row = await reader.read();
      signal.throwIfAborted();
      if (row.done) break;
      if ((bytes+=row.value.byteLength)>300000) throw failed();
      pending+=decoder.decode(row.value,{stream:true});
      const events=pending.split('\n');
      pending=events.pop();
      for (const line of events) {
        if (done) throw failed();
        const event=JSON.parse(line);
        if (!event || Object.keys(event).length!==1) throw failed();
        if (event.done===true) done=true;
        else if (mode==='ask' && typeof event.delta==='string' && event.delta) {
          answer+=event.delta;
          if (answer.length>12000) throw failed();
          onDelta?.(event.delta);
        } else if ((mode==='build' || mode==='live') && event.tool && !tool) tool=event.tool;
        else throw failed();
        signal.throwIfAborted();
      }
    }
    if (!done || (pending+decoder.decode()).trim() || !(mode==='ask'?answer.trim():tool)) throw failed();
    return mode==='ask'?answer:tool;
  } finally {
    signal.removeEventListener('abort',cancel);
    cancel();
  }
}

async function turn(mode,input,{accountId,workspaceId,signal,onDelta}) {
  signal.throwIfAborted();
  const body = requestBody(mode,input);
  const readResponse = (response,active)=>readAgentResponse(response,active,mode,onDelta);
  try {
    if (hostedWorktree && !import.meta.env?.PROD) {
      const active = AbortSignal.any([signal,AbortSignal.timeout(95000)]);
      const response=await fetch('/__visionary/agent/turn',{
        method:'POST',cache:'no-store',credentials:'same-origin',redirect:'error',signal:active,
        headers:{'Content-Type':'application/json','X-Visionary-Account':accountId},body:JSON.stringify(body),
      });
      if (!response.ok) {
        const data=await response.json().catch(()=>null);
        throw Object.assign(failed(),{status:response.status,code:data?.period==='daily'?'agent_daily_limit':data?.code});
      }
      return await readResponse(response,active);
    }
    if (!workspaceId || !accountId) throw failed();
    return await hosted('/'+encodeURIComponent(workspaceId)+'/guide/agent',{method:'POST',body,accountId,signal,readResponse});
  } catch (error) {
    signal.throwIfAborted();
    if (error?.code==='model_unconfigured') throw Error('The model isn’t connected. Your work is saved here.');
    if (error?.status===429) {
      const daily = error.code==='agent_daily_limit';
      throw Object.assign(Error(daily?'Today’s reply limit has been reached.':'Please wait a minute before trying again.'),{status:429,daily});
    }
    if ([401,403,409].includes(error?.status)) throw Object.assign(Error('Check your signed-in account and reopen the workspace.'),{status:error.status});
    if (error?.status===413) throw Error('The project is too large. Shorten the request or reduce the files.');
    if (error?.name==='TimeoutError') throw Error('The model took too long. Try again.');
    throw failed();
  }
}

export function planWorkspaceTurn(input,options) { return turn('live',input,options); }
export function streamAsk(input,options) { return turn('ask',input,options); }
export async function checkBuild(files,signal=new AbortController().signal,checks=[]) {
  const {verifyPreview}=await import('../lib/projectPreview.js');
  return verifyPreview(files,signal,checks);
}

export async function runBuild(input,options,request=turn,check=checkBuild) {
  const {signal,onProgress,onFiles}=options;
  let files=input.files || {}, feedback='';
  if (!validProjectFiles(files)) throw Error('These project files could not be opened.');
  for (let pass=0;pass<3;pass++) {
    signal.throwIfAborted();
    if (feedback) onProgress?.('Reviewing the failed check with the current files…');
    const tool=await request('build',{...input,files,feedback},options);
    signal.throwIfAborted();
    let edit;
    try {
      edit=applyProjectTool(files,tool);
    } catch (error) {
      feedback='Edit refused. '+error.message;
      onProgress?.(feedback);
      continue;
    }
    if (tool.name==='answer') {
      if (feedback) throw Error(feedback+' '+edit.reply);
      return {files,reply:edit.reply,verified:false};
    }
    if (edit.plan) onProgress?.(edit.plan);
    signal.throwIfAborted();
    if (tool.name==='edit') {
      const changed=[...new Set([...Object.keys(files),...Object.keys(edit.files)])].filter(path=>files[path]!==edit.files[path]);
      files=edit.files;
      if (changed.length) {
        onFiles?.(files,edit.checks,edit.reply);
        onProgress?.('Updated '+changed.join(', ')+'.');
      }
    }
    signal.throwIfAborted();
    onProgress?.('Opening the preview and checking the result…');
    const result=await check(files,signal,edit.checks);
    signal.throwIfAborted();
    if (result.ok) {
      onProgress?.(result.detail);
      return {files,reply:edit.reply,verified:true};
    }
    feedback='Preview check failed. '+result.detail;
    onProgress?.(feedback);
  }
  throw Error(feedback || 'The project could not be verified.');
}

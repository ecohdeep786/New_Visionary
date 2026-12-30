import { validCheck, validProjectFiles } from '../lib/agentFiles.js';

const validId = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const validCheckpoint = value => value && Array.isArray(value.checks) && value.checks.length<=5 &&
  value.checks.every(validCheck) && line(value.reply,2400);
const line = (value, max) => typeof value === 'string' && value.length <= max;
const steps = value => Array.isArray(value) && value.length <= 24 && value.every(text => line(text, 800));
const turns = value => Array.isArray(value) && value.length <= 80 && value.every(item =>
  ['user','assistant'].includes(item?.role) && line(item.content, 12000) &&
  (item.progress === undefined || steps(item.progress)));
const rawMessages = list => list.slice(-24).map(({role,content}) => ({role, content:content.slice(0,12000)}));
export const isRunning = item => ['building','checking'].includes(item.status);
export const hasIndex = files => validProjectFiles(files) && Boolean(files?.['index.html']?.trim());
export const sameFiles = (a,b) => Boolean(a && b) && Object.keys(a).length===Object.keys(b).length &&
  Object.keys(a).every(name => Object.hasOwn(b,name) && a[name]===b[name]);

export function newBuild({locale, handoff, origin, title, id=crypto.randomUUID()}) {
  const ask = handoff ? {
    threadId:handoff.threadId, title:handoff.title.slice(0,240),
    subject:handoff.subject?.slice(0,400) || '', nodeKey:handoff.nodeKey || '',
    messages:rawMessages(handoff.messages),
  } : null;
  return {
    id, revision:0, title:title.slice(0,180), autoTitle:true, locale:handoff?.locale || locale, origin:origin || null,
    ask, messages:[], draft:'', files:{}, preview:null, remote:null, progress:[], status:'idle', error:'',
  };
}

function validEntry(item) {
  const {id,revision,title,locale,origin,ask,messages,draft,files,preview,remote,progress,status,error,updated}=item;
  return validId(id) && Number.isSafeInteger(revision) && revision>0 && Number.isFinite(updated) &&
    line(title,180) && title.trim() && line(locale,20) &&
    (!origin || (line(origin.title,2400) && line(origin.to,2000) && origin.to.startsWith('/dashboard/learn?'))) &&
    (!ask || (line(ask.title,240) && line(ask.threadId,600) && line(ask.nodeKey,600) && line(ask.subject,400) && turns(ask.messages))) &&
    turns(messages) && line(draft,12000) && validProjectFiles(files) && (preview===null || hasIndex(preview)) &&
    (!remote || (validId(remote.id) && Number.isSafeInteger(remote.revision) && remote.revision>0)) &&
    (!item.checkpoint || (hasIndex(files) && validCheckpoint(item.checkpoint))) &&
    steps(progress) && ['idle','building','checking','answered','failed','stopped'].includes(status) && line(error,1600);
}

// A per-account, per-workspace key keeps private conversations out of shared
// project content. Never replace newer work from another tab.
export function buildDrafts({personId, workspaceId}, storage) {
  if (!personId || !workspaceId || !storage) throw Error('Missing project scope.');
  const prefix='visionary:build-conversation:1:'+JSON.stringify([personId,workspaceId])+':';
  function get(id) {
    if (!validId(id)) return null;
    const raw=storage.getItem(prefix+id);
    if (!raw) return null;
    const item=JSON.parse(raw);
    if (!item || item.id!==id || !validEntry(item)) throw Error('Invalid saved project.');
    // Reload never implies that a remote operation is still running.
    return isRunning(item) ? {...item,status:'stopped'} : item;
  }
  function assertCurrent(item) {
    if ((get(item.id)?.revision || 0)!==item.revision) {
      throw Object.assign(Error('Reopen Build to check the latest version.'),{code:'revision_conflict'});
    }
  }
  return {
    get,
    list() {
      const entries=[];
      for(let index=0;index<storage.length;index++){
        const key=storage.key(index);
        if (!key?.startsWith(prefix)) continue;
        try {
          const item=get(key.slice(prefix.length));
          if (item) entries.push(item);
        } catch { /* An unreadable entry must not hide other projects. */ }
      }
      return entries.sort((a,b)=>b.updated-a.updated);
    },
    save(item) {
      assertCurrent(item);
      const next={...item,updated:Date.now(),revision:item.revision+1};
      if (!validEntry(next)) throw Error('Invalid project.');
      storage.setItem(prefix+item.id,JSON.stringify(next));
      return next;
    },
    remove(item) { assertCurrent(item); storage.removeItem(prefix+item.id); },
  };
}

function titleFromFiles(files) {
  const text=files['index.html']?.match(/<title\b[^>]*>([^<]{1,180})<\/title\s*>/i)?.[1] || '';
  return text.replace(/\s+/g,' ').replace(/&amp;/g,'&').trim().slice(0,120);
}

export function buildInput(project, context) {
  return {
    messages:rawMessages([...(project.ask?.messages || []),...project.messages]),
    locale:project.locale,
    files:{...project.files},
    context:[
      context?.slice(0,1000),
      project.ask && ('From Ask: '+[project.ask.subject,project.ask.title].filter(Boolean).join(' · ')),
      project.error && 'Previous attempt: '+project.error,
      project.checkpoint && 'The files already include the latest edit. Verify or repair them without repeating the edit.',
      project.progress.length && 'Recent progress: '+project.progress.slice(-4).join(' · '),
    ].filter(Boolean).join('\n').slice(0,4000),
  };
}

// Send the same conversation for speech, keyboard and retry. Checkpoints are
// saved immediately, but only verified files can replace a working preview.
export async function runBuildTurn({project, text, retry=false, spoken=false, context, runner, accountId, workspaceId, signal, patch}) {
  if (signal.aborted) return '';
  const request=text.trim().slice(0,12000);
  const messages=retry ? project.messages : [...project.messages,{role:'user',content:request}].slice(-80);
  if (messages.at(-1)?.role!=='user' || !messages.at(-1).content.trim()) throw Error('Missing request.');
  const input=buildInput({...project,messages},context);
  let progress=[];
  let settled=false;
  patch({status:'building',task:'agent',messages,progress,draft:spoken || retry || project.draft.trim()!==request ? project.draft : '',error:'',checkpoint:null});
  const stop=()=>patch({status:'stopped'});
  signal.addEventListener('abort',stop,{once:true});
  try {
    const output=await runner(input,{
      accountId,workspaceId,signal,
      onProgress(value) {
        if (settled || signal.aborted || typeof value!=='string' || !value.trim()) return;
        const step=value.trim().slice(0,800);
        if (step===progress.at(-1)) return;
        progress=[...progress,step].slice(-24);
        patch({progress});
      },
      onFiles(files,checks=[],reply='') {
        if (settled || signal.aborted) return;
        if (!validProjectFiles(files)) throw Error('Invalid project files.');
        const checkpoint={checks,reply};
        patch({files:{...files},checkpoint:hasIndex(files) && validCheckpoint(checkpoint)?checkpoint:null});
      },
    });
    if (signal.aborted) return '';
    if (!validProjectFiles(output?.files) || !line(output.reply,12000) || !output.reply.trim())
      throw Error('The project response could not be read.');
    const files={...output.files};
    const title=project.autoTitle && titleFromFiles(files);
    const verified=output.verified===true && hasIndex(files);
    patch({
      files, ...(verified && {preview:files}), ...(title && {title}),
      status:'answered', progress:[], error:'', checkpoint:null,
      messages:[...messages,{role:'assistant',content:output.reply,progress}].slice(-80),
    });
    return output.reply;
  } catch(error) {
    if(signal.aborted) return '';
    const message=String(error?.message || 'The project response could not be read.').slice(0,1600);
    patch({status:'failed',error:message});
    return message;
  } finally { settled=true; signal.removeEventListener('abort',stop); }
}

export async function reviewBuildFiles({project, check, signal, patch}) {
  if (!hasIndex(project.files) || signal.aborted) return;
  const checkpoint=project.checkpoint;
  patch({status:'checking',task:'check',error:'',progress:checkpoint?project.progress:[]});
  const stop=()=>patch({status:'stopped'});
  signal.addEventListener('abort',stop,{once:true});
  try {
    const result=await check(project.files,signal,checkpoint?.checks || []);
    if (signal.aborted) return;
    if (result?.ok!==true) throw Error(result?.detail || 'Check failed');
    const title=project.autoTitle && titleFromFiles(project.files);
    const completed=checkpoint && project.messages.at(-1)?.role==='user' && (checkpoint.reply || result.detail);
    patch({preview:project.files,status:'answered',checkpoint:null,progress:[],...(title && {title}),
      ...(completed && {messages:[...project.messages,{role:'assistant',content:completed,progress:project.progress}].slice(-80)})});
  } catch(error) {
    if (!signal.aborted) patch({status:'failed',task:checkpoint?'agent':'check',error:String(error?.message || 'Check failed').slice(0,1600)});
  } finally { signal.removeEventListener('abort',stop); }
}

export async function readBuildApp(client,id,signal) {
  if(!validId(id)) throw Error('Invalid project.');
  const result=await client.detail(id,signal);
  if (result?.item?.id!==id || result.item.kind!=='project' || result.item.trashedAt || result.trashedAt ||
      result.capabilities?.edit!==true || !hasIndex(result.content?.buildFiles) ||
      !Number.isSafeInteger(result.revision) || result.revision<1) throw Error('This project is unavailable.');
  return result;
}

// Only restore private history when the authorized workspace snapshot and
// both local copies still agree. Never discard newer, unsaved work.
export function matchingBuild(store,result) {
  try {
    return store?.list().find(item=>item.remote?.id===result.item.id && item.remote.revision===result.revision &&
      sameFiles(item.preview,result.content.buildFiles) && sameFiles(item.files,item.preview));
  } catch { return undefined; }
}

function checkTransfer(fields) {
  // The native Projects route accepts JSON up to 24 KiB, including its command envelope.
  const body={version:1,commandId:'0'.repeat(36),...fields};
  if (new TextEncoder().encode(JSON.stringify(body)).length>24*1024)
    throw Object.assign(Error('Project exceeds the workspace transfer limit.'),{code:'project_size'});
}

export async function saveBuildApp(client,project,signal) {
  if (!hasIndex(project.preview) || !sameFiles(project.files,project.preview)) throw Error('Check your files and run again.');
  const {remote,title}=project;
  // Do not copy the learner's Ask conversation, lesson, prompts, or sandbox
  // storage into a potentially shareable workspace item.
  const buildFiles={...project.preview};
  let result;
  if (remote) {
    const current=await readBuildApp(client,remote.id,signal);
    if (current.revision!==remote.revision) throw Object.assign(Error('The project changed.'),{code:'revision_conflict'});
    const content={...current.content,buildFiles};
    checkTransfer({content,expectedRevision:remote.revision});
    result=await client.save(remote.id,content,remote.revision,signal);
  } else {
    const content={
      title,summary:'',status:'active',milestones:[],notes:'',links:[],artifacts:[],updates:[],buildFiles,
    };
    checkTransfer({name:title,content});
    result=await client.appCreate('projects',title,content,signal);
  }
  if (!validId(result?.item?.id) || result.item.kind!=='project' || (remote && result.item.id!==remote.id) ||
      !Number.isSafeInteger(result.revision) || result.revision<1 || !sameFiles(buildFiles,result.content?.buildFiles))
    throw Error('Could not confirm the saved project.');
  return result;
}

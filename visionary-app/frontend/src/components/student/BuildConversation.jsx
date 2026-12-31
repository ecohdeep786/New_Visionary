import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ArrowUp, CheckCircle2, ChevronLeft, ChevronRight, Code2, Download, FileCode2, FolderOpen, Pencil, RotateCcw, Square, Trash2 } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { useHydrated } from '@/hooks/useHydrated';
import { useCurriculumOutline } from '@/hooks/useCurriculumProgress';
import { teacherText } from '@/lib/teacherTools';
import { builderCopy } from '@/lib/studentBuildCopy';
import { readAskHandoff } from '@/lib/askHandoff';
import { curriculumLinkKind } from '@/lib/curriculumLinks';
import { createStoredZip } from '@/lib/workspaceFilesZip';
import { validProjectFiles } from '@/lib/agentFiles';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { studentProjects } from '@/services/studentProjects';
import { buildDrafts, hasIndex, isRunning, matchingBuild, newBuild, readBuildApp, reviewBuildFiles, runBuildTurn, sameFiles, saveBuildApp } from '@/services/buildDrafts';
import { previewCache } from '@/services/continuityCache';
import { checkBuild, runBuild } from '@/services/studentAgent';
import { BuildPreview } from './BuildPreview';
import { useStudentLive } from './StudentLive';
import './build-conversation.css';

const base='/dashboard/build';
const storageFailure='Device storage is unavailable. Download your files or save to Projects before leaving.';
const missing='This draft is unavailable on this device.';
const remoteFailure='This workspace project could not be opened. Check your access in Projects.';
const landing=params=>{
  const next=new URLSearchParams(params);
  for(const key of ['ask','buildId','buildApp']) next.delete(key);
  return next;
};
const href=params=>base+(params.size?'?'+params:'');

function previewDraftKey({personId,workspaceId},id) {
  if (!personId || !workspaceId || !id) throw Error('Missing project scope.');
  return 'visionary:build-preview:1:'+JSON.stringify([personId,workspaceId,id]);
}

function downloadZip(item) {
  const encoder=new TextEncoder();
  const zip=createStoredZip(Object.entries(item.files).map(([name,content])=>({name,bytes:encoder.encode(content)})));
  const url=URL.createObjectURL(zip);
  const link=document.createElement('a');
  link.href=url;
  link.download=item.title.replace(/[^\p{L}\p{N} _-]/gu,'').slice(0,70).trim().concat('.zip');
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

function BuildLibrary({scope,store,legacy,address,t}) {
  const [confirm,ask]=useState(null);
  const [rows,setRows]=useState([]);
  const [problem,setProblem]=useState('');
  useEffect(()=>{
    function refresh() {
      try {
        setRows([...(store?.list() || []),...(legacy?.list() || [])].sort((a,b)=>b.updated-a.updated));
      } catch { setProblem(storageFailure); }
    }
    refresh();
    window.addEventListener('storage',refresh);
    return ()=>window.removeEventListener('storage',refresh);
  },[store,legacy]);
  function remove(item) {
    try {
      (item.spec ? legacy : store).remove(item);
      if (!item.spec && !previewCache(previewDraftKey(scope,item.id)).remove()) setProblem(storageFailure);
      setRows(previous=>previous.filter(row=>row.id!==item.id));
      ask(null);
    } catch { setProblem('Reopen Build to check the latest version.'); }
  }
  if (!rows.length && !problem) return null;
  return <section className="sb-saved">
    <h2>{t('On this device')}</h2>
    {problem && <p role="alert">{t(problem)}</p>}
    {rows.map(item=>{
      const name=item.spec?.title || item.title;
      const interrupted=['failed','stopped'].includes(item.status);
      return <div className="sb-row" key={item.id}>
        <Link className="sb-saved-link" to={base+address(item)}>
          <strong dir="auto">{name}</strong>
          <span className="v-muted">
            {interrupted && t(item.status==='failed'?'Needs attention':'Stopped')+' · '}
            {new Date(item.updated).toLocaleDateString(scope.locale,{dateStyle:'medium'})}
            {item.origin && <> · <bdi>{item.origin.title}</bdi></>}
          </span>
          <ArrowRight size={17} aria-hidden="true"/>
        </Link>
        {confirm===item.id ? <div className="sb-actions">
          <ProductAction onClick={()=>remove(item)}>{t('Remove from device')}</ProductAction>
          <ProductAction variant="quiet" onClick={()=>ask(null)}>{t('Cancel')}</ProductAction>
        </div>:<button type="button" className="sb-action" aria-label={t('Remove {title} from this device',{title:name})} onClick={()=>ask(item.id)}>
          <Trash2 size={16} aria-hidden="true"/>
        </button>}
      </div>;
    })}
  </section>;
}

function SubjectPicker({scope,params,setParams,t}) {
  const query=useCurriculumOutline(scope.personId,scope.workspaceId);
  const subjects=query.isSuccess && !query.isPaused && query.data?.status==='ready' ? query.data.subjects : null;
  if (!subjects?.length) return null;
  const id=params.get('curriculum');
  const selected=subjects.find(item=>item.id===id);
  if (id && !selected) return null;
  return <select className="sb-subject" aria-label={t('Project subject')} value={selected?.id || ''}
    onChange={event=>{
      const next=new URLSearchParams();
      if (event.target.value) {
        next.set('curriculum',event.target.value);
        next.set('explore','1');
      }
      setParams(next);
    }}>
    <option value="">{t('Personal project')}</option>
    {subjects.map(subject=><option value={subject.id} key={subject.id}>{subject.title}</option>)}
  </select>;
}

function Progress({steps,t}) {
  return steps?.length ? <details className="sb-progress">
    <summary>{t('Build steps')}</summary>
    <ol>{steps.map((text,index)=><li dir="auto" key={index}>{t(text)}</li>)}</ol>
  </details>:null;
}

function Conversation({item,t,thread}) {
  const local=useRef(null);
  const feed=thread || local;
  useEffect(()=>{
    if (feed.current) feed.current.scrollTop=feed.current.scrollHeight;
  },[item.messages.length,item.status,feed]);
  if (!item.messages.length) return null;
  return <div className="sb-thread" ref={feed} role="log" aria-label={t('Project conversation')} tabIndex={0}>
    {item.messages.map((message,index)=><div key={index} data-author={message.role}>
      <span className="sr-only">{message.role==='user'?t('You'):'Visionary'}</span>
      <p dir="auto">{message.content}</p>
      <Progress steps={message.progress} t={t}/>
    </div>)}
  </div>;
}

function WorkArea({scope,item,t,patch,busy,runCheck,field,run}) {
  const names=Object.keys(item.files);
  const [selected,select]=useState('');
  const [code,showCode]=useState(false);
  const [problem,report]=useState('');
  const path=names.includes(selected)?selected:names[0];
  const hasPreview=Boolean(item.preview);
  const editing=names.length>0 && (code || !hasPreview);
  const changed=!sameFiles(item.preview,item.files);
  function edit(value) {
    const files={...item.files,[path]:value};
    const error=!validProjectFiles(files);
    report(error?'The project is too large. Shorten a file before continuing.':'');
    if (!error) patch({files,status:'idle',error:'',progress:[],checkpoint:null});
  }
  return <section className="sb-run sb-output" aria-label={t('Project preview')}>
    <div className="sb-toolbar">
      {hasPreview && <button type="button" className="sb-action" aria-pressed={!editing} onClick={()=>showCode(false)}>
        {t('Preview')}
      </button>}
      {names.length>0 && <button type="button" className="sb-action" aria-pressed={editing} onClick={()=>showCode(true)}>
        <FileCode2 size={16} aria-hidden="true"/>{t('Files')}
      </button>}
      <button type="button" className="sb-action sb-jump" onClick={()=>field.current?.focus()}>
        <Pencil size={16} aria-hidden="true"/>{t('Change')}
      </button>
      {names.length>0 && <button type="button" className="sb-action sb-zip" aria-label={t('Download ZIP')} title={t('Download ZIP')} onClick={()=>downloadZip(item)}>
        <Download size={17} aria-hidden="true"/><span>ZIP</span>
      </button>}
    </div>
    {hasPreview && <div hidden={editing}>
      <BuildPreview key={run} files={item.preview} storageKey={previewDraftKey(scope,item.id)} />
    </div>}
    {editing && <div className="sb-code">
      <select className="v-field" value={path} onChange={event=>{select(event.target.value);report('');}} aria-label={t('Project files')}>
        {names.map(name=><option key={name}>{name}</option>)}
      </select>
      <textarea value={item.files[path]} aria-label={path} readOnly={busy} wrap="off"
        dir="ltr" spellCheck="false" autoCapitalize="off" autoCorrect="off" onChange={event=>edit(event.target.value)}/>
      {problem && <p role="alert">{t(problem)}</p>}
    </div>}
    <div className="sb-test">
      {changed ? <span className="v-muted">{t(hasPreview?'Showing the last working version':'Files not checked yet')}</span> :
        <span><CheckCircle2 size={16} aria-hidden="true"/>{t('Check passed')}</span>}
      <div className="sb-actions">
        {editing && hasPreview && changed && <button type="button" disabled={busy} className="sb-action"
          onClick={()=>{patch({files:item.preview,error:'',status:'answered',progress:[],checkpoint:null});report('');}}>
          {t('Restore working files')}
        </button>}
        <button type="button" className="sb-action" disabled={busy || !hasIndex(item.files)}
          onClick={async()=>{if(await runCheck()) showCode(false);}}>
          <RotateCcw size={16} aria-hidden="true"/>{t(changed?'Check & run':'Run again')}
        </button>
      </div>
    </div>
  </section>;
}

function Studio({seed,scope,lesson,store,legacy,client,address,hasProjects,onStored}) {
  const {personId,workspaceId}=scope;
  const [params,setParams]=useSearchParams();
  const [item,show]=useState(seed);
  const [uploading,saving]=useState(false);
  const [saveNotice,report]=useState('');
  const [rename,editTitle]=useState(false);
  const [run,rerun]=useState(0);
  const current=useRef(seed);
  const operation=useRef(null);
  const upload=useRef(null);
  const field=useRef(null);
  const thread=useRef(null);
  const mounted=useRef(true);
  const onProject=useRef(onStored);
  const cache=useQueryClient();
  const t=builderCopy(item.locale);
  const busy=isRunning(item) || uploading;
  const output=Boolean(item.preview || Object.keys(item.files).length);
  const started=Boolean(item.messages.length || output || item.remote);
  const origin=started ? item.origin : lesson.origin;
  const back=landing(params);
  const guided=new URLSearchParams(back);
  guided.set('guided','1');

  const patch=useCallback((values)=>{
    let next={...current.current,...values};
    let saved=false;
    try {
      if (!store) throw Error();
      next=store.save(next);
      saved=true;
      if (mounted.current && values.files) report('');
    } catch (error) {
      if(mounted.current) report(error.code==='revision_conflict'?error.message:storageFailure);
    }
    current.current=next;
    if(mounted.current) {
      show(next);
      if(saved) onProject.current(next);
    }
    return saved;
  },[store]);

  const stop=useCallback(()=>{
    const active=operation.current;
    operation.current=null;
    active?.abort();
  },[]);
  useEffect(()=>{
    mounted.current=true;
    return ()=>{
      mounted.current=false;
      stop();
      upload.current?.abort();
    };
  },[stop]);

  const runCheck=useCallback(async()=>{
    if(operation.current || upload.current || !hasIndex(current.current.files)) return false;
    const controller=new AbortController();
    operation.current=controller;
    try {
      await reviewBuildFiles({project:current.current,signal:controller.signal,check:checkBuild,patch});
      if(controller.signal.aborted || current.current.status==='failed') return false;
      rerun(value=>value+1);
      return true;
    } finally {
      if (operation.current===controller) operation.current=null;
    }
  },[patch]);

  async function submit(text,signal,retry=false,spoken=false) {
    if(signal?.aborted || !mounted.current || (!retry && !text.trim())) return '';
    if(operation.current || upload.current || lesson.waiting) return t('Please wait while your project opens or saves.');
    const controller=new AbortController();
    operation.current=controller;
    const abort=()=>controller.abort();
    signal?.addEventListener('abort',abort,{once:true});
    report('');
    const project=current.current;
    const example=origin && origin.to===lesson.origin?.to ? lesson.lesson : null;
    const setting=Number(params.get('setting') || 0);
    const context=origin ? [
      'Current lesson: '+origin.title,example?.name,example?.note,example?.brief,
      example?.settings?.[setting] && [example.input,example.settings[setting],example.results?.[setting]].filter(Boolean).join(' · '),
    ].filter(Boolean).join('\n') : '';
    const first=!project.messages.length && !project.remote;
    try {
      return await runBuildTurn({
        accountId:personId,workspaceId,context,runner:runBuild,signal:controller.signal,retry,spoken,text,project,
        // Persist a verified source once, never infer a lesson from the URL.
        patch:first?values=>patch({...values,origin:origin || null}):patch,
      });
    } finally {
      signal?.removeEventListener('abort',abort);
      if(operation.current===controller) operation.current=null;
    }
  }

  const live=useStudentLive({
    locale:item.locale,contextKey:'build:'+item.id,direct:true,
    onTurn:(text,{signal,spoken})=>submit(text,signal,false,spoken),onInterrupt:stop,
  });
  function send(text) {
    if (!text.trim() || operation.current || upload.current || lesson.waiting) return;
    if(live.open) void live.send(text);
    else void submit(text);
  }
  function changeDraft(draft) {
    if(live.speaking) live.interrupt();
    if(current.current.revision>0) patch({draft});
    else {
      current.current={...current.current,draft};
      show(current.current);
    }
  }
  async function saveProject() {
    if(operation.current || upload.current || !sameFiles(current.current.preview,current.current.files)) return;
    const controller=new AbortController();
    upload.current=controller;
    saving(true);
    report('Saving to Projects…');
    try {
      const saved=await saveBuildApp(client,current.current,controller.signal);
      if(controller.signal.aborted) return;
      const key=['account',personId,'workspace-apps',workspaceId,'apps'];
      cache.setQueryData([...key,'item',saved.item.id],saved);
      void cache.invalidateQueries({queryKey:[...key,'projects','list']});
      void cache.invalidateQueries({queryKey:['account',personId,'workspace-files',workspaceId]});
      const kept=patch({remote:{id:saved.item.id,revision:saved.revision},autoTitle:false});
      if(kept) report('Saved to Projects.');
    } catch(error) {
      if(!controller.signal.aborted) report(error.code==='project_size' || error.status===413
        ? 'Too large for Projects. Download the ZIP or reduce your files.'
        : error.code==='revision_conflict'
        ? 'This project changed elsewhere. Open the latest version in Projects before saving.'
        : 'Couldn’t confirm the save. Check Projects before trying again, or download the app.');
    } finally {
      if(!controller.signal.aborted) { upload.current=null; saving(false); }
    }
  }

  const activeStatus=t(item.status==='building'?item.progress.at(-1) || 'Working…':'Checking…');
  const interrupted=['failed','stopped'].includes(item.status);
  return <div className="v-page student-builder sb-conversation" lang={item.locale}>
    <header className="sb-heading">
      <div className="sb-title">
        {(started || item.ask) && <Link className="sb-back" to={href(back)}><ChevronLeft size={17} aria-hidden="true"/>{t('All builds')}</Link>}
        {rename ? <form className="sb-actions" onSubmit={event=>{
          event.preventDefault();
          const title=event.currentTarget.elements.projectName.value.trim();
          if(title){patch({title,autoTitle:false});editTitle(false);}
        }}>
          <input className="v-field" name="projectName" aria-label={t('Project title')} maxLength={120} defaultValue={item.title} required autoFocus/>
          <ProductAction type="submit">{t('Done')}</ProductAction>
          <ProductAction variant="quiet" onClick={()=>editTitle(false)}>{t('Cancel')}</ProductAction>
        </form> : <div className="sb-name">
          <h1 className="v-title" dir="auto">{started?item.title:t('Build')}</h1>
          {started && !item.remote && <button type="button" className="sb-action" disabled={busy} aria-label={t('Rename')} onClick={()=>editTitle(true)}><Pencil size={16} aria-hidden="true"/></button>}
        </div>}
        {origin && <Link className="sb-link sb-source" to={origin.to}>
          <span>{t('From Learn')} · <bdi>{origin.title}</bdi></span><ChevronRight size={16} aria-hidden="true"/>
        </Link>}
        {item.ask && <Link className="sb-link sb-source" to={'/dashboard/ask?thread='+encodeURIComponent(item.ask.threadId)}>
          <span>{t('From Ask')} · <bdi>{item.ask.title}</bdi></span><ChevronRight size={16} aria-hidden="true"/>
        </Link>}
      </div>
      <div className="sb-save">
        <div className="sb-actions">
          {item.remote ? <>
            <Link className="sb-action" to={'/dashboard/projects?item='+item.remote.id}><FolderOpen size={17} aria-hidden="true"/>{t('Open project')}</Link>
            <Link className="sb-action" to={'/dashboard/files?item='+item.remote.id}>{t('Files')}</Link>
          </> : <>
            {!started && hasProjects && <Link className="sb-action" to={href(new URLSearchParams([...back,['documents','1']]))}>
              <Code2 size={17} aria-hidden="true"/>{t('Documents & code')}
            </Link>}
            <Link className="sb-action" to="/dashboard/projects"><FolderOpen size={17} aria-hidden="true"/>{t('Projects')}</Link>
          </>}
          {item.preview && <ProductAction busy={uploading} disabled={busy || rename || !sameFiles(item.preview,item.files)} onClick={saveProject}>
            {t(item.remote?'Update in Projects':'Save to Projects')}
          </ProductAction>}
        </div>
        {(saveNotice || started) && <p className="v-muted" role="status">
          {t(saveNotice || (item.revision?'Saved on this device.':'Drafts stay on this device.'))}
        </p>}
      </div>
    </header>
    {lesson.missing && <p role="status">{t(lesson.waiting?'Opening your lesson…':'The lesson could not be opened. You can start with your own idea.')}</p>}
    <div className="sb-studio" data-open={output}>
      {output && <WorkArea {...{scope,item,t,patch,busy,runCheck,field,run}}/>}
      <div className="sb-chat">
        {!started && <h2>{t('What would you like to make?')}</h2>}
        {item.ask && <details className="sb-origin">
          <summary>{t('Ask conversation')}</summary>
          <Conversation item={item.ask} t={t}/>
        </details>}
        <Conversation item={item} t={t} thread={thread}/>
        {isRunning(item) && <div className="sb-task">
          <p role="status" dir="auto">{activeStatus}</p>
          {item.progress.length>1 && <Progress steps={item.progress} t={t}/>}
        </div>}
        {interrupted && <div className="sb-interruption">
          <p role={item.error?'alert':'status'} dir="auto">{t(item.error || 'Stopped')}</p>
          <Progress steps={item.progress} t={t}/>
          <ProductAction disabled={busy} onClick={()=>item.task==='check' || (item.status==='stopped' && item.checkpoint)
            ? runCheck() : submit('',null,true)}>
            <RotateCcw size={16} aria-hidden="true"/>{t(item.status==='failed'?'Retry':'Resume')}
          </ProductAction>
        </div>}
        <form className="sb-prompt" onSubmit={event=>{event.preventDefault();send(item.draft);}}>
          <textarea ref={field} value={item.draft} maxLength={12000} rows={2} dir="auto"
            aria-label={t(started?'Describe a change':'Describe your project')}
            placeholder={started?t('Ask for a change…'):lesson.topic?t('Describe an idea for {topic}',{topic:lesson.topic}):scope.role==='teacher'?
              teacherText(item.locale,'Create a quiz with instant feedback…','तुरंत प्रतिक्रिया वाली प्रश्नोत्तरी बनाएँ…','তাৎক্ষণিক প্রতিক্রিয়া সহ একটি কুইজ তৈরি করুন…'):
              t('Make a study planner with a checklist…')}
            onFocus={()=>{if(thread.current) thread.current.scrollTop=thread.current.scrollHeight;}}
            onChange={event=>changeDraft(event.target.value)}
            onKeyDown={event=>{
              if(event.key==='Enter' && !event.shiftKey && !event.nativeEvent.isComposing){
                event.preventDefault();
                send(item.draft);
              }
            }}/>
          {isRunning(item) ? <button type="button" onClick={()=>{stop();live.interrupt();}} aria-label={t('Stop')}>
            <Square size={15} fill="currentColor" aria-hidden="true"/>
          </button> : <button type="submit" disabled={busy || lesson.waiting || !item.draft.trim()} aria-label={t('Send')}>
            <ArrowUp size={22} aria-hidden="true"/>
          </button>}
        </form>
        {!started && !item.ask && <div className="sb-row">
          {!params.get('learning') && !curriculumLinkKind(params.get('curriculum')) && <SubjectPicker {...{scope,params,setParams,t}}/>}
          <Link className="sb-action sb-guided" to={href(guided)}>{t('Guided examples')}<ChevronRight size={16} aria-hidden="true"/></Link>
        </div>}
        {!started && <p className="v-muted">{t('Drafts stay on this device.')}</p>}
      </div>
    </div>
    {!started && !item.ask && <BuildLibrary {...{scope,store,legacy,address,t}}/>}
  </div>;
}

export default function BuildConversation({scope,lesson,hasProjects,address}) {
  const {personId,workspaceId,locale}=scope;
  const t=builderCopy(locale);
  const [params,setParams]=useSearchParams();
  const local=params.get('buildId');
  const remote=params.get('buildApp');
  const ask=params.get('ask');
  const route=JSON.stringify([local,remote,ask]);
  const hydrated=useHydrated();
  const [entry,open]=useState(null);
  const client=useMemo(()=>createWorkspaceAppsClient({getAccountId:()=>personId,workspaceId}),[personId,workspaceId]);
  const {store,legacy}=useMemo(()=>{
    if (!hydrated) return {};
    try {
      const keys={personId,workspaceId};
      return {store:buildDrafts(keys,window.localStorage),legacy:studentProjects(keys,window.localStorage)};
    } catch {return {};}
  },[hydrated,personId,workspaceId]);
  const identified=useRef(null);
  useEffect(()=>{
    if (!hydrated) return;
    if(local && identified.current===local) {
      open(previous=>previous?.route===route?previous:{...previous,route});
      return;
    }
    identified.current=local;
    const controller=new AbortController();
    const failed=error=>open({route,error});
    async function load() {
      try {
        if (remote) {
          const result=await readBuildApp(client,remote,controller.signal);
          if(controller.signal.aborted) return;
          const saved=matchingBuild(store,result);
          if (saved) return setParams(address(saved),{replace:true});
          const item=newBuild({locale,title:result.content.title || result.item.name || t('Untitled app')});
          const source={id:remote,revision:result.revision};
          open({route,item:{...item,autoTitle:false,remote:source,files:result.content.buildFiles}});
        } else if (local) {
          const item=store?.get(local);
          if(!item) return failed(missing);
          open({route,item});
        } else {
          const handoff=ask && readAskHandoff({accountId:personId,workspaceId,key:ask});
          if(ask && !handoff) return failed('This Ask conversation is unavailable. Reopen it in Ask.');
          const item=newBuild({locale,handoff,title:t('Untitled app')});
          if(handoff) item.draft=builderCopy(item.locale)('Build an interactive app from this conversation.');
          open({route,item});
        }
      } catch { if(!controller.signal.aborted) failed(remote?remoteFailure:missing); }
    }
    void load();
    return ()=>controller.abort();
  },[hydrated,store,client,local,remote,ask,route,personId,workspaceId,locale]);
  function onStored(item) {
    if(identified.current===item.id) return;
    identified.current=item.id;
    setParams(address(item),{replace:true});
  }
  if(!entry?.item || (entry.route!==route && entry.item.id!==local)) return <div className="v-page student-builder" lang={locale}>
    <h1 className="v-title">{t('Build')}</h1>
    {entry?.route===route && entry.error ? <div className="sb-plan">
      <p role="status">{t(entry.error)}</p>
      <ProductAction to={href(landing(params))}>{t('Back to Build')}</ProductAction>
    </div>:<p role="status">{t('Opening your project…')}</p>}
  </div>;
  return <Studio key={entry.item.id} seed={entry.item} {...{scope,lesson,store,legacy,client,address,hasProjects,onStored}}/>;
}

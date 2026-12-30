import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ArrowUp, CheckCircle2, ChevronLeft, ChevronRight, Code2, Download, Ellipsis, FileJson, FolderOpen, Pencil, Play, RotateCcw, Trash2 } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import ProductAction from '@/components/ui/ProductAction';
import { useHydrated } from '@/hooks/useHydrated';
import { useCurriculumOutline } from '@/hooks/useCurriculumProgress';
import { useLearningResume } from '@/hooks/useLearningResume';
import { exampleParams, examplePath, requestedCurriculum, resolvedCurriculum } from '@/lib/curriculumLinks';
import { exampleFor, exampleContent, subjectExample } from '@/lib/chapterExamples';
import { studyArt } from '@/lib/studyArt';
import { blueprints, lessonBlueprint, planSketch, sketchDocument, validSketch } from '@/lib/buildSketch';
import { builderCopy } from '@/lib/studentBuildCopy';
import { compileFormula } from '@/lib/buildFormula';
import runtime from '@/lib/buildRuntime.js?raw';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { studentProjects, openBuildProject, saveBuildProject } from '@/services/studentProjects';
import { useStudentLive } from './StudentLive';
import BuildConversation from './BuildConversation';
import './student-builder.css';

const base = '/dashboard/build';
function draftAddress(item) {
  const from=new URLSearchParams(item.origin?.to?.split('?')[1]);
  const node=from.get('node');
  const session=from.get('session');
  const params=new URLSearchParams(item.spec?{studio:item.id}:{buildId:item.id});
  if (node) {
    params.set('curriculum',node);
    for(const [key,value] of Object.entries(exampleParams(from))) params.set(key,value);
  } else if (session) params.set('learning',session);
  return '?'+params;
}
const storageFailure = 'Device storage is unavailable. Download your files or save to Projects before leaving.';
const tests = {
  formula:'Check a missing input',
  capacitor:'Change the gap and check the output', trolley:'Change the force and check the output',
  circuit:'Change the resistance and check the output', list:'Add a task and check it off',
  calculator:'Check addition and division by zero', counter:'Count one step towards the goal',
  cards:'Flip the first card and check the answer', page:'Open a section and check its contents',
};

function download(name,text) {
  const href=URL.createObjectURL(new Blob([text], {type:name.endsWith('html')?'text/html;charset=utf-8':'application/json'}));
  const link=document.createElement('a');
  link.href=href;
  link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(href),30000);
}

function ProjectActions({project,html,t}) {
  const menu=useRef(null);
  const close=()=>{ menu.current.open=false; };
  useEffect(()=>{
    function dismiss(event) {
      if(menu.current?.open && !menu.current.contains(event.target)) close();
    }
    document.addEventListener('pointerdown',dismiss);
    return ()=>document.removeEventListener('pointerdown',dismiss);
  },[]);
  return <details className="sb-menu" ref={menu}
    onBlur={event=>{if(event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close();}}
    onKeyDown={event=>{
      if(event.key==='Escape' && menu.current.open) {
        event.preventDefault();
        close();
        menu.current.querySelector('summary').focus();
      }
    }}>
    <summary><Ellipsis size={20} aria-hidden="true"/><span>{t('More')}</span></summary>
    <div>
      <button type="button" onClick={()=>{download('index.html',html);close();menu.current.querySelector('summary').focus();}}>
        <Download size={17}/>{t('Download app')}
      </button>
      {project.remote && <Link to={'/dashboard/projects?item='+project.remote.id}>
        <FolderOpen size={17}/>{t('Open project')}
      </Link>}
      <Link to="/dashboard/projects"><FolderOpen size={17}/>{t('Projects')}</Link>
    </div>
  </details>;
}

function RunningApp({html,kind,onStatus,check,field,preview,t}) {
  const ref=useRef(null);
  const [source,setSource]=useState('');
  const [retry,setRetry]=useState(0);
  const [height,setHeight]=useState();
  useEffect(()=>{
    onStatus('checking');
    const timer=setTimeout(()=>onStatus('unavailable'),7000);
    function receive(event) {
      if(event.source!==ref.current?.contentWindow || event.origin!=='null') return;
      if(event.data?.type==='visionary-project-size' && Number.isSafeInteger(event.data.height)) {
        setHeight(Math.min(780,Math.max(220,event.data.height+2)));
        return;
      }
      if(event.data?.type!=='visionary-project-tested' || typeof event.data.ok!=='boolean') return;
      clearTimeout(timer);
      onStatus(event.data.ok?'passed':'failed');
    }
    window.addEventListener('message',receive);
    setSource(html);
    return ()=>{clearTimeout(timer); window.removeEventListener('message',receive);};
  },[html,onStatus,retry]);
  const status={passed:'Check passed',checking:'Checking…',failed:'Check failed',unavailable:'Preview unavailable'}[check];
  return <section className="sb-run" aria-label={t('Project preview')} ref={preview} tabIndex={-1}>
    <div className="sb-toolbar">
      <h2>{t('Preview')}</h2>
      <button type="button" className="sb-action" onClick={()=>setRetry(value=>value+1)}>
        <RotateCcw size={16} aria-hidden="true"/>{t('Run again')}
      </button>
      <button type="button" className="sb-action sb-jump" onClick={()=>field.current?.focus()}>
        <Pencil size={16} aria-hidden="true"/>{t('Change')}
      </button>
    </div>
    {source && <iframe key={retry} title={t('{title} preview',{title:t(blueprints[kind][0])})} ref={ref} style={{height}} sandbox="allow-scripts"
      referrerPolicy="no-referrer" allow="camera 'none'; microphone 'none'; geolocation 'none'; clipboard-write 'none'" srcDoc={source}/>}
    <div className="sb-test" data-status={check}>
      <span role="status">{check==='passed' && <CheckCircle2 size={16} aria-hidden="true"/>}{t(status)}</span>
      {check==='passed' && <details>
        <summary>{t('Preview checks')}</summary>
        <p>{t(tests[kind])}</p>
      </details>}
      {check==='unavailable' && <p>{t('Run again or download the app.')}</p>}
      {check==='failed' && <p>{t('Check your files and run again.')}</p>}
    </div>
  </section>;
}

function FileReview({spec,html,propose,t}) {
  const [draft,setDraft]=useState(JSON.stringify(spec,null,2));
  const [error,setError]=useState('');
  const [formula,setFormula]=useState(spec.formula);
  function review() {
    try {
      const next=JSON.parse(draft);
      if (!validSketch(next)) throw Error();
      propose({spec:next,summary:t('Apply the changes in project.json and run the preview checks again.')});
      setError('');
    } catch {setError(t('Check the JSON or restore the original file.'));}
  }
  return <details className="sb-files">
    <summary>{t('Project files')}</summary>
    {spec.formula && <>
      <div className="sb-row">
        <label htmlFor="build-formula">formula.txt</label>
        <button className="sb-action" type="button" onClick={()=>download('formula.txt',formula)}>{t('Download')}</button>
      </div>
      <input className="v-field" id="build-formula" maxLength={180} value={formula}
        onChange={event=>setFormula(event.target.value)}/>
      {!compileFormula(formula) && <p role="alert">{t('Use a formula like distance = speed * time.')}</p>}
      <ProductAction disabled={!compileFormula(formula) || formula===spec.formula}
        onClick={()=>propose({spec:{...spec,formula},summary:t('Calculate {formula}',{formula})})}>{t('Try formula')}</ProductAction>
    </>}
    <div className="sb-row">
      <label htmlFor="build-source"><FileJson size={16} aria-hidden="true"/>project.json</label>
      <button type="button" className="sb-action" onClick={()=>download('project.json',draft)}>
        <Download size={16} aria-hidden="true"/>{t('Download')}
      </button>
    </div>
    <textarea id="build-source" value={draft} onChange={event=>setDraft(event.target.value)} rows={12} spellCheck={false} maxLength={24000}/>
    {error && <p role="alert">{error}</p>}
    <div className="sb-actions">
      <ProductAction onClick={review} disabled={draft===JSON.stringify(spec,null,2)}>{t('Review edits')}</ProductAction>
      <ProductAction variant="quiet" onClick={()=>{setDraft(JSON.stringify(spec,null,2));setError('');}}>{t('Restore file')}</ProductAction>
    </div>
    <details>
      <summary>index.html · {t('Generated from project.json')}</summary>
      <pre tabIndex="0">{html}</pre>
    </details>
  </details>;
}

function useLesson(scope,params) {
  const {personId,workspaceId,locale}=scope;
  const node=requestedCurriculum(params);
  const options=exampleParams(params);
  const source=useCurriculumOutline(node ? personId : null,workspaceId,node);
  const chapter=!source.isError && !source.isPaused && resolvedCurriculum(source.data,node);
  const published=params.get('learning');
  const {read}=useLearningResume({accountId:personId,workspaceId,sessionId:published || null});
  const session=published && !read.isError && !read.isPaused && read.data?.session?.status==='active' && read.data.publishedLesson;
  if (options.lab==='trolley' && !published && node && source.isSuccess && !source.isPaused &&
      source.data?.status==='ready' && source.data.node?.kind==='subject' && source.data.node.id===node &&
      studyArt({subject:source.data.node.title})==='physics') return {
    model:'trolley',topic:builderCopy(locale)('Forces and motion'),lesson:exampleContent('trolley',options.teach || locale),
    origin:{title:[source.data.node.title,builderCopy(locale)('Forces and motion')].join(' · '),to:examplePath('learn',node,{...options,lab:'trolley'})},
  };
  const featured=node && source.isSuccess && !source.isPaused && subjectExample(source.data,node);
  const model=featured ? featured.model : chapter ? exampleFor(chapter.title,studyArt({subject:chapter.trail[0].title})) : null;
  const subject=node && source.isSuccess && !source.isPaused && source.data?.status==='ready' &&
    source.data.node?.id===node && source.data.node?.kind==='subject' && source.data.node.title;
  const topic=chapter?.title || session?.title || subject || (featured && source.data.node?.title) || '';
  return {
    model, topic, lesson:model ? exampleContent(model,options.teach || locale) : null,
    origin:topic ? {title:[chapter?.trail[0]?.title,topic].filter(Boolean).join(' · '),to:published
      ? '/dashboard/learn?'+new URLSearchParams({session:published}) : examplePath('learn',node,options)} : null,
    waiting:Boolean(node && source.isPending && !source.isPaused || published && read.isPending && !read.isPaused),
    missing:Boolean((node || published) && !topic),
  };
}

export default function StudentBuilder(props) {
  const [params]=useSearchParams();
  const lesson=useLesson(props.scope,params);
  if (params.has('studio') || params.has('app') || params.get('guided')==='1') {
    return <GuidedBuilder {...props} lesson={lesson}/>;
  }
  return <BuildConversation scope={props.scope} lesson={lesson} hasProjects={props.hasProjects} address={draftAddress}/>;
}

function GuidedBuilder({scope,hasProjects,onCodeProject,lesson}) {
  const [params,setParams]=useSearchParams();
  const {personId,workspaceId,locale}=scope;
  const t=builderCopy(locale);
  const preview=useRef(null),proposal=useRef(null);
  const hydrated=useHydrated();
  const cache=useQueryClient();
  const app=params.get('app');
  const local=params.get('studio');
  const client=useMemo(()=>createWorkspaceAppsClient({getAccountId:()=>personId,workspaceId}),[personId,workspaceId]);
  const store=useMemo(()=>{
    if (!hydrated) return null;
    try { return studentProjects({personId,workspaceId},window.localStorage); } catch {return null;}
  },[hydrated,personId,workspaceId]);
  const [rows,setRows]=useState([]);
  const [project,show]=useState(null);
  const [plan,propose]=useState(null);
  const [draft,type]=useState('');
  const [notice,tell]=useState('');
  const [saveInfo,report]=useState('');
  const [busy,setBusy]=useState(false);
  const [askRemove,confirmRemove]=useState(null);
  const [check,mark]=useState('checking');
  const [run,rerun]=useState(0);
  const [handoff,offerCode]=useState(null);
  const save=useRef(null), field=useRef(null), active=useRef(null);
  const getRows=useCallback(()=>{
    try {
      if (!store) throw Error();
      setRows(store.list());
    } catch {setRows([]);report(storageFailure);}
  },[store]);
  useEffect(()=>{
    if (!hydrated) return;
    const controller=new AbortController();
    const {signal}=controller;
    const stopping=()=>{
      controller.abort();
      save.current?.abort();
      save.current=null;
    };
    setBusy(false);
    if(!app && local && local===active.current) {getRows();return stopping;}
    show(null);propose(null);type('');tell('');report('');offerCode(null);
    active.current=null;
    getRows();
    if(app) {
      setBusy(true);
      openBuildProject(client,app,signal).then(result=>{
        if(signal.aborted) return;
        const id=crypto.randomUUID();
        active.current=id;
        show({id,revision:0,spec:result.content.build,history:[],remote:{id:app,revision:result.revision}});
        report('Opened from Projects.');
      }).catch(()=>{if(!signal.aborted) report('This workspace project could not be opened. Check your access in Projects.');})
        .finally(()=>{if(!signal.aborted)setBusy(false);});
    } else if (local) {
      let item;
      try {item=store?.get(local);} catch {report(storageFailure);}
      if (item) {
        active.current=item.id;show(item);
        report('Opened from this device.');
      } else tell('This draft is unavailable on this device.');
    }
    return stopping;
  },[store,client,app,local,getRows,hydrated]);

  const spec=project?.spec;
  const origin=project?.origin || (!spec && lesson.origin);
  const html=useMemo(()=>spec && sketchDocument(spec,runtime,locale),[spec,locale]);
  function respond(message) {
    if (busy) return t('Please wait while your project opens or saves.');
    const request=message.trim().slice(0,500);
    if (!request) return '';
    if (spec && /^(?:please )?(?:show|open|review|see)(?: me)? (?:the |my )?(?:files|code|source|project files)\b/i.test(request)) {
      const files=document.querySelector('.student-builder .sb-files');
      if (files) {files.open=true;files.querySelector('summary')?.focus();}
      type('');
      return t('I opened your project files.');
    }
    if (spec && !plan && /^(?:please )?(?:run|restart|test|check|replay)(?: it| the app| the project| my project)?(?: again)?[.!]?$/i.test(request)) {
      mark('checking');rerun(n=>n+1);type('');
      return t('Running the checks again.');
    }
    if(spec && /what (?:does|can) (?:it|this|my app)|how (?:does|do) (?:it|this|I use)|explain (?:it|the app|this)/i.test(request)) {
      const answer=spec.description+(spec.formula?' '+t('Calculate {formula}',{formula:spec.formula}):'');
      tell(answer);type('');
      return answer;
    }
    if (plan?.spec && /^(?:yes|go ahead|run it|make it|apply it|build it|हाँ|हां|चलाएँ|চালান|হ্যাঁ)[.!]?$/i.test(request)) {
      apply();
      return t('Running the app and checking its controls.');
    }
    const result=planSketch(request,{...lesson,locale,previous:plan?.spec || spec});
    type('');
    offerCode(null);
    if (result.question) {
      const context=spec?'Current app settings: '+JSON.stringify(spec):lesson.topic?'Topic: '+lesson.topic:'';
      const prompt=[request,context].filter(Boolean).join('\n');
      if(onCodeProject && new TextEncoder().encode(prompt).length<=4000) offerCode({
        id:crypto.randomUUID(),title:spec?.title || request.slice(0,90),prompt,
      });
      tell(result.question);
      return t(result.question);
    }
    propose({...result,request:plan?.request ? plan.request+' · '+request : request});
    tell('');
    return result.summary+' '+t('Shall I run it?');
  }
  const live=useStudentLive({locale,contextKey:'build:'+(project?.id || lesson.topic || 'new'),
    onTurn:async(message,{signal})=>signal.aborted?'':respond(message)});
  function submit(message) {
    live.interrupt();
    const reply=respond(message);
    if (reply && live.active) live.speak(reply);
  }
  function keep(item) {
    try {
      const next=store?.save(item);
      if (!next) throw Error();
      show(next);
      report('Saved on this device.');
      getRows();
      return true;
    } catch (error) {
      show(item);
      report(error.message?.startsWith('This project changed')?error.message:storageFailure);
    }
  }
  function apply() {
    if(!plan || busy) return;
    const item={id:crypto.randomUUID(),revision:0,origin:lesson.origin,...project,spec:plan.spec,
      history:[...(project?.history || []),[plan.request,plan.summary].filter(Boolean).join(' — ').slice(0,1000)].slice(-20)};
    active.current=item.id;
    mark('checking');tell('');propose(null);type('');
    const stored=keep(item);
    if (!local && stored) setParams(draftAddress(item),{replace:Boolean(app)});
    requestAnimationFrame(()=>{
      preview.current?.focus({preventScroll:true});
      preview.current?.scrollIntoView({block:'nearest'});
    });
  }
  async function upload() {
    if (!project || save.current || busy) return;
    const controller=new AbortController();
    save.current=controller;setBusy(true);report('Saving to Projects…');
    try {
      const result=await saveBuildProject(client,project,controller.signal);
      if (controller.signal.aborted) return;
      const key=['account',personId,'workspace-apps',workspaceId,'apps'];
      cache.setQueryData([...key,'item',result.item.id],result);
      void cache.invalidateQueries({queryKey:[...key,'projects','list']});
      keep({...project,remote:{id:result.item.id,revision:result.revision}});
      report('Saved to Projects.');
    } catch(error) {
      if (!controller.signal.aborted) report(error.code==='revision_conflict'
        ? 'This project changed elsewhere. Open the latest version in Projects before saving.'
        : 'Couldn’t confirm the save. Check Projects before trying again, or download the app.');
    } finally {
      if (!controller.signal.aborted) {save.current=null;setBusy(false);}
    }
  }

  const suggestion=lessonBlueprint(lesson.model,lesson.topic);
  const options=lesson.topic ? [...new Set([suggestion,'cards','formula','list'])] : ['capacitor','list','calculator','formula'];
  const docs=new URLSearchParams(params);
  docs.set('documents','1');docs.delete('app');docs.delete('studio');
  const back=new URLSearchParams(params);
  back.delete('app');back.delete('studio');
  back.delete('guided');
  const builds=base+(back.size?'?'+back:'');
  const opening=Boolean((local || app) && !spec && (busy || !hydrated || (!notice && !saveInfo)));
  return <div className="v-page student-builder" lang={locale}>
    <header className="sb-heading">
      <div className="sb-title">
        <Link className="sb-back" to={builds}><ChevronLeft size={18} aria-hidden="true"/>{t('All builds')}</Link>
        <h1 className="v-title" dir="auto">{spec?.title || t('Build')}</h1>
        {origin && <Link className="sb-link sb-source" to={origin.to}>
          <span>{t('From Learn')} · <bdi>{origin.title}</bdi></span><ChevronRight size={16} aria-hidden="true"/>
        </Link>}
      </div>
      {spec ? <div className="sb-save">
        <div className="sb-actions">
          <ProductAction variant="primary" disabled={Boolean(plan) || check!=='passed'} busy={busy} onClick={upload}>
            {t(project.remote?'Update in Projects':'Save to Projects')}
          </ProductAction>
          <ProjectActions project={project} html={html} t={t}/>
        </div>
        <p className="v-muted" role="status">{t(saveInfo)}</p>
      </div> : <div className="sb-actions">
        {hasProjects && <ProductAction variant="quiet" to={base+'?'+docs}><Code2 size={17}/>{t('Documents & code')}</ProductAction>}
        <ProductAction variant="quiet" to="/dashboard/projects"><FolderOpen size={17}/>{t('Projects')}</ProductAction>
      </div>}
    </header>
    {!spec && lesson.missing && <p role="status">{t(lesson.waiting?'Opening your lesson…':'The lesson could not be opened. You can start with your own idea.')}</p>}
    {opening ? <p role="status">{t('Opening your project…')}</p> : (app || local) && !spec ?
      <div className="sb-plan"><p role="status">{t(saveInfo || notice)}</p><ProductAction to={builds}>{t('Back to Build')}</ProductAction></div>
    : <div className="sb-studio" data-open={Boolean(spec)}>
      {spec && <RunningApp key={run+':'+project.history.length+':'+project.id+':'+JSON.stringify(spec)}
        html={html} kind={spec.kind} onStatus={mark} check={check} field={field} preview={preview} t={t}/>}
      <div className="sb-chat">
        <h2>{t(spec?'Change your app':'What would you like to make?')}</h2>
        <form className="sb-prompt" onSubmit={event=>{event.preventDefault();submit(draft);}}>
          <textarea rows={2} maxLength={500} ref={field}
            aria-label={t(spec?'Describe a change':'Describe your project')}
            placeholder={spec ? t(spec.reset?'Try “Make it green”':'Try “Add a reset button”')
              : lesson.topic?t('Describe an idea for {topic}',{topic:lesson.topic}):t('Make a study planner with a checklist…')}
            value={draft} disabled={busy} onChange={event=>{if(live.speaking) live.interrupt();type(event.target.value);}}
            onKeyDown={event=>{
              if(event.key==='Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();submit(draft);
              }
            }}/>
          <button disabled={!draft.trim() || busy} type="submit" aria-label={t(spec?'Plan changes':'Plan project')}><ArrowUp size={22} aria-hidden="true"/></button>
        </form>
        {!plan && !spec && <div className="sb-actions sb-options">
          {options.map(kind=><button type="button" key={kind} disabled={busy || lesson.waiting} onClick={()=>submit(t(blueprints[kind][0]))}>
            {t(blueprints[kind][0])}
          </button>)}
        </div>}
        {notice && <p role="status">{t(notice)}</p>}
        {handoff && onCodeProject && <div className="sb-plan">
          <p>{t('Save this request in a new private code project.')} {spec && t('Include the current app settings.')}</p>
          <ProductAction busy={busy} onClick={async()=>{
            setBusy(true);
            try{await onCodeProject(handoff);}
            catch{tell('The code project could not be confirmed. Try again to check the same project.');}
            finally{setBusy(false);}
          }}>{t('Create code project')}</ProductAction>
        </div>}
        {plan && <section aria-label={t('Project plan')} className="sb-plan" tabIndex={-1} ref={proposal}>
          <strong>{spec && plan.spec.title===spec.title ? t('Plan') : plan.spec.title}</strong>
          <p aria-live="polite">{plan.summary}</p>
          <p className="v-muted">{t('Preview checks')} · {t(tests[plan.spec.kind])}</p>
          <div className="sb-actions">
            <ProductAction variant="primary" onClick={apply} disabled={busy}><Play size={16}/>{t(spec?'Apply & run':'Build & run')}</ProductAction>
            <ProductAction variant="quiet" onClick={()=>{propose(null);tell('');field.current?.focus();}}>{t('Cancel')}</ProductAction>
          </div>
        </section>}
        {!spec && !plan && <p className="v-muted">{t(saveInfo || 'Drafts stay on this device.')}</p>}
        {spec && <div className="sb-tools">
          <FileReview key={project.id+':'+JSON.stringify(spec)} spec={spec} html={html} t={t} propose={result=>{
            propose(result);tell('');offerCode(null);
            requestAnimationFrame(()=>proposal.current?.focus());
          }}/>
          {project.history.length>0 && <details className="sb-history">
            <summary>{t('Project history')}</summary>
            <ol reversed>{[...project.history].reverse().map((line,index)=><li key={index} dir="auto">{line}</li>)}</ol>
          </details>}
        </div>}
      </div>
    </div>}
    {!spec && !opening && !app && !plan && rows.length>0 && <section className="sb-saved">
      <h2>{t('On this device')}</h2>
      {rows.map(item=><div className="sb-row" key={item.id}>
        <Link className="sb-saved-link" to={base+draftAddress(item)}>
          <strong dir="auto">{item.spec.title}</strong>
          <span className="v-muted">{new Date(item.updated).toLocaleDateString(locale,{dateStyle:'medium'})}
            {item.origin && <> · <bdi>{item.origin.title}</bdi></>}
          </span>
          <ArrowRight size={18} aria-hidden="true"/>
        </Link>
        {askRemove===item.id ? <div className="sb-actions">
          <ProductAction onClick={()=>{try{store.remove(item);getRows();confirmRemove(null);}catch{tell('Reopen Build to check the latest version.');}}}>{t('Remove from device')}</ProductAction>
          <ProductAction variant="quiet" onClick={()=>confirmRemove(null)}>{t('Cancel')}</ProductAction>
        </div>:<button type="button" className="sb-action" aria-label={t('Remove {title} from this device',{title:item.spec.title})} onClick={()=>confirmRemove(item.id)}><Trash2 size={16}/></button>}
      </div>)}
    </section>}
  </div>;
}

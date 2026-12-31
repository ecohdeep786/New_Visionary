import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { useEffect, useMemo, useRef, useState } from 'react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { privateProjects } from '@/services/privateProjects';
import { copilotAddress } from '@/services/projectCopilotClient';
import PrivateProjectList from '@/components/dashboard/PrivateProjectList';
import PrivateProjectEditor from '@/components/dashboard/PrivateProjectEditor';
import StudentBuilder from '@/components/student/StudentBuilder';
import ProductAction from '@/components/ui/ProductAction';
import ProductState from '@/components/ui/ProductState';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useHydrated } from '@/hooks/useHydrated';
import { projectCopy } from '@/lib/projectCopy';
import { roomCopy } from '@/lib/roomCopy';
import RequestReference from '@/components/ui/RequestReference';

export default function AccountProjects() {
  const {ctx, active, status, stale, selectionLost}=useWorkspace();
  if (!ctx) return null;
  const personal = active?.isPersonal && active.role === 'OWNER' && (ctx.role!=='teacher' ||
    (status==='ready' && !stale && !selectionLost && active.id===ctx.workspaceId));
  return <ProjectAccess key={JSON.stringify([ctx.personId,ctx.workspaceId])} scope={ctx} personal={personal}/>;
}

function ProjectAccess({scope, personal}) {
  const active=useRef(true);
  const {personId,workspaceId,locale}=scope;
  const { serverSession } = useAuth();
  const location = useLocation();
  // Even browser Back can restore the same URL and history key. Use the
  // document's record and saved position only for its first hydration.
  const hydrated = useHydrated();
  const visit = useMemo(() => ({ path: location.pathname + location.search }), [location]);
  const [entry] = useState(() => !hydrated && serverSession?.path === visit.path &&
    serverSession.build?.workspaceId === workspaceId ? { visit, build: serverSession.build } : null);
  const initial = entry?.visit === visit && entry.build === serverSession?.build ? entry.build : null;
  const [initialFeatures] = useState(initial?.features);
  const [attempt,setAttempt]=useState(0);
  const [available,setAvailable]=useState(initial?.failed ? 'error' : initial?.features?.private_projects ?? null);
  const [requestId, setRequestId] = useState(initial?.requestId);
  const [params,setParams]=useSearchParams();
  // Retain filters when returning from a project, scoped to the current account and workspace.
  const [idea, setIdea] = useState(null);
  const [codeRequest,setCodeRequest]=useState(null);
  const [filters, setFilters] = useState({ query: '', status: 'all' });
  const client=useMemo(()=>privateProjects({personId,workspaceId},()=>firebaseAuth.currentProfile()?.id,()=>active.current,undefined,initialFeatures),[personId,workspaceId,initialFeatures]);
  useEffect(()=>{
    active.current=true;let current=true;
    client.available().then(on=>{if(current)setAvailable(on);}).catch(error=>{
      if (current) {
        setAvailable('error');
        setRequestId(error?.requestId);
      }
    });
    return ()=>{current=false;active.current=false;};
  },[client,attempt]);
  const t = projectCopy(locale);
  const builder = personal && ['student','teacher'].includes(scope.role);
  if (builder && !['project','artifact','documents','activity','run','review','revision','copilot'].some(key=>params.has(key))) {
    const guided=params.has('studio') || params.has('app') || params.get('guided')==='1';
    const key=JSON.stringify([personId,workspaceId,guided && ['app','curriculum','learning','lab'].map(name=>params.get(name))]);
    return <StudentBuilder key={key}
      scope={scope} hasProjects={available===true} onCodeProject={available===true && client.copilot ? async command=>{
        const project=await client.create(command.id,command.title);
        if(!active.current) return;
        setCodeRequest({id:project.projectId,text:command.prompt});
        setParams({artifact:project.projectId});
      }:null}/>;
  }
  if (available === null || available === 'error') return <div className="v-page v-build-page" lang={locale}>
    <h1 className="v-title">{t('Build')}</h1>
    {available === null ? <WorkspaceSkeleton label={t('Loading projects…')} /> :
      <div role="alert">
        <ProductState title={t('Projects could not be loaded.')}
          actions={<ProductAction onClick={() => { setAvailable(null); setAttempt(n => n + 1); }}>{t('Retry')}</ProductAction>}>
          <RequestReference id={requestId} locale={locale} />
        </ProductState>
      </div>}
  </div>;
  if(!available) return <ProjectPreview locale={locale}/>;
  const id=params.get('project') ?? params.get('artifact');
  const lessonSessionId = params.get('learning');
  const activityId = params.get('activity');
  const sourceRevision = params.get('revision');
  const runId = params.get('run');
  const reviewId = params.get('review');
  const copilot = copilotAddress(params.get('copilot'));
  const seed = initial?.projectId === id && initial.activityId === activityId && (initial.sourceRevision ?? null) === sourceRevision ? initial : null;
  const openSourceRevision = number => setParams(previous => {
    const next = new URLSearchParams(previous);
    next.delete('artifact');
    next.set('project', id);
    if (number === null) next.delete('revision');
    else next.set('revision', String(number));
    return next;
  });
  const openRun = run => setParams(previous => {
    const next = new URLSearchParams(previous);
    next.delete('artifact');
    next.set('project', id);
    next.set('revision', String(run.projectRevision));
    next.set('run', run.runId);
    return next;
  });
  const openReview = review => setParams(previous => {
    const next = new URLSearchParams(previous);
    if (review) next.set('review', review);
    else next.delete('review');
    return next;
  }, { replace: true });
  const openCopilot = run => setParams(previous => {
    const next = new URLSearchParams(previous);
    if (run) next.set('copilot', run);
    else next.delete('copilot');
    return next;
  }, { replace: true });
  return id ? <PrivateProjectEditor projectIdea={personal && !activityId && idea?.id === id ? idea : null} key={JSON.stringify([id, activityId])} client={client} id={id} activityId={activityId}
    initial={seed} locale={locale} onBack={()=>setParams(builder ? {documents:'1'} : {})} sourceRevision={sourceRevision} onSourceRevision={openSourceRevision}
    ideaPrompt={builder && codeRequest?.id===id ? codeRequest.text : undefined}
    runId={runId} onRun={openRun} reviewId={reviewId} onReview={openReview} copilotRun={copilot} onCopilotRun={openCopilot}/> :
    <PrivateProjectList key={JSON.stringify([lessonSessionId, params.get('curriculum')])} client={client} initialPage={filters.query || filters.status !== 'all' ? null : seed?.page}
      filters={filters} onFilters={setFilters} locale={locale}
      accountId={personId} workspaceId={workspaceId} lessonSessionId={lessonSessionId} personal={personal}
      open={(projectId, model, language) => {
        setIdea(model ? { id: projectId, model, language } : null);
        setParams({ artifact: projectId });
      }}/>;
}

function ProjectPreview({locale}) {
  const t = projectCopy(locale);
  const messages = roomCopy(locale);
  const [params] = useSearchParams();
  const [editor, setEditor] = useState(false);
  if (params.has('artifact') || params.has('project')) return <div className="v-page v-build-page" lang={locale}>
    <ProductState title={t('Project unavailable')} headingLevel={1} description={messages.unavailable}
      actions={<ProductAction to="/dashboard/build">{t('Back to projects')}</ProductAction>} />
  </div>;
  if (editor) return <div className="v-page v-build-page" lang={locale}>
    <ProductAction className="justify-self-start" variant="quiet" onClick={() => setEditor(false)}>{t('Back to projects')}</ProductAction>
    <h1 className="v-title">{t('Your project')}</h1>
    <p className="v-muted" id="project-availability">{messages.projects}</p>
    <label>{t('Project title')}<input disabled aria-describedby="project-availability" className="v-field mt-2" /></label>
    <label>{t('Your working document')}<textarea disabled aria-describedby="project-availability" rows={8} className="v-field mt-2" /></label>
    <ProductAction className="justify-self-start" to="/dashboard/learn">{messages.learning}</ProductAction>
  </div>;
  return <div className="v-page v-build-page" lang={locale}>
    <h1 className="v-title">{t('Build')}</h1>
    <ProductState className="v-project-start" title={t('My projects')} description={messages.projects}
      actions={<>
        <ProductAction to="/dashboard/learn">{messages.learning}</ProductAction>
        <ProductAction variant="quiet" onClick={() => setEditor(true)}>{messages.viewEditor}</ProductAction>
      </>} />
  </div>;
}

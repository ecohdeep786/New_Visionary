import { useEffect, useMemo, useRef, useState } from 'react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { privateProjects } from '@/services/privateProjects';
import { copilotAddress } from '@/services/projectCopilotClient';
import PrivateProjectList from '@/components/dashboard/PrivateProjectList';
import PrivateProjectEditor from '@/components/dashboard/PrivateProjectEditor';
import UnavailableRecord from '@/components/dashboard/UnavailableRecord';
import ProjectCriteria from '@/components/dashboard/ProjectCriteria';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { Shapes, Plus } from 'lucide-react';
import { useWorkspace } from '@/hooks/useWorkspace';
import { projectCopy } from '@/lib/projectCopy';
import { roomCopy } from '@/lib/roomCopy';
import { workspacePresentationCopy } from '@/lib/workspacePresentationCopy';
import WorkspaceIntro from '@/components/dashboard/WorkspaceIntro';
import WorkspaceDetails from '@/components/dashboard/WorkspaceDetails';
import SpotIllustration from '@/components/landing/SpotIllustration';
import RequestReference from '@/components/ui/RequestReference';

export default function AccountProjects() {
  const {ctx, active}=useWorkspace();
  if (!ctx) return null;
  const personal = active?.isPersonal && active.role === 'OWNER';
  return <ProjectAccess key={JSON.stringify([ctx.personId,ctx.workspaceId])} scope={ctx} personal={personal}/>;
}

function ProjectAccess({scope, personal}) {
  const active=useRef(true);
  const {personId,workspaceId,locale}=scope;
  const { serverSession } = useAuth();
  const location = useLocation();
  const initial = serverSession?.path === location.pathname + location.search &&
    serverSession.build?.workspaceId === workspaceId ? serverSession.build : null;
  const [initialFeatures] = useState(initial?.features);
  const [attempt,setAttempt]=useState(0);
  const [available,setAvailable]=useState(initial?.failed ? 'error' : initial?.features?.private_projects ?? null);
  const [requestId, setRequestId] = useState(initial?.requestId);
  const [params,setParams]=useSearchParams();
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
  if(available===null) return <div className="v-page" lang={locale}><p role="status">{projectCopy(locale)('Loading projects…')}</p></div>;
  if(available==='error') return <div className="v-page" lang={locale}><p role="status">{projectCopy(locale)('Projects could not be loaded.')}</p>
    <RequestReference id={requestId} locale={locale} />
    <button className="v-button" onClick={()=>{setAvailable(null);setAttempt(n=>n+1);}}>{projectCopy(locale)('Retry')}</button></div>;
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
  return id ? <PrivateProjectEditor key={JSON.stringify([id, activityId])} client={client} id={id} activityId={activityId}
    initial={seed} locale={locale} onBack={()=>setParams({})} sourceRevision={sourceRevision} onSourceRevision={openSourceRevision}
    runId={runId} onRun={openRun} reviewId={reviewId} onReview={openReview} copilotRun={copilot} onCopilotRun={openCopilot}/> :
    <PrivateProjectList key={JSON.stringify([lessonSessionId])} client={client} initialPage={seed?.page} locale={locale}
      accountId={personId} workspaceId={workspaceId} lessonSessionId={lessonSessionId} personal={personal}
      open={id=>setParams({artifact:id})}/>;
}

function ProjectPreview({locale}) {
  const t = projectCopy(locale);
  const messages = roomCopy(locale);
  const [params] = useSearchParams();
  const [editor, setEditor] = useState(false);
  if (params.has('artifact') || params.has('project')) return <UnavailableRecord area="project" />;
  if (editor) return <div className="v-page" lang={locale}>
    <h1 className="v-title">{t('Your project')}</h1>
    <header className="flex flex-wrap items-center justify-between gap-3">
      <button className="v-button" onClick={() => setEditor(false)}>{t('Back to projects')}</button>
      <button className="v-button primary" disabled>{t('Save')}</button></header>
    <p className="v-notice">{messages.projects}{" "}<Link className="v-action-link" to="/dashboard/learn">{messages.learning}</Link></p>
    <label className="text-sm">{t('Project title')}<input disabled className="v-field mt-2" /></label>
    <div className="v-project-workbench grid gap-6 xl:grid-cols-[1.2fr_1fr]">
      <section className="v-project-document-editor"><label className="text-sm">{t('Your working document')}<textarea disabled className="v-field mt-2 min-h-[360px] leading-7" /></label></section>
      <section className="v-card v-project-preview"><h2 className="mb-5 text-lg font-medium">{t('Artifact preview')}</h2><p className="v-muted">{t('Untitled project')}</p></section>
    </div>
    <ProjectCriteria locale={locale} />
    <section className="v-card"><h2 className="mb-4 text-lg font-medium">{t('Milestones')}</h2>
      {['Define the idea and success criteria', 'Create and check your artifact', 'Reflect on evidence and limitations'].map(label =>
        <label className="my-4 flex items-center gap-3 text-sm" key={label}><input type="checkbox" disabled />{t(label)}</label>)}
      <label className="mt-5 block max-w-sm text-sm">{t('Project status')}<select className="v-field mt-2" disabled><option>{t('Draft')}</option></select></label></section>
  </div>;
  return <div className="v-page v-build-page" lang={locale}>
    <WorkspaceIntro eyebrow={t('Create and reflect')} title={t('Build something of your own')}
      description={t('Bring your ideas, evidence, and experiments together.')} icon={Shapes}>
      <button type="button" className="v-button primary" disabled aria-describedby="project-availability"><Plus size={16} />{t('New project')}</button>
    </WorkspaceIntro>
    <WorkspaceDetails title={workspacePresentationCopy(locale)('projects')}>
      <Link className="v-action-link" to="/dashboard/learn">{messages.learning}</Link>
    </WorkspaceDetails>
    <div className="v-filter-bar">
      <label className="min-w-0 flex-1"><span className="sr-only">{t('Search projects')}</span><input className="v-field" placeholder={t('Search projects')} disabled /></label>
      <select aria-label={t('Project status')} className="v-field !w-auto" disabled>{['all', 'draft', 'in-progress', 'completed'].map(value => <option key={value}>{t(value)}</option>)}</select>
    </div>
    <section className="v-card"><h2 className="mb-3 text-lg font-medium">{t('My projects')}</h2>
      <div className="v-workspace-empty"><SpotIllustration subject="build" className="v-empty-illustration v-empty-illustration-square" />
        <p id="project-availability" className="v-muted mt-2">{messages.projects}</p>
        <button type="button" className="v-button" onClick={() => setEditor(true)}>{messages.viewEditor}</button>
        <Link className="v-action-link" to="/dashboard/learn">{messages.learning}</Link>
      </div>
    </section>
  </div>;
}

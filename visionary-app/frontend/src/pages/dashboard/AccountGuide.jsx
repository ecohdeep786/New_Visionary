import EmptyArtwork from '@/components/ui/EmptyArtwork';
import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { useLocation, useSearchParams } from 'react-router-dom';
import { matchesExample, readExample, rememberExample } from '@/lib/lessonVisits';
import { ArrowRight, ChevronLeft } from 'lucide-react';
import RequestReference from '@/components/ui/RequestReference';
import GuideConversations from '@/components/dashboard/GuideConversations';
import GuideMark from '@/components/dashboard/GuideMark';
import { useTeacherHistory } from '@/hooks/useTeacherHistory';
import { useWorkspace } from '@/hooks/useWorkspace';
import { guideCopy } from '@/lib/guideCopy';
import { classroomCopy } from '@/lib/classroomCopy';
import { roomCopy } from '@/lib/roomCopy';
import { useAuth } from '@/lib/AuthContext';
import { lessonAccessLost, useLearningResume } from '@/hooks/useLearningResume';
import { useConnectedLearningOverview } from '@/hooks/useConnectedLearningOverview';
import { studyArt } from '@/lib/studyArt';
import { exampleCopy, exampleFor, subjectExample } from '@/lib/chapterExamples';
import { curriculumLinkKind, exampleParams, examplePath, requestedCurriculum, resolvedCurriculum } from '@/lib/curriculumLinks';
import { useCurriculumOutline, useCurriculumProgress } from '@/hooks/useCurriculumProgress';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { connectedReadState } from '@/lib/connectedReadState';
import { personalCurriculumCopy } from '@/lib/personalCurriculumCopy';
import { conceptLabel, phaseKey } from '@/lib/learningSessionPresentation';
import ProductAction from '@/components/ui/ProductAction';
import StudyArt from '@/components/ui/StudyArt';
import ProductPanel from '@/components/ui/ProductPanel';
import { classroomLink } from '@/services/classroomClient';
import { careerURL } from '@/services/careerClient';
import { careerCopy } from '@/lib/careerCopy';
import GuidedStudy from '@/components/student/GuidedStudy';
import StudentAsk from '@/components/student/StudentAsk';
import { readAskThread } from '@/lib/askThreads';
import { askCopy } from '@/lib/askCopy';
import { useMemo } from 'react';
import { lessonContent, lessonFrames, lessonPosition } from '@/lib/visualLesson';

const askKeys = new Set(['curriculum','learning','explore','frame','setting','teach','transcript','check','lab','thread','interactive']);

function verifiedSubject(data,id) {
  if (!id || data?.status!=='ready' || data.node?.kind!=='subject' || data.node.id!==id ||
      data.trail?.length!==1 || data.trail[0].id!==id || !data.node.title?.trim()) return null;
  return data.node;
}

function studentLesson({nodeId,requestedLearning,lessonContext,requested,outline,params,locale}) {
  if (requestedLearning && requested) {
    return {title:lessonContext.title,to:lessonContext.to,context:lessonContext.title.slice(0,4000)};
  }
  if (!nodeId || !outline.isSuccess || outline.isPaused) return null;
  const data=outline.data;
  const options=exampleParams(params);
  const selected=subjectExample(data,nodeId,options.lab) || resolvedCurriculum(data,nodeId) || verifiedSubject(data,nodeId);
  if (!selected) return null;
  const subject=data.trail?.[0]?.title;
  const model=selected.model || (selected.kind==='subject' ? null : exampleFor(selected.title,studyArt({subject})));
  const facts=[subject,selected.title];
  if (model && options.explore) {
    const language=options.teach || locale;
    const content=lessonContent(model,language);
    const frames=lessonFrames(model,content,language);
    const frame=frames[lessonPosition(frames,options)];
    facts.push(content.title,frame?.name,frame?.text);
  }
  return {model,subject,nodeKey:nodeId,title:selected.title,
    to:'/dashboard/learn?'+new URLSearchParams({node:nodeId,...options}),
    context:[...new Set(facts.filter(v=>typeof v==='string' && v.trim()))].join('\n').slice(0,4000)};
}



export default function AccountGuide() {
  useTeacherHistory();
  const { ctx: { locale, role, workspaceId, personId }, active, status, stale, selectionLost } = useWorkspace();
  const copy = guideCopy(locale);
  const classCopy = classroomCopy(locale);
  const messages = roomCopy(locale);
  const [route] = useSearchParams();
  const { account, isAuthenticated, authChecked, authError } = useAuth();
  const owner = active?.isPersonal && active.role === 'OWNER';
  const conversational = owner && ['student','teacher'].includes(role) && status==='ready' && !selectionLost && !stale &&
    workspaceId && active.id===workspaceId && account?.id && account.id===personId &&
    isAuthenticated && authChecked && !authError && account.identity===role;
  const student = conversational && role==='student';
  // A Build return may carry the thread ID alone. Restore only the reference
  // and recheck its authorization before using any lesson content.
  const params = useMemo(()=>{
    if (!student || route.size!==1 || !route.has('thread')) return route;
    const record=readAskThread({accountId:personId,workspaceId},route.get('thread'));
    if (!record?.lesson) return route;
    const restored=new URLSearchParams(record.lesson);
    if (![...restored.keys()].every(key=>askKeys.has(key))) return route;
    restored.set('thread',record.id);
    return restored;
  },[student,personId,workspaceId,route]);
  const privateRole = import.meta.env.DEV && owner && status === 'ready' && !stale && !selectionLost &&
    workspaceId && active.id === workspaceId && isAuthenticated && authChecked && !authError &&
    account.id && personId === account.id && account.onboarding_complete === true &&
    account.identity === role && (role === 'student' || role === 'teacher') ? role : null;
  const location = useLocation();
  const visitKey = location.state?.visitKey;
  const conversation = params.get('conversation');
  const rehearsal = params.has('rehearsal');
  const visit = owner && active.id === workspaceId && !params.has('curriculum') && !params.has('learning') &&
    (conversation || (rehearsal && params.get('history') === '1')) &&
    readExample(visitKey, account.id, workspaceId, role, conversation);
  const returningTeacher = visit?.kind === 'rehearsal';
  const isolated = rehearsal || Boolean(visit);
  // Lesson context comes from the same server-owned reads as Learn. An explicit
  // ?learning= request never falls back to a different saved or latest session.
  const t = connectedSurfaceCopy(locale);
  const curriculumCopy = personalCurriculumCopy(locale);
  const nodeId = requestedCurriculum(params);
  const explicitNode = nodeId !== null;
  const example = explicitNode ? exampleParams(params) : {};
  const outline = useCurriculumOutline(owner && nodeId ? account.id : null, workspaceId, nodeId);
  // A direct chapter link reads only that node, never an unrelated saved place.
  const personal = owner && !explicitNode && !isolated;
  const sessions = useConnectedLearningOverview(personal);
  const place = useCurriculumProgress(account.id, workspaceId, personal);
  const requestedLearning = isolated ? null : params.get('learning');
  const { read: requestedRead } = useLearningResume({ accountId: account.id, workspaceId, sessionId: personal ? requestedLearning : null });
  const requestedAccessLost = requestedLearning &&
    (lessonAccessLost(requestedRead.error) || requestedRead.error?.code === 'curriculum_source_changed');
  const requested = requestedLearning && !requestedAccessLost ? requestedRead.data?.session : null;
  const latest = isolated || lessonAccessLost(sessions.error) ? null : sessions.latest;
  const featured = owner && example.explore && outline.isSuccess && !outline.isPaused && subjectExample(outline.data,nodeId,student ? example.lab : undefined);
  const selectedNode = featured || (owner && explicitNode && outline.isSuccess ? resolvedCurriculum(outline.data, nodeId) : null);
  const model = featured ? featured.model : example.explore && selectedNode &&
    exampleFor(selectedNode.title, studyArt({ subject: selectedNode.trail[0].title }));
  const saved = isolated ? null : explicitNode ? selectedNode : lessonAccessLost(place.error) ? null : place.data?.progress ?? null;
  const contextReads = !owner || isolated ? [] : explicitNode ? nodeId ? [outline] : [] : requestedLearning ? [requestedRead] : [place, sessions];
  const checking = contextReads.some(query => connectedReadState(query) === 'pending');
  const subjectOnly = student && !isolated && outline.isSuccess && !outline.isPaused && verifiedSubject(outline.data,nodeId);
  const missingNode = explicitNode && (!nodeId || (outline.isSuccess && !selectedNode && !subjectOnly));
  const denied = missingNode || contextReads.some(query => lessonAccessLost(query.error));
  const contextOffline = contextReads.some(query => query.isPaused);
  const contextFailed = !requestedAccessLost && !denied && contextReads.some(query => query.isError || query.isPaused);
  // Only the authored example key may cross into temporary Ask. Curriculum
  // links require the live outline, and a rehearsal requires its owned visit.
  const linkedExample = import.meta.env.DEV && privateRole && !conversation && !checking && !contextFailed && !denied && (
    returningTeacher && privateRole === 'teacher' && params.get('rehearsal') === '1' && params.size === 2
      ? visit.model
      : privateRole === 'student' && !isolated && selectedNode && example.explore &&
        params.size === 1 + Object.keys(example).length + Number(params.get('drafts') === '1')
        ? model : null);
  const unavailable = contextOffline
    ? { title: t('Learning state could not be checked.'), detail: t('Reconnect to check your saved learning.'), to: '', label: '' }
    : { title: t('Learning state could not be checked.'), detail: t('Your saved place and sessions are unavailable right now. Try again without losing your saved work.'), to: '', label: '' };
  const lessonContext = !owner
    ? { title: t('Open your personal workspace'), detail: t('Your lessons and practice are saved in your personal workspace.'), to: '/dashboard/workspaces', label: t('Workspaces') }
    : denied && explicitNode
    ? { title: curriculumCopy('Curriculum selection unavailable'), detail: '', to: '/dashboard/learn', label: curriculumCopy('Back to subjects') }
    : denied
    ? { title: t('This learning session is unavailable'), detail: '', to: '/dashboard/learn', label: t('Back to Learn') }
    : checking
    ? { title: t('Checking your saved sessions…'), detail: '', to: '', label: '' }
    : requestedLearning
      ? requested
        ? { title: requestedRead.data?.publishedLesson?.title ?? requestedRead.data?.imported?.title ?? conceptLabel(requested.concept),
          detail: t(phaseKey(requested.phase, requested.status)), lang: requestedRead.data?.publishedLesson?.locale,
          to: `/dashboard/learn?session=${encodeURIComponent(requested.id)}`, label: t('Open lesson') }
        : requestedAccessLost
          ? { title: t('This learning session is unavailable'), detail: t('Open Learn to start another lesson or browse your curriculum.'), to: '/dashboard/learn', label: t('Back to Learn') }
          : unavailable
      : explicitNode && !selectedNode ? unavailable
      : saved
        ? { title: saved.title, detail: saved.trail.filter(item => item.nodeId !== saved.nodeId && item.title !== saved.title).map(item => item.title).join(' › '), lang: saved.locale,
          to: '/dashboard/learn?' + new URLSearchParams({ node: saved.nodeId, ...example }),
          label: example.explore ? exampleCopy(locale)('Back to example')
            : explicitNode ? curriculumCopy(saved.kind === 'chapter' ? 'Back to chapter' : 'Back to topic') : curriculumCopy('Continue') }
        : latest
          ? { title: latest.title ?? conceptLabel(latest.concept), detail: t(phaseKey(latest.phase, latest.status)),
            to: `/dashboard/learn?session=${encodeURIComponent(latest.id)}`, label: t('Open lesson') }
          : contextFailed
            ? unavailable
            : sessions.more
              ? { title: t('Saved learning'), detail: '', to: '/dashboard/progress', label: t('View history') }
            : { title: t('Browse curriculum'), detail: t('Your lesson context appears here after you start learning.'), to: '/dashboard/learn', label: t('Back to Learn') };
  const retryContext = () => { void Promise.all(contextReads.map(query => query.refetch())); };
  const retrying = contextReads.some(query => query.isFetching && !query.isPaused);
  const contextWarning = contextOffline
    ? (requestedLearning ? requested : saved || latest) ? t('Could not refresh. The sessions below are from the last successful check.') : t('Reconnect to check your saved learning.')
    : t('Some saved learning could not be checked. Retry before relying on this context.');
  const contextCandidate = !owner || isolated || denied || checking || contextFailed || featured ? null
    : requestedLearning ? requested ? { kind: 'lesson', id: requested.id } : null
    : explicitNode && !selectedNode ? null
    : saved ? { kind: 'curriculum', id: saved.nodeId }
    : latest ? { kind: 'lesson', id: latest.id } : null;
  function returnState(id, confirmed) {
    const source = returningTeacher ? visit : model && selectedNode &&
      { kind: 'curriculum', node: nodeId, featured: Boolean(featured) };
    if (!owner || active.id !== workspaceId || !matchesExample(source, confirmed)) return null;
    return { visitKey: rememberExample(account.id, workspaceId, role, id, source, returningTeacher ? visit.position : example) };
  }
  function renderContext(attached, starting, contextChoice, included) {
    if (returningTeacher && (!conversation || matchesExample(visit, attached))) {
      return <div className="ask-source">
        <ProductAction variant="quiet" to="/dashboard/growth" state={{ rehearsalKey: visitKey, returnConversation: conversation }}>
          <ChevronLeft size={17} aria-hidden="true"/>{exampleCopy(locale)('Back to example')}
        </ProductAction>
      </div>;
    }
    if (visit?.featured && matchesExample(visit, attached)) {
      return <div className="ask-source">
        <ProductAction variant="quiet" to={examplePath('learn', visit.node, visit.position)}>
          <ChevronLeft size={17} aria-hidden="true"/>{exampleCopy(locale)('Back to example')}
        </ProductAction>
      </div>;
    }
    if (attached === null) return null;
    if (attached?.kind === 'career') {
      const teaching = role === 'teacher';
      const career = careerCopy(locale, teaching);
      return <ProductPanel variant="soft" className="guide-context-card guide-work-context" aria-labelledby="guide-context-title">
        <StudyArt activity="growth" />
        <p className="v-section-label">{career('Career goal')}</p>
        <h2 id="guide-context-title" className="v-ask-topic">
          {attached.state === 'ready' ? attached.title : career('The saved goal direction changed.')}
        </h2>
        <div className="mt-4">
          <ProductAction to={careerURL(attached.id, null, teaching ? '/dashboard/growth' : '/dashboard/career')}>{career('Back to saved goal')}<ArrowRight size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" /></ProductAction>
        </div>
      </ProductPanel>;
    }
    if (attached?.kind === 'classwork') {
      const to = classroomLink(attached.classId, { assignment: attached.assignmentId, submission: attached.id,
        step: 'study', studyVersion: attached.assignmentVersion });
      return <ProductPanel variant="soft" className="guide-context-card guide-work-context" aria-labelledby="guide-context-title">
        <StudyArt title={attached.title} activity="library" featured />
        <p className="v-section-label">{classCopy('Assignment context')}</p>
        <h2 id="guide-context-title" className="v-ask-topic">{attached.title}</h2>
        <p className="v-muted mt-2">{classCopy('Published version {number}', { number: attached.assignmentVersion })}</p>
        {attached.curriculum && <p className="v-muted mt-2">{attached.curriculum.status === 'ready'
          ? attached.curriculum.title : classCopy('Pinned curriculum unavailable')}</p>}
        <div className="mt-4 flex flex-wrap gap-3">
          <ProductAction to={to}>{classCopy('Back to private study')}<ArrowRight size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" /></ProductAction>
        </div>
      </ProductPanel>;
    }
    const linkedKind = attached?.state === 'ready' && attached.kind === 'curriculum' && curriculumLinkKind(attached.id);
    const view = matchesExample(visit, attached)
      ? { title: attached.title, to: examplePath('learn', visit.node, visit.position), label: exampleCopy(locale)('Back to example') }
      : attached?.state === 'ready'
      ? { title: attached.title, to: '/dashboard/learn?' + new URLSearchParams({
        [attached.kind === 'lesson' ? 'session' : 'node']: attached.id,
      }), label: attached.kind === 'lesson' ? t('Open lesson') : linkedKind === 'chapter' ? curriculumCopy('Back to chapter')
        : linkedKind === 'topic' ? curriculumCopy('Back to topic') : t('Back to Learn') }
      : attached?.state === 'unavailable' ? { title: t('This learning session is unavailable'), to: '/dashboard/learn', label: t('Back to Learn') }
      : lessonContext;
    const checkingContext = attached === undefined && checking;
    const showWarning = attached === undefined && contextFailed;
    const empty = starting && !attached && !contextCandidate && !checkingContext && !showWarning &&
      !denied && !requestedLearning && !explicitNode && !sessions.more;
    const failure = contextReads.find(query => query.error)?.error;
    if (checkingContext) return <div className="ask-source">
      <WorkspaceSkeleton label={t('Checking your saved sessions…')} variant="compact" rows={2} />
    </div>;
    if (contextChoice && !showWarning) {
      return <div className="ask-source" data-included={included}>
        {view.to && <ProductAction variant="quiet" to={view.to}>
          <ChevronLeft size={17} aria-hidden="true"/>{view.label}
        </ProductAction>}
        <label className="ask-source-toggle">
          <StudyArt subject={selectedNode?.subject} title={view.title} activity="library" featured />
          <span id="guide-context-title" lang={view.lang}>{view.title}</span>
          {contextChoice}
        </label>
      </div>;
    }
    return <ProductPanel variant="soft" className="guide-context-card" data-linked={attached?.state === 'ready' || undefined}
      data-empty={empty || undefined} aria-labelledby="guide-context-title">
      {!attached && !contextCandidate && !denied && !showWarning && !saved && !latest && !requestedLearning && !explicitNode && owner
        ? <EmptyArtwork kind="ask" /> : <span className="guide-context-mark" aria-hidden="true">
        {empty ? <GuideMark size={48} /> : <StudyArt subject={attached ? undefined : selectedNode?.subject} title={view.title} activity="library" featured />}
      </span>}
      {!empty && <p className="v-section-label">{linkedKind
        ? curriculumCopy({ chapter: 'Chapter', topic: 'Topic', concept: 'Concept' }[linkedKind])
        : featured && !attached ? exampleCopy(locale)('Visionary example')
        : selectedNode && !attached
        ? curriculumCopy(selectedNode.kind === 'chapter' ? 'Ask about this chapter' : 'Ask about this topic')
        : t(starting && contextCandidate ? 'Ask about this lesson' : 'Lesson context')}</p>}
      <h2 id="guide-context-title" className="v-ask-topic" lang={!empty ? view.lang : undefined}>{empty ? copy('What would you like help with?') : view.title}</h2>
      {view.detail && !empty && (!showWarning || view.to) &&
        <p className="v-muted v-ask-detail" lang={saved && !requestedLearning && !attached ? view.lang : undefined}>{view.detail}</p>}
      {showWarning && <div className="v-ask-warning" role={contextOffline ? 'status' : 'alert'}>
        <p>{contextWarning}</p>
        <RequestReference id={failure?.requestId} locale={locale} />
      </div>}
      {!empty && (view.to || showWarning) && <div className="v-ask-actions guide-welcome-actions">
        {showWarning && <ProductAction variant="primary" busy={retrying} onClick={retryContext}>{t('Try again')}</ProductAction>}
        {view.to && <ProductAction variant={starting || showWarning || attached ? 'quiet' : 'secondary'} to={view.to}>
          {view.label}<ArrowRight size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
        </ProductAction>}
      </div>}
    </ProductPanel>;
  }
  if (conversational && role==='teacher' && !location.state?.lessonKey &&
      [...params.keys()].every(key => key==='thread' || key==='plan')) {
    const record=readAskThread({accountId:personId,workspaceId},params.get('thread'));
    const planning = params.has('thread') ? record?.lesson==='plan=1' : params.get('plan')==='1';
    const subject = planning && !params.has('thread') && location.state?.planSubject;
    const starter = typeof subject==='string' && Array.isArray(account.teacher_subjects) &&
      account.teacher_subjects.some(value=>typeof value==='string' && value.trim()===subject) ? subject+' · ' : '';
    return <StudentAsk key={JSON.stringify([personId,workspaceId,Boolean(planning)])} starter={starter} accountId={personId}
      workspaceId={workspaceId} locale={locale} teacher source={planning?'plan=1':''}/>;
  }
  const studyQuery = [...params.keys()].every(key=>askKeys.has(key));
  if (student && !location.state?.lessonKey && studyQuery && (!explicitNode || nodeId)) {
    if ((nodeId || requestedLearning) && checking && !contextOffline) {
      return <WorkspaceSkeleton label={askCopy(locale)('lessonLoading')} rows={2}/>;
    }
    const lesson = !denied && !contextFailed && !requestedAccessLost
      ? studentLesson({nodeId,requestedLearning,lessonContext,requested,outline,params,locale}) : null;
    if (params.get('interactive')==='1' && lesson?.model) {
      return <GuidedStudy key={nodeId+':'+lesson.model} accountId={account.id} workspaceId={workspaceId}
        model={lesson.model} outline={outline.data} locale={locale} ask/>;
    }
    const source=nodeId ? new URLSearchParams({curriculum:nodeId,...example}).toString() :
      requestedLearning ? new URLSearchParams({learning:requestedLearning}).toString() : '';
    return <StudentAsk key={JSON.stringify([personId,workspaceId,source])} accountId={personId}
      workspaceId={workspaceId} locale={example.teach || locale} lesson={lesson} source={source}
      missing={Boolean(source && !lesson)}/>;
  }
  return <section lang={locale} className="v-page v-ask" aria-label={copy('Ask conversation')}>
    <GuideConversations key={JSON.stringify([account.id, workspaceId, role, owner])} uid={account.id} workspaceId={workspaceId}
      privateRole={privateRole} linkedExample={linkedExample}
      contextBlocked={owner && (checking || contextFailed || denied || requestedLearning && !requested)}
      attachmentLabel={selectedNode?.kind === 'chapter' ? curriculumCopy('Use this chapter') : undefined}
      returnState={returnState}
      example={returningTeacher && !conversation ? { model: visit.model, setting: Number(visit.position.setting),
        language: visit.position.teach, localSubject: 'rehearsal:' + visit.model }
        : !isolated && model && (contextCandidate || featured) ? { model, setting: Number(example.setting), language: example.teach,
        localSubject: featured?.nodeId } : null}
      locale={locale} contextCandidate={contextCandidate} renderContext={renderContext} unavailableCopy={messages.guide} />
  </section>;
}

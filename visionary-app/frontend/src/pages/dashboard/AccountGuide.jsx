import { useSearchParams } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import GuideMark from '@/components/dashboard/GuideMark';
import GuideConversations from '@/components/dashboard/GuideConversations';
import { useWorkspace } from '@/hooks/useWorkspace';
import { guideCopy } from '@/lib/guideCopy';
import { classroomCopy } from '@/lib/classroomCopy';
import { roomCopy } from '@/lib/roomCopy';
import { useAuth } from '@/lib/AuthContext';
import { lessonAccessLost, useLearningResume } from '@/hooks/useLearningResume';
import { useConnectedLearningOverview } from '@/hooks/useConnectedLearningOverview';
import { useCurriculumProgress } from '@/hooks/useCurriculumProgress';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { connectedReadState } from '@/lib/connectedReadState';
import { personalCurriculumCopy } from '@/lib/personalCurriculumCopy';
import { conceptLabel, phaseKey } from '@/lib/learningSessionPresentation';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import { classroomLink } from '@/services/classroomClient';
import { careerURL } from '@/services/careerClient';
import { careerCopy } from '@/lib/careerCopy';

export default function AccountGuide() {
  const { ctx: { locale, role, workspaceId }, active } = useWorkspace();
  const copy = guideCopy(locale);
  const classCopy = classroomCopy(locale);
  const messages = roomCopy(locale);
  const [params] = useSearchParams();
  const { account } = useAuth();
  const personal = active?.isPersonal && active.role === 'OWNER';
  // Lesson context comes from the same server-owned reads as Learn. An explicit
  // ?learning= request never falls back to a different saved or latest session.
  const t = connectedSurfaceCopy(locale);
  const curriculumCopy = personalCurriculumCopy(locale);
  const sessions = useConnectedLearningOverview(personal);
  const place = useCurriculumProgress(account.id, workspaceId, personal);
  const requestedLearning = params.get('learning');
  const { read: requestedRead } = useLearningResume({ accountId: account.id, workspaceId, sessionId: personal ? requestedLearning : null });
  const requestedAccessLost = requestedLearning &&
    (lessonAccessLost(requestedRead.error) || requestedRead.error?.code === 'curriculum_source_changed');
  const requested = requestedLearning && !requestedAccessLost ? requestedRead.data?.session : null;
  const latest = sessions.latest;
  const saved = place.data?.progress || null;
  const contextReads = !personal ? [] : requestedLearning ? [requestedRead] : [place, sessions];
  const checking = contextReads.some(query => connectedReadState(query) === 'pending');
  const contextOffline = contextReads.some(query => query.isPaused);
  const contextFailed = !requestedAccessLost && contextReads.some(query => query.isError || query.isPaused);
  const unavailable = contextOffline
    ? { title: t('Learning state could not be checked.'), detail: t('Reconnect to check your saved learning.'), to: '', label: '' }
    : { title: t('Learning state could not be checked.'), detail: t('Your saved place and sessions are unavailable right now. Try again without losing your saved work.'), to: '', label: '' };
  const lessonContext = !personal
    ? { title: t('Open your personal workspace'), detail: t('Your lessons and practice are saved in your personal workspace.'), to: '/dashboard/workspaces', label: t('Workspaces') }
    : checking
    ? { title: t('Checking your saved sessions…'), detail: '', to: '', label: '' }
    : requestedLearning
      ? requested
        ? { title: requestedRead.data?.publishedLesson?.title ?? requestedRead.data?.imported?.title ?? conceptLabel(requested.concept),
          detail: `${t(phaseKey(requested.phase, requested.status))} · ${t('Ask about this lesson')}`,
          to: `/dashboard/learn?session=${encodeURIComponent(requested.id)}`, label: t('Open lesson') }
        : requestedAccessLost
          ? { title: t('This learning session is unavailable'), detail: t('Open Learn to start another lesson or browse your curriculum.'), to: '/dashboard/learn', label: t('Back to Learn') }
          : unavailable
      : saved
        ? { title: saved.title, detail: `${saved.trail.map(item => item.title).join(' › ')} · ${t('Ask about this lesson')}`,
          to: `/dashboard/learn?node=${encodeURIComponent(saved.nodeId)}`, label: curriculumCopy('Continue') }
        : latest
          ? { title: latest.title ?? conceptLabel(latest.concept), detail: `${t(phaseKey(latest.phase, latest.status))} · ${t('Ask about this lesson')}`,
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
  const contextCandidate = !personal || checking || contextFailed ? null
    : requestedLearning ? requested ? { kind: 'lesson', id: requested.id } : null
    : saved ? { kind: 'curriculum', id: saved.nodeId }
    : latest ? { kind: 'lesson', id: latest.id } : null;
  function renderContext(attached) {
    if (attached === null) return null;
    if (attached?.kind === 'career') {
      const teaching = role === 'teacher';
      const career = careerCopy(locale, teaching);
      return <ProductPanel variant="soft" className="guide-context-card" aria-labelledby="guide-context-title">
        <p className="v-section-label">{career('Career goal')}</p>
        <h2 id="guide-context-title" className="mt-2 text-xl font-semibold">
          {attached.state === 'ready' ? attached.title : career('The saved goal direction changed.')}
        </h2>
        <div className="mt-4">
          <ProductAction to={careerURL(attached.id, null, teaching ? '/dashboard/growth' : '/dashboard/career')}>{career('Back to saved goal')}<ArrowUpRight size={16} aria-hidden="true" /></ProductAction>
        </div>
      </ProductPanel>;
    }
    if (attached?.kind === 'classwork') {
      const to = classroomLink(attached.classId, { assignment: attached.assignmentId, submission: attached.id,
        step: 'study', studyVersion: attached.assignmentVersion });
      return <ProductPanel variant="soft" className="guide-context-card" aria-labelledby="guide-context-title">
        <p className="v-section-label">{classCopy('Assignment context')}</p>
        <h2 id="guide-context-title" className="mt-2 text-xl font-semibold">{attached.title}</h2>
        <p className="v-muted mt-2">{classCopy('Published version {number}', { number: attached.assignmentVersion })}</p>
        {attached.curriculum && <p className="v-muted mt-2">{attached.curriculum.status === 'ready'
          ? attached.curriculum.title : classCopy('Pinned curriculum unavailable')}</p>}
        <div className="mt-4 flex flex-wrap gap-3">
          <ProductAction to={to}>{classCopy('Back to private study')}<ArrowUpRight size={16} aria-hidden="true" /></ProductAction>
        </div>
      </ProductPanel>;
    }
    const view = attached?.state === 'ready'
      ? { title: attached.title, to: '/dashboard/learn?' + new URLSearchParams({
        [attached.kind === 'lesson' ? 'session' : 'node']: attached.id,
      }), label: t('Open lesson') }
      : attached?.state === 'unavailable' ? { title: t('This learning session is unavailable'), to: '/dashboard/learn', label: t('Back to Learn') }
      : lessonContext;
    const showWarning = attached === undefined && contextFailed;
    return <ProductPanel variant="soft" className="guide-context-card" aria-labelledby="guide-context-title" aria-busy={attached === undefined && checking}>
      <p className="v-section-label">{t('Lesson context')}</p>
      {attached === undefined && checking && <p className="sr-only" role="status">{t('Checking your saved sessions…')}</p>}
      <h2 id="guide-context-title" className="mt-2 text-xl font-semibold">{view.title}</h2>
      {view.detail && <p className="v-muted mt-2">{view.detail}</p>}
      {(view.to || showWarning) && <div className="mt-4 flex flex-wrap gap-3">
        {view.to && <ProductAction to={view.to}>{view.label}<ArrowUpRight size={16} aria-hidden="true" /></ProductAction>}
        {showWarning && <ProductAction variant={view.to ? 'secondary' : 'primary'} busy={retrying} onClick={retryContext}>{t('Try again')}</ProductAction>}
      </div>}
      {showWarning && <p className="v-muted mt-3" role={contextOffline ? 'status' : 'alert'}>{contextWarning}</p>}
    </ProductPanel>;
  }
  return <div lang={locale} className="guide-shell guide-premium guide-fresh guide-account"><section className="guide-conversation" aria-label={copy('Guide conversation')}>
    <header><h1 className="flex items-center gap-2 text-lg font-semibold"><GuideMark size={26} />Visionary Guide</h1></header>
    <GuideConversations key={JSON.stringify([account.id, workspaceId])} uid={account.id} workspaceId={workspaceId}
      locale={locale} contextCandidate={contextCandidate} renderContext={renderContext} unavailableCopy={messages.guide} />
  </section></div>;
}

import { useSearchParams } from 'react-router-dom';
import { ArrowUpRight, Info } from 'lucide-react';
import GuideMark from '@/components/dashboard/GuideMark';
import { useWorkspace } from '@/hooks/useWorkspace';
import { guideCopy } from '@/lib/guideCopy';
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

export default function AccountGuide() {
  const { ctx: { locale, workspaceId }, active } = useWorkspace();
  const copy = guideCopy(locale);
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
  const requestedAccessLost = requestedLearning && lessonAccessLost(requestedRead.error);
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
        ? { title: requestedRead.data?.imported?.title ?? conceptLabel(requested.concept), detail: `${t(phaseKey(requested.phase, requested.status))} · ${t('Ask about this lesson')}`,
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
  return <div lang={locale} className="guide-shell guide-premium guide-fresh"><section className="guide-conversation" aria-label={copy('Guide conversation')}>
    <header><h1 className="flex items-center gap-2 text-lg font-semibold"><GuideMark size={26} />Visionary Guide</h1></header>
    <p className="v-product-notice" role="status"><Info size={18} aria-hidden="true" /><span>{messages.guide}</span></p>
    <div className="guide-messages"><div className="guide-entry-content">
      <ProductPanel variant="soft" className="guide-context-card" aria-labelledby="guide-context-title" aria-busy={checking}>
        <p className="v-section-label">{t('Lesson context')}</p>
        {checking && <p className="sr-only" role="status">{t('Checking your saved sessions…')}</p>}
        <h2 id="guide-context-title" className="mt-2 text-xl font-semibold">{lessonContext.title}</h2>
        {lessonContext.detail && <p className="v-muted mt-2">{lessonContext.detail}</p>}
        {(lessonContext.to || contextFailed) && <div className="mt-4 flex flex-wrap gap-3">
          {lessonContext.to && <ProductAction to={lessonContext.to}>{lessonContext.label}<ArrowUpRight size={16} aria-hidden="true" /></ProductAction>}
          {contextFailed && <ProductAction variant={lessonContext.to ? 'secondary' : 'primary'} busy={retrying} onClick={retryContext}>{t('Try again')}</ProductAction>}
        </div>}
        {contextFailed && <p className="v-muted mt-3" role={contextOffline ? 'status' : 'alert'}>{contextWarning}</p>}
      </ProductPanel>
    </div></div>
  </section></div>;
}

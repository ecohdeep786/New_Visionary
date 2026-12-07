import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowUpRight, History, Info, Plus, VolumeX } from 'lucide-react';
import GuideMark from '@/components/dashboard/GuideMark';
import WorkspaceDetails from '@/components/dashboard/WorkspaceDetails';
import { useWorkspace } from '@/hooks/useWorkspace';
import { guideCopy } from '@/lib/guideCopy';
import { roomCopy } from '@/lib/roomCopy';
import { eligibleJourneys } from '@/services/journeyEligibility';
import { useAuth } from '@/lib/AuthContext';
import JourneyPreview from '@/components/dashboard/JourneyPreview';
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
  const { ctx: { role, locale, workspaceId } } = useWorkspace();
  const copy = guideCopy(locale);
  const messages = roomCopy(locale);
  const [params, setParams] = useSearchParams();
  const { account } = useAuth();
  const examples = eligibleJourneys(role, account.age_band, locale);
  const requestedExample = params.get('journey');
  const opened = examples.some(journey => journey.id === requestedExample) ? requestedExample : null;
  const exampleFocus = useRef(null), exampleTriggers = useRef(new Map()), previousExample = useRef(null);
  useEffect(() => {
    const previous = previousExample.current;
    if (opened) exampleFocus.current?.focus({ preventScroll: true });
    else if (previous) exampleTriggers.current.get(previous)?.focus({ preventScroll: true });
    previousExample.current = opened;
  }, [opened]);
  function toggleExample(id) {
    const next = new URLSearchParams(params);
    if (id) next.set('journey', id); else next.delete('journey');
    setParams(next, { preventScrollReset: true });
  }
  // Lesson context comes from the same server-owned reads as Learn. An explicit
  // ?learning= request never falls back to a different saved or latest session.
  const t = connectedSurfaceCopy(locale);
  const curriculumCopy = personalCurriculumCopy(locale);
  const sessions = useConnectedLearningOverview();
  const place = useCurriculumProgress(account.id, workspaceId);
  const requestedLearning = params.get('learning');
  const { read: requestedRead } = useLearningResume({ accountId: account.id, workspaceId, sessionId: requestedLearning });
  const requestedAccessLost = requestedLearning && lessonAccessLost(requestedRead.error);
  const requested = requestedLearning && !requestedAccessLost ? requestedRead.data?.session : null;
  const latest = sessions.latest;
  const saved = place.data?.progress || null;
  const contextReads = requestedLearning ? [requestedRead] : [place, sessions];
  const checking = contextReads.some(query => connectedReadState(query) === 'pending');
  const contextOffline = contextReads.some(query => query.isPaused);
  const contextFailed = !requestedAccessLost && contextReads.some(query => query.isError || query.isPaused);
  const unavailable = contextOffline
    ? { title: t('Learning state could not be checked.'), detail: t('Reconnect to check your saved learning.'), to: '', label: '' }
    : { title: t('Learning state could not be checked.'), detail: t('Your saved place and sessions are unavailable right now. Try again without losing your saved work.'), to: '', label: '' };
  const lessonContext = checking
    ? { title: t('Checking your saved sessions…'), detail: '', to: '', label: '' }
    : requestedLearning
      ? requested
        ? { title: conceptLabel(requested.concept), detail: `${t(phaseKey(requested.phase, requested.status))} · ${t('Ask about this lesson')}`,
          to: `/dashboard/learn?session=${encodeURIComponent(requested.id)}`, label: t('Open lesson') }
        : requestedAccessLost
          ? { title: t('This learning session is unavailable'), detail: t('Open Learn to start another lesson or browse your curriculum.'), to: '/dashboard/learn', label: t('Back to Learn') }
          : unavailable
      : saved
        ? { title: saved.title, detail: `${saved.trail.map(item => item.title).join(' › ')} · ${t('Ask about this lesson')}`,
          to: `/dashboard/learn?node=${encodeURIComponent(saved.nodeId)}`, label: curriculumCopy('Continue') }
        : latest
          ? { title: conceptLabel(latest.concept), detail: `${t(phaseKey(latest.phase, latest.status))} · ${t('Ask about this lesson')}`,
            to: `/dashboard/learn?session=${encodeURIComponent(latest.id)}`, label: t('Open lesson') }
          : contextFailed
            ? unavailable
            : { title: t('Ask a subject question in your own words.'), detail: t('Your lesson context appears here after you start learning.'), to: '', label: '' };
  const retryContext = () => { void Promise.all(contextReads.map(query => query.refetch())); };
  const retrying = contextReads.some(query => query.isFetching && !query.isPaused);
  const contextWarning = contextOffline
    ? (requestedLearning ? requested : saved || latest) ? t('Could not refresh. The sessions below are from the last successful check.') : t('Reconnect to check your saved learning.')
    : t('Some saved learning could not be checked. Retry before relying on this context.');
  return <div lang={locale} className="guide-shell guide-premium guide-fresh"><section className="guide-conversation" aria-label={copy('Guide conversation')}>
    <header className="flex flex-wrap items-start justify-between gap-4"><h1 className="flex items-center gap-2 text-lg font-semibold"><GuideMark size={26} />Visionary Guide</h1>
      <div className="flex gap-2">{[[History, 'Conversation history'], [Plus, 'New conversation'], [VolumeX, 'Audio off for this session']].map(([Icon, label]) =>
        <ProductAction variant="quiet" className="!px-3" key={label} aria-label={copy(label)} disabled aria-describedby="guide-availability"><Icon size={18} aria-hidden="true" /></ProductAction>)}</div>
    </header>
    <h2 className="guide-entry-title">{copy('What would you like help with?')}</h2>
    <p id="guide-availability" className="v-product-notice" role="status"><Info size={18} aria-hidden="true" /><span>{messages.guide}</span></p>
    <div className="guide-composer"><textarea disabled aria-label={copy('Message Visionary Guide')} placeholder={copy('Message Visionary Guide')} aria-describedby="guide-availability" /></div>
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
      {examples.length > 0 && <section className="guide-example-section"><h3 className="guide-example-heading">{copy('Or try an authored example')}</h3>
        <div className="guide-example-grid">{examples.map(journey => <button key={journey.id} ref={node => { if (node) exampleTriggers.current.set(journey.id, node); else exampleTriggers.current.delete(journey.id); }} type="button" className="guide-example-card" aria-expanded={opened === journey.id} aria-controls={opened === journey.id ? 'guide-example-explanation' : undefined} onClick={() => toggleExample(opened === journey.id ? null : journey.id)}><span className={'guide-example-visual guide-example-' + journey.id}><JourneyPreview journeyId={journey.id} /></span>
            <span className="guide-example-copy"><span id={`guide-example-title-${journey.id}`} className="guide-example-title">{journey.title}</span><span className="guide-example-action">{copy('Start exploring')}<ArrowUpRight size={16} aria-hidden="true" /></span></span></button>)}</div>
        {opened && <ProductPanel ref={exampleFocus} id="guide-example-explanation" variant="soft" tabIndex={-1} aria-labelledby={`guide-example-title-${opened}`}><p>{examples.find(journey => journey.id === opened)?.explanation}</p></ProductPanel>}
      </section>}
      <WorkspaceDetails title={copy('From your saved records')}><ProductAction to="/dashboard/learn">{messages.learning}</ProductAction></WorkspaceDetails>
    </div></div>
  </section></div>;
}

import { ArrowRight, BookOpen, RotateCcw } from 'lucide-react';
import { useConnectedLearningOverview } from '@/hooks/useConnectedLearningOverview';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { connectedReadState } from '@/lib/connectedReadState';
import { conceptLabel, phaseDescription } from '@/lib/learningSessionPresentation';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';

/* Reference basis: Apple HIG /navigation-and-search — restoring the learner's
 * context on return; /writing — specific, calm state language. Principles only;
 * nothing copied. */
const steps = [['Understand', 'explain'], ['Check', 'check'], ['Practice', 'practice'], ['Build', 'build']];

/** A saved lesson reopened from Home, Practice or Ask. Everything shown comes
 *  from the server-owned session read; the connected teaching view is named as
 *  not yet enabled rather than simulated. */
export default function ConnectedLessonResume({ locale, sessionId }) {
  const t = connectedSurfaceCopy(locale);
  const sessions = useConnectedLearningOverview();
  const state = connectedReadState(sessions);
  const session = sessionId ? sessions.items.find(item => item.id === sessionId) : null;
  const retry = <ProductAction busy={sessions.isFetching && !sessions.isPaused} onClick={() => sessions.refetch()}>{t('Try again')}</ProductAction>;
  if (state === 'pending') return <ProductPanel role="status" aria-busy="true">
    <p className="v-section-label">{t('Your learning journey')}</p>
    <p className="v-muted mt-3">{t('Checking your saved sessions…')}</p>
  </ProductPanel>;
  if (state === 'paused-empty') return <ProductPanel role="status" aria-labelledby="resume-offline-title">
    <h2 id="resume-offline-title" className="text-xl font-medium">{t('Learning state could not be checked.')}</h2>
    <p className="v-muted mt-2">{t('Reconnect to check your saved learning.')}</p>
    <div className="mt-4 flex flex-wrap gap-3">{retry}<ProductAction to="/dashboard/learn">{t('Back to Learn')}</ProductAction></div>
  </ProductPanel>;
  if (state === 'error-empty') return <ProductPanel role="alert" aria-labelledby="resume-error-title">
    <h2 id="resume-error-title" className="text-xl font-medium">{t('Saved learning could not be loaded. Check your connection and retry.')}</h2>
    <div className="mt-4 flex flex-wrap gap-3">{retry}<ProductAction to="/dashboard/learn">{t('Back to Learn')}</ProductAction></div>
  </ProductPanel>;
  if (!session) return <ProductPanel role="status">
    <h2 className="text-xl font-medium">{t('This learning session is unavailable')}</h2>
    <p className="v-muted mt-2">{t('Open Learn to start another lesson or browse your curriculum.')}</p>
    <ProductAction className="mt-4" to="/dashboard/learn">{t('Back to Learn')}</ProductAction>
  </ProductPanel>;
  const current = session.phase === 'check' ? 1 : ['check_passed', 'review_suggested'].includes(session.phase) ? 2 : 0;
  const stale = state === 'paused-with-data' || state === 'error-with-data';
  return <ProductPanel aria-labelledby="resume-session-title">
    <p className="v-section-label">{t('Your learning journey')}</p>
    <h2 id="resume-session-title" className="mt-2 text-xl font-medium">{conceptLabel(session.concept)}</h2>
    <p className="v-muted mt-2">{t(phaseDescription(session.phase, session.status))}</p>
    <ol className="mt-4 flex flex-wrap gap-2 text-sm" aria-label={t('Your learning journey')}>
      {steps.map(([label], index) => <li key={label} className="v-learning-step" aria-current={index === current ? 'step' : undefined}>{t(label)}</li>)}
    </ol>
    {stale && <p className="v-notice mt-4" role={state === 'paused-with-data' ? 'status' : 'alert'}>{t(state === 'paused-with-data' ? 'Could not refresh. The sessions below are from the last successful check.' : 'Some saved learning could not be checked. Retry before relying on this context.')}</p>}
    <p className="v-notice mt-4" role="status">{t('The connected teaching view is being prepared. Your session, source and place are saved.')}</p>
    <div className="mt-4 flex flex-wrap gap-3">
      <ProductAction variant="primary" to={`/dashboard/ask?learning=${encodeURIComponent(session.id)}`}>{t('Ask about this lesson')}<ArrowRight size={16} aria-hidden="true" /></ProductAction>
      <ProductAction to="/dashboard/practice">{t('Practice')}<RotateCcw size={16} aria-hidden="true" /></ProductAction>
      <ProductAction to="/dashboard/learn"><BookOpen size={16} aria-hidden="true" />{t('Back to Learn')}</ProductAction>
      {stale && retry}
    </div>
  </ProductPanel>;
}

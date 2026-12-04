import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, RotateCcw } from 'lucide-react';
import { useConnectedLearningOverview } from '@/hooks/useConnectedLearningOverview';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { conceptLabel, phaseDescription } from '@/lib/learningSessionPresentation';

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
  const session = sessionId ? sessions.items.find(item => item.id === sessionId) : null;
  if (sessions.isPending) return <section className="v-card" role="status" aria-busy="true">
    <p className="v-section-label">{t('Your learning journey')}</p>
    <p className="v-muted mt-3">{t('Checking your saved sessions…')}</p>
  </section>;
  if (sessions.isError) return <section className="v-card" role="alert" aria-labelledby="resume-error-title">
    <h2 id="resume-error-title" className="text-xl font-medium">{t('Saved learning could not be loaded. Check your connection and retry.')}</h2>
    <div className="mt-4 flex flex-wrap gap-3"><button type="button" className="v-button" onClick={() => sessions.refetch()}>{t('Try again')}</button>
      <Link className="v-button" to="/dashboard/learn">{t('Back to Learn')}</Link></div>
  </section>;
  if (!session) return <section className="v-card" role="status">
    <h2 className="text-xl font-medium">{t('This learning session is unavailable')}</h2>
    <p className="v-muted mt-2">{t('Open Learn to start another lesson or browse your curriculum.')}</p>
    <Link className="v-button mt-4" to="/dashboard/learn">{t('Back to Learn')}</Link>
  </section>;
  const current = session.phase === 'check' ? 1 : ['check_passed', 'review_suggested'].includes(session.phase) ? 2 : 0;
  return <section className="v-card" aria-labelledby="resume-session-title">
    <p className="v-section-label">{t('Your learning journey')}</p>
    <h2 id="resume-session-title" className="mt-2 text-xl font-medium">{conceptLabel(session.concept)}</h2>
    <p className="v-muted mt-2">{phaseDescription(session.phase, session.status)}</p>
    <ol className="mt-4 flex flex-wrap gap-2 text-sm" aria-label={t('Your learning journey')}>
      {steps.map(([label], index) => <li key={label} className="v-learning-step" aria-current={index === current ? 'step' : undefined}>{t(label)}</li>)}
    </ol>
    <p className="v-notice mt-4" role="status">{t('The connected teaching view is being prepared. Your session, source and place are saved.')}</p>
    <div className="mt-4 flex flex-wrap gap-3">
      <Link className="v-button primary" to={`/dashboard/ask?learning=${encodeURIComponent(session.id)}`}>{t('Ask about this lesson')}<ArrowRight size={16} aria-hidden="true" /></Link>
      <Link className="v-button" to="/dashboard/practice">{t('Practice')}<RotateCcw size={16} aria-hidden="true" /></Link>
      <Link className="v-button" to="/dashboard/learn"><BookOpen size={16} aria-hidden="true" />{t('Back to Learn')}</Link>
    </div>
  </section>;
}

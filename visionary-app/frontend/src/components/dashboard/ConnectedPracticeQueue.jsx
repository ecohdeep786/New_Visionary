import { Link } from 'react-router-dom';
import { ArrowRight, RotateCcw } from 'lucide-react';
import { useConnectedLearningOverview } from '@/hooks/useConnectedLearningOverview';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { conceptLabel, phaseKey } from '@/lib/learningSessionPresentation';
import { dateLocale } from '@/lib/datetime';

/* Practice lists lessons the server has marked ready. While the saved sessions
 * are unknown the queue claims nothing, and a failed read offers a retry. */
export default function ConnectedPracticeQueue({ locale }) {
  const t = connectedSurfaceCopy(locale);
  const sessions = useConnectedLearningOverview();
  const due = sessions.practiceDue;
  const formatter = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium' });
  return <section className="v-card" aria-labelledby="practice-queue-title">
    <p className="v-section-label">{t('Practice')}</p>
    <h2 id="practice-queue-title" className="mt-1 text-xl font-medium">{sessions.isPending || sessions.isError ? t('Practice') : due.length ? t('Practice due') : t('No practice due')}</h2>
    {sessions.isPending && <p className="v-muted mt-2" role="status">{t('Checking your saved sessions…')}</p>}
    {sessions.isError && <>
      <p className="v-muted mt-2" role="status">{t('Saved learning could not be loaded. Check your connection and retry.')}</p>
      <button type="button" className="v-button mt-4" onClick={() => sessions.refetch()}>{t('Try again')}</button>
    </>}
    {!sessions.isPending && !sessions.isError && <>
      <p className="v-muted mt-2">{due.length ? t('Lessons ready for practice appear here.') : t('Finish a lesson check to unlock practice.')}</p>
      {due.length > 0 && <div className="mt-4">{due.map(item => <Link className="v-list-row" key={item.id} to={`/dashboard/learn?session=${encodeURIComponent(item.id)}`}>
        <div className="min-w-0"><p className="font-medium">{conceptLabel(item.concept)}</p><p className="v-muted mt-1 text-sm">{t(phaseKey(item.phase, item.status))} · <time dateTime={item.updatedAt}>{formatter.format(new Date(item.updatedAt))}</time></p></div>
        <span className="v-home-row-action" aria-hidden="true"><ArrowRight size={18} /></span>
      </Link>)}</div>}
      {due.length === 0 && <Link className="v-button primary mt-4" to="/dashboard/learn">{t('Start learning')}<RotateCcw size={16} aria-hidden="true" /></Link>}
      <p className="v-notice mt-5" role="status">{t('Practice questions open when the assessment service is connected.')}</p>
    </>}
  </section>;
}

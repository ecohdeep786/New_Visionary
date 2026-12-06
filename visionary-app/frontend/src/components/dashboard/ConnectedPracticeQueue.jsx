import { Link } from 'react-router-dom';
import { ArrowRight, Info, RotateCcw } from 'lucide-react';
import { useConnectedLearningOverview } from '@/hooks/useConnectedLearningOverview';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { connectedReadState } from '@/lib/connectedReadState';
import { conceptLabel, phaseKey } from '@/lib/learningSessionPresentation';
import { dateLocale } from '@/lib/datetime';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductState from '@/components/ui/ProductState';

/* Practice lists lessons the server has marked ready. While saved sessions are
 * unknown the queue claims nothing; stale data is labelled, never current. */
export default function ConnectedPracticeQueue({ locale }) {
  const t = connectedSurfaceCopy(locale);
  const sessions = useConnectedLearningOverview();
  const state = connectedReadState(sessions);
  const due = sessions.practiceDue;
  const formatter = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium' });
  const showQueue = ['ready', 'paused-with-data', 'error-with-data'].includes(state);
  const stale = state !== 'ready';

  return <ProductPanel className="v-practice-panel" aria-labelledby="practice-queue-title" aria-busy={state === 'pending'}>
    <p className="v-section-label">{t('Practice')}</p>
    {state === 'pending' && <ProductState
      title={t('Practice')}
      titleId="practice-queue-title"
      description={t('Checking your saved sessions…')}
      live="status"
    />}
    {state === 'paused-empty' && <ProductState
      title={t('Practice availability could not be checked.')}
      titleId="practice-queue-title"
      description={t('Reconnect to check your saved learning.')}
      live="status"
      actions={<ProductAction busy={sessions.isFetching && !sessions.isPaused} onClick={() => sessions.refetch()}>{t('Try again')}</ProductAction>}
    />}
    {state === 'error-empty' && <ProductState
      title={t('Practice')}
      titleId="practice-queue-title"
      description={t('Saved learning could not be loaded. Check your connection and retry.')}
      live="alert"
      actions={<ProductAction busy={sessions.isFetching && !sessions.isPaused} onClick={() => sessions.refetch()}>{t('Try again')}</ProductAction>}
    />}
    {showQueue && <ProductState
      icon={due.length ? undefined : RotateCcw}
      title={due.length ? t('Practice due') : t('No practice due')}
      titleId="practice-queue-title"
      description={due.length ? t('Lessons ready for practice appear here.') : t('Finish a lesson check to unlock practice.')}
      actions={due.length === 0 ? <ProductAction variant="primary" to="/dashboard/learn">{t('Start learning')}<ArrowRight size={16} aria-hidden="true" /></ProductAction> : undefined}
    >
      {due.length > 0 && <div className="mt-4">{due.map(item => <Link className="v-list-row" key={item.id} to={`/dashboard/learn?session=${encodeURIComponent(item.id)}`}>
        <div className="min-w-0"><p className="font-medium">{conceptLabel(item.concept)}</p><p className="v-muted mt-1 text-sm">{t(phaseKey(item.phase, item.status))} · <time dateTime={item.updatedAt}>{formatter.format(new Date(item.updatedAt))}</time></p></div>
        <span className="v-home-row-action" aria-hidden="true"><ArrowRight size={18} /></span>
      </Link>)}</div>}
    </ProductState>}
    {showQueue && stale && <p className="v-product-notice mt-5" role={state === 'paused-with-data' ? 'status' : 'alert'}>{t(state === 'paused-with-data' ? 'Could not refresh. The sessions below are from the last successful check.' : 'Some saved learning could not be checked. Retry before relying on this context.')}</p>}
    {showQueue && <p className="v-product-notice mt-5" role="status"><Info size={18} aria-hidden="true" /><span>{t('Practice questions open when the assessment service is connected.')}</span></p>}
    {showQueue && stale && <div className="mt-4"><ProductAction busy={sessions.isFetching && !sessions.isPaused} onClick={() => sessions.refetch()}>{t('Try again')}</ProductAction></div>}
  </ProductPanel>;
}

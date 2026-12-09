import { Link } from 'react-router-dom';
import { ArrowRight, Info, RotateCcw } from 'lucide-react';
import { usePracticeQueue } from '@/hooks/usePracticeQueue';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { connectedReadState } from '@/lib/connectedReadState';
import { conceptLabel, phaseKey } from '@/lib/learningSessionPresentation';
import { dateLocale } from '@/lib/datetime';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductState from '@/components/ui/ProductState';
import RequestReference from '@/components/ui/RequestReference';

export default function ConnectedPracticeQueue({ locale }) {
  const t = connectedSurfaceCopy(locale);
  const sessions = usePracticeQueue();
  const state = connectedReadState(sessions);
  const due = sessions.due;
  const formatter = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium' });
  const showQueue = ['ready', 'paused-with-data', 'error-with-data'].includes(state);
  const stale = state !== 'ready';
  const current = sessions.currentPractice;
  const currentUnavailable = sessions.currentPracticeUnavailable;
  const showEmpty = !stale && !current && !currentUnavailable && !sessions.hasNextPage;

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
      actions={<ProductAction busy={sessions.isFetching && !sessions.isPaused} onClick={() => sessions.refetch()}>{t('Try again')}</ProductAction>}>
      <RequestReference id={sessions.error?.requestId} locale={locale} />
    </ProductState>}
    {showQueue && <ProductState
      icon={due.length ? undefined : RotateCcw}
      title={due.length ? t('Practice due') : showEmpty ? t('No practice due') : t('Practice')}
      titleId="practice-queue-title"
      description={due.length ? t('Lessons ready for practice appear here.') : showEmpty ? t('Finish a lesson check to unlock practice.') : undefined}
      actions={due.length === 0 && showEmpty ? <ProductAction variant="primary" to="/dashboard/learn">{t('Start learning')}<ArrowRight size={16} aria-hidden="true" /></ProductAction> : undefined}
    >
      {current && <div className="mt-4 rounded-2xl bg-[var(--v-soft)] p-4">
        <p className="font-medium">{t(current.example === 'cube' ? 'Cube volume' : 'Fractions')}</p>
        <p className="v-muted mt-1 text-sm">{t('Question {number} of {total}', { number: current.round + 1, total: current.total })}</p>
        <ProductAction className="mt-3" variant="primary" to={`/dashboard/learn?session=${encodeURIComponent(current.id)}&step=practice`}>
          {t('Resume practice')}<ArrowRight size={16} aria-hidden="true" />
        </ProductAction>
      </div>}
      {due.length > 0 && <div className="mt-4">{due.map(item => <Link className="v-list-row" key={item.id} to={`/dashboard/learn?session=${encodeURIComponent(item.id)}&step=${item.practice || item.phase === 'check_passed' ? 'practice' : 'review'}`}>
        <div className="min-w-0">
          <p className="break-words font-medium">{item.title ?? conceptLabel(item.concept)}</p>
          {item.practice ? <p className="v-muted mt-1 break-words text-sm">
            {item.practice.subject} · {item.practice.reviewDueAt ? t('Needs review')
              : t('Question {number} of {total}', { number: item.practice.round + 1, total: item.practice.total })}
          </p> : <p className="v-muted mt-1 text-sm">{t(phaseKey(item.phase, item.status))} · <time dateTime={item.updatedAt}>{formatter.format(new Date(item.updatedAt))}</time></p>}
        </div>
        <span className="v-home-row-action" aria-hidden="true"><ArrowRight size={18} /></span>
      </Link>)}</div>}
      {sessions.hasNextPage && !stale && <div className="mt-4">
        <ProductAction busy={sessions.isFetchingNextPage} disabled={sessions.isFetching} onClick={() => sessions.fetchNextPage()}>{t('Show more')}</ProductAction>
      </div>}
    </ProductState>}
    {showQueue && currentUnavailable && <p className="v-product-notice mt-5" role="alert">{t('Your unfinished practice could not be checked.')}</p>}
    {showQueue && stale && <p className="v-product-notice mt-5" role={state === 'paused-with-data' ? 'status' : 'alert'}>{t(state === 'paused-with-data' ? 'Could not refresh. The sessions below are from the last successful check.' : 'Some saved learning could not be checked. Retry before relying on this context.')}</p>}
    {showQueue && due.some(item => !item.practice) && <p className="v-product-notice mt-5" role="status">
      <Info size={18} aria-hidden="true" /><span>{t(due.some(item => item.practice)
        ? 'Some lessons are available for review while practice questions are being prepared.'
        : 'Practice questions are unavailable for these lessons.')}</span>
    </p>}
    {showQueue && (stale || currentUnavailable) && <div className="mt-4"><ProductAction busy={sessions.isFetching && !sessions.isPaused} onClick={() => sessions.refetch()}>{t('Try again')}</ProductAction></div>}
  </ProductPanel>;
}

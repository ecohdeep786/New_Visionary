import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useCurriculumProgress } from '@/hooks/useCurriculumProgress';
import { needsReadingSupport } from '@/services/personalCurriculum';
import { personalCurriculumCopy } from '@/lib/personalCurriculumCopy';
import ReadingPlaceHelp from './ReadingPlaceHelp';
import ReadRecovery, { RetryRead } from './ReadRecovery';
import { exampleCopy, exampleFor, exampleContent } from '@/lib/chapterExamples';
import { examplePath } from '@/lib/curriculumLinks';
import { studyArt } from '@/lib/studyArt';
import CourseArtwork from '@/components/ui/CourseArtwork';
import { Link } from 'react-router-dom';
import EmptyArtwork from '@/components/ui/EmptyArtwork';
import { ChevronRight } from 'lucide-react';
import SubjectGlyph from '@/components/ui/SubjectGlyph';
import { usePracticeQueue } from '@/hooks/usePracticeQueue';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { connectedReadState } from '@/lib/connectedReadState';
import { conceptLabel, phaseKey } from '@/lib/learningSessionPresentation';
import { dateLocale } from '@/lib/datetime';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductState from '@/components/ui/ProductState';
import RequestReference from '@/components/ui/RequestReference';
import ConnectedPracticeTracks from './ConnectedPracticeTracks';
import ExploreChecksPanel from './ExploreChecksPanel';
import { useExploreChecks } from '@/hooks/useExploreChecks';

function DueLesson({ item, t, format, reviewDate }) {
  const step = item.practice || item.phase === 'check_passed' ? 'practice' : 'review';
  return <li>
    <Link className="v-practice-row" to={`/dashboard/learn?session=${encodeURIComponent(item.id)}&step=${step}`}>
      <SubjectGlyph glyph="practice" />
      <div>
        <p className="font-medium">{item.title ?? t(conceptLabel(item.concept))}</p>
        {item.practice ? <p className="v-muted">
          {item.practice.subject} · {item.practice.reviewDueAt
            ? <time dateTime={item.practice.reviewDueAt}>{t('Review due {date}', { date: reviewDate.format(new Date(item.practice.reviewDueAt)) })}</time>
            : t('Question {number} of {total}', { number: item.practice.round + 1, total: item.practice.total })}
        </p> : <p className="v-muted">{t(phaseKey(item.phase, item.status))} · <time dateTime={item.updatedAt}>{format.format(new Date(item.updatedAt))}</time></p>}
      </div>
      <ChevronRight size={18} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
    </Link>
  </li>;
}

function LastChapterCheck({ locale }) {
  const { account } = useAuth();
  const { ctx, active } = useWorkspace();
  const enabled = ctx.role === 'student' && active?.isPersonal && active.role === 'OWNER';
  const place = useCurriculumProgress(account.id, ctx.workspaceId, enabled);
  if (!enabled) return null;
  if (needsReadingSupport(place.error)) return <ReadingPlaceHelp locale={locale} error={place.error} />;
  if (place.isError || place.isPaused) {
    const copy = personalCurriculumCopy(locale);
    const retry = () => place.refetch({ cancelRefetch: false });
    if ([400, 401, 403, 404, 409, 410].includes(place.error?.status)) {
      return <ReadRecovery item error={place.error} blocked={place.error.status === 409}
        busy={place.isFetching} onRetry={retry} />;
    }
    return <ProductPanel as="div" variant="soft" role="status" className="flex flex-wrap items-center gap-3">
      <div className="min-w-0 flex-[1_1_18rem]">
        <p>{copy(place.isPaused ? 'Reconnect to check your saved place.' : 'Your saved place could not be confirmed.')}</p>
        <RequestReference id={place.error?.requestId} locale={locale} />
      </div>
      {!place.isPaused && <RetryRead variant="quiet" locale={locale} error={place.error} label={copy('Try again')}
        busy={place.isFetching} onRetry={retry} />}
    </ProductPanel>;
  }
  const saved = place.isSuccess && place.data?.progress;
  if (!['chapter','topic','concept'].includes(saved?.kind)) return null;
  const model = exampleFor(saved.title, studyArt({ subject: saved.trail[0].title }));
  if (!model) return null;
  const t = exampleCopy(locale);
  return <section className="practice-example" aria-labelledby="last-chapter-example">
    <CourseArtwork title={saved.title} subject={saved.trail[0].id}/>
    <div>
      <p className="v-muted">{saved.kind === 'chapter' ? t('Your last chapter') : saved.title}</p>
      <h2 id="last-chapter-example">{exampleContent(model, locale).name}</h2>
      <Link className="v-action-link" to={examplePath('learn', saved.nodeId, { check: '1' })}>
        {t('Try a question')}<ChevronRight size={17} aria-hidden="true" />
      </Link>
    </div>
  </section>;
}

export default function ConnectedPracticeQueue({ locale }) {
  const t = connectedSurfaceCopy(locale);
  const sessions = usePracticeQueue();
  const explore = useExploreChecks();
  const state = connectedReadState(sessions);
  const current = sessions.currentPractice;
  const currentUnavailable = sessions.currentPracticeUnavailable;
  const due = sessions.due.filter(item => item.id !== current?.id);
  const format = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium' });
  const reviewDate = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium', timeZone: 'UTC' });
  const showQueue = ['ready', 'paused-with-data', 'error-with-data'].includes(state);
  const stale = state !== 'ready';
  const expired = sessions.error?.status === 401;
  const denied = [403, 404, 409].includes(sessions.error?.status);
  const failure = expired ? 'Your session has ended. Sign in and try again.'
    : denied ? 'Check that you’re in the right personal workspace.'
      : 'Saved learning could not be loaded. Check your connection and retry.';
  // A page of archived sessions can still have a cursor pointing to due work.
  const empty = !stale && !current && !currentUnavailable && !due.length && !sessions.hasNextPage;
  const retry = <ProductAction busy={sessions.isFetching && !sessions.isPaused} onClick={() => sessions.refetch()}>{t('Try again')}</ProductAction>;
  const titleId = 'practice-queue-title';
  const queued = new Set(due.map(item => item.id));
  if (current) queued.add(current.id);
  const focusTitle = current || !due.length ? titleId : 'practice-due-title';

  // An empty due queue can still have published topics to try. Wait for both
  // reads before showing the first-use illustration and its link to Learn.
  if (empty) return <>
    <ConnectedPracticeTracks locale={locale} queued={queued} emptyFallback={explore.summary.total > 0 ? 'none' : (
      <ProductState className="v-practice-empty" artwork={<EmptyArtwork kind="practice" />} title={t('No practice due')} titleId={titleId}
        description={t('Lessons appear here when it’s time to review them.')}
        actions={<ProductAction variant="primary" to="/dashboard/learn">{t('Continue learning')}</ProductAction>} />
    )} />
    <ExploreChecksPanel locale={locale} limit={3} />
    <LastChapterCheck locale={locale} />
  </>;

  return <>
    <ProductPanel className="v-practice-panel" variant="plain" aria-labelledby={focusTitle} aria-busy={state === 'pending'}>
      {state === 'pending' && <><h2 className="sr-only" id={titleId}>{t('Your lessons')}</h2>
        <WorkspaceSkeleton label={t('Checking your saved sessions…')} /></>}
      {state === 'paused-empty' && <ProductState
        title={t('Practice availability could not be checked.')} titleId={titleId}
        description={t('Reconnect to check your saved learning.')} live="status" actions={retry} />}
      {state === 'error-empty' && <ProductState
        title={t('Practice availability could not be checked.')} titleId={titleId}
        description={t(failure)} live="alert"
        actions={expired ? <ProductAction to="/login?returnTo=%2Fdashboard%2Fpractice">{t('Sign in')}</ProductAction> : retry}>
        <RequestReference id={sessions.error?.requestId} locale={locale} />
      </ProductState>}
      {showQueue && (stale || currentUnavailable) && <ProductState
        title={t(currentUnavailable ? 'Your unfinished practice could not be checked.' : 'Practice availability could not be checked.')}
        titleId={!due.length && !current ? titleId : undefined}
        description={t(stale && (due.length || current) ? 'Could not refresh. The sessions below are from the last successful check.'
          : 'Reconnect to check your saved learning.')}
        live={state === 'paused-with-data' ? 'status' : 'alert'} actions={retry}>
        <RequestReference id={sessions.error?.requestId} locale={locale} />
      </ProductState>}
      {current && <ProductState className="v-practice-current" titleId={titleId}
        title={t(current.example === 'cube' ? 'Cube volume' : 'Fractions')}
        description={t('Question {number} of {total}', { number: current.round + 1, total: current.total })}
        actions={<ProductAction variant="primary" to={`/dashboard/learn?session=${encodeURIComponent(current.id)}&step=practice`}>
          {t('Resume practice')}
        </ProductAction>} />}
      {(due.length > 0 || (!stale && sessions.hasNextPage)) && <div className="v-practice-due">
        {due.length > 0 ? <>
          <h2 id="practice-due-title">{t('Practice due')}</h2>
          {due.some(item => !item.practice) && <p className="v-muted" role="status">{t(due.some(item => item.practice)
            ? 'Some lessons are only available for review.'
            : 'Practice questions are unavailable for these lessons.')}</p>}
          <ul className="v-practice-list">{due.map(item => <DueLesson key={item.id} item={item} t={t} format={format} reviewDate={reviewDate} />)}</ul>
        </> : <h2 id={current || currentUnavailable ? undefined : titleId}>{t('Check earlier lessons')}</h2>}
        {sessions.hasNextPage && !stale && <ProductAction busy={sessions.isFetchingNextPage} disabled={sessions.isFetching}
          onClick={() => sessions.fetchNextPage()}>{t('Show more')}</ProductAction>}
      </div>}
    </ProductPanel>
    {showQueue && <ConnectedPracticeTracks locale={locale} emptyFallback="none" queued={queued} />}
    <ExploreChecksPanel locale={locale} limit={3} />
  </>;
}

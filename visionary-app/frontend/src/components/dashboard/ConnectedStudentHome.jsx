import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, CheckCircle2, ClipboardCheck, Hammer, RotateCcw } from 'lucide-react';
import GuideMark from './GuideMark';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { useCurriculumOutline, useCurriculumProgress } from '@/hooks/useCurriculumProgress';
import { useConnectedLearningOverview } from '@/hooks/useConnectedLearningOverview';
import { usePracticeQueue } from '@/hooks/usePracticeQueue';
import { personalCurriculumCopy } from '@/lib/personalCurriculumCopy';
import { conceptLabel, phaseKey } from '@/lib/learningSessionPresentation';
import { dateLocale } from '@/lib/datetime';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import RequestReference from '@/components/ui/RequestReference';

function RecentLearning({ sessions, accountId, workspaceId, locale }) {
  const place = useCurriculumProgress(accountId, workspaceId, true, { includeRecent: true });
  const t = connectedSurfaceCopy(locale);
  const denied = [sessions.error?.status, place.error?.status].some(status => [401, 403, 404].includes(status));
  const rows = (denied ? [] : sessions.items).map(item => ({
    to: '/dashboard/learn?' + new URLSearchParams({ session: item.id }), title: item.title ?? conceptLabel(item.concept),
    detail: t(phaseKey(item.phase, item.status)), updatedAt: item.updatedAt,
  }));
  if (!denied && !place.isError && !place.isPaused && place.data) {
    const reading = [place.data.progress, ...(place.data.previous || [])].filter(Boolean);
    for (const saved of reading) rows.push({ to: '/dashboard/learn?' + new URLSearchParams({ node: saved.nodeId }),
      title: saved.title, detail: t('Curriculum reading'), updatedAt: saved.updatedAt });
  }
  rows.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const date = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium' });
  const failed = sessions.isError || place.isError;
  const offline = sessions.isPaused || place.isPaused;
  const pending = sessions.isPending || place.isPending;
  return <section className="v-home-module" aria-labelledby="student-activity-title">
    <h2 id="student-activity-title" className="v-home-plan-title">{t('Recent learning')}</h2>
    {rows.length > 0 && <div className="mt-3">{rows.slice(0, 4).map(row => <Link key={row.to} className="v-home-row" to={row.to}>
      <div className="v-home-row-copy"><p className="v-home-row-title">{row.title}</p>
        <p className="v-muted">{row.detail} · <time dateTime={row.updatedAt}>{date.format(new Date(row.updatedAt))}</time></p>
      </div><span className="v-home-row-action" aria-hidden="true"><ArrowRight size={18} /></span>
    </Link>)}</div>}
    {failed ? <div role="alert" className="mt-3"><p className="v-muted">{t('Saved learning could not be loaded. Check your connection and retry.')}</p>
      <RequestReference id={sessions.error?.requestId ?? place.error?.requestId} locale={locale} />
      <ProductAction busy={sessions.isFetching || place.isFetching} onClick={() => Promise.all([sessions.refetch(), place.refetch()])}>{t('Try again')}</ProductAction></div>
      : offline ? <p className="v-muted mt-3" role="status">{t('Reconnect to check your saved learning.')}</p>
      : pending ? <p className="v-muted mt-3" role="status">{t('Checking your saved sessions…')}</p>
      : !rows.length && (sessions.saved > 0 || sessions.more
        ? <Link className="v-action-link mt-3 text-sm" to="/dashboard/progress">{t('Saved learning')}<ArrowRight size={16} aria-hidden="true" /></Link>
        : <p className="v-muted mt-3">{t('No saved learning yet')}</p>)}
  </section>;
}

function HomeSubjects({ accountId, workspaceId, locale }) {
  const query = useCurriculumOutline(accountId, workspaceId);
  const t = personalCurriculumCopy(locale);
  const home = connectedSurfaceCopy(locale);
  let content;
  if (query.isError || query.isPaused) {
    content = <div className="mt-3" role={query.isPaused ? 'status' : 'alert'}>
      <p className="v-muted">{t(query.isPaused ? 'Reconnect to check your curriculum.' : 'Your curriculum could not be checked. Your saved work is unaffected.')}</p>
      <RequestReference id={query.error?.requestId} locale={locale} />
      <ProductAction className="mt-2" busy={query.isFetching} onClick={() => query.refetch()}>{t('Try again')}</ProductAction>
    </div>;
  } else if (query.isPending) {
    content = <p className="v-muted mt-3" role="status">{t('Checking your curriculum…')}</p>;
  } else if (query.data.status === 'ready') {
    content = <div className="v-subject-grid mt-4">{query.data.subjects.slice(0, 4).map(subject =>
      <Link className="v-subject-card" key={subject.id} to={'/dashboard/learn?' + new URLSearchParams({ node: subject.id })}>
        <span className="v-subject-symbol"><BookOpen size={24} aria-hidden="true" /></span>
        <span><strong lang={subject.source.medium}>{subject.title}</strong>
          <span className="v-muted">{t(subject.bookCount === 1 ? '{count} book' : '{count} books', { count: subject.bookCount })} · {t(subject.chapterCount === 1 ? '{count} chapter' : '{count} chapters', { count: subject.chapterCount })}</span>
        </span>
        <ArrowRight size={18} aria-hidden="true" />
      </Link>)}</div>;
  } else {
    content = <p className="v-muted mt-3">{t(query.data.status === 'preparing' ? 'We’re preparing your curriculum' : 'This curriculum selection is not available.')}</p>;
  }
  return <section className="v-home-module" aria-labelledby="student-subjects-title">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="student-subjects-title" className="v-home-plan-title">{home('Your subjects')}</h2>
      <Link className="v-action-link text-sm" to="/dashboard/learn">{home('Browse curriculum')}<ArrowRight size={16} aria-hidden="true" /></Link>
    </div>
    {content}
  </section>;
}

export default function ConnectedStudentHome({ account, active, locale, recommendation }) {
  const t = connectedSurfaceCopy(locale);
  const sessions = useConnectedLearningOverview();
  const practice = usePracticeQueue();
  // Counts describe the one loaded page of saved sessions; a further page is
  // shown as "n+" rather than implying a total.
  const count = value => sessions.data ? sessions.more ? `${value}+` : value : '—';
  const practiceDue = practice.due.length;
  const practiceConfirmed = Boolean(practice.data && !practice.isError && !practice.isPaused);
  const practiceUnresolved = !practiceConfirmed || (!practiceDue && practice.hasNextPage);
  const practiceCount = practiceUnresolved ? '—' : practice.hasNextPage ? `${practiceDue}+` : practiceDue;
  const practiceSummary = practiceUnresolved ? t('Practice availability could not be checked.')
    : !practiceDue ? t('No practice due')
      : practice.hasNextPage ? t('At least {count} lessons are ready for review.', { count: practiceDue })
        : t(practiceDue === 1 ? '1 lesson is ready for review.' : '{count} lessons are ready for review.', { count: practiceDue });
  const retryStats = () => { void Promise.all([sessions.refetch(), practice.refetch()]); };
  const action = recommendation.isError || recommendation.isPaused || recommendation.data?.targetWorkspaceId ? null : recommendation.data;
  const lesson = action?.kind === 'LEARN' || action?.kind === 'PRACTICE';
  const askHref = lesson ? `/dashboard/ask?learning=${encodeURIComponent(action.activityId)}`
    : action?.kind === 'ASK' ? action.route : '/dashboard/ask';

  return <>
    <ProductPanel variant="plain" className="v-student-stats" aria-labelledby="student-week-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><p className="v-section-label">{t('Your learning')}</p><h2 id="student-week-title" className="mt-1 text-xl font-medium">{t('At a glance')}</h2></div>
        <Link className="v-action-link text-sm" to="/dashboard/learn">{t('Browse curriculum')}<ArrowRight size={16} aria-hidden="true" /></Link>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          [count(sessions.active.length), t('Active lessons'), BookOpen],
          [count(sessions.passed.length), t('Checks passed'), CheckCircle2],
          [practiceCount, t('Practice due'), RotateCcw],
          [count(sessions.saved), t('Saved sessions'), ClipboardCheck],
        ].map(([value, label, Icon]) => <div className="v-student-stat" key={label}>
          <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
          <strong>{value}</strong><span>{label}</span>
        </div>)}
      </div>
      {(sessions.isError || practice.isError) && <div className="mt-4" role="alert"><p className="v-muted">{t('Saved learning could not be loaded. Check your connection and retry.')}</p><ProductAction className="mt-3" busy={sessions.isFetching || practice.isFetching} onClick={retryStats}>{t('Try again')}</ProductAction></div>}
      {sessions.isPaused && <p className="v-muted mt-4" role="status">{t('Reconnect to check your saved learning.')}</p>}
      {sessions.isPending && !sessions.isPaused && !sessions.data && <p className="v-muted mt-4" role="status">{t('Checking your saved sessions…')}</p>}
    </ProductPanel>

    <div className="v-home-modules">
      <HomeSubjects accountId={account.id} workspaceId={active.id} locale={locale} />

      <RecentLearning sessions={sessions} accountId={account.id} workspaceId={active.id} locale={locale} />

      <section className="v-home-module" aria-labelledby="student-next-actions">
        <h2 id="student-next-actions" className="v-home-plan-title">{t('What next?')}</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Link className="v-student-action" to="/dashboard/practice">
            <RotateCcw size={20} aria-hidden="true" /><strong>{t('Practice due')}</strong>
            <span>{practiceSummary}</span>
          </Link>
          <Link className="v-student-action" to="/dashboard/build">
            <Hammer size={20} aria-hidden="true" /><strong>Build</strong>
            <span>{t('Turn an idea into a private project.')}</span>
          </Link>
        </div>
      </section>
    </div>

    <section className="v-home-guide" aria-labelledby="student-guide-title">
      <GuideMark size={32} />
      <div><h2 id="student-guide-title">Visionary Guide</h2>{lesson && <p className="v-muted">{t('Lesson context')}</p>}</div>
      <ProductAction to={askHref}>{t('Open Guide')}<ArrowRight size={16} aria-hidden="true" /></ProductAction>
    </section>
    <p className="v-muted text-sm">{t('Your learning journey')} · {active?.name || ''}</p>
  </>;
}

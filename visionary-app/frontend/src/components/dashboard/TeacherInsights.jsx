import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronRight, ClipboardCheck, ClipboardList, GraduationCap, Users } from 'lucide-react';
import SubjectCover from '@/components/ui/SubjectCover';
import { useClassroomClient } from '@/hooks/useClassroomClient';
import { useQueryReconnect } from '@/hooks/useQueryReconnect';
import { classroomCopy } from '@/lib/classroomCopy';
import { primaryWorkspaceCopy } from '@/lib/primaryWorkspaceCopy';
import { classroomLink, teachingInsightsAfter } from '@/services/classroomClient';
import ProductAction from '@/components/ui/ProductAction';
import ProductState from '@/components/ui/ProductState';
import RequestReference from '@/components/ui/RequestReference';

const metrics = [
  ['classes', 'Classes', GraduationCap], ['learners', 'Students', Users],
  ['assignments', 'Assignments', ClipboardList], ['pendingReviews', 'Awaiting review', ClipboardCheck],
];

export default function TeacherInsights({ scope }) {
  const { locale, personId, workspaceId } = scope;
  const t = primaryWorkspaceCopy(locale);
  const copy = classroomCopy(locale);
  const [params] = useSearchParams();
  const after = teachingInsightsAfter(params);
  const client = useClassroomClient(scope);
  const queryKey = ['account', personId, 'teaching-insights', workspaceId, after];
  const insights = useQuery({
    queryKey,
    queryFn: ({ signal }) => client.insights(after, signal),
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: 'always', refetchOnReconnect: false,
  });
  const { offline, rechecking, refresh } = useQueryReconnect(insights.refetch, true, JSON.stringify(queryKey));
  const denied = [400, 401, 403, 404, 409].includes(insights.error?.status);
  const report = denied ? null : insights.data;
  const paused = offline || insights.isPaused;
  const count = new Intl.NumberFormat(locale);
  const totals = report?.totals;
  // Prioritize submitted work within this page. The service owns its cursor and all-class totals.
  const classes = [...(report?.items ?? [])].sort((a, b) => Number(b.pendingReviews > 0) - Number(a.pendingReviews > 0));
  const first = after && <ProductAction to="/dashboard/insights">{t('First page of classes')}</ProductAction>;

  return <div className="v-page v-class-main teacher-insights" lang={locale}>
    <header className="v-class-summary">
      <h1 className="v-title">{t('Teaching insights')}</h1>
      {totals?.classes > 0 && !paused && !insights.isError && !rechecking && <p className="v-muted">
        {totals.pendingReviews ? copy(totals.pendingReviews === 1 ? '{number} submission awaiting review' : '{number} submissions awaiting review', { number: count.format(totals.pendingReviews) })
          : copy('No submissions are waiting for review.')}
      </p>}
      {totals?.classes > 0 && !paused && !insights.isError && !rechecking &&
        <Link className="v-action-link desk-reviews-link" to="/dashboard/classes?view=review">
          {copy('Review submissions')}<ChevronRight size={16} aria-hidden="true" />
        </Link>}
    </header>
    {paused ? <p role="status" className="v-muted">{t('Reconnect to check teaching insights.')}</p>
      : insights.isError ? <div className="v-class-read-state">
        <p role="alert">{denied ? copy('These class results are unavailable.') : t('Your report couldn’t be loaded. Please try again.')}</p>
        <RequestReference id={insights.error?.requestId} locale={locale} />
        {denied && (first || <ProductAction to="/dashboard/classes">{t('Go to classes')}</ProductAction>)}
        {!report && !denied && first}
        {!denied && <ProductAction onClick={refresh} busy={insights.isFetching}>{copy('Retry')}</ProductAction>}
      </div>
        : (insights.isPending || rechecking) && <p role="status" className="v-muted">{t('Opening teaching insights…')}</p>}
    {report && (totals.classes === 0
      ? <ProductState className="v-class-intro" title={t('Insights start with a class')}
        description={copy('Create a class and share its code to see student and assignment totals.')}
        actions={<ProductAction to="/dashboard/classes">{t('Go to classes')}</ProductAction>} />
      : <>
        {!paused && !insights.isError && !rechecking && <dl className="teaching-counts" aria-label={copy('Across all classes')}>
          {metrics.map(([key, label, Icon]) => Number.isFinite(totals[key]) &&
            <div key={key} data-count={key}>
              <dt><Icon size={20} strokeWidth={1.85} aria-hidden="true" />{copy(label)}</dt>
              <dd>{count.format(totals[key])}</dd>
            </div>)}
        </dl>}
        <section aria-labelledby="teaching-class-overview">
          <h2 id="teaching-class-overview">{t('Class overview')}</h2>
          <ul className="v-class-tasks v-insight-list">
            {classes.map(row => <li key={row.classId}>
              <Link className="v-class-task" to={classroomLink(row.classId, { tab: 'overview' })}>
                <SubjectCover subject={row.subject} title={row.name} cover={row.cover} landscape />
                <span className="v-class-task-copy">
                  <strong dir="auto" id={'class-' + row.classId}>{row.name}</strong>
                  {row.subject && row.subject !== row.name && <span dir="auto" className="v-muted">{row.subject}</span>}
                  <span className="v-class-task-info">
                    <span><Users size={16} aria-hidden="true" />{copy(row.learners === 1 ? '{number} student' : '{number} students', { number: count.format(row.learners) })}</span>
                    <span><ClipboardList size={16} aria-hidden="true" />{copy(row.assignments === 1 ? '{number} assignment' : '{number} assignments', { number: count.format(row.assignments) })}</span>
                  </span>
                </span>
                <ChevronRight size={18} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />
              </Link>
              {row.pendingReviews > 0 && <ProductAction className="v-insight-action" variant="quiet" aria-describedby={'class-' + row.classId}
                to={classroomLink(row.classId, { tab: 'review' })}>
                {copy(row.pendingReviews === 1 ? 'Review {number} submission' : 'Review {number} submissions', { number: count.format(row.pendingReviews) })}
              </ProductAction>}
            </li>)}
          </ul>
          {!classes.length && <p role="status" className="v-muted">{copy('No more classes.')}</p>}
          {(after || report.nextAfter) && <nav className="v-class-index-heading" aria-label={t('Class pages')}>
            {first}
            {report.nextAfter && <ProductAction to={'/dashboard/insights?' + new URLSearchParams({ after: report.nextAfter })}>
              {t('More classes')}
            </ProductAction>}
          </nav>}
        </section>
      </>)}
  </div>;
}

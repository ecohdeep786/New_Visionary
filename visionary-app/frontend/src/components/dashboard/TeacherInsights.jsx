import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { BarChart3, BookOpen, GraduationCap, Users } from 'lucide-react';
import { useClassroomClient } from '@/hooks/useClassroomClient';
import { classroomCopy } from '@/lib/classroomCopy';
import { primaryWorkspaceCopy } from '@/lib/primaryWorkspaceCopy';
import { classroomLink, teachingInsightsAfter } from '@/services/classroomClient';
import WorkspaceEmptyState from '@/components/dashboard/WorkspaceEmptyState';
import WorkspaceIntro from '@/components/dashboard/WorkspaceIntro';
import ProductAction from '@/components/ui/ProductAction';
import RequestReference from '@/components/ui/RequestReference';

const metrics = [
  { key: 'classes', label: 'Your classes', icon: GraduationCap },
  { key: 'learners', label: 'Connected students', icon: Users },
  { key: 'assignments', label: 'Class assignments', icon: BarChart3 },
];

export default function TeacherInsights({ scope }) {
  const { locale, personId, workspaceId } = scope;
  const t = primaryWorkspaceCopy(locale);
  const copy = classroomCopy(locale);
  const [params] = useSearchParams();
  const after = teachingInsightsAfter(params);
  const client = useClassroomClient(scope);
  const insights = useQuery({
    queryKey: ['account', personId, 'teaching-insights', workspaceId, after],
    queryFn: ({ signal }) => client.insights(after, signal),
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
  });
  const report = insights.isSuccess && !insights.isPaused ? insights.data : null;
  const count = new Intl.NumberFormat(locale);
  return <div className="v-page" lang={locale}>
    <WorkspaceIntro eyebrow={t('Teaching')} title={t('Teaching insights')}
      description={t('An overview of your classes, connected learners, and teaching workload.')} icon={BookOpen} />
    {insights.isPaused && <p role="status" className="v-muted">{t('Reconnect to check teaching insights.')}</p>}
    {insights.isPending && !insights.isPaused && <p role="status" className="v-muted">{t('Opening teaching insights…')}</p>}
    {insights.isError && !insights.isPaused && <section className="v-card">
      <p role="alert">{t('Your report couldn’t be loaded. Please try again.')}</p>
      <RequestReference id={insights.error?.requestId} locale={locale} />
      <div className="mt-3 flex flex-wrap gap-2">
        <ProductAction onClick={() => insights.refetch()} busy={insights.isFetching}>{copy('Retry')}</ProductAction>
        {after && <ProductAction to="/dashboard/insights">{t('First page of classes')}</ProductAction>}
      </div>
    </section>}
    {report && <>
      <dl className="v-role-metrics grid gap-4 sm:grid-cols-3">{metrics.map(({ key, label, icon: Icon }) =>
        <div key={key} className="v-card"><Icon size={20} aria-hidden="true" />
          <dt className="v-muted mt-3">{t(label)}</dt><dd className="text-xl">{count.format(report.totals[key])}</dd>
        </div>)}</dl>
      {report.totals.classes === 0 ? <section className="v-card">
        <WorkspaceEmptyState illustration="research" title={t('Insights start with a class')}
          description={t('Create a class and share its join code. Learner and assignment totals appear here as you teach.')}>
          <ProductAction to="/dashboard/classes">{t('Go to classes')}</ProductAction>
        </WorkspaceEmptyState>
      </section> : <section className="v-card v-classroom" aria-labelledby="teaching-class-overview">
        <h2 id="teaching-class-overview" className="text-lg font-medium">{t('Class overview')}</h2>
        <p className="v-muted">{t('Submissions awaiting review {count}', { count: count.format(report.totals.pendingReviews) })}</p>
        <ul className="v-classroom-list">
          {report.items.map(row => <li key={row.classId}>
            <ProductAction to={classroomLink(row.classId)}>{row.name}</ProductAction>
            <p className="v-muted">
              {t('Learners {count}', { count: count.format(row.learners) })}{' · '}
              {t('Assignments {count}', { count: count.format(row.assignments) })}
            </p>
            {row.pendingReviews > 0 && <ProductAction to={classroomLink(row.classId, { tab: 'review' })}>
              {t('Review submissions {count}', { count: count.format(row.pendingReviews) })}
            </ProductAction>}
          </li>)}
        </ul>
        {(after || report.nextAfter) && <nav className="mt-3 flex flex-wrap gap-2" aria-label={t('Class pages')}>
          {after && <ProductAction to="/dashboard/insights">{t('First page of classes')}</ProductAction>}
          {report.nextAfter && <ProductAction to={'/dashboard/insights?' + new URLSearchParams({ after: report.nextAfter })}>
            {t('More classes')}
          </ProductAction>}
        </nav>}
      </section>}
    </>}
  </div>;
}

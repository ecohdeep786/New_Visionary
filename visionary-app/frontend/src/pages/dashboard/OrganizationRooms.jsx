import { Link } from 'react-router-dom';
import { BarChart3, BookOpen, GraduationCap, Users } from 'lucide-react';
import { useWorkspace } from '@/hooks/useWorkspace';
import { primaryWorkspaceCopy } from '@/lib/primaryWorkspaceCopy';
import { organizationCopy } from '@/lib/organizationCopy';
import { roomCopy } from '@/lib/roomCopy';
import WorkspaceIntro from '@/components/dashboard/WorkspaceIntro';
import WorkspaceEmptyState from '@/components/dashboard/WorkspaceEmptyState';
import WorkspaceDetails from '@/components/dashboard/WorkspaceDetails';
import AccountCohorts from '@/components/dashboard/AccountCohorts';
import AccountOrganizationCurriculum from '@/components/dashboard/AccountOrganizationCurriculum';
import AccountOrganizationAnalytics from '@/components/dashboard/AccountOrganizationAnalytics';
import TeacherInsights from '@/components/dashboard/TeacherInsights';
import MemberCohorts from '@/components/dashboard/MemberCohorts';
import { memberCohortsEnabled } from '@/services/memberCohortsClient';
import { useAuth } from '@/lib/AuthContext';

export default function OrganizationRooms({ area }) {
  const { ctx, active } = useWorkspace();
  const { locale, role } = ctx;
  const { account } = useAuth();
  const org = key => organizationCopy(locale, key);
  const t = primaryWorkspaceCopy(locale);
  const unavailable = roomCopy(locale).unavailable;
  if (area === 'curriculum') return <AccountOrganizationCurriculum {...{ account, active, locale }} />;
  if (area === 'library') return <div className="v-page" lang={locale}>
    <header className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="v-title">{org('Organization content')}</h1>
      <p className="v-muted mt-2">{org('Author, review and retain source versions before use.')}</p></div>
      <button type="button" className="v-button primary" disabled aria-describedby="content-status">{org('New content draft')}</button></header>
    <WorkspaceDetails title={org('How it works')}><p className="v-muted">{org('Author, review and retain source versions before use.')}</p></WorkspaceDetails>
    <div className="v-filter-bar"><input className="v-field" disabled aria-label={org('Search content')} placeholder={org('Search content')} />
      <select aria-label={org('Content state')} className="v-field !w-auto" disabled>{['all','draft','submitted','changes','approved','archived'].map(state => <option key={state}>{org(state)}</option>)}</select></div>
    <section className="v-card"><h2 className="text-lg font-medium">{org('Content versions')}</h2><div id="content-status"><WorkspaceEmptyState illustration="document" title={org('Start with one sourced content draft.')} description={unavailable} /></div></section>
  </div>;
  if (area === 'cohorts') return memberCohortsEnabled(account, active)
    ? <MemberCohorts {...{ account, active, locale }} />
    : <AccountCohorts {...{ account, active, locale }} />;
  if (area === 'insights' && role === 'teacher') return <TeacherInsights scope={ctx} />;
  if (area === 'analytics' || area === 'insights' && role === 'organization') {
    return <AccountOrganizationAnalytics {...{ account, active, area, locale }} />;
  }
  const metrics = ['Your classes', 'Connected students', 'Class assignments'];
  return <div className="v-page" lang={locale}>
    <WorkspaceIntro eyebrow={t('Teaching')} title={t('Teaching insights')}
      description={t('An overview of your classes, connected learners, and teaching workload.')} icon={BookOpen} />
    <dl className="v-role-metrics grid gap-4 sm:grid-cols-3">{metrics.map((label,index) => {
      const Icon = [GraduationCap,Users,BarChart3][index];
      return <div key={label} className="v-card"><Icon size={20} aria-hidden="true" /><dt className="v-muted mt-3">{t(label)}</dt><dd className="text-xl" aria-label={unavailable}>—</dd></div>;
    })}</dl>
    <section className="v-card"><WorkspaceEmptyState illustration="research" title={t('Insights start with a class')} description={unavailable}>
      <Link className="v-button" to="/dashboard/classes">{t('Go to classes')}</Link>
    </WorkspaceEmptyState></section>
  </div>;
}

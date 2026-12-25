import { Link } from 'react-router-dom';
import { BarChart3, BookOpen, GraduationCap, Users } from 'lucide-react';
import { useWorkspace } from '@/hooks/useWorkspace';
import { primaryWorkspaceCopy } from '@/lib/primaryWorkspaceCopy';
import { roomCopy } from '@/lib/roomCopy';
import WorkspaceIntro from '@/components/dashboard/WorkspaceIntro';
import WorkspaceEmptyState from '@/components/dashboard/WorkspaceEmptyState';
import AccountCohorts from '@/components/dashboard/AccountCohorts';
import AccountOrganizationCurriculum from '@/components/dashboard/AccountOrganizationCurriculum';
import AccountOrganizationAnalytics from '@/components/dashboard/AccountOrganizationAnalytics';
import TeacherInsights from '@/components/dashboard/TeacherInsights';
import MemberCohorts from '@/components/dashboard/MemberCohorts';
import { memberCohortsEnabled } from '@/services/memberCohortsClient';
import { useAuth } from '@/lib/AuthContext';
import RoleSetup from '@/components/dashboard/RoleSetup';
import { hasOrganizationRole } from '@/lib/roleSetup';

export default function OrganizationRooms({ area }) {
  const { ctx, active } = useWorkspace();
  const { locale, role } = ctx;
  const { account } = useAuth();
  const t = primaryWorkspaceCopy(locale);
  const unavailable = roomCopy(locale).unavailable;
  if (role === 'organization' && !hasOrganizationRole(active)) return <RoleSetup area={area} />;
  if (area === 'curriculum' || area === 'library') {
    return <AccountOrganizationCurriculum {...{ account, active, locale }} library={area === 'library'} />;
  }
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
    <section className="v-card"><WorkspaceEmptyState illustration={null} title={t('Insights start with a class')} description={unavailable}>
      <Link className="v-button" to="/dashboard/classes">{t('Go to classes')}</Link>
    </WorkspaceEmptyState></section>
  </div>;
}

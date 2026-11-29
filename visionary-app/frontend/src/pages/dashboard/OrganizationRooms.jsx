import { Link } from 'react-router-dom';
import { BarChart3, BookOpen, GraduationCap, Users } from 'lucide-react';
import { useWorkspace } from '@/hooks/useWorkspace';
import { primaryWorkspaceCopy } from '@/lib/primaryWorkspaceCopy';
import { organizationCopy } from '@/lib/organizationCopy';
import { roomCopy } from '@/lib/roomCopy';
import WorkspaceIntro from '@/components/dashboard/WorkspaceIntro';
import WorkspaceEmptyState from '@/components/dashboard/WorkspaceEmptyState';
import WorkspaceDetails from '@/components/dashboard/WorkspaceDetails';

export default function OrganizationRooms({ area }) {
  const { ctx: { locale } } = useWorkspace();
  const org = key => organizationCopy(locale, key);
  const t = primaryWorkspaceCopy(locale);
  const unavailable = roomCopy(locale).unavailable;
  if (area === 'curriculum' || area === 'library') return <div className="v-page" lang={locale}>
    <header className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="v-title">{org(area === 'curriculum' ? 'Reviewed curriculum templates' : 'Organization content')}</h1>
      <p className="v-muted mt-2">{org('Author, review and retain source versions before use.')}</p></div>
      <button type="button" className="v-button primary" disabled aria-describedby="content-status">{org(area === 'curriculum' ? 'New curriculum template' : 'New content draft')}</button></header>
    <WorkspaceDetails title={org('How it works')}><p className="v-muted">{org('Author, review and retain source versions before use.')}</p></WorkspaceDetails>
    <div className="v-filter-bar"><input className="v-field" disabled aria-label={org('Search content')} placeholder={org('Search content')} />
      <select aria-label={org('Content state')} className="v-field !w-auto" disabled>{['all','draft','submitted','changes','approved','archived'].map(state => <option key={state}>{org(state)}</option>)}</select></div>
    <section className="v-card"><h2 className="text-lg font-medium">{org('Content versions')}</h2><div id="content-status"><WorkspaceEmptyState illustration="document" title={org('Start with one sourced content draft.')} description={unavailable} /></div></section>
    {area === 'curriculum' && <WorkspaceDetails title={org('Earlier subject drafts · unreviewed')}><p className="v-muted">{unavailable}</p></WorkspaceDetails>}
  </div>;
  if (area === 'cohorts') return <div className="v-page" lang={locale}>
    <header className="flex flex-wrap justify-between gap-4"><div><h1 className="v-title">{org('Cohorts')}</h1><p className="v-muted mt-2">{org('Give a connected group a shared purpose, without merging their personal work.')}</p></div>
      <button className="v-button primary" type="button" disabled>{org('Create cohort')}</button></header>
    <div className="v-notice"><p>{unavailable}</p><Link className="v-action-link" to="/dashboard/people">{org('Manage people')}</Link></div>
    <input className="v-field" disabled aria-label={org('Search cohorts')} placeholder={org('Search cohorts')} />
    <section className="v-card"><WorkspaceEmptyState illustration="community" title={org('Start with one learning group')} description={org('Connect people, choose a clear purpose, and link the classes that support it.')} /></section>
  </div>;
  const teaching = area === 'insights';
  const metrics = teaching ? ['Your classes', 'Connected students', 'Class assignments'] : ['Linked classes', 'Connected people', 'Class assignments'];
  return <div className="v-page" lang={locale}>
    <WorkspaceIntro eyebrow={t(teaching ? 'Teaching' : 'Organization')} title={t(teaching ? 'Teaching insights' : 'Institution analytics')}
      description={t(teaching ? 'An overview of your classes, connected learners, and teaching workload.' : 'A focused view of your institution’s roster and explicitly linked classrooms.')} icon={teaching ? BookOpen : GraduationCap} />
    <dl className="v-role-metrics grid gap-4 sm:grid-cols-3">{metrics.map((label,index) => {
      const Icon = [GraduationCap,Users,BarChart3][index];
      return <div key={label} className="v-card"><Icon size={20} aria-hidden="true" /><dt className="v-muted mt-3">{t(label)}</dt><dd className="text-xl" aria-label={unavailable}>—</dd></div>;
    })}</dl>
    {!teaching && <section className="v-card"><h2 className="text-lg font-medium">{org('Scoped learning evidence')}</h2>
      <p className="v-muted mt-2">{org('Only recorded work from active learners in explicitly linked classes. Personal projects and conversations are excluded.')}</p>
      <label className="mt-4 block text-sm">{org('Evidence period')}<select disabled className="v-field mt-2"><option>{org('Last 7 days')}</option><option>{org('Last 30 days')}</option></select></label></section>}
    <section className="v-card"><WorkspaceEmptyState illustration="research" title={t(teaching ? 'Insights start with a class' : 'Institution analytics')} description={unavailable}>
      <Link className="v-button" to={teaching ? '/dashboard/classes' : '/dashboard/cohorts'}>{t(teaching ? 'Go to classes' : 'Cohorts')}</Link>
    </WorkspaceEmptyState></section>
  </div>;
}

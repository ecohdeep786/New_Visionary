import { Link } from 'react-router-dom';
import { useWorkspace } from '@/hooks/useWorkspace';
import { roleNotificationCopy } from '@/lib/roleNotificationCopy';
import { organizationCopy } from '@/lib/organizationCopy';
import { roomCopy } from '@/lib/roomCopy';
import WorkspaceDetails from '@/components/dashboard/WorkspaceDetails';
import AccountNotificationInbox from '@/components/dashboard/AccountNotificationInbox';
import { useAuth } from '@/lib/AuthContext';

export default function AccountWorkspaceUpdates({ audit = false }) {
  const { ctx: { role, locale } } = useWorkspace();
  const { user } = useAuth();
  const t = roleNotificationCopy(locale);
  const org = key => organizationCopy(locale, key);
  const unavailable = roomCopy(locale).unavailable;
  if (audit) return <div className="v-page" lang={locale}><header><h1 className="v-title">{org('Organization audit')}</h1></header>
    <WorkspaceDetails title={org('About this workspace')}><p className="v-muted">{unavailable}</p></WorkspaceDetails>
    <div className="v-filter-bar">{['Period','Action source'].map(label => <label key={label} className="text-sm">{org(label)}
      <select className="v-field mt-2" disabled><option>—</option></select></label>)}</div>
    <section className="v-card"><h2 className="text-lg font-medium">{org('Audit history')}</h2><p className="v-muted mt-3">{unavailable}</p></section></div>;
  if (user?.account_features?.notifications === true) return <AccountNotificationInbox />;
  const parent = role === 'parent';
  return <div className="v-page" lang={locale}>
    <header><h1 className="v-title">{t(parent ? 'Family updates' : role === 'organization' ? 'Organization updates' : 'Notifications')}</h1></header>
    {parent && <><WorkspaceDetails title={t('Digest preferences')}><p className="v-muted">{unavailable}</p></WorkspaceDetails>
      <section className="v-card"><h2 className="text-lg font-medium">{t('Sharing status')}</h2>
        <Link className="v-button mt-3" to="/dashboard/connections">{t('Connections')}</Link></section>
      <WorkspaceDetails title={t('Summary preview')}><p className="v-muted">{unavailable}</p></WorkspaceDetails></>}
    <section className="v-card"><h2 className="text-lg font-medium">{t(parent ? 'Sharing event history' : 'Recent updates')}</h2>
      <p className="v-muted mt-3">{unavailable}</p></section>
  </div>;
}

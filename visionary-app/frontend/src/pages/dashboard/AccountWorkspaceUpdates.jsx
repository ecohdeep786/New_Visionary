import { Link, useLocation } from 'react-router-dom';
import { guardianMode } from '@/services/guardianClient';
import AccountGuardian from '@/components/dashboard/AccountGuardian';
import { useWorkspace } from '@/hooks/useWorkspace';
import { roleNotificationCopy } from '@/lib/roleNotificationCopy';
import AccountOrganization from '@/components/dashboard/AccountOrganization';
import { roomCopy } from '@/lib/roomCopy';
import WorkspaceDetails from '@/components/dashboard/WorkspaceDetails';
import AccountNotificationInbox from '@/components/dashboard/AccountNotificationInbox';
import AccountOrganizationNotifications from '@/components/dashboard/AccountOrganizationNotifications';
import { organizationNotificationMode } from '@/services/organizationNotificationsClient';
import { useAuth } from '@/lib/AuthContext';

export default function AccountWorkspaceUpdates({ audit = false }) {
  const { ctx: { role, locale }, active } = useWorkspace();
  const { pathname } = useLocation();
  const { user } = useAuth();
  const t = roleNotificationCopy(locale);
  const unavailable = roomCopy(locale).unavailable;
  if (audit) return <AccountOrganization area="audit" />;
  if (guardianMode(user, active, pathname) === 'notifications') return <AccountGuardian mode="notifications" />;
  if (organizationNotificationMode(user)) return <AccountOrganizationNotifications />;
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

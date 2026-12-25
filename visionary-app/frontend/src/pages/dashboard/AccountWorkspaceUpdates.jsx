import { Bell } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { StateMessage } from '@/components/ui/WorkspaceFeedback';
import { workspaceText } from '@/lib/workspaceStrings';
import { useLocation } from 'react-router-dom';
import { guardianMode } from '@/services/guardianClient';
import AccountGuardian from '@/components/dashboard/AccountGuardian';
import { useWorkspace } from '@/hooks/useWorkspace';
import { roleNotificationCopy } from '@/lib/roleNotificationCopy';
import AccountOrganization from '@/components/dashboard/AccountOrganization';
import AccountNotificationInbox from '@/components/dashboard/AccountNotificationInbox';
import AccountOrganizationNotifications from '@/components/dashboard/AccountOrganizationNotifications';
import { organizationNotificationMode } from '@/services/organizationNotificationsClient';
import { useAuth } from '@/lib/AuthContext';

export default function AccountWorkspaceUpdates({ audit = false }) {
  const { ctx: { role, locale }, active } = useWorkspace();
  const { pathname } = useLocation();
  const { user } = useAuth();
  const t = roleNotificationCopy(locale);
  if (audit) return <AccountOrganization area="audit" />;
  if (guardianMode(user, active, pathname) === 'notifications') return <AccountGuardian mode="notifications" />;
  if (organizationNotificationMode(user)) return <AccountOrganizationNotifications />;
  if (user?.account_features?.notifications === true) return <AccountNotificationInbox />;
  const parent = role === 'parent';
  return <div className="v-page" lang={locale}>
    <header><h1 className="v-title">{t(parent ? 'Family updates' : role === 'organization' ? 'Organization updates' : 'Notifications')}</h1></header>
    <StateMessage icon={Bell} tone="blocked" title={t('Notifications are unavailable in this workspace.')}
      detail={t(parent ? 'Check Connections for changes to progress sharing.' : 'You can still open your saved work from Home.')}>
      <ProductAction variant="primary" to={parent ? '/dashboard/connections' : '/dashboard/home'}>
        {parent ? t('Connections') : workspaceText(locale, 'home')}
      </ProductAction>
      <ProductAction variant="quiet" to="/dashboard/support">{workspaceText(locale, 'support')}</ProductAction>
    </StateMessage>
  </div>;
}

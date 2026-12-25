import { useWorkspace } from '@/hooks/useWorkspace';
import { useAuth } from '@/lib/AuthContext';
import { organizationCopy } from '@/lib/organizationCopy';
import { workspaceSettingsCopy } from '@/lib/workspaceSettingsCopy';
import AccountSeatRequests from '@/components/dashboard/AccountSeatRequests';
import SavedSectionNavigation from '@/components/dashboard/SavedSectionNavigation';
import Plans from './Plans';
import RoleSetup from '@/components/dashboard/RoleSetup';
import { hasOrganizationRole } from '@/lib/roleSetup';

export default function AccountPlans() {
  const { ctx: { role, locale }, active, preference } = useWorkspace();
  const { account } = useAuth();
  if (role !== 'organization') return <Plans />;
  if (!hasOrganizationRole(active)) return <RoleSetup area="subscription" />;
  const settingsCopy = workspaceSettingsCopy(locale);
  return <div className="v-page" lang={locale}>
    <header><h1 className="v-title">{organizationCopy(locale, 'Organization seats and billing')}</h1></header>
    {preference?.settings && <SavedSectionNavigation preferenceKey="planSection"
      sections={[{ key: 'seats', anchor: 'plan-seats', label: settingsCopy('Seats') }]} label={settingsCopy('Plan sections')} locale={locale} />}
    <AccountSeatRequests account={account} active={active} locale={locale} />
  </div>;
}

import { Building2, UsersRound } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { roleSetup, roleSetupAction } from '@/lib/roleSetup';
import { workspaceText } from '@/lib/workspaceStrings';
import ProductAction from '@/components/ui/ProductAction';
import { StateMessage } from '@/components/ui/WorkspaceFeedback';

export function RoleSetupCard() {
  const { account } = useAuth();
  const { ctx: { locale, role }, active, workspaces } = useWorkspace();
  const kind = roleSetup(account, active, workspaces);
  const action = roleSetupAction(kind, locale);
  const secondary = kind === 'join' ? roleSetupAction('request', locale) : null;
  return <StateMessage illustration={role === 'parent' ? 'students' : 'organization'} icon={role === 'parent' ? UsersRound : Building2}
    title={action.title} detail={action.detail} tone={['sharing', 'access'].includes(kind) ? 'blocked' : 'empty'}>
    <ProductAction variant="primary" to={action.to}>{action.label}</ProductAction>
    {secondary && <ProductAction variant="quiet" to={secondary.to}>{secondary.label}</ProductAction>}
    {role === 'parent' && <ProductAction variant="quiet" to="/dashboard/privacy">{workspaceText(locale, 'privacyConsent')}</ProductAction>}
  </StateMessage>;
}

export default function RoleSetup({ area }) {
  const { ctx: { locale } } = useWorkspace();
  const key = { analytics: 'insights', library: 'content', subscription: 'billing' }[area] ?? area;
  return <div className="v-page" lang={locale}>
    <header><h1 className="v-title">{workspaceText(locale, key)}</h1></header>
    <RoleSetupCard />
  </div>;
}

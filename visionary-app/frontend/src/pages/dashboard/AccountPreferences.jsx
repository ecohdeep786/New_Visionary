import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import WorkspaceSettingsPage from '@/components/dashboard/WorkspaceSettingsPage';
import ConnectedMentorHistory from '@/components/dashboard/ConnectedMentorHistory';
import { mentorHistorySelection } from '@/services/localMigrationClient';

export default function AccountPreferences() {
  const { workspaces, ctx: { locale } } = useWorkspace();
  const { account } = useAuth();
  const [params] = useSearchParams();
  if (params.get('view') === 'earlier-mentor' && account.account_features?.mentor_history_transfer &&
      ['student', 'teacher', 'professional'].includes(account.identity)) {
    const personal = workspaces?.find(row => row.isPersonal && row.role === 'OWNER');
    return <ConnectedMentorHistory workspaceId={personal?.id} selection={mentorHistorySelection(params)} locale={locale} />;
  }
  return <WorkspaceSettingsPage personalization />;
}

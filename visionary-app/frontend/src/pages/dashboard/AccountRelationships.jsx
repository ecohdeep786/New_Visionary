import { useState } from 'react';
import { UsersRound } from 'lucide-react';
import RoleSetup from '@/components/dashboard/RoleSetup';
import { StateMessage } from '@/components/ui/WorkspaceFeedback';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { guardianMode } from '@/services/guardianClient';
import AccountGuardian from '@/components/dashboard/AccountGuardian';
import { useWorkspace } from '@/hooks/useWorkspace';
import { recoveryText } from '@/lib/readRecovery';
import { classroomCopy } from '@/lib/classroomCopy';
import InviteValue from '@/components/dashboard/InviteValue';
import AccountOrganization from '@/components/dashboard/AccountOrganization';

function StudentPageSharing({ locale }) {
  const [expanded, setExpanded] = useState(false);
  const t = classroomCopy(locale);
  return <details className="v-details v-page-share" lang={locale} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{t('Share the student page')}</summary>
    {expanded && <div className="v-details-body">
      <p className="v-muted">{t('This link opens the public student page. Your account and reports stay private.')}</p>
      <InviteValue wrap value={new URL('/student', window.location.origin).href}
      label="Student page link" action="Copy link" t={t} /></div>}
  </details>;
}

export default function AccountRelationships({ childrenView = false, people = false, reports = false }) {
  const { ctx: { locale }, active } = useWorkspace();
  const { user } = useAuth();
  const { pathname } = useLocation();
  const mode = guardianMode(user, active, pathname);
  const sharing = user?.identity === 'student' && pathname === '/dashboard/connections' && <StudentPageSharing locale={locale} />;
  if (mode) return <AccountGuardian mode={mode}>{sharing}</AccountGuardian>;
  if (sharing || (user?.identity === 'teacher' && pathname === '/dashboard/connections')) {
    const t = classroomCopy(locale);
    return <div className="v-page v-connections-page" lang={locale}>
      <h1 className="v-title">{t('Connections')}</h1>
      <ProductPanel variant="soft" className="v-connection-state">
        <StateMessage tone="blocked" icon={UsersRound} title={t(sharing ? 'Progress sharing is unavailable here' : 'Teacher connections are unavailable here')}
          detail={recoveryText(locale, 'connections')}>
          <ProductAction variant="primary" to="/contact">{recoveryText(locale, 'support')}</ProductAction>
        </StateMessage>
      </ProductPanel>
      {sharing && <div className="v-connections-share">{sharing}</div>}
    </div>;
  }
  if (people) return <AccountOrganization area="people" />;
  if (user?.identity === 'parent') return <RoleSetup area={reports ? 'reports' : childrenView ? 'children' : 'connections'} />;
  const t = classroomCopy(locale);
  return <div className="v-page v-connections-page" lang={locale}>
    <h1 className="v-title">{t('Connections')}</h1>
    <StateMessage icon={UsersRound} tone="blocked" title={t('Progress sharing is unavailable here')}
      detail={recoveryText(locale, 'blocked')}>
      <ProductAction variant="primary" to="/contact">{recoveryText(locale, 'support')}</ProductAction>
    </StateMessage>
  </div>;
}

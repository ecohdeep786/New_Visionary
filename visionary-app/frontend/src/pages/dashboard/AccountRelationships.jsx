import { useState } from 'react';
import StudyArt from '@/components/ui/StudyArt';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductState from '@/components/ui/ProductState';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { guardianMode } from '@/services/guardianClient';
import AccountGuardian from '@/components/dashboard/AccountGuardian';
import { useWorkspace } from '@/hooks/useWorkspace';
import { primaryWorkspaceCopy } from '@/lib/primaryWorkspaceCopy';
import { parentCopy } from '@/lib/parentCopy';
import { classroomCopy } from '@/lib/classroomCopy';
import InviteValue from '@/components/dashboard/InviteValue';
import { roomCopy } from '@/lib/roomCopy';
import WorkspaceEmptyState from '@/components/dashboard/WorkspaceEmptyState';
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
        <ProductState artwork={<StudyArt activity="classes" />} title={t(sharing ? 'Progress sharing is unavailable here' : 'Teacher connections are unavailable here')}
          description={t(sharing ? 'You can still join a class and see work from your teachers.' : 'Open Students to see your classes and review submitted work.')}
          actions={sharing
            ? <ProductAction variant="primary" to="/dashboard/classes">{t('Go to classes')}</ProductAction>
            : <ProductAction variant="primary" to="/dashboard/learners">{t('Student directory')}</ProductAction>} />
      </ProductPanel>
      {sharing && <div className="v-connections-share">{sharing}</div>}
    </div>;
  }
  const copy = childrenView || reports ? parentCopy(locale) : primaryWorkspaceCopy(locale);
  const message = roomCopy(locale).unavailable;
  if (people) return <AccountOrganization area="people" />;
  if (reports) return <div className="v-page" lang={locale}>
    <header><Link to="/dashboard/child" className="v-action-link">{copy('Return to children')}</Link>
      <h1 className="v-title mt-3">{copy('Their learning, in context')}</h1></header>
    <section className="v-card"><WorkspaceEmptyState title={copy('Connect before viewing progress')} illustration={null}
      description={message}><Link to="/dashboard/child" className="v-button">{copy('Your children')}</Link></WorkspaceEmptyState></section>
  </div>;
  if (childrenView) return <div className="v-page" lang={locale}>
    <header><h1 className="v-title">{copy('Your children')}</h1><p className="v-muted mt-2">{copy('A separate, permission-based connection for each learner.')}</p></header>
    <details className="v-details" open><summary>{copy('Request progress sharing')}</summary><div className="v-details-body">
      <p className="v-muted">{message}</p><button className="v-button primary mt-4" type="button" disabled>{copy('Request sharing')}</button>
    </div></details>
    <section className="v-card"><h2 className="text-lg font-medium">{copy('Connections and history')}</h2>
      <p className="v-muted mt-2">{copy('Only a currently accepted progress connection opens a report.')}</p>
      <Link className="v-button mt-4" to="/dashboard/connections">{copy('Review all connection history')}</Link>
    </section>
  </div>;
  return <div className="v-page" lang={locale}>
    <header><h1 className="v-title">{copy('Connections')}</h1>
      <p className="mt-2 text-sm leading-6 text-[#6e6e73]">{copy('Your personal and work relationships, each with its own permission.')}</p></header>
    <details className="v-connection-request"><summary>{copy('Connect with a teacher or collaborator')}</summary>
      <p className="v-muted mt-3">{message}</p></details>
    <p className="v-notice">{message}</p>
    {['Requests', 'Connected', 'Closed history'].map(label => <section key={label}>
      <h2 className="mb-4 text-lg font-medium">{copy(label)}</h2><p className="v-muted" aria-label={message}>—</p>
    </section>)}
  </div>;
}

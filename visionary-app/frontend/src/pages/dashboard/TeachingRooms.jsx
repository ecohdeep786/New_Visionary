import { Link } from 'react-router-dom';
import { useWorkspace } from '@/hooks/useWorkspace';
import { teacherCopy } from '@/lib/teacherCopy';
import { primaryWorkspaceCopy } from '@/lib/primaryWorkspaceCopy';
import { roomCopy } from '@/lib/roomCopy';
import WorkspaceEmptyState from '@/components/dashboard/WorkspaceEmptyState';
import WorkspaceDetails from '@/components/dashboard/WorkspaceDetails';

export default function TeachingRooms({ area }) {
  const { ctx: { locale, role } } = useWorkspace();
  const copy = teacherCopy(locale);
  const t = primaryWorkspaceCopy(locale);
  const message = roomCopy(locale).unavailable;
  const tools = {
    prepare: 'Prepare a lesson',
    growth: 'Teacher Growth',
    library: 'Your library',
  };
  const tool = tools[area];
  if (tool) return <div className="v-page v-workspace-tools" lang={locale}>
    <header><h1 className="v-title">{copy(tool)}</h1><p className="v-muted mt-2" role="status">{message}</p></header>
    {area === 'prepare' && <section className="v-card"><h2 className="text-lg font-medium">{copy('Organization preparation inbox')}</h2><p className="v-muted mt-2">{message}</p></section>}
  </div>;
  const teaching = role === 'teacher';
  return <div className="v-page" lang={locale}>
    <header><h1 className="v-title">{t('Your classes')}</h1>
      {teaching && <p className="v-muted mt-2">{t('Create a class, add students, and start teaching')}</p>}</header>
    <section className="v-card"><WorkspaceEmptyState illustration="document" title={t(teaching ? 'Create your first class' : 'Join a class')} description={message}>
      <button type="button" disabled className="v-button primary">{t(teaching ? 'Create class' : 'Join a class')}</button>
    </WorkspaceEmptyState></section>
    {teaching && <WorkspaceDetails title={t('Grow as a teacher')}><Link className="v-button" to="/dashboard/growth">{copy('Teacher Growth')}</Link></WorkspaceDetails>}
  </div>;
}

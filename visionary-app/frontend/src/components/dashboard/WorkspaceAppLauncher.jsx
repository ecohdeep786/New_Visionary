import { Link } from 'react-router-dom';
import { Grip } from 'lucide-react';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { WorkspaceAppLogo } from '@/components/dashboard/WorkspaceAppLogos';
import '@/styles/workspace-app-launcher.css';

/* One registry for every Workspace app. Entries become visible only when their
   slice has a working in-product destination (directive G0-G9). */
export const workspaceApps = [
  { key: 'files', label: 'Files', description: 'Files and folders', to: '/dashboard/files', available: true },
  { key: 'documents', label: 'Documents', description: 'Long-form writing', to: '/dashboard/documents', available: true },
  { key: 'sheets', label: 'Sheets', description: 'Data and formulas', to: '/dashboard/sheets', available: true },
  { key: 'slides', label: 'Slides', description: 'Presentations', to: '/dashboard/slides', available: true },
  { key: 'notes', label: 'Notes', description: 'Quick notes and lists', to: '/dashboard/notes', available: true },
  { key: 'calendar', label: 'Calendar', description: 'Schedules and events', to: '/dashboard/calendar', available: true },
  { key: 'tasks', label: 'Tasks', description: 'Things to finish', to: '/dashboard/tasks', available: true },
  { key: 'forms', label: 'Forms', description: 'Questions and responses', to: '/dashboard/forms', available: true },
  { key: 'canvas', label: 'Canvas', description: 'Visual thinking', to: '/dashboard/canvas', available: true },
  { key: 'messages', label: 'Messages', description: 'Team conversations', to: '/dashboard/messages', available: true },
  { key: 'meetings', label: 'Meetings', description: 'Live collaboration', to: '/dashboard/meetings', available: true },
  { key: 'projects', label: 'Projects', description: 'Build and save work', to: '/dashboard/projects', available: true },
  { key: 'books', label: 'Reading', description: 'Saved learning', to: null, available: false },
];

export default function WorkspaceAppLauncher() {
  const { data } = useWorkspace();
  const locale = data?.preferences?.interfaceLocale || 'en';
  const t = workspaceAppsCopy(locale);
  const available = workspaceApps.filter(app => app.available);
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <button type="button" className="workspace-apps-trigger" aria-label={t('Open workspace apps')}
        title={t('Workspace apps')}>
        <Grip size={20} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" sideOffset={8} collisionPadding={12} className="workspace-app-launcher">
      <DropdownMenuLabel className="workspace-app-launcher-heading">
        <strong>{t('Workspace apps')}</strong>
        <span>{t('Open an app in this workspace')}</span>
      </DropdownMenuLabel>
      <div className="workspace-app-grid" role="group" aria-label={t('Workspace apps')}>
        {available.map(app => {
          return <DropdownMenuItem key={app.key} asChild className="workspace-app-item">
            <Link to={app.to} aria-label={t(app.label)} className="workspace-app-link">
              <span className="workspace-app-icon" aria-hidden="true">
                <WorkspaceAppLogo app={app.key} className="workspace-app-logo" />
              </span>
              <span className="workspace-app-label">{t(app.label)}</span>
            </Link>
          </DropdownMenuItem>;
        })}
      </div>
    </DropdownMenuContent>
  </DropdownMenu>;
}

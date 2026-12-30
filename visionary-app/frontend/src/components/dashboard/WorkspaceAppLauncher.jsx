import { computerWorkspace, workspaceChooserAvailable, switchWorkspaceStorage } from '@/lib/workspaceProvider';
import { Link, useLocation } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { adjacentApp, connectActivity } from '@/lib/connectNavigation';
import { navigationPathMatches } from '@/lib/navigationPresentation';
import { ArrowLeft, Check, ChevronsUpDown, HardDrive, Grip, History, LayoutGrid, List } from 'lucide-react';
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
  { key: 'files', label: 'File', description: 'Store, find and share your work.', to: '/dashboard/files', available: true },
  { key: 'documents', label: 'Documents', description: 'Write and edit documents', to: '/dashboard/documents', available: true },
  { key: 'sheets', label: 'Sheets', description: 'Analyze data with formulas', to: '/dashboard/sheets', available: true },
  { key: 'slides', label: 'Slides', description: 'Create and present slides', to: '/dashboard/slides', available: true },
  { key: 'notes', label: 'Notes', description: 'Jot down ideas and lists', to: '/dashboard/notes', available: true },
  { key: 'calendar', label: 'Calendar', description: 'Schedule events and plan your week', to: '/dashboard/calendar', available: true },
  { key: 'tasks', label: 'Tasks', description: 'Track tasks and due dates', to: '/dashboard/tasks', available: true },
  { key: 'forms', label: 'Forms', description: 'Ask questions and collect responses', to: '/dashboard/forms', available: true },
  { key: 'canvas', label: 'Canvas', description: 'Sketch ideas and draw diagrams', to: '/dashboard/canvas', available: true },
  { key: 'messages', label: 'Messages', description: 'Chat and share attachments', to: '/dashboard/messages', available: true },
  { key: 'meetings', label: 'Meetings', description: 'Create or join a room to chat', to: '/dashboard/meetings', available: true },
  { key: 'projects', label: 'Projects', description: 'Plan milestones and track progress', to: '/dashboard/projects', available: true },
  { key: 'books', label: 'Reading', description: 'Saved learning', to: null, available: false },
];

// Keep the current page's role and workspace separate from the requested app.
// Only sanitized dashboard paths travel with a launch in this tab's history.
export default function WorkspaceAppLauncher({ navigation, scope }) {
  const { data } = useWorkspace();
  const locale = data?.preferences?.interfaceLocale || 'en';
  const t = workspaceAppsCopy(locale);
  const location = useLocation();
  const available = workspaceApps.filter(app => app.available);
  const current = available.find(app => navigationPathMatches(app.to, location.pathname));
  const [switching, setSwitching] = useState(false);
  const [failed, setFailed] = useState(false);
  const [guide, setGuide] = useState(false);
  const [open, setOpen] = useState(false);
  const [origin, setOrigin] = useState(null);
  const trigger = useRef(null);
  const tabExit = useRef(null);
  const previous = useRef(null);
  const home = navigation.find(item => item.key === 'home');

  useEffect(() => {
    if (!current) {
      previous.current = connectActivity(navigation, location);
    } else if (location.state?.connect?.scope === scope) {
      previous.current = connectActivity(navigation, location.state.connect);
    }
  }, [location, current, navigation, scope]);

  function toggle(next) {
    setSwitching(false);
    setFailed(false);
    if (next) setOrigin(previous.current || home);
    setOpen(next);
  }

  const [pathname, query] = (origin?.to || '').split('?');
  const state = origin ? { connect: { scope, pathname, search: query } } : undefined;

  // Keep only the opaque file ID on the exact assignment's history entry.
  // A new class, a different account or a pasted URL cannot adopt this state.
  const classOrigin = pathname?.startsWith('/dashboard/class/') && new URLSearchParams(query).has('assignment');
  const currentFile = current?.key === 'files' && classOrigin ? new URLSearchParams(location.search).get('item') : null;
  const resume = location.state?.fileReturn;
  const resumeId = resume?.scope === scope && resume?.source === origin?.to && classOrigin && !current ? resume.item : null;
  const validId = value => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
  const backState = validId(currentFile) ? { fileReturn: { item: currentFile, source: origin.to, scope } } : undefined;
  const destination = app => app.key === 'files' && validId(resumeId) ? app.to + '?item=' + resumeId : app.to;

  function moveInGrid(event) {
    if (guide || !event.key.startsWith('Arrow')) return;
    const items = [...event.currentTarget.querySelectorAll('.workspace-app-link')];
    const next = adjacentApp(items.indexOf(event.target), event.key, items.length,
      getComputedStyle(event.currentTarget).direction === 'rtl');
    if (next !== null) {
      event.preventDefault();
      event.stopPropagation();
      items[next].focus();
    }
  }

  function leaveWithTab(event) {
    if (event.key !== 'Tab') return;
    event.preventDefault();
    const bar = trigger.current.closest('header');
    const controls = [...bar.querySelectorAll('button:enabled, a[href]')]
      .filter(item => item.tabIndex >= 0 && item.getClientRects().length);
    tabExit.current = event.shiftKey ? trigger.current : controls[controls.indexOf(trigger.current) + 1] || trigger.current;
    setOpen(false);
  }

  return <DropdownMenu modal={false} open={open} onOpenChange={toggle}>
    <DropdownMenuTrigger asChild>
      <button type="button" ref={trigger} className="workspace-apps-trigger"
        aria-label={current ? 'Connect · ' + t(current.label) + ' · ' + t('Open workspace apps') : 'Connect · ' + t('Open workspace apps')}
        data-active={current ? 'true' : undefined} title={'Connect · ' + t('Workspace apps')}>
        {current && <span id="workspace-current-app" aria-current="page" className="workspace-current-app">
          <WorkspaceAppLogo app={current.key} className="workspace-current-icon" />
          <span>{t(current.label)}</span>
        </span>}
        <Grip size={20} strokeWidth={1.75} aria-hidden="true" />
        {!current && <span className="workspace-connect-name" lang="en">Connect</span>}
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent landmarkLabel={t('Workspace apps')} lang={locale} align="end" sideOffset={8} collisionPadding={12}
      className="workspace-app-launcher" onKeyDownCapture={leaveWithTab}
      onCloseAutoFocus={event => {
        if (!tabExit.current) return;
        event.preventDefault();
        tabExit.current.focus();
        tabExit.current = null;
      }}>
      <div className="workspace-app-launcher-heading">
        <DropdownMenuLabel className="workspace-connect-title"><strong lang="en">Connect</strong></DropdownMenuLabel>
        <DropdownMenuItem className="workspace-connect-action" onSelect={event => {
          event.preventDefault();
          setGuide(value => !value);
        }}>
          {guide ? <LayoutGrid size={17} aria-hidden="true" /> : <List size={18} aria-hidden="true" />}
          {t(guide ? 'App grid' : 'App guide')}
        </DropdownMenuItem>
      </div>
      <div className="workspace-app-grid" role="group" data-guide={guide || undefined}
        aria-label={t('Workspace apps')} onKeyDownCapture={moveInGrid}>
        {available.map(app => {
          const hint = 'workspace-purpose-' + app.key;
          return <DropdownMenuItem key={app.key} aria-current={current === app ? 'page' : undefined}
            asChild className="workspace-app-item" textValue={t(app.label)}>
            <Link to={destination(app)} state={state} aria-label={guide ? undefined : t(app.label)} aria-describedby={guide ? undefined : hint} className="workspace-app-link">
              <span className="workspace-app-icon" aria-hidden="true">
                <WorkspaceAppLogo app={app.key} className="workspace-app-logo" />
              </span>
              <span className="workspace-app-label">{t(app.label)}</span>
              <span hidden={!guide} id={hint} className="workspace-app-purpose">{t(app.description)}</span>
              {current === app && <Check className="workspace-connect-check" size={15} aria-hidden="true" />}
            </Link>
          </DropdownMenuItem>;
        })}
      </div>
      <div className="workspace-connect-shortcuts">
        {current && origin && <DropdownMenuItem asChild className="workspace-connect-action">
          <Link to={origin.to} state={backState}><ArrowLeft size={17} aria-hidden="true" />{t('Back to {page}', { page: origin.label })}</Link>
        </DropdownMenuItem>}
        <DropdownMenuItem asChild className="workspace-connect-action">
          <Link to="/dashboard/files?view=recent" state={state}><History size={17} aria-hidden="true" />{t('Recent files')}</Link>
        </DropdownMenuItem>
      </div>
      {location.pathname === '/dashboard/home' && workspaceChooserAvailable() &&
        <div className="workspace-connect-storage">
          {switching && <p role="status">{t(failed
            ? 'Allow cookies to switch storage.'
            : computerWorkspace()
              ? 'Open your online work. File stays on this computer. Nothing moves.'
              : 'Use File and your apps together on this computer. Your online work stays online.')}</p>}
          <DropdownMenuItem className="workspace-connect-action" onSelect={event => {
            event.preventDefault();
            if (!switching) setSwitching(true);
            else if (!switchWorkspaceStorage()) setFailed(true);
          }}>
            <HardDrive size={16} aria-hidden="true" />
            {t(switching ? (computerWorkspace() ? 'Open online apps' : 'Use this computer')
              : (computerWorkspace() ? 'Apps on this computer' : 'Online apps'))}
            {!switching && <ChevronsUpDown size={14} aria-hidden="true" />}
          </DropdownMenuItem>
          {switching && <DropdownMenuItem className="workspace-connect-action" onSelect={event => {
            event.preventDefault();
            setSwitching(false);
            setFailed(false);
          }}>{t('Cancel')}</DropdownMenuItem>}
        </div>}
    </DropdownMenuContent>
  </DropdownMenu>;
}

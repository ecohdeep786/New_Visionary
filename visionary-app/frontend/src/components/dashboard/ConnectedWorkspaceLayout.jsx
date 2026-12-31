import { useWorkspaceDestination } from '@/hooks/useWorkspaceDestination';
import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { accountContact } from '@/lib/accountContact';
import { Suspense, memo, startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, matchPath, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useWorkspaceLive } from '@/hooks/useWorkspaceLive';
import { StudentLiveProvider } from '@/components/student/StudentLive';
import { TeacherHistoryProvider } from '@/hooks/useTeacherHistory';
import { StudyMemory } from '@/components/student/StudyMemory';
import QueryProvider from './QueryProvider';
import WorkspaceOpening from './WorkspaceOpening';
import DashboardSidebar from "./DashboardSidebar";
import { isHomePath } from '@/lib/homeActivity';
import HomeStorageLink from "./HomeStorageLink";
import { workspaceApps } from './WorkspaceAppLauncher';
import DashboardTopbar from "./DashboardTopbar";
import { HomeSearchHost } from "./homeSearchHost";
import RoleAreaUnavailable from '@/pages/dashboard/RoleAreaUnavailable';
import { studyDestination } from '@/lib/curriculumLinks';
import { canAccessDashboardPath } from '@/lib/dashboardNavigation';
import { organizationSectionKind } from '@/services/organizationPolicy';
import { memberCohortsEnabled } from '@/services/memberCohortsClient';
import { useAuth } from "@/lib/AuthContext";
import { ThemeColorProvider } from "@/hooks/useThemeColor";
import { useWorkspaceAppearance } from '@/hooks/useWorkspaceAppearance';
import { ConnectedWorkspaceProvider, useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { navigationFor, secondaryNavigation } from "@/lib/dashboardNavigation";
import { navigationPathMatches, presentNavigation } from '@/lib/navigationPresentation';
import { useWorkspaceScroll } from '@/hooks/useWorkspaceScroll';
import { workspaceOpeningTitle, workspaceText } from '@/lib/workspaceStrings';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { shellCopy } from './shellCopy';
import { privacyCopy } from '@/lib/privacyCopy';
import FeedbackPrompt from './FeedbackPrompt';
import ReadRecovery, { RetryRead } from '@/components/dashboard/ReadRecovery';
import { recoveryText } from '@/lib/readRecovery';
import RequestReference from '@/components/ui/RequestReference';
import { feedbackSurface } from '@/services/feedbackClient';
import { Ellipsis, HelpCircle, LogOut, UserCircle, X } from "lucide-react";
import ProfileAvatar from '@/components/ProfileAvatar';
import './workspace.css';
import './workspace-design.css';
import '@/styles/workspace-premium.css';
import '@/styles/student-experience.css';
import '@/styles/workspace-navigation.css';
import '@/styles/teaching.css';
import '@/styles/learning-collection.css';
import '@/styles/workspace-journeys.css';
import '@/styles/classroom-workspace.css';
import '@/styles/account-workflows.css';
import '@/styles/illustrated-states.css';
import '@/styles/reading-and-work.css';
import '@/styles/workspace-layout.css';
import '@/styles/connect-workspace.css';

/**
 * FHE-05 — the production composition root. The optimized build hosts the
 * approved workspace shell (sidebar, topbar, phone navigation, skip link,
 * offline banner, focus management) around server-owned account state: the
 * workspace context comes from ConnectedWorkspaceProvider (overview list,
 * idempotent provisioning, readback confirmation), and every routed area
 * renders either a service-backed connected surface or an explicit
 * unavailable room. Nothing from the development preview store executes here.
 */
export default function ConnectedWorkspaceLayout() {
  return <QueryProvider><ConnectedWorkspaceProvider><ConnectedWorkspaceShell /></ConnectedWorkspaceProvider></QueryProvider>;
}

const MobileNavigationSidebar = memo(DashboardSidebar);

function MobileWorkspaceNavigation({ activeId, locale, role, tier }) {
  const location = useLocation();
  const { ctx } = useConnectedWorkspace();
  const showStorage = Boolean(ctx && isHomePath(location.pathname));
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);
  const globalSignOut = user?.auth_features?.global_sign_out === true;
  const copy = shellCopy(locale);
  const contact = accountContact(user?.email, user?.phone_number);
  const userName = user?.full_name || contact.split('@')[0] || workspaceText(locale, 'role_' + user?.identity);
  const [open, setOpen] = useState(false);
  /* Phase 0 shell: five primary destinations stay in the phone tab bar when
     the available width allows it (Learn > Ask > Practice > Build stays visible);
     narrower layouts displace the tail into More. */
  const [mobileLimit, setMobileLimit] = useState(5);
  const navigation = useRef(null);
  const dialog = useRef(null);
  const trigger = useRef(null);
  const navigationSelected = useRef(false);
  const t = key => workspaceText(locale, key);

  useEffect(() => {
    const adapt = () => {
      const textSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const availableWidth = window.innerWidth - 32; // Insets and padding around the phone bar.
      // Longer labels must fit as words, even after text enlargement.
      const longLabels = role === 'parent' || role === 'organization';
      const itemWidth = Math.max(64, textSize * (locale !== 'en' ? 5.75 : longLabels ? 5.25 : 4));
      setMobileLimit(Math.max(2, Math.min(5, Math.floor(availableWidth / itemWidth) - 1)));
    };
    adapt();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(adapt);
    const fontObserver = typeof MutationObserver === 'undefined' ? null : new MutationObserver(adapt);
    if (navigation.current) observer?.observe(navigation.current);
    fontObserver?.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    window.addEventListener('resize', adapt);
    return () => { observer?.disconnect(); fontObserver?.disconnect(); window.removeEventListener('resize', adapt); };
  }, [activeId, locale, role]);
  useEffect(() => { dialog.current?.close(); }, [location.key]);
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 768px)');
    const adapt = event => { if (event.matches) dialog.current?.close(); };
    desktop.addEventListener('change', adapt);
    return () => desktop.removeEventListener('change', adapt);
  }, []);

  const presented = useMemo(() => presentNavigation(role, tier, navigationFor(role, locale),
    secondaryNavigation(role, locale).filter(item => item.key !== 'notifications'), location.pathname, mobileLimit), [role, tier, locale, location.pathname, mobileLimit]);
  function restoreFocus() {
    if (dialog.current?.open) return;
    setOpen(false);
    const target = navigationSelected.current ? document.getElementById('main')
      : window.matchMedia('(min-width: 768px)').matches ? document.querySelector('[aria-controls="dashboard-navigation"]') : trigger.current;
    target?.focus({ preventScroll: true });
    navigationSelected.current = false;
  }
  const selectDestination = useCallback(() => {
    navigationSelected.current = true;
    dialog.current.close();
  }, []);
  function openNavigation() {
    dialog.current.showModal();
    setOpen(true);
  }
  function closeFromBackdrop(event) {
    const panel = event.currentTarget;
    if (panel !== event.target) return;
    const bounds = panel.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX >= bounds.right ||
        event.clientY < bounds.top || event.clientY >= bounds.bottom) panel.close();
  }
  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutFailed(false);
    try {
      await logout({ allDevices: globalSignOut });
      dialog.current?.close();
      navigate('/login', { replace: true });
    } catch { setSignOutFailed(true); setSigningOut(false); }
  }
  const closeLabel = locale === 'hi' ? 'बंद करें' : locale === 'bn' ? 'বন্ধ করুন' : 'Close';
  return <>
    <dialog ref={dialog} id="mobile-workspace-navigation" role="dialog" lang={locale}
      aria-labelledby="mobile-workspace-navigation-title" aria-describedby="mobile-workspace-navigation-description"
      aria-modal={open || undefined} data-state={open ? 'open' : 'closed'} onClose={restoreFocus} onClick={closeFromBackdrop}
      className="workspace-navigation-sheet fixed inset-y-0 left-0 right-auto m-0 h-dvh max-h-none w-[min(20rem,calc(100vw-2rem))] max-w-none border-r border-[var(--v-border)] bg-[var(--v-surface)] p-0 text-[var(--v-text)] shadow-lg backdrop:bg-black/40">
      <button type="button" autoFocus onClick={() => dialog.current.close()}
        className="absolute grid h-12 w-12 place-items-center rounded-full">
        <X aria-hidden="true" className="shrink-0" size={20} strokeWidth={1.75} />
        <span className="sr-only" lang={['hi','bn'].includes(locale) ? locale : 'en'}>{closeLabel}</span>
      </button>
      <h2 id="mobile-workspace-navigation-title" className="sr-only">{t("workspaceNavigation")}</h2>
      <p id="mobile-workspace-navigation-description" className="sr-only">{t("navigationDescription")}</p>
      <div className="workspace-mobile-scroll">
        <MobileNavigationSidebar id="mobile-dashboard-navigation" expanded showStorage={false} onNavigate={selectDestination} />
        <div className="workspace-mobile-account" lang={locale}>
          <div className="workspace-mobile-identity">
            <ProfileAvatar name={user?.full_name || userName} photo={user?.photo_url} size={36} />
            <div className="workspace-mobile-identity-copy">
              <strong>{userName}</strong>
              {contact && <span>{contact}</span>}
            </div>
          </div>
          {signOutFailed && <p role="alert" className="px-3 py-1 text-sm">{copy.signOutError}</p>}
          <div className="workspace-mobile-account-actions">
            <NavLink to="/dashboard/profile" onClick={selectDestination} className="workspace-mobile-account-item"><UserCircle size={20} strokeWidth={1.75} aria-hidden="true" /><span>{t('yourProfile')}</span></NavLink>
            <NavLink to="/dashboard/support" onClick={selectDestination} className="workspace-mobile-account-item"><HelpCircle size={20} strokeWidth={1.75} aria-hidden="true" /><span>{t('support')}</span></NavLink>
            <button type="button" className="workspace-mobile-account-item" disabled={signingOut} onClick={signOut}><LogOut size={20} strokeWidth={1.75} aria-hidden="true" /><span>{globalSignOut ? copy.signOutAll : t('signOut')}</span></button>
          </div>
        </div>
      </div>
      {showStorage && <HomeStorageLink context={ctx} expanded onNavigate={selectDestination} />}
    </dialog>
    <nav ref={navigation} lang={locale} aria-label={t("mobileNavigation")}
      className="workspace-bottom-nav z-30 flex shrink-0 items-stretch border-t md:hidden">
      {presented.mobile.map(item => {
        const Icon = item.icon;
        return <Link key={item.key} to={studyDestination(item, location)} aria-current={navigationPathMatches(item.to, location.pathname) ? 'page' : undefined}
          className="workspace-bottom-link flex min-h-12 min-w-12 flex-col items-center justify-center gap-1 px-2 text-xs">
          <span className="workspace-bottom-icon"><Icon aria-hidden="true" size={20} className="shrink-0" strokeWidth={1.75} /></span><span>{item.label}</span>
        </Link>;
      })}
      <button ref={trigger} aria-label={t("moreNavigation")} aria-haspopup="dialog" aria-controls="mobile-workspace-navigation"
        aria-expanded={open} data-active={presented.mobileMoreActive} aria-current={presented.mobileMoreActive ? 'true' : undefined}
        className="workspace-bottom-more flex min-h-12 min-w-12 flex-col items-center justify-center gap-1 px-2 text-xs"
        onClick={openNavigation}>
        <span className="workspace-bottom-icon"><Ellipsis aria-hidden="true" size={20} className="shrink-0" strokeWidth={1.75} /></span><span>{t("more")}</span>
      </button>
    </nav>
  </>;
}

function StudentWorkspaceLive({ accountId, workspaceId, locale, role, children }) {
  const onTurn = useWorkspaceLive({ accountId, workspaceId, locale });
  return <StudentLiveProvider locale={locale} onTurn={onTurn}>
    {role === 'student' ? <StudyMemory>{children}</StudyMemory> :
      <TeacherHistoryProvider accountId={accountId} workspaceId={workspaceId}>{children}</TeacherHistoryProvider>}
  </StudentLiveProvider>;
}

function ConnectedWorkspaceShell() {
  const { user } = useAuth();
  const connected = useConnectedWorkspace();
  const { status, error, active } = connected;
  const preferences = connected.data.preferences;
  const locale = preferences.interfaceLocale || 'en';
  const appearance = useWorkspaceAppearance(preferences.theme);
  const density = !connected.workspaceOptions.error && connected.workspaceOptions.data?.settings.density;
  const t = key => workspaceText(locale, key);
  const shell = shellCopy(locale);
  const contact = accountContact(user?.email, user?.phone_number);
  const userName = user?.full_name || contact.split('@')[0] || workspaceText(locale, 'role_' + user?.identity);
  const role = user?.identity;
  const location = useLocation();
  const destination = useWorkspaceDestination(location.pathname);
  const roomKey = matchPath('/dashboard/workspaces', location.pathname) ? 'workspaces:' + user?.id : active?.id;
  // A new visit starts at the heading. Back returns to the same item in the
  // previous list, even when the class data has to load again.
  const directory = /^\/dashboard\/(home|classes|class\/[^/]+|learn|learners|prepare|insights|library|files|documents|notes|sheets|slides|calendar|tasks|forms|canvas|messages|meetings|projects|notifications|connections|progress|growth|settings|personalization|profile|privacy|subscription|practice|support|help|workspaces)$/.test(location.pathname) ||
    (location.pathname === '/dashboard/build' && !location.search);
  useWorkspaceScroll(user?.id, roomKey, location.pathname, directory ? location.key : '', status !== 'loading' && status !== 'unavailable' && directory);
  const [workspaceExpanded, setSidebarExpanded] = useState(false);
  // Leave the regular navigation preference untouched while exploring a lesson.
  const inLesson = location.pathname === '/dashboard/learn' && new URLSearchParams(location.search).get('explore') === '1';
  const [lessonExpanded, setLessonExpanded] = useState(false);
  const sidebarExpanded = inLesson ? lessonExpanded : workspaceExpanded;
  const setNavigationExpanded = inLesson ? setLessonExpanded : setSidebarExpanded;
  const [searchHost, setSearchHost] = useState(null);
  // Mounting the Home search portal changes the context above the route.
  // Let the server-rendered page finish hydrating before updating it.
  const attachHomeSearch = useCallback(node => {
    startTransition(() => setSearchHost(node));
  }, []);
  /* Expanding the collapsed rail moves focus to the first destination that was
     hidden inside "More", so keyboard focus never drops to the document body. */
  const expandSidebar = useCallback(() => {
    setNavigationExpanded(true);
    requestAnimationFrame(() => {
      const target = document.querySelector('#dashboard-navigation .workspace-nav-section .workspace-nav-link')
        || document.querySelector('#dashboard-navigation .workspace-nav-link');
      target?.focus({ preventScroll: true });
    });
  }, [setNavigationExpanded]);
  const [refreshing, setRefreshing] = useState(false);
  const [offline, setOffline] = useState(false);
  const [connectionChanged, setConnectionChanged] = useState(false);
  const previousRoute = useRef('');
  useEffect(() => {
    const previous = document.documentElement.lang;
    document.documentElement.lang = locale;
    return () => { document.documentElement.lang = previous; };
  }, [locale]);
  /* Phase 0 shell: the browser tab names the current destination (WCAG 2.4.2)
     in the interface language instead of keeping one static title on every page. */
  useEffect(() => {
    const base = 'Visionary — Learn, Ask, Build';
    if (!active?.id || !role) return undefined;
    const section = location.pathname.split('/')[2] || 'home';
    const nav = [...navigationFor(role, locale), ...secondaryNavigation(role, locale)];
    const labelFor = key => nav.find(item => item.key === key)?.label;
    const apps = workspaceAppsCopy(locale);
    const extra = {
      profile: t('profile'), settings: t('settings'), support: t('support'), career: 'Career', connections: 'Connections', explore: t('library'), files: t('files'),
      documents: apps('Documents'), notes: apps('Notes'), sheets: apps('Sheets'), slides: apps('Slides'), calendar: apps('Calendar'), tasks: apps('Tasks'),
      forms: apps('Forms'), canvas: apps('Canvas'), messages: apps('Messages'), meetings: apps('Meetings'), projects: apps('Projects'),
    };
    let label;
    if (section === 'class') label = labelFor('classes');
    else if (section === 'learn' && location.pathname.startsWith('/dashboard/learn/sources')) label = t('library');
    else if (section === 'explore') label = t('library');
    else if (section === 'build') label = labelFor('build');
    else if (section === 'portfolio') label = nav.some(item => item.key === 'progress') ? labelFor('progress') : 'Portfolio';
    else if (section === 'workspaces') label = 'Workspaces';
    else label = labelFor(section) || extra[section];
    document.title = label ? `${label} — Visionary` : base;
    return () => { document.title = base; };
  }, [location.pathname, locale, role, active?.id]);
  useEffect(() => {
    const update = () => { setOffline(!navigator.onLine); setConnectionChanged(true); };
    setOffline(!navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 1200px)');
    // Study and teaching start with the same labeled rail as the lesson.
    // More still expands the full directory, including on wide screens.
    const useDirectory = role !== 'student' && role !== 'teacher';
    setSidebarExpanded(useDirectory && wide.matches);
    const adapt = event => setSidebarExpanded(useDirectory && event.matches);
    wide.addEventListener('change', adapt);
    return () => wide.removeEventListener('change', adapt);
  }, [role]);
  /* Route-change focus management, as in the approved shell: after moving
   * between workspace rooms, keyboard and screen-reader focus lands on the
   * main landmark (unless a dialog owns it). */
  useEffect(() => {
    if (!active?.id) return;
    const route = roomKey + ':' + location.pathname;
    const changed = previousRoute.current && previousRoute.current !== route;
    previousRoute.current = route;
    if (!changed) return;
    const frame = requestAnimationFrame(() => { if (!document.querySelector('[role="dialog"][data-state="open"]')) document.getElementById('main')?.focus({ preventScroll: true }); });
    return () => cancelAnimationFrame(frame);
  }, [location.pathname, active?.id, roomKey]);
  async function retryRefresh() {
    if (refreshing || offline) return;
    setRefreshing(true);
    try { await connected.refresh(); } finally { setRefreshing(false); }
  }
  const tier = connected.presentation?.tier || 'higher';
  const appFeedback = useRef(null);
  function shellFor(mainNode, feedback = undefined) {
    const workspace = <ThemeColorProvider accent={preferences.accent}>
      <div lang={locale} data-role={role} data-area={location.pathname.split('/')[2] || 'home'}
        {...appearance} data-accent={preferences.accent ?? undefined} data-density={density || undefined}
        data-motion={preferences.reducedMotion ? 'reduced' : undefined}
        className={`visionary-workspace workspace-shell stage-${tier} flex h-dvh flex-col overflow-hidden text-[var(--v-text)]`}>
        <a className="workspace-skip-link" href="#main" onClick={event => { event.preventDefault(); document.getElementById('main')?.focus(); }}>{shell.skip}</a>
        <DashboardTopbar userName={userName} appFeedback={feedback} homeSearchRef={isHomePath(location.pathname) && (role === 'student' || role === 'teacher') ? attachHomeSearch : undefined}
          sidebarExpanded={sidebarExpanded} onToggleSidebar={() => setNavigationExpanded(value => !value)} />
        <div role="status" aria-live="polite" aria-atomic="true" className={offline ? 'workspace-connectivity' : 'sr-only'}>{offline ? shell.offline : connectionChanged ? shell.online : ''}</div>
        {connected.stale && !offline && <div className="workspace-connectivity flex flex-wrap items-center gap-2">
          <span role="status">{shell.stale} {connected.failure?.status === 429 && shell.limited}</span>
          <RequestReference id={connected.requestId} locale={locale} />
          <RetryRead locale={locale} error={connected.failure} busy={refreshing} onRetry={retryRefresh} label={shell.retryRefresh} />
        </div>}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div className="hidden h-full md:block"><DashboardSidebar expanded={sidebarExpanded} onExpand={expandSidebar} /></div>
          <main id="main" tabIndex={-1} className="min-w-0 flex-1 overflow-y-auto px-2 pb-2 pt-2 sm:px-3 sm:pb-3 sm:pt-3">
            {mainNode}
          </main>
        </div>
        <MobileWorkspaceNavigation activeId={active?.id} locale={locale} role={role} tier={tier} />
      </div>
    </ThemeColorProvider>;
    if (!['student', 'teacher'].includes(role) || !user?.id || !active?.isPersonal || active.role !== 'OWNER' ||
        status !== 'ready' || connected.selectionLost || (role === 'teacher' && connected.stale)) return workspace;
    return <StudentWorkspaceLive role={role} key={JSON.stringify([role, user.id, active.id])} locale={locale}
      accountId={user.id} workspaceId={active.id}>{workspace}</StudentWorkspaceLive>;
  }
  const recoveryCopy = privacyCopy(locale);
  function unavailable(message, onRetry) {
    return shellFor(<div className="workspace-surface min-h-full flex items-center justify-center p-4" lang={locale}>
      <ReadRecovery className="w-full max-w-md" headingLevel={1} offline={offline} error={connected.failure}
        workspaceSetup={status === 'unavailable' && connected.errorKey === 'unavailable'}
        title={recoveryCopy('Workspace unavailable')} detail={shell[connected.errorKey] || message}
        onRetry={onRetry} retryLabel={recoveryCopy('Retry workspace')}
        alternative={{ to: '/contact', label: recoveryText(locale, 'support') }} />
    </div>);
  }
  const openingTitle = (role === 'student' || role === 'teacher') && /^\/dashboard\/ask\/?$/.test(destination || location.pathname)
    && new URLSearchParams(location.search).get('drafts') !== '1'
    ? t('ask') : workspaceOpeningTitle(locale, destination || location.pathname);
  if (status === 'loading') {
    return shellFor(<div className="workspace-surface min-h-full overflow-hidden"><WorkspaceOpening locale={locale} title={openingTitle || "Visionary"} note={t("openingWorkspace")} /></div>);
  }
  if (status === 'unavailable') {
    /* Server-owned truth: records live on Visionary's servers; the shell could
     * not confirm the account's workspaces on this attempt. */
    return unavailable(error, connected.retry);
  }
  if (!['student', 'teacher', 'parent', 'professional', 'organization'].includes(role)) {
    return unavailable(shell.roleUnknown, connected.retry);
  }
  const organizationInsights = role === 'organization' && location.pathname === '/dashboard/insights' &&
    user.account_features?.organization_analytics === true;
  const sharedCohorts = location.pathname === '/dashboard/cohorts' && memberCohortsEnabled(user, active);
  const permitted = (canAccessDashboardPath(role, location.pathname) || organizationInsights || sharedCohorts) &&
    (role !== 'organization' || organizationSectionKind(location.pathname) !== 'personal');
  const appMenu = permitted && workspaceApps.some(app => app.to === location.pathname) ? appFeedback : undefined;
  const placeholder = openingTitle
    ? <WorkspaceOpening locale={locale} title={openingTitle} note={t("openingWorkspace")} />
    : <div className="v-page"><WorkspaceSkeleton variant="page" label={t("openingWorkspace")} /></div>;
  return shellFor(<div className="workspace-surface min-h-full overflow-hidden">
    <HomeSearchHost.Provider value={searchHost}>
      {destination ? placeholder : permitted ? <Suspense fallback={placeholder}>
        <Outlet key={roomKey} />
      </Suspense> : <RoleAreaUnavailable />}
    </HomeSearchHost.Provider>
    {permitted && <FeedbackPrompt launcher={appMenu} key={active.id + ':' + user.id} accountId={user.id} locale={locale} surface={feedbackSurface(location.pathname)} />}
  </div>, appMenu);
}

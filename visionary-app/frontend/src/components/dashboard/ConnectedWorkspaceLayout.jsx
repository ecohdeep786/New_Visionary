import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { matchPath, NavLink, Outlet, useLocation } from "react-router-dom";
import QueryProvider from './QueryProvider';
import WorkspaceOpening from './WorkspaceOpening';
import DashboardSidebar from "./DashboardSidebar";
import DashboardTopbar from "./DashboardTopbar";
import RoleAreaUnavailable from '@/pages/dashboard/RoleAreaUnavailable';
import { canAccessDashboardPath } from '@/lib/dashboardNavigation';
import { organizationSectionKind } from '@/services/organizationPolicy';
import { memberCohortsEnabled } from '@/services/memberCohortsClient';
import { useAuth } from "@/lib/AuthContext";
import { ThemeColorProvider } from "@/hooks/useThemeColor";
import { useWorkspaceAppearance } from '@/hooks/useWorkspaceAppearance';
import { ConnectedWorkspaceProvider, useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { navigationFor, secondaryNavigation } from "@/lib/dashboardNavigation";
import { presentNavigation } from '@/lib/navigationPresentation';
import { workspaceText } from '@/lib/workspaceStrings';
import { shellCopy } from './shellCopy';
import { privacyCopy } from '@/lib/privacyCopy';
import FeedbackPrompt from './FeedbackPrompt';
import RequestReference from '@/components/ui/RequestReference';
import { feedbackSurface } from '@/services/feedbackClient';
import { CloudOff, Ellipsis, X } from "lucide-react";
import './workspace.css';
import './workspace-design.css';
import '@/styles/workspace-premium.css';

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
  const [open, setOpen] = useState(false);
  const [mobileLimit, setMobileLimit] = useState(4);
  const navigation = useRef(null);
  const dialog = useRef(null);
  const trigger = useRef(null);
  const navigationSelected = useRef(false);
  const t = key => workspaceText(locale, key);

  useEffect(() => {
    const adapt = () => {
      const textSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setMobileLimit(Math.max(2, Math.min(4, Math.floor(window.innerWidth / Math.max(64, textSize * 3.75)) - 1)));
    };
    adapt();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(adapt);
    const fontObserver = typeof MutationObserver === 'undefined' ? null : new MutationObserver(adapt);
    if (navigation.current) observer?.observe(navigation.current);
    fontObserver?.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    window.addEventListener('resize', adapt);
    return () => { observer?.disconnect(); fontObserver?.disconnect(); window.removeEventListener('resize', adapt); };
  }, [activeId]);
  useEffect(() => { dialog.current?.close(); }, [location.key]);
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 768px)');
    const adapt = event => { if (event.matches) dialog.current?.close(); };
    desktop.addEventListener('change', adapt);
    return () => desktop.removeEventListener('change', adapt);
  }, []);

  const presented = useMemo(() => presentNavigation(role, tier, navigationFor(role, locale),
    secondaryNavigation(role, locale), location.pathname, mobileLimit), [role, tier, locale, location.pathname, mobileLimit]);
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
  const closeLabel = locale === 'hi' ? 'बंद करें' : locale === 'bn' ? 'বন্ধ করুন' : 'Close';
  return <>
    <dialog ref={dialog} id="mobile-workspace-navigation" role="dialog" lang={locale}
      aria-labelledby="mobile-workspace-navigation-title" aria-describedby="mobile-workspace-navigation-description"
      aria-modal={open || undefined} data-state={open ? 'open' : 'closed'} onClose={restoreFocus} onClick={closeFromBackdrop}
      className="workspace-navigation-sheet fixed inset-y-0 left-0 right-auto m-0 h-dvh max-h-none w-[min(20rem,calc(100vw-2rem))] max-w-none border-r border-[var(--v-border)] bg-[var(--v-surface)] p-0 pt-14 text-[var(--v-text)] shadow-lg backdrop:bg-black/80 open:animate-in open:slide-in-from-left open:duration-500">
      <button type="button" autoFocus onClick={() => dialog.current.close()}
        className="absolute right-4 top-4 grid min-h-12 min-w-12 place-items-center rounded-sm opacity-70 hover:opacity-100">
        <X aria-hidden="true" className="h-4 w-4" />
        <span className="sr-only" lang={['hi','bn'].includes(locale) ? locale : 'en'}>{closeLabel}</span>
      </button>
      <h2 id="mobile-workspace-navigation-title" className="sr-only">{t("workspaceNavigation")}</h2>
      <p id="mobile-workspace-navigation-description" className="sr-only">{t("navigationDescription")}</p>
      <MobileNavigationSidebar id="mobile-dashboard-navigation" expanded onNavigate={selectDestination} />
    </dialog>
    <nav ref={navigation} lang={locale} aria-label={t("mobileNavigation")}
      className="workspace-bottom-nav fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[var(--v-border)] bg-[var(--v-surface)] md:hidden">
      {presented.mobile.map(item => {
        const Icon = item.icon;
        return <NavLink key={item.key} to={item.to} className="workspace-bottom-link flex min-h-12 min-w-12 flex-col items-center justify-center gap-1 px-2 text-xs">
          <span className="workspace-bottom-icon"><Icon aria-hidden="true" size={20} /></span><span>{item.label}</span>
        </NavLink>;
      })}
      <button ref={trigger} aria-label={t("moreNavigation")} aria-haspopup="dialog" aria-controls="mobile-workspace-navigation"
        aria-expanded={open} data-active={presented.mobileMoreActive} aria-current={presented.mobileMoreActive ? 'true' : undefined}
        className="workspace-bottom-more flex min-h-12 min-w-12 flex-col items-center justify-center gap-1 px-2 text-xs"
        onClick={openNavigation}>
        <span className="workspace-bottom-icon"><Ellipsis aria-hidden="true" size={20} /></span><span>{t("more")}</span>
      </button>
    </nav>
  </>;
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
  const userName = user?.full_name || user?.email?.split("@")[0] || "Learner";
  const role = user?.identity;
  const location = useLocation();
  const roomKey = matchPath('/dashboard/workspaces', location.pathname) ? 'workspaces:' + user?.id : active?.id;
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [offline, setOffline] = useState(false);
  const [connectionChanged, setConnectionChanged] = useState(false);
  const previousRoute = useRef('');
  useEffect(() => {
    const previous = document.documentElement.lang;
    document.documentElement.lang = locale;
    return () => { document.documentElement.lang = previous; };
  }, [locale]);
  useEffect(() => {
    const update = () => { setOffline(!navigator.onLine); setConnectionChanged(true); };
    setOffline(!navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 1200px)');
    setSidebarExpanded(wide.matches);
    const adapt = event => setSidebarExpanded(event.matches);
    wide.addEventListener('change', adapt);
    return () => wide.removeEventListener('change', adapt);
  }, []);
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
  const tier = connected.presentation?.tier || 'higher';
  function shellFor(mainNode) {
    return <ThemeColorProvider accent={preferences.accent}>
      <div lang={locale} data-role={role} data-area={location.pathname.split('/')[2] || 'home'}
        {...appearance} data-accent={preferences.accent ?? undefined} data-density={density || undefined}
        data-motion={preferences.reducedMotion ? 'reduced' : undefined} data-text-size={preferences.largerText ? 'large' : undefined}
        className={`visionary-workspace workspace-shell stage-${tier} flex h-dvh flex-col overflow-hidden text-[var(--v-text)]`}>
        <a className="workspace-skip-link" href="#main" onClick={event => { event.preventDefault(); document.getElementById('main')?.focus(); }}>{shell.skip}</a>
        <DashboardTopbar userName={userName} sidebarExpanded={sidebarExpanded} onToggleSidebar={() => setSidebarExpanded(value => !value)} />
        <div role="status" aria-live="polite" aria-atomic="true" className={offline ? 'workspace-connectivity' : 'sr-only'}>{offline ? shell.offline : connectionChanged ? shell.online : ''}</div>
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div className="hidden h-full md:block"><DashboardSidebar expanded={sidebarExpanded} onExpand={() => setSidebarExpanded(true)} /></div>
          <main id="main" tabIndex={-1} className="min-w-0 flex-1 overflow-y-auto px-2 pb-2 pt-2 sm:px-3 sm:pb-3 sm:pt-3">{mainNode}</main>
        </div>
        <MobileWorkspaceNavigation activeId={active?.id} locale={locale} role={role} tier={tier} />
      </div>
    </ThemeColorProvider>;
  }
  const recoveryCopy = privacyCopy(locale);
  function unavailable(message, onRetry) {
    return shellFor(<div className="workspace-surface min-h-full overflow-hidden flex items-center justify-center p-6 sm:p-10" lang={locale}>
      <section className="w-full max-w-md rounded-[var(--v-radius-panel)] border border-[var(--v-border)] bg-[var(--v-surface)] p-8 text-center">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-full" style={{background:'var(--v-soft)'}}><CloudOff size={24} aria-hidden="true" style={{color:'var(--v-action)'}}/></div>
        <h1 className="mt-5 text-xl font-medium">{recoveryCopy('Workspace unavailable')}</h1>
        <p className="mt-2 text-sm leading-6 text-[var(--v-muted)]" role="alert" lang="en">{message}</p>
        <RequestReference id={connected.requestId} locale={locale} />
        {onRetry && <div className="mt-6 flex justify-center"><button className="v-button primary" onClick={onRetry}>{recoveryCopy('Retry workspace')}</button></div>}
      </section>
    </div>);
  }
  if (status === 'loading') {
    return shellFor(<div className="workspace-surface min-h-full overflow-hidden"><WorkspaceOpening locale={locale} title="Visionary" note={t("openingWorkspace")} /></div>);
  }
  if (status === 'unavailable') {
    /* Server-owned truth: records live on Visionary's servers; the shell could
     * not confirm the account's workspaces on this attempt. */
    return unavailable(error, connected.retry);
  }
  if (!['student', 'teacher', 'parent', 'professional', 'organization'].includes(role)) {
    return unavailable('Your account role could not be confirmed.', connected.retry);
  }
  const organizationInsights = role === 'organization' && location.pathname === '/dashboard/insights' &&
    user.account_features?.organization_analytics === true;
  const sharedCohorts = location.pathname === '/dashboard/cohorts' && memberCohortsEnabled(user, active);
  const permitted = (canAccessDashboardPath(role, location.pathname) || organizationInsights || sharedCohorts) &&
    (role !== 'organization' || organizationSectionKind(location.pathname) !== 'personal');
  return shellFor(<div className="workspace-surface min-h-full overflow-hidden">
    {permitted ? <Outlet key={roomKey} /> : <RoleAreaUnavailable />}
    {permitted && <FeedbackPrompt key={active.id + ':' + user.id} accountId={user.id} locale={locale} surface={feedbackSurface(location.pathname)} />}
  </div>);
}

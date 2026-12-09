import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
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
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { CloudOff, Ellipsis } from "lucide-react";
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
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileLimit, setMobileLimit] = useState(4);
  const mobileNavigation = useRef(null);
  const [offline, setOffline] = useState(false);
  const [connectionChanged, setConnectionChanged] = useState(false);
  const mobileTrigger = useRef(null);
  const navigationSelected = useRef(false);
  const previousRoute = useRef('');
  useEffect(() => {
    const previous = document.documentElement.lang;
    document.documentElement.lang = locale;
    return () => { document.documentElement.lang = previous; };
  }, [locale]);
  useEffect(() => {
    const adapt = () => {
      const textSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setMobileLimit(Math.max(2, Math.min(4, Math.floor(window.innerWidth / Math.max(64, textSize * 3.75)) - 1)));
    };
    adapt();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(adapt);
    const fontObserver = typeof MutationObserver === 'undefined' ? null : new MutationObserver(adapt);
    if (mobileNavigation.current) observer?.observe(mobileNavigation.current);
    fontObserver?.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    window.addEventListener('resize', adapt);
    return () => { observer?.disconnect(); fontObserver?.disconnect(); window.removeEventListener('resize', adapt); };
  }, [active?.id]);
  useEffect(() => { setMobileOpen(false); }, [location.key]);
  useEffect(() => {
    const update = () => { setOffline(!navigator.onLine); setConnectionChanged(true); };
    setOffline(!navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 768px)');
    const adapt = event => { if (event.matches) setMobileOpen(false); };
    desktop.addEventListener('change', adapt);
    return () => desktop.removeEventListener('change', adapt);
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
    if (!active) return;
    const route = active.id + ':' + location.pathname;
    const changed = previousRoute.current && previousRoute.current !== route;
    previousRoute.current = route;
    if (!changed) return;
    const frame = requestAnimationFrame(() => { if (!document.querySelector('[role="dialog"][data-state="open"]')) document.getElementById('main')?.focus({ preventScroll: true }); });
    return () => cancelAnimationFrame(frame);
  }, [location.pathname, active?.id]);
  const navigation = navigationFor(role, locale);
  const secondary = secondaryNavigation(role, locale);
  /* The connected shell presents the account's own navigation at the default
   * tier with no workspace policy filter (KAN-210 degraded-state law): every
   * destination lands on its service-backed surface or an honest room. */
  const tier = connected.presentation?.tier || 'higher';
  const presented = presentNavigation(role, tier, navigation, secondary, location.pathname, mobileLimit);
  function shellFor(mainNode) {
    return <ThemeColorProvider accent={preferences.accent}>
      <div lang={locale} data-role={role} data-area={location.pathname.split('/')[2] || 'home'}
        {...appearance} data-accent={preferences.accent ?? undefined} data-density={density || undefined}
        data-motion={preferences.reducedMotion ? 'reduced' : undefined} data-text-size={preferences.largerText ? 'large' : undefined}
        className={`visionary-workspace workspace-shell stage-${tier} flex h-dvh flex-col overflow-hidden text-[var(--v-text)]`}>
        <a className="workspace-skip-link" href="#main" onClick={event => { event.preventDefault(); document.getElementById('main')?.focus(); }}>{shell.skip}</a>
        <DashboardTopbar userName={userName} sidebarExpanded={sidebarExpanded || mobileOpen} onToggleSidebar={() => window.matchMedia("(min-width: 768px)").matches ? setSidebarExpanded(v => !v) : setMobileOpen(v => !v)} />
        <div role="status" aria-live="polite" aria-atomic="true" className={offline ? 'workspace-connectivity' : 'sr-only'}>{offline ? shell.offline : connectionChanged ? shell.online : ''}</div>
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div className="hidden h-full md:block"><DashboardSidebar expanded={sidebarExpanded} onExpand={() => setSidebarExpanded(true)} /></div>
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetContent id="mobile-workspace-navigation" lang={locale} side="left" onCloseAutoFocus={event => {
              event.preventDefault();
              const target = navigationSelected.current ? document.getElementById('main') : window.matchMedia('(min-width: 768px)').matches ? document.querySelector('[aria-controls="dashboard-navigation"]') : mobileTrigger.current;
              target?.focus({ preventScroll: true });
              navigationSelected.current = false;
            }} className="workspace-navigation-sheet w-[min(20rem,calc(100vw-2rem))] bg-[var(--v-surface)] p-0 pt-14 [&>button]:min-h-12 [&>button]:min-w-12">
              <SheetTitle lang={locale} className="sr-only">{t("workspaceNavigation")}</SheetTitle><SheetDescription lang={locale} className="sr-only">{t("navigationDescription")}</SheetDescription>
              <DashboardSidebar id="mobile-dashboard-navigation" expanded onNavigate={() => { navigationSelected.current = true; setMobileOpen(false); }} />
            </SheetContent>
          </Sheet>
          <main id="main" tabIndex={-1} className="min-w-0 flex-1 overflow-y-auto px-2 pb-2 pt-2 sm:px-3 sm:pb-3 sm:pt-3">{mainNode}</main>
        </div>
        <nav ref={mobileNavigation} lang={locale} aria-label={t("mobileNavigation")} className="workspace-bottom-nav fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[var(--v-border)] bg-[var(--v-surface)] md:hidden">{presented.mobile.map(item => { const Icon = item.icon; return <NavLink key={item.key} to={item.to} className="workspace-bottom-link flex min-h-12 min-w-12 flex-col items-center justify-center gap-1 px-2 text-xs"><span className="workspace-bottom-icon"><Icon aria-hidden="true" size={20}/></span><span>{item.label}</span></NavLink>; })}<button ref={mobileTrigger} aria-label={t("moreNavigation")} aria-haspopup="dialog" aria-controls="mobile-workspace-navigation" aria-expanded={mobileOpen} data-active={presented.mobileMoreActive} aria-current={presented.mobileMoreActive ? 'true' : undefined} className="workspace-bottom-more flex min-h-12 min-w-12 flex-col items-center justify-center gap-1 px-2 text-xs" onClick={() => setMobileOpen(true)}><span className="workspace-bottom-icon"><Ellipsis aria-hidden="true" size={20}/></span><span>{t("more")}</span></button></nav>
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
    {permitted ? <Outlet key={active.id} /> : <RoleAreaUnavailable />}
    {permitted && <FeedbackPrompt key={active.id + ':' + user.id} accountId={user.id} locale={locale} surface={feedbackSurface(location.pathname)} />}
  </div>);
}

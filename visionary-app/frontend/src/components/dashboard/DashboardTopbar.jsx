import {workspaceText} from '@/lib/workspaceStrings';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQuery } from '@tanstack/react-query';
import { Search, Menu, HelpCircle, Settings, LogOut, UserCircle, Users, Crown, Bell, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import VisionaryLogo from "@/components/VisionaryLogo";
import { navigationFor,secondaryNavigation } from "@/lib/dashboardNavigation";
import WorkspaceSwitcher from './WorkspaceSwitcher';
import GuideMark from './GuideMark';
import { useWorkspace } from '@/hooks/useWorkspace';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuLabel } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { shellCopy } from './shellCopy';
import { toast } from '@/components/ui/use-toast';
import { authErrorMessage } from '@/lib/authErrors';
import ConnectedPlanBadge from './ConnectedPlanBadge';
import { shouldOpenWorkspaceSearch } from '@/lib/workspaceCommands';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { accountUpdatesClient, noticeSummaryKey, updatesAccessLost } from '@/services/accountUpdatesClient';
import { accountUpdatesCopy } from '@/lib/accountUpdatesCopy';
import { organizationInboxAccess, organizationNoticeSummaryKey, organizationNotificationsClient,
  organizationNotificationMode } from '@/services/organizationNotificationsClient';

const subscribeShortcut = () => () => {};
const defaultShortcut = () => 'Ctrl K';
const browserShortcut = () => /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘K' : defaultShortcut();

function NotificationsBell({ uid, locale, workspaceId, organization }) {
  const client = useMemo(() => {
    const current = () => firebaseAuth.currentProfile()?.id;
    return organization && workspaceId ? organizationNotificationsClient(uid, workspaceId, current) : accountUpdatesClient(uid, current);
  }, [organization, uid, workspaceId]);
  const queryKey = organization ? organizationNoticeSummaryKey(uid, workspaceId) : noticeSummaryKey(uid);
  const query = useQuery({ queryKey, queryFn: ({ signal }) => client.summary(signal), enabled: !organization || Boolean(workspaceId),
    staleTime: 10000, refetchInterval: 15000, retry: false, retryOnMount: false });
  const unread = updatesAccessLost(query.error) ? 0 : query.data?.unread ?? 0;
  const t = accountUpdatesCopy(locale);
  const label = unread ? t('Notifications') + ' · ' + t('{count} unread', { count: unread }) : t('Notifications');
  return <Link to="/dashboard/notifications" aria-label={label} title={label}
    className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--v-action)] hover:bg-[var(--v-selection)]">
    <Bell className="h-5 w-5" aria-hidden="true" />
    {unread > 0 && <span className="absolute right-0 top-0 min-w-4 rounded-full bg-[var(--v-action)] px-1 text-center text-[10px] leading-4 text-[var(--v-on-action)]"
      aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
  </Link>;
}

export default function DashboardTopbar({ userName, onToggleSidebar, sidebarExpanded }) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [searchError,setSearchError]=useState("");
  const searchTrigger = useRef(null);
  const searchOrigin = useRef(null);
  const searchNavigated = useRef(false);
  const resultsRef = useRef(null);
  const searchInput = useRef(null);
  const openSearch = () => { searchOrigin.current = document.activeElement; setSearchError(''); setSearchOpen(true); };
  const { user, logout } = useAuth();
  const globalSignOut = user?.auth_features?.global_sign_out === true;
  const navigate = useNavigate();
  const { data: workspaceData, ctx, active } = useWorkspace();
  const organizationNotifications = organizationNotificationMode(user);
  const role = ctx?.role || user?.identity;
  const locale=workspaceData?.preferences.interfaceLocale||'en';const t=key=>workspaceText(locale,key);
  const searchPrompt=t('search_'+role);
  const searchShortcut = useSyncExternalStore(subscribeShortcut, browserShortcut, defaultShortcut);
  const allowed = to => role !== 'organization' || !['/dashboard/learn','/dashboard/practice','/dashboard/build','/dashboard/ask'].includes(to);
  const nav = [...navigationFor(role, locale), ...secondaryNavigation(role, locale)];
  const area = { student: 'classes', teacher: 'classes', parent: 'child', professional: 'career', organization: 'people' }[role];
  const connect = nav.find(item => item.key === area);
  const destinations = [...navigationFor(role,locale), ...secondaryNavigation(role,locale), { label: t("profile"), to: "/dashboard/profile" }, { label: t("settings"), to: "/dashboard/settings" },{label:t('support'),to:'/dashboard/support'}].filter(item=>allowed(item.to));
  const results = destinations.filter((item,index,all) => all.findIndex(destination => destination.to === item.to) === index).filter(item => (item.label + " " + item.to + " " + (item.detail || "")).toLowerCase().includes(query.trim().toLowerCase())).slice(0, 12);
  const openResult = (to) => { try{if(!allowed(to))throw Error(shellCopy(locale).permissionDenied);searchNavigated.current=true;setSearchError('');setSearchOpen(false);setQuery('');navigate(to);}catch(error){setSearchError(error.message);} };
  useEffect(() => {
    const onShortcut = event => {
      if (!shouldOpenWorkspaceSearch(event)) return;
      event.preventDefault(); searchOrigin.current = document.activeElement; setSearchError(''); setSearchOpen(true);
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, []);
  return <header lang={locale} className="workspace-topbar z-30 flex h-16 shrink-0 items-center gap-2 bg-[var(--v-surface)] px-3 sm:px-5">
    <button onClick={onToggleSidebar} aria-label={t("toggleNavigation")} aria-expanded={sidebarExpanded} aria-controls="dashboard-navigation" className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--v-muted)] hover:bg-[var(--v-selection)] md:flex"><Menu aria-hidden="true" className="h-5 w-5" /></button>
    <Link to="/dashboard/home" aria-label={t("visionaryHome")} className="workspace-brand shrink-0"><VisionaryLogo /></Link>
    <WorkspaceSwitcher />
    <div className="flex flex-1 justify-center sm:px-6">
      <button ref={searchTrigger} onClick={openSearch} aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k" className="workspace-search-trigger flex h-11 w-11 items-center justify-center gap-3 rounded-full bg-[var(--v-canvas)] text-[var(--v-muted)] hover:bg-[var(--v-selection)] sm:w-full sm:max-w-xl sm:justify-start sm:px-4" aria-label={searchPrompt}>
        <Search aria-hidden="true" className="h-5 w-5 shrink-0" /><span className="hidden min-w-0 flex-1 truncate text-left text-sm sm:block">{searchPrompt}</span><kbd className="workspace-search-shortcut hidden text-xs sm:inline">{searchShortcut}</kbd>
      </button>
    </div>
    {connect && allowed(connect.to)&&<Link to={connect.to} aria-label={connect.label} title={connect.label} className="workspace-connect-action hidden h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-full px-2 text-[var(--v-action)] hover:bg-[var(--v-selection)] md:flex xl:px-3"><connect.icon aria-hidden="true" className="h-5 w-5" /><span className="hidden text-sm font-medium xl:inline">{connect.label}</span></Link>}
    <div className={`workspace-presence-anchor${sidebarExpanded ? ' is-expanded' : ''}`}>{allowed("/dashboard/ask") && <Link className="v-audio-orb-button v-audio-girl" to="/dashboard/ask" aria-label="Visionary Guide"><span className="v-audio-glyph" style={{ display: 'grid', placeItems: 'center' }}><GuideMark size={28} /></span><span className="v-audio-name">Guide</span></Link>}</div>
    {ctx && (organizationNotifications || user?.account_features?.notifications === true) && <NotificationsBell
      key={ctx.personId + ':' + (organizationNotifications ? active?.id : 'account')} uid={ctx.personId} locale={locale}
      workspaceId={organizationNotifications && organizationInboxAccess(active) ? active.id : null} organization={organizationNotifications} />}
    <DropdownMenu>
      <DropdownMenuTrigger asChild><button aria-label={t("accountMenu")} className="ml-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--v-action)] text-sm font-medium text-[var(--v-on-action)] ring-offset-2 focus-visible:ring-2 focus-visible:ring-[var(--v-action)]">{userName.charAt(0).toUpperCase()}</button></DropdownMenuTrigger>
      <DropdownMenuContent lang={locale} align="end" sideOffset={8} className="workspace-account-menu w-[min(320px,calc(100vw-24px))] rounded-[14px] bg-[var(--v-surface)] p-2">
        <DropdownMenuLabel className="p-3 font-normal"><div className="flex items-center gap-3"><div aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--v-action)] text-lg font-medium text-[var(--v-on-action)]">{userName.charAt(0).toUpperCase()}</div><div className="min-w-0"><p className="truncate text-base font-medium text-[var(--v-text)]">{userName}</p><p className="mt-0.5 truncate text-xs text-[var(--v-muted)]">{user?.email || user?.phone_number}</p></div></div><div className="mt-4 flex flex-wrap items-center gap-2"><span className="rounded-full bg-[var(--v-selection)] px-3 py-1 text-xs font-medium capitalize text-[var(--v-action)]">{t("role_"+role)} {t("workspace")}</span><ConnectedPlanBadge key={user?.id} /></div></DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate("/dashboard/profile")} className="workspace-account-item gap-3"><UserCircle aria-hidden="true" />{t("yourProfile")}</DropdownMenuItem>
        {allowed("/dashboard/subscription")&&<DropdownMenuItem onSelect={() => navigate("/dashboard/subscription")} className="workspace-account-item gap-3"><Crown aria-hidden="true" />{t(role==='organization'?'billing':'plans')}</DropdownMenuItem>}
        <DropdownMenuItem onSelect={() => navigate("/dashboard/settings")} className="workspace-account-item gap-3"><Settings aria-hidden="true" />{t("settings")}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="px-3 pb-1 pt-2 text-xs font-medium text-[var(--v-muted)]">{t("yourWorkspace")}</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => navigate("/dashboard/connections")} className="workspace-account-item gap-3"><Users aria-hidden="true" />{t("connectionRequests")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate('/dashboard/notifications')} className="workspace-account-item gap-3"><Bell aria-hidden="true" />{t("notifications")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate('/dashboard/personalization')} className="workspace-account-item gap-3"><SlidersHorizontal aria-hidden="true" />{t("personalization")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate('/dashboard/privacy')} className="workspace-account-item gap-3"><ShieldCheck aria-hidden="true" />{t("privacyConsent")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate('/dashboard/support')} className="workspace-account-item gap-3"><HelpCircle aria-hidden="true" />{t("support")}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={async () => { try { await logout({ allDevices: globalSignOut }); navigate("/login", { replace: true }); } catch (error) { toast({ title: 'Sign-out could not finish', description: authErrorMessage(error), variant: 'destructive' }); } }} className="workspace-account-item gap-3"><LogOut aria-hidden="true" />{globalSignOut ? 'Sign out on all devices' : t('signOut')}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <Dialog open={searchOpen} onOpenChange={setSearchOpen}>
      <DialogContent lang={locale} onCloseAutoFocus={event => {
        event.preventDefault();
        const target = searchNavigated.current ? document.getElementById('main') : searchOrigin.current?.isConnected ? searchOrigin.current : searchTrigger.current;
        target?.focus({ preventScroll: true });
        searchNavigated.current = false;
      }} className="workspace-search-dialog max-w-xl rounded-2xl">
        <DialogHeader><DialogTitle lang={locale}>{t("searchTitle")}</DialogTitle><DialogDescription lang={locale}>{searchPrompt}. {t("searchScope")}</DialogDescription></DialogHeader>
        <input ref={searchInput} autoFocus value={query} onChange={e => setQuery(e.target.value)} onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'ArrowDown') { event.preventDefault(); resultsRef.current?.querySelector('button')?.focus(); }
          if (event.key === 'ArrowUp') { event.preventDefault(); resultsRef.current?.querySelector('button:last-child')?.focus(); }
          if (event.key === 'Enter' && results.length === 1) { event.preventDefault(); openResult(results[0].to); }
        }} type="search" autoComplete="off" placeholder={searchPrompt} lang={locale} aria-label={t("searchInput")} aria-controls="workspace-search-results" className="v-field" />
        {searchError&&<p lang={searchError === shellCopy(locale).permissionDenied ? locale : 'en'} className="v-notice v-error" role="alert">{searchError}</p>}
        <p role="status" aria-atomic="true" className="sr-only">{results.length ? shellCopy(locale).results(results.length) : t('searchEmpty')}</p>
        <div ref={resultsRef} id="workspace-search-results" onKeyDown={event => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          const buttons = [...resultsRef.current.querySelectorAll('button')];
          const index = buttons.indexOf(document.activeElement);
          if (index === -1) return;
          event.preventDefault();
          const next = index + (event.key === 'ArrowDown' ? 1 : -1);
          (buttons[next] || searchInput.current)?.focus();
        }} className="max-h-[50vh] space-y-1 overflow-y-auto">{results.length ? results.map(item => <button key={item.to} onClick={() => openResult(item.to)} className="flex min-h-12 w-full items-center justify-between rounded-xl px-4 py-3 text-left text-sm hover:bg-[var(--v-selection)]"><span>{item.label}</span><span className="ml-4 truncate text-xs text-[var(--v-muted)]">{item.detail || t("page")}</span></button>) : <p className="px-4 py-6 text-sm text-[var(--v-muted)]">{t("searchEmpty")}</p>}</div>
      </DialogContent>
    </Dialog>
  </header>;
}

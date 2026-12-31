import { StudentLiveBar } from '@/components/student/StudentLive';
import { accountContact } from '@/lib/accountContact';
import {workspaceText} from '@/lib/workspaceStrings';
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from '@tanstack/react-query';
import { feedbackCopy } from '@/lib/feedbackCopy';
import { MessageSquare, Menu, HelpCircle, Settings, LogOut, UserCircle, Users, Bell } from "lucide-react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import VisionaryLogo from "@/components/VisionaryLogo";
import { navigationFor,secondaryNavigation } from "@/lib/dashboardNavigation";
import WorkspaceSwitcher from './WorkspaceSwitcher';
import WorkspaceInvite from './WorkspaceInvite';
import WorkspaceAppLauncher, { workspaceApps } from './WorkspaceAppLauncher';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { useWorkspace } from '@/hooks/useWorkspace';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuLabel } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { shellCopy } from './shellCopy';
import { toast } from '@/components/ui/use-toast';
import ConnectedPlanBadge from './ConnectedPlanBadge';
import { SearchField } from '@/components/ui/WorkspaceFeedback';
import { profileInitials, validProfilePhoto } from '@/lib/profilePhoto';
import ProfileAvatar from '@/components/ProfileAvatar';
import { shouldOpenWorkspaceSearch } from '@/lib/workspaceCommands';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { accountUpdatesClient, noticeSummaryKey, updatesAccessLost } from '@/services/accountUpdatesClient';
import { accountUpdatesCopy } from '@/lib/accountUpdatesCopy';
import { guardianAccessLost, guardianClient, guardianMode, guardianSummaryKey } from '@/services/guardianClient';
import { organizationInboxAccess, organizationNoticeSummaryKey, organizationNotificationsClient,
  organizationNotificationMode } from '@/services/organizationNotificationsClient';

function NotificationsBell({ uid, locale, workspaceId, organization, family }) {
  const client = useMemo(() => {
    const current = () => firebaseAuth.currentProfile()?.id;
    if (family) return guardianClient(uid, workspaceId, current);
    return organization && workspaceId ? organizationNotificationsClient(uid, workspaceId, current) : accountUpdatesClient(uid, current);
  }, [family, organization, uid, workspaceId]);
  const queryKey = family ? guardianSummaryKey(uid, workspaceId) :
    organization ? organizationNoticeSummaryKey(uid, workspaceId) : noticeSummaryKey(uid);
  const query = useQuery({ queryKey, queryFn: ({ signal }) => client.summary(signal), enabled: !(family || organization) || Boolean(workspaceId),
    staleTime: 10000, refetchInterval: 15000, retry: false, retryOnMount: false });
  const unread = (family ? guardianAccessLost(query.error) : updatesAccessLost(query.error)) ? 0 : query.data?.unread ?? 0;
  const t = accountUpdatesCopy(locale);
  const count = new Intl.NumberFormat(locale).format(Math.min(99, unread)) + (unread > 99 ? '+' : '');
  const label = unread ? t('Notifications') + ' · ' + t('{count} unread', { count }) : t('Notifications');
  return <NavLink to="/dashboard/notifications" aria-label={label} title={label}
    className="workspace-notification-bell relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--v-text)] hover:bg-[var(--v-selection)]">
    <Bell size={20} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />
    {unread > 0 && <span className="absolute end-0 top-0 min-w-4 tabular-nums rounded-full bg-[var(--v-action)] px-1 text-center text-xs leading-4 text-[var(--v-on-action)]"
      aria-hidden="true">{count}</span>}
  </NavLink>;
}

export default function DashboardTopbar({ userName, onToggleSidebar, sidebarExpanded, homeSearchRef, appFeedback }) {
  const accountButton = useRef(null);
  const [signingOut, setSigningOut] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [searchError,setSearchError]=useState("");
  const searchOrigin = useRef(null);
  const searchNavigated = useRef(false);
  const resultsRef = useRef(null);
  const searchInput = useRef(null);
  const { user, logout } = useAuth();
  const contact = accountContact(user?.email, user?.phone_number);
  const globalSignOut = user?.auth_features?.global_sign_out === true;
  const navigate = useNavigate();
  const { data: workspaceData, ctx, active } = useWorkspace();
  const organizationNotifications = organizationNotificationMode(user);
  const familyNotifications = guardianMode(user, active, '/dashboard/notifications') === 'notifications';
  const role = ctx?.role || user?.identity;
  const locale=workspaceData?.preferences.interfaceLocale||'en';const t=key=>workspaceText(locale,key);
  const copy = shellCopy(locale);
  const allowed = to => role !== 'organization' || !['/dashboard/learn','/dashboard/practice'].includes(to);
  const nav = [...navigationFor(role, locale), ...secondaryNavigation(role, locale)];
  const connectionsInMenu = !nav.some(item => item.key === 'connections');
  const notifications = familyNotifications || (organizationNotifications ? organizationInboxAccess(active) : user?.account_features?.notifications === true);
  const apps = workspaceAppsCopy(locale);
  const appScope = ctx && JSON.stringify([ctx.personId, ctx.workspaceId, role]);
  const destinations = [
    ...nav,
    ...workspaceApps.filter(app => app.available).map(app => ({
      label: apps(app.label), to: app.to, detail: apps(app.description),
    })),
    ...(connectionsInMenu ? [{ label: t('connectionRequests'), to: '/dashboard/connections' }] : []),
    { label: t('profile'), to: '/dashboard/profile' },
    { label: t('settings'), to: '/dashboard/settings' },
    { label: t('support'), to: '/dashboard/support' },
    { label: t('workspaceTools'), to: '/dashboard/workspaces' },
  ].filter(item => allowed(item.to) && (item.key !== 'notifications' || notifications));
  const term = query.trim().toLocaleLowerCase(locale);
  const results = destinations.filter(item => [item.label, item.to.split('/').pop(), item.detail]
    .some(value => value?.toLocaleLowerCase(locale).includes(term)));
  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout({ allDevices: globalSignOut });
      navigate('/login', { replace: true });
    } catch {
      setSigningOut(false);
      toast({ title: copy.signOutError, variant: 'destructive' });
    }
  }
  const openResult = (to) => { try{if(!allowed(to))throw Error(shellCopy(locale).permissionDenied);searchNavigated.current=true;setSearchError('');setSearchOpen(false);setQuery('');navigate(to);}catch(error){setSearchError(error.message);} };
  useEffect(() => {
    const onShortcut = event => {
      if (!shouldOpenWorkspaceSearch(event)) return;
      event.preventDefault(); searchOrigin.current = document.activeElement === document.body ? document.getElementById('main') : document.activeElement; setSearchError(''); setSearchOpen(true);
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, []);
  return <header lang={locale} className="workspace-topbar z-30 flex shrink-0 items-center">
    <button onClick={onToggleSidebar} aria-label={t("toggleNavigation")} aria-expanded={sidebarExpanded} aria-controls="dashboard-navigation" className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--v-muted)] hover:bg-[var(--v-selection)] md:flex"><Menu size={20} className="shrink-0" strokeWidth={1.75} aria-hidden="true" /></button>
    <Link to="/dashboard/home" aria-label={t("visionaryHome")} className="workspace-brand workspace-brand-mobile shrink-0 md:hidden">
      <VisionaryLogo showText={false} />
    </Link>
    <WorkspaceSwitcher />
    {homeSearchRef && <div id="workspace-home-search" ref={homeSearchRef} />}
    {(role === 'student' || role === 'teacher') && <StudentLiveBar />}
    {ctx && (role === 'student' || role === 'teacher') && <WorkspaceInvite
      key={ctx.personId + ':' + ctx.workspaceId + ':' + role} scope={ctx} />}
    {ctx && <WorkspaceAppLauncher key={appScope + ':' + locale} navigation={nav} scope={appScope} />}
    {ctx && notifications && <NotificationsBell
      key={ctx.personId + ':' + (organizationNotifications || familyNotifications ? active?.id : 'account')} uid={ctx.personId} locale={locale}
      workspaceId={organizationNotifications || familyNotifications ? active?.id : null}
      organization={organizationNotifications} family={familyNotifications} />}
    <DropdownMenu>
      <DropdownMenuTrigger asChild><button ref={accountButton} aria-label={validProfilePhoto(user?.photo_url) ? t("accountMenu") : t("accountMenu") + " · " + profileInitials(user?.full_name || userName)} disabled={signingOut} aria-busy={signingOut || undefined} className="workspace-account-trigger flex h-11 w-11 shrink-0 items-center justify-center rounded-full ring-offset-2 hover:bg-[var(--v-selection)] focus-visible:ring-2 focus-visible:ring-[var(--v-action)]"><ProfileAvatar name={user?.full_name || userName} photo={user?.photo_url} size={36} /></button></DropdownMenuTrigger>
      <DropdownMenuContent lang={locale} align="end" sideOffset={8} className="workspace-account-menu">
        <DropdownMenuLabel className="workspace-account-identity">
          <strong>{userName}</strong>
          {contact && <bdi className="workspace-account-email" title={contact}>{contact}</bdi>}
          <span className="workspace-account-meta">{t('role_' + role)} · <ConnectedPlanBadge key={user?.id} locale={locale} /></span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate("/dashboard/profile")} className="workspace-account-item"><UserCircle className="shrink-0" strokeWidth={1.75} aria-hidden="true" />{t("yourProfile")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate("/dashboard/settings")} className="workspace-account-item"><Settings className="shrink-0" strokeWidth={1.75} aria-hidden="true" />{t("settings")}</DropdownMenuItem>
        {connectionsInMenu && <DropdownMenuItem onSelect={() => navigate('/dashboard/connections')} className="workspace-account-item"><Users className="shrink-0" strokeWidth={1.75} aria-hidden="true" />{t("connectionRequests")}</DropdownMenuItem>}
        {appFeedback && <DropdownMenuItem className="workspace-account-item"
          onSelect={() => appFeedback.current?.(accountButton.current)}>
          <MessageSquare className="shrink-0" strokeWidth={1.75} aria-hidden="true" />{feedbackCopy(locale).open}
        </DropdownMenuItem>}
        <DropdownMenuItem onSelect={() => navigate('/dashboard/support')} className="workspace-account-item"><HelpCircle className="shrink-0" strokeWidth={1.75} aria-hidden="true" />{t("support")}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={signingOut} onSelect={signOut} className="workspace-account-item"><LogOut className="shrink-0" strokeWidth={1.75} aria-hidden="true" />{globalSignOut ? copy.signOutAll : t('signOut')}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <Dialog open={searchOpen} onOpenChange={setSearchOpen}>
      <DialogContent lang={locale} onCloseAutoFocus={event => {
        event.preventDefault();
        const target = searchNavigated.current ? document.getElementById('main') : searchOrigin.current?.isConnected ? searchOrigin.current : document.getElementById('main');
        target?.focus({ preventScroll: true });
        searchNavigated.current = false;
      }} className="workspace-search-dialog max-w-xl">
        <DialogHeader>
          <DialogTitle lang={locale}>{copy.findPage}</DialogTitle>
          <DialogDescription className="sr-only">{copy.searchHelp}</DialogDescription>
        </DialogHeader>
        <SearchField inputRef={searchInput} label={copy.findPage} value={query} onValueChange={setQuery}
          clearLabel={apps('Clear search')} inputProps={{ autoFocus: true, autoComplete: 'off', placeholder: copy.pageName,
            lang: locale, 'aria-controls': 'workspace-search-results', onKeyDown: event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'ArrowDown') { event.preventDefault(); resultsRef.current?.querySelector('button')?.focus(); }
          if (event.key === 'ArrowUp') { event.preventDefault(); resultsRef.current?.querySelector('button:last-of-type')?.focus(); }
          if (event.key === 'Enter' && results.length === 1) { event.preventDefault(); openResult(results[0].to); }
        } }} />
        {searchError&&<p lang={searchError === shellCopy(locale).permissionDenied ? locale : 'en'} className="v-notice v-error" role="alert">{searchError}</p>}
        <p role="status" aria-atomic="true" className="sr-only">{results.length ? copy.results(results.length) : copy.noPages}</p>
        <div ref={resultsRef} id="workspace-search-results" onKeyDown={event => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          const buttons = [...resultsRef.current.querySelectorAll('button')];
          const index = buttons.indexOf(document.activeElement);
          if (index === -1) return;
          event.preventDefault();
          const next = index + (event.key === 'ArrowDown' ? 1 : -1);
          (buttons[next] || searchInput.current)?.focus();
        }} className="workspace-search-results">{results.length ? results.map(item => <button key={item.to} onClick={() => openResult(item.to)} className="workspace-search-result"><span>{item.label}</span></button>) : <p className="px-4 py-6 text-sm text-[var(--v-muted)]">{copy.noPages}</p>}</div>
      </DialogContent>
    </Dialog>
  </header>;
}

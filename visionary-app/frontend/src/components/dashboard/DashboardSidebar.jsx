import { studyDestination } from '@/lib/curriculumLinks';
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { navigationFor, secondaryNavigation } from "@/lib/dashboardNavigation";
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceText } from '@/lib/workspaceStrings';
import { Ellipsis } from 'lucide-react';
import { navigationPathMatches, presentNavigation } from '@/lib/navigationPresentation';
import { isHomePath } from '@/lib/homeActivity';
import HomeStorageLink from './HomeStorageLink';
import VisionaryLogo from '@/components/VisionaryLogo';

// Primary tasks stay first; workspace tools and account preferences have separate
// groups. The same destinations remain reachable in the rail and phone sheet.
// Phase 0 shell: the wordmark anchors the expanded sidebar (compact mark when
// collapsed); navigation state lives in the owner stylesheet (tinted capsule,
// blue glyph + label for the selected destination, secondary ink otherwise).
export default function DashboardSidebar({ expanded, onNavigate, onExpand, id = 'dashboard-navigation', showStorage = true }) {
  const { user } = useAuth();
  const location = useLocation();
  const { pathname } = location;
  const { ctx, presentation, data } = useWorkspace();
  const locale = data?.preferences.interfaceLocale || 'en';
  const t = key => workspaceText(locale, key);
  const tier = presentation?.tier || 'higher';
  const navigation = presentNavigation(user?.identity, tier, navigationFor(user?.identity, locale), secondaryNavigation(user?.identity, locale).filter(item => item.key !== 'notifications'), pathname);
  const items = navigation.primary;
  const moreActive = navigation.railMoreActive;
  const accountKeys = ['personalization', 'privacy', 'subscription'];
  // The bell is the single inbox entry. Its owner also checks workspace access.
  const secondary = navigation.secondary;
  const tools = secondary.filter(item => !accountKeys.includes(item.key));
  const account = secondary.filter(item => accountKeys.includes(item.key));
  const renderItem = (item) => {
    const Icon = item.icon;
    return <Link key={item.to} to={studyDestination(item, location)} onClick={onNavigate} data-destination={item.key}
      aria-current={navigationPathMatches(item.to, pathname) ? 'page' : undefined}
      className={`workspace-nav-link group flex shrink-0 ${expanded ? 'items-center gap-3 px-3' : 'flex-col items-center justify-center gap-1 px-1'}`}>
      <span className={`workspace-nav-icon flex shrink-0 items-center justify-center ${expanded ? 'h-6 w-6' : 'h-7 w-8'}`}>
        <Icon aria-hidden="true" className="h-5 w-5 shrink-0" strokeWidth={1.75} />
      </span>
      <span className={`workspace-nav-label ${expanded ? '' : 'text-center text-xs'}`}>{item.label}</span>
    </Link>;
  };
  return <aside id={id} data-expanded={expanded} className={`${expanded ? "w-60 px-3" : "w-[88px] px-2"} workspace-sidebar flex h-full shrink-0 flex-col py-3`}>
    <Link to="/dashboard/home" aria-label={t('visionaryHome')} onClick={onNavigate}
      className={`workspace-brand workspace-sidebar-brand ${expanded ? '' : 'is-compact'}`}>
      <VisionaryLogo showText={expanded} />
    </Link>
    <nav lang={locale} aria-label={t('primaryNavigation')} className="workspace-navigation flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto py-3">
      <div className="workspace-nav-group">{items.map(renderItem)}</div>
      {expanded ? <>
        {tools.length > 0 && <div className="workspace-nav-section" role="group" aria-label={t('workspaceTools')}><p className="workspace-nav-section-label" aria-hidden="true">{t('workspaceTools')}</p><div className="workspace-nav-group">{tools.map(renderItem)}</div></div>}
        {account.length > 0 && <div className="workspace-nav-section workspace-nav-account" role="group" aria-label={t('preferencesAndAccount')}><p className="workspace-nav-section-label" aria-hidden="true">{t('preferencesAndAccount')}</p><div className="workspace-nav-group">{account.map(renderItem)}</div></div>}
      </> : <button className="workspace-nav-more" onClick={onExpand} data-active={moreActive} aria-current={moreActive ? 'true' : undefined} aria-expanded={false} aria-controls={id} aria-label={t('moreNavigation')}><span className="workspace-nav-more-icon"><Ellipsis aria-hidden="true" size={20} strokeWidth={1.75} className="shrink-0" /></span><span>{t('more')}</span></button>}
    </nav>
    {showStorage && ctx && isHomePath(pathname) && <HomeStorageLink context={ctx} expanded={expanded} onNavigate={onNavigate} />}
  </aside>;
}

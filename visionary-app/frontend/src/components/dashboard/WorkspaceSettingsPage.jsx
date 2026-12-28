import { useRef, useState } from 'react';
import { Accessibility, AppWindow, Contrast, Globe, HardDrive, LockKeyhole } from 'lucide-react';
import { useIsRestoring } from '@tanstack/react-query';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useSettingsAction } from '@/hooks/useSettingsAction';
import { workspaceSettingsCopy } from '@/lib/workspaceSettingsCopy';
import { appearanceModes } from '@/services/settingsPreferences';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import MigrationReview from '@/components/continuity/MigrationReview';
import ConnectedAccountSecurity from './ConnectedAccountSecurity';
import ClassNotifications from './ClassNotifications';
import SavedSectionNavigation from './SavedSectionNavigation';

const languageOptions = [['en', 'English'], ['hi', 'हिंदी'], ['bn', 'বাংলা']];
const modes = { system: 'System', light: 'Light', dark: 'Dark' };
const settingIcons = {
  language: Globe, appearance: Contrast, accessibility: Accessibility, workspace: AppWindow,
  legacy: HardDrive, security: LockKeyhole,
};
const sections = [
  { key: 'language', anchor: 'settings-language', label: 'Language & Region' },
  { key: 'appearance', anchor: 'settings-appearance', label: 'Appearance' },
  { key: 'accessibility', anchor: 'settings-accessibility', label: 'Accessibility & Motion' },
  { key: 'workspace', anchor: 'settings-workspace', label: 'Default Workspace' },
  { key: 'legacy', anchor: 'settings-device-transfer', label: 'Legacy Local Data' },
  { key: 'security', anchor: 'settings-security', label: 'Account security' },
];

function SaveNotice({ action, retry, t, temporary = false }) {
  if (action.pending) return <p className="v-muted text-sm" role="status">{t('Saving…')}</p>;
  if (action.status === 'saved') return <p className="v-muted text-sm" role="status">{t(temporary ? 'Applied until you reload' : 'Saved to your account')}</p>;
  if (!action.status) return null;
  return <div className="flex flex-wrap items-center gap-2" role="status">
    <p className="v-muted text-sm">{t(action.status === 'conflict'
      ? 'Your preferences changed on another device. The latest values are shown.' : 'The change could not be confirmed.')}</p>
    {retry && <ProductAction variant="quiet" onClick={retry}>{t('Retry')}</ProductAction>}
  </div>;
}

/* Personalization — Apple Settings grammar: identity first, small grouped
   cards, only preferences the product actually honours. Accent colours,
   display density and the pending digest control were intentionally removed
   (founder decision); Reduce motion and appearance remain. */
export default function WorkspaceSettingsPage({ personalization = false }) {
  const scope = useWorkspace();
  const { account } = useAuth();
  const { ctx, active, preference, updateDisplaySettings, displaySettings } = scope;
  const { locale, role, personId } = ctx;
  const temporary = !preference?.settings;
  const t = workspaceSettingsCopy(locale);
  const action = useSettingsAction();
  const restoring = useIsRestoring();
  const disabled = restoring || action.pending;
  const [intent, setIntent] = useState(null);
  const [lastChange, setLastChange] = useState(null);
  // MigrationReview can be unavailable even for owners. Keep the navigation in sync with its panel.
  const [transferWorkspace, setTransferWorkspace] = useState(null);
  const legacy = active.role === 'OWNER' && (active.isPersonal && ['student', 'professional', 'teacher'].includes(role) ||
    !active.isPersonal && role === 'organization' && account.account_features?.organization_seat_requests);
  const sectionsHere = sections.filter(item => item.key !== 'legacy' || (legacy && transferWorkspace === active.id)).map(item => ({
    ...item, label: t(item.label), icon: settingIcons[item.key],
  }));
  const select = async payload => {
    if (disabled) return;
    setLastChange(payload);
    setIntent(payload);
    try { await action.run(payload, preference.revision, updateDisplaySettings); }
    finally { setIntent(null); }
  };
  const displayed = { ...displaySettings, ...intent };
  const statusFor = key => lastChange && Object.hasOwn(lastChange, key) &&
    <SaveNotice action={action} retry={() => select(lastChange)} t={t} temporary={temporary} />;
  return <div className="v-page settings-page" lang={locale}>
    <header className="settings-heading">
      <h1 className="v-title">{t(personalization ? 'Personalization' : 'Settings')}</h1>
      {temporary && <p className="v-muted mt-2">{t('Language, theme and motion changes last until you reload this tab.')}</p>}
    </header>
    <SavedSectionNavigation preferenceKey="settingsSection" sections={sectionsHere} label={t('Settings sections')} locale={locale} />
    <div className="settings-groups">
      <ProductPanel id="settings-language" tabIndex={-1} className="settings-group grid gap-4" aria-labelledby="settings-language-title">
        <h2 id="settings-language-title" className="settings-section-title">{t('Language & Region')}</h2>
        <label htmlFor="settings-interface-language" className="text-sm font-medium">{t('Interface language')}</label>
        <select id="settings-interface-language" className="v-field max-w-xs" value={displayed.interfaceLocale ?? locale} disabled={disabled}
          onChange={event => select({ interfaceLocale: event.target.value })}>
          {languageOptions.map(([code, label]) => <option key={code} value={code} lang={code}>{label}</option>)}
        </select>
        {statusFor('interfaceLocale')}
      </ProductPanel>
      <ProductPanel id="settings-appearance" tabIndex={-1} className="settings-group grid gap-4" aria-labelledby="settings-appearance-title">
        <h2 id="settings-appearance-title" className="settings-section-title">{t('Appearance')}</h2>
        <label htmlFor="settings-theme" className="text-sm font-medium">{t('Theme')}</label>
        <span className="appearance-sample" data-mode={displayed.theme} aria-hidden="true">
          <span className="appearance-sidebar" /><span className="appearance-document"><span /><span /><span /></span>
        </span>
        <select id="settings-theme" className="v-field max-w-xs" value={displayed.theme} disabled={disabled}
          onChange={event => select({ theme: event.target.value })}>
          {appearanceModes.map(mode => <option key={mode} value={mode}>{t(modes[mode])}</option>)}
        </select>
        {statusFor('theme')}
      </ProductPanel>
      <ProductPanel id="settings-accessibility" tabIndex={-1} className="settings-group grid gap-4" aria-labelledby="settings-accessibility-title">
        <h2 id="settings-accessibility-title" className="settings-section-title">{t('Accessibility & Motion')}</h2>
        <label className="preference-switch">
          <input className="h-5 w-5" type="checkbox" role="switch" checked={displayed.reducedMotion} disabled={disabled}
            onChange={event => select({ reducedMotion: event.target.checked })} />
          {t('Reduce motion')}
        </label>
        {statusFor('reducedMotion')}
      </ProductPanel>
      {role === 'teacher' && account.account_features?.notifications === true &&
        <ClassNotifications key={JSON.stringify([personId, ctx.workspaceId])} ctx={ctx} />}
      <DefaultWorkspace scope={scope} t={t} />
      {legacy && <MigrationReview key={JSON.stringify(['migration', personId, active.id])} accountId={personId} accountEmail={account.email}
        role={role} workspace={active} locale={locale} onAvailabilityChange={setTransferWorkspace} />}
      <ConnectedAccountSecurity embedded />
    </div>
  </div>;
}

function DefaultWorkspace({ scope, t }) {
  const restoring = useIsRestoring();
  const [status, setStatus] = useState(null);
  const saving = useRef(false);
  const selected = scope.preference.lastWorkspaceId ?? scope.workspaces.find(item => item.isPersonal && item.role === 'OWNER')?.id;
  async function choose(id) {
    if (restoring || saving.current || id === selected) return;
    saving.current = true;
    setStatus('saving');
    try {
      setStatus(await scope.selectWorkspace(id) ? 'saved' : 'failed');
    } finally { saving.current = false; }
  }
  return <ProductPanel id="settings-workspace" tabIndex={-1} className="settings-group grid gap-4" aria-labelledby="default-workspace-title">
    <h2 id="default-workspace-title" className="settings-section-title">{t('Default Workspace')}</h2>
    <p className="v-muted">{t('Open this workspace when you return.')}</p>
    <label htmlFor="settings-default-workspace" className="text-sm font-medium">{t('Choose workspace')}</label>
    <select id="settings-default-workspace" className="v-field max-w-sm" value={selected} disabled={restoring || status === 'saving'}
      onChange={event => choose(event.target.value)}>
      {scope.workspaces.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select>
    <SaveNotice action={{ pending: status === 'saving', status }} t={t} />
  </ProductPanel>;
}

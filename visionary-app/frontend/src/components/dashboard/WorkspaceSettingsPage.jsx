import { useCallback, useRef, useState } from 'react';
import { useIsRestoring, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useSettingsAction } from '@/hooks/useSettingsAction';
import { useClassroomDraft } from '@/hooks/useClassroomDraft';
import { googleColors } from '@/hooks/useThemeColor';
import { workspaceSettingsCopy } from '@/lib/workspaceSettingsCopy';
import { appearanceModes, workspaceDensities, workspaceDigests, workspaceSettingsKey } from '@/services/settingsPreferences';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import MigrationReview from '@/components/continuity/MigrationReview';
import ClassroomDraftStatus from './ClassroomDraftStatus';
import ConnectedAccountSecurity from './ConnectedAccountSecurity';
import SavedSectionNavigation from './SavedSectionNavigation';

const languageOptions = [['en', 'English'], ['hi', 'हिन्दी'], ['bn', 'বাংলা']];
const modes = { system: 'System', light: 'Light', dark: 'Dark' };
const densities = { comfortable: 'Comfortable', compact: 'Compact' };
const digests = { off: 'Off', daily: 'Daily', weekly: 'Weekly' };
const sections = [
  { key: 'language', anchor: 'settings-language', label: 'Language & Region' },
  { key: 'appearance', anchor: 'settings-appearance', label: 'Appearance' },
  { key: 'accessibility', anchor: 'settings-accessibility', label: 'Accessibility & Motion' },
  { key: 'workspace', anchor: 'settings-workspace', label: 'Default Workspace' },
  { key: 'workspace-options', anchor: 'settings-workspace-options', label: 'Workspace preferences' },
  { key: 'legacy', anchor: 'settings-device-transfer', label: 'Legacy Local Data' },
  { key: 'security', anchor: 'settings-security', label: 'Account security' },
];
const same = (a, b) => a?.density === b?.density && a?.digest === b?.digest;
const conflict = () => Object.assign(new Error('Your preferences changed.'), { status: 409 });

function SaveNotice({ action, retry, t }) {
  if (action.pending) return <p className="v-muted text-sm" role="status">{t('Saving…')}</p>;
  if (action.status === 'saved') return <p className="v-muted text-sm" role="status">{t('Saved to your account')}</p>;
  if (!action.status) return null;
  return <div className="flex flex-wrap items-center gap-2" role="status">
    <p className="v-muted text-sm">{t(action.status === 'conflict'
      ? 'Your preferences changed on another device. The latest values are shown.' : 'The change could not be confirmed.')}</p>
    {retry && <ProductAction variant="quiet" onClick={retry}>{t('Retry')}</ProductAction>}
  </div>;
}

export default function WorkspaceSettingsPage({ personalization = false }) {
  const scope = useWorkspace();
  const { account } = useAuth();
  const { ctx, active, preference, saveAccountSettings } = scope;
  const { locale, role, personId } = ctx;
  const settings = preference.settings;
  const t = workspaceSettingsCopy(locale);
  const action = useSettingsAction();
  const restoring = useIsRestoring();
  const disabled = restoring || action.pending;
  const [intent, setIntent] = useState(null);
  const lastChange = useRef(null);
  const legacy = active.role === 'OWNER' && (active.isPersonal && ['student', 'professional', 'teacher'].includes(role) ||
    !active.isPersonal && role === 'organization' && account.account_features?.organization_seat_requests);
  const sectionsHere = sections.filter(item => item.key !== 'legacy' || legacy).map(item => ({ ...item, label: t(item.label) }));
  const select = async payload => {
    if (disabled) return;
    lastChange.current = payload;
    setIntent(payload);
    try { await action.run(payload, preference.revision, saveAccountSettings); }
    finally { setIntent(null); }
  };
  const displayed = { ...settings, ...intent };
  const accent = displayed.accent ?? account.preferences?.theme_color ?? 'blue';
  return <div className="v-page settings-page" lang={locale}>
    <header className="settings-heading"><h1 className="v-title">{t(personalization ? 'Personalization' : 'Settings')}</h1></header>
    <SavedSectionNavigation preferenceKey="settingsSection" sections={sectionsHere} label={t('Settings sections')} locale={locale} />
    <div className="settings-groups">
      <ProductPanel id="settings-language" tabIndex={-1} className="settings-group grid gap-4" aria-labelledby="settings-language-title">
        <h2 id="settings-language-title" className="settings-section-title">{t('Language & Region')}</h2>
        <label htmlFor="settings-interface-language" className="text-sm font-medium">{t('Interface language')}</label>
        <select id="settings-interface-language" className="v-field max-w-xs" value={displayed.interfaceLocale ?? locale} disabled={disabled}
          onChange={event => select({ interfaceLocale: event.target.value })}>
          {languageOptions.map(([code, label]) => <option key={code} value={code} lang={code}>{label}</option>)}
        </select>
      </ProductPanel>
      <ProductPanel id="settings-appearance" tabIndex={-1} className="settings-group grid gap-4" aria-labelledby="settings-appearance-title">
        <h2 id="settings-appearance-title" className="settings-section-title">{t('Appearance')}</h2>
        <label htmlFor="settings-theme" className="text-sm font-medium">{t('Theme')}</label>
        <select id="settings-theme" className="v-field max-w-xs" value={displayed.theme} disabled={disabled}
          onChange={event => select({ theme: event.target.value })}>
          {appearanceModes.map(mode => <option key={mode} value={mode}>{t(modes[mode])}</option>)}
        </select>
        <fieldset className="settings-accent-options" disabled={disabled}>
          <legend className="mb-2 text-sm font-medium">{t('Accent color')}</legend>
          {googleColors.map(color => <label key={color.name} className="settings-accent-option" data-selected={accent === color.name}>
            <input className="sr-only peer" type="radio" name="settings-accent" value={color.name} checked={accent === color.name}
              onChange={() => select({ accent: color.name })} />
            <span aria-hidden="true" className="settings-accent-swatch peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2"
              style={{ backgroundColor: color.accent }} />
            <span className="capitalize">{t(color.name)}</span>
          </label>)}
        </fieldset>
      </ProductPanel>
      <ProductPanel id="settings-accessibility" tabIndex={-1} className="settings-group grid gap-4" aria-labelledby="settings-accessibility-title">
        <h2 id="settings-accessibility-title" className="settings-section-title">{t('Accessibility & Motion')}</h2>
        <label className="flex min-h-11 items-center gap-3">
          <input className="h-5 w-5" type="checkbox" checked={displayed.reducedMotion} disabled={disabled}
            onChange={event => select({ reducedMotion: event.target.checked })} />
          {t('Reduce motion')}
        </label>
        <label className="flex min-h-11 items-center gap-3">
          <input className="h-5 w-5" type="checkbox" checked={displayed.largerText} disabled={disabled}
            onChange={event => select({ largerText: event.target.checked })} />
          {t('Larger text')}
        </label>
      </ProductPanel>
      <SaveNotice action={action} retry={lastChange.current ? () => select(lastChange.current) : undefined} t={t} />
      <DefaultWorkspace scope={scope} t={t} />
      <WorkspaceOptions key={JSON.stringify([personId, active.id])} scope={scope} t={t} />
      {legacy && <MigrationReview key={JSON.stringify([personId, active.id])} accountId={personId} accountEmail={account.email}
        role={role} workspace={active} locale={locale} />}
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

function WorkspaceOptions({ scope, t }) {
  const query = scope.workspaceOptions;
  const inaccessible = [400, 401, 403, 404, 409].includes(query.error?.status);
  return <ProductPanel id="settings-workspace-options" tabIndex={-1} className="settings-group grid gap-4"
    aria-labelledby="workspace-preference-title">
    <h2 id="workspace-preference-title" className="settings-section-title">{t('Workspace preferences')}</h2>
    {query.data && !inaccessible ? <WorkspaceOptionsEditor scope={scope} server={query.data} t={t} />
      : <p role="status" className="v-muted">{t(query.error ? 'Your saved preferences could not be checked.' : 'Checking your saved preferences…')}</p>}
    {query.error && <ProductAction className="justify-self-start" onClick={() => query.refetch()}>{t('Retry')}</ProductAction>}
  </ProductPanel>;
}

function WorkspaceOptionsEditor({ scope, server, t }) {
  const { personId, workspaceId } = scope.ctx;
  const api = scope.workspaceSettingsClient;
  const cache = useQueryClient();
  const restoring = useIsRestoring();
  const action = useSettingsAction();
  const readWorkspace = useCallback(async () => {
    const latest = await api.workspaceSettings(personId, workspaceId);
    cache.setQueryData(workspaceSettingsKey(personId, workspaceId), previous =>
      (previous?.revision ?? -1) > latest.revision ? previous : latest);
    return latest;
  }, [api, cache, personId, workspaceId]);
  const readDraft = useCallback(async () => {
    const latest = await readWorkspace();
    return { revision: latest.revision, value: latest.draft ?? latest.settings };
  }, [readWorkspace]);
  const writeDraft = useCallback(async (value, commandId, expectedRevision) => ({
    revision: await api.saveWorkspaceSettings(personId, workspaceId, { version: 1, commandId, expectedRevision, payload: { draft: value } }),
  }), [api, personId, workspaceId]);
  const draft = useClassroomDraft({ revision: server.revision, value: server.draft ?? server.settings }, {
    read: readDraft, write: writeDraft, followSaved: true,
  });
  const draftReady = Boolean(server.draft && !draft.unsettled && draft.phase !== 'conflict' &&
    draft.saved.revision === server.revision && same(draft.saved.value, server.draft));
  const finish = (payload) => action.run(payload, server.revision, async command => {
    try {
      const revision = await api.saveWorkspaceSettings(personId, workspaceId, command);
      const latest = await readWorkspace();
      if (latest.revision < revision || latest.draft || command.payload.applyDraft && !same(latest.settings, draft.saved.value)) throw conflict();
    } catch (failure) {
      if (failure?.status === 409) await readWorkspace().catch(() => {});
      throw failure;
    }
  });
  return <div className="grid gap-3">
    <fieldset className="grid gap-4 sm:grid-cols-2" disabled={restoring || action.pending}>
      <div className="grid gap-1">
        <label htmlFor="settings-workspace-density" className="text-sm font-medium">{t('Display density')}</label>
        <select id="settings-workspace-density" className="v-field" value={draft.value.density}
          onChange={event => { const density = event.target.value; draft.setValue(value => ({ ...value, density })); }}>
          {workspaceDensities.map(value => <option key={value} value={value}>{t(densities[value])}</option>)}
        </select>
      </div>
      <div className="grid gap-1">
        <label htmlFor="settings-workspace-digest" className="text-sm font-medium">{t('Digest schedule')}</label>
        <select id="settings-workspace-digest" className="v-field" value={draft.value.digest} aria-describedby="settings-digest-status"
          onChange={event => { const digest = event.target.value; draft.setValue(value => ({ ...value, digest })); }}>
          {workspaceDigests.map(value => <option key={value} value={value}>{t(digests[value])}</option>)}
        </select>
        <p id="settings-digest-status" className="v-muted text-sm">{t('Digest delivery is pending.')}</p>
      </div>
    </fieldset>
    <ClassroomDraftStatus draft={draft} copy={t} leaveLabel="Leave workspace settings?" />
    <div className="flex flex-wrap gap-2">
      <ProductAction variant="primary" busy={action.pending} disabled={!draftReady}
        onClick={() => finish({ applyDraft: true })}>{t('Apply workspace changes')}</ProductAction>
      {server.draft && <ProductAction variant="quiet" busy={action.pending} disabled={!draftReady}
        onClick={() => finish({ draft: null })}>{t('Discard saved draft')}</ProductAction>}
    </div>
    <SaveNotice action={action} t={t} />
  </div>;
}

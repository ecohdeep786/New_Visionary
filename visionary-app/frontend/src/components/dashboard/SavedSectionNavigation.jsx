import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useSettingsAction } from '@/hooks/useSettingsAction';
import { workspaceSettingsCopy } from '@/lib/workspaceSettingsCopy';

export default function SavedSectionNavigation({ preferenceKey, sections, label, locale }) {
  const { preference, saveAccountSettings } = useWorkspace();
  const { pathname, search, hash, key } = useLocation();
  const t = workspaceSettingsCopy(locale);
  const request = new URLSearchParams(search).get('section');
  const explicit = sections.find(item => item.key === request || (!request && '#' + item.anchor === hash))?.key;
  const saved = preference?.settings?.[preferenceKey];
  const active = sections.find(item => item.key === (explicit || saved)) ?? sections[0];
  const anchor = active?.anchor;
  const restore = Boolean(explicit || saved);
  const seen = useRef(null);
  const action = useSettingsAction();
  const revision = preference?.revision;
  useEffect(() => {
    if (anchor && restore) document.getElementById(anchor)?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [anchor, key, restore]);

  useEffect(() => {
    if (!explicit || explicit === saved || seen.current === key || !Number.isInteger(revision)) return;
    seen.current = key;
    void action.run({ [preferenceKey]: explicit }, revision, saveAccountSettings);
  }, [explicit, key, preferenceKey, revision, saved, saveAccountSettings]);

  function to(item) {
    const params = new URLSearchParams(search);
    params.set('section', item.key);
    return pathname + '?' + params + '#' + item.anchor;
  }

  return <div className="grid gap-2">
    <nav className="settings-index" aria-label={label}>
      {sections.map(item => <Link key={item.key} to={to(item)} preventScrollReset
        aria-current={item.key === active?.key ? 'location' : undefined}>{item.label}</Link>)}
    </nav>
    {explicit && explicit !== saved && ['conflict', 'failed'].includes(action.status) && <p role="status" className="v-muted text-sm">
      {t('This section could not be saved.')} <button type="button" className="v-button" disabled={action.pending}
        onClick={() => action.run({ [preferenceKey]: explicit }, revision, saveAccountSettings)}>{t('Retry')}</button>
    </p>}
  </div>;
}

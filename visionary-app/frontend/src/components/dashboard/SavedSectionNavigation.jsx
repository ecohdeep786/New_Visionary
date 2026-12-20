import { useEffect, useRef, useState, useId } from 'react';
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
  const restore = Boolean(explicit || saved && active !== sections[0] && active?.key === saved);
  const [open, setOpen] = useState(false);
  const indexId = useId();
  const grouped = sections.some(item => item.icon);
  const storable = active?.persist !== false;
  const seen = useRef(null);
  const action = useSettingsAction();
  const revision = preference?.revision;
  useEffect(() => {
    if (!anchor || !restore) return;
    const target = document.getElementById(anchor);
    // Restore the saved scroll position without taking keyboard focus on load.
    // An explicit section link, including Back/Forward, also moves focus.
    if (explicit) target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [anchor, key, restore, explicit]);

  useEffect(() => {
    // A fast second selection should use the revision read back by the first.
    if (!storable || action.pending || !explicit || explicit === saved || seen.current === key || !Number.isInteger(revision)) return;
    seen.current = key;
    void action.run({ [preferenceKey]: explicit }, revision, saveAccountSettings);
  }, [action.pending, explicit, key, preferenceKey, revision, saved, saveAccountSettings, storable]);

  function to(item) {
    const params = new URLSearchParams(search);
    params.set('section', item.key);
    return pathname + '?' + params + '#' + item.anchor;
  }

  return <div className={grouped ? 'settings-jump' : 'grid gap-2'}>
    {grouped && <button type="button" className="settings-jump-trigger" aria-expanded={open}
      aria-controls={indexId} onClick={() => setOpen(value => !value)}>{label}
      <span aria-hidden="true" />
    </button>}
    <nav id={indexId} className="settings-index" data-expanded={open || undefined} aria-label={label} aria-busy={action.pending}>
      {sections.map(item => <Link key={item.key} to={to(item)} preventScrollReset onClick={() => setOpen(false)}
        aria-current={item.key === active?.key ? 'location' : undefined}>
        {item.icon && <span className="settings-symbol" data-section={item.key} aria-hidden="true">
          <item.icon size={20} strokeWidth={1.9} />
        </span>}
        {item.label}
      </Link>)}
    </nav>
    {storable && explicit && explicit !== saved && ['conflict', 'failed'].includes(action.status) && <p role="status" className="v-muted text-sm">
      {t('This section could not be saved.')} <button type="button" className="v-button" disabled={action.pending}
        onClick={() => action.run({ [preferenceKey]: explicit }, revision, saveAccountSettings)}>{t('Retry')}</button>
    </p>}
  </div>;
}

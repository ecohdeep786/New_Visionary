import { useEffect, useRef, useState, useId } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useSettingsAction } from '@/hooks/useSettingsAction';
import { workspaceSettingsCopy } from '@/lib/workspaceSettingsCopy';

// The URL is the requested destination, not necessarily the section still
// on screen. Track the scroll pane without persisting incidental scrolls.
function useVisibleSection(sections, key, requested) {
  const [visible, setVisible] = useState(null);
  const anchors = sections.map(item => item.anchor).join(' ');
  useEffect(() => {
    const main = document.getElementById('main');
    if (!main) return;
    const targets = anchors.split(' ').map(id => document.getElementById(id)).filter(Boolean);
    if (!targets.length) return;
    let frame;
    let focusPending = true;
    let focusPosition = null;
    function update() {
      // Focus and scrollIntoView run together for a section link. Remember the
      // settled position so ordinary scrolling can move the highlight even
      // while the previously focused section is still partly on screen.
      if (focusPending) focusPosition = main.scrollTop;
      else if (focusPosition !== main.scrollTop) focusPosition = null;
      focusPending = false;
      const bounds = main.getBoundingClientRect();
      const row = bounds.top + Math.min(80, bounds.height * .15);
      const entries = targets.map(node => ({ node, rect: node.getBoundingClientRect() }))
        .filter(({ rect }) => rect.bottom > bounds.top && rect.top < bounds.bottom);
      const focused = focusPosition === null ? null : entries.find(({ node }) => node.contains(document.activeElement));
      const atEnd = main.scrollTop > 0 && main.scrollTop + main.clientHeight >= main.scrollHeight - 2;
      const current = atEnd ? entries.at(-1) : entries.find(({ rect }) => rect.bottom > row);
      const target = focused ?? current ?? entries[0];
      const id = target?.node.id;
      setVisible(previous => previous?.key === key && previous.id === id ? previous : { key, id });
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    }
    function onFocus() {
      focusPending = true;
      schedule();
    }
    const observer = new ResizeObserver(schedule);
    targets.forEach(node => observer.observe(node));
    observer.observe(main);
    main.addEventListener('scroll', schedule, { passive: true });
    main.addEventListener('focusin', onFocus);
    schedule();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      main.removeEventListener('scroll', schedule);
      main.removeEventListener('focusin', onFocus);
    };
  }, [anchors, key]);
  return visible?.key === key && visible.id ? visible.id : requested;
}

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
  const storable = Boolean(preference?.settings) && active?.persist !== false;
  const visible = useVisibleSection(sections, key, anchor);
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
        aria-current={item.anchor === visible ? 'location' : undefined}>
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

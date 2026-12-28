import { useId, useRef, useState } from 'react';
import { CalendarClock, X } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { grantInstant, grantTimeLabel, grantTimeLimits, localGrantTime, suggestedGrantTime } from '@/lib/fileGrantExpiry';
import '@/styles/file-grant-expiry.css';

const dateProblem = 'Choose a future time within 365 days.';

// Link deadlines use the same absolute instant validation as direct grants,
// but can also be turned off with one action (null means never expires).
export function FileLinkExpiryField({ t, locale, busy, value, onChange, id }) {
  const enabled = value !== null;
  const deadline = grantInstant(value);
  const invalid = enabled && deadline === undefined;
  return <div className="file-grant-field">
    {!enabled ? <button type="button" className="file-grant-trigger" disabled={busy} id={id + '-add'}
      onClick={() => onChange(suggestedGrantTime())}>
      <CalendarClock size={16} aria-hidden="true" />{t('Add expiration')}
    </button> : <>
      <label htmlFor={id}>{t('Link expires')}</label>
      <div className="file-grant-input">
        <input id={id} type="datetime-local" className="v-field" disabled={busy} required
          value={value} {...grantTimeLimits()} onChange={event => onChange(event.target.value)}
          aria-invalid={invalid} aria-describedby={id + '-hint'} />
        <button type="button" className="file-grant-icon" disabled={busy} onClick={() => onChange(null)}
          aria-label={t('Never expires')} title={t('Never expires')}><X size={16} aria-hidden="true" /></button>
      </div>
      <p id={id + '-hint'} className={invalid ? 'files-dialog-error' : 'files-muted'} aria-live="polite">
        {invalid ? t(dateProblem) : t('Expires {date}', { date: grantTimeLabel(deadline, locale) })}
      </p>
    </>}
  </div>;
}

export function FileGrantField({ t, locale, busy, value, onChange, id }) {
  const enabled = value !== null;
  const deadline = grantInstant(value);
  const invalid = enabled && deadline === undefined;
  function toggle() {
    onChange(enabled ? null : suggestedGrantTime());
    requestAnimationFrame(() => document.getElementById(enabled ? id + '-add' : id)?.focus());
  }
  return <div className="file-grant-field">
    {!enabled ? <button type="button" className="file-grant-trigger" disabled={busy} id={id + '-add'}
      onClick={toggle}>
      <CalendarClock size={16} aria-hidden="true" />{t('Add expiration')}
    </button> : <>
      <label htmlFor={id}>{t('Direct access expires')}</label>
      <div className="file-grant-input">
        <input id={id} type="datetime-local" className="v-field" disabled={busy} required
          value={value} {...grantTimeLimits()} onChange={event => onChange(event.target.value)}
          aria-invalid={invalid} aria-describedby={id + '-hint'} />
        <button type="button" className="file-grant-icon" disabled={busy} onClick={toggle}
          aria-label={t('Remove expiration')} title={t('Remove expiration')}><X size={16} aria-hidden="true" /></button>
      </div>
      <p id={id + '-hint'} className={invalid ? 'files-dialog-error' : 'files-muted'} aria-live="polite">
        {invalid ? t(dateProblem) : t('Expires {date}', { date: grantTimeLabel(deadline, locale) })}
      </p>
    </>}
  </div>;
}

export function FileGrantEditor({ t, locale, busy, share, onSave }) {
  const id = useId();
  const trigger = useRef(null);
  // Keep the original values while the list refreshes. The service rejects a
  // stale edit instead of silently replacing another manager's latest change.
  const [editor, setEditor] = useState(null);
  const deadline = editor ? grantInstant(editor.value) : undefined;
  const label = t('Expiration for {email}', { email: share.recipientEmail });
  function close() {
    setEditor(null);
    requestAnimationFrame(() => trigger.current?.focus());
  }
  function open() {
    const value = share.expiresAt && !share.expired ? localGrantTime(share.expiresAt) : suggestedGrantTime();
    setEditor({ share, value });
    requestAnimationFrame(() => document.getElementById(id + '-date')?.focus());
  }
  async function apply() {
    if (busy || deadline === undefined) return;
    const saved = await onSave(editor.share, deadline);
    if (saved) close();
  }
  return <>
    <button ref={trigger} type="button" className="file-grant-icon" aria-expanded={Boolean(editor)}
      aria-label={label} title={label} disabled={busy || (!share.active && !share.expired)}
      aria-controls={editor ? id : undefined} onClick={editor ? close : open}>
      <CalendarClock size={17} aria-hidden="true" />
    </button>
    {editor && <section className="file-grant-editor" aria-label={label} id={id}
      onKeyDown={event => {
        if (!busy && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
      }}>
      <FileGrantField t={t} locale={locale} busy={busy} value={editor.value} id={id + '-date'}
        onChange={value => setEditor({ ...editor, value })} />
      {deadline === null && <strong>{t('Never expires')}</strong>}
      <p className="files-muted">{t('Other access through folders or links stays in place.')}</p>
      <div className="file-grant-actions">
        <ProductAction variant="quiet" disabled={busy} onClick={close}>{t('Cancel')}</ProductAction>
        <ProductAction variant="primary" disabled={busy || deadline === undefined || deadline === editor.share.expiresAt ||
          (editor.share.expiresAt && editor.value === localGrantTime(editor.share.expiresAt))}
          onClick={apply}>{t(editor.share.expired ? 'Renew access' : 'Save')}</ProductAction>
      </div>
    </section>}
  </>;
}

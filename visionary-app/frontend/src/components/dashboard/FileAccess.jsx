import { useState } from 'react';
import { Check, ChevronRight, Folder, Link2, LockKeyhole, Pencil, UserRound } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { grantTimeLabel } from '@/lib/fileGrantExpiry';
import { FileGrantEditor } from './FileGrantExpiry';

export const roleName = role => ({
  viewer: 'Can view', commenter: 'Can comment', editor: 'Can edit', owner: 'Owner',
})[role] || 'Can view';

export function FileRole({ t, ...props }) {
  return <select className="v-field" {...props}>
    {['viewer', 'commenter', 'editor'].map(role => <option key={role} value={role}>{t(roleName(role))}</option>)}
  </select>;
}

export function FileRequests({ t, requests, busy, onResolve }) {
  return <section className="file-requests">
    <h3>{t('Access requests')}</h3>
    <ul className="files-share-list">{requests.map(request => <li key={request.id}>
      <div><strong dir="auto">{request.recipientEmail}</strong><span>{t(roleName(request.capability))}</span></div>
      <ProductAction disabled={busy} variant="quiet" onClick={() => onResolve(request, 'deny')}>{t('Deny')}</ProductAction>
      <ProductAction disabled={busy} variant="secondary" onClick={() => onResolve(request, 'approve')}>{t('Approve')}</ProductAction>
    </li>)}</ul>
  </section>;
}

export function FilePeople({ t, locale, shares, requests, busy, onRole, onExpiry, onRemove, onResolve, onSource }) {
  return <>
    {requests.length > 0 && <FileRequests t={t} requests={requests} busy={busy} onResolve={onResolve} />}
    <h3>{t('People with access')}</h3>
    {shares.length ? <ul className="files-share-list">
      {shares.map(share => {
        const editable = !share.inherited && !share.viaLink;
        const Source = share.inherited ? Folder : share.viaLink ? Link2 : UserRound;
        return <li key={share.id}>
          <Source size={17} aria-hidden="true" />
          <div><strong dir="auto">{share.recipientEmail}</strong>
            <span>{share.expired ? t('Expired') : share.active === false ? t('Access suspended') : share.viaLink ? t('Via link') : share.inherited ? t('Inherited access') : t('Direct access')}
              {share.active !== false && (!editable || share.effectiveCapability !== share.capability) &&
                ' · ' + t(roleName(share.effectiveCapability || share.capability))}</span>
            {share.expiresAt && <span><time dateTime={share.expiresAt}>{share.expired
              ? grantTimeLabel(share.expiresAt, locale) : t('Expires {date}', { date: grantTimeLabel(share.expiresAt, locale) })}</time></span>}
            {share.expired && share.effectiveCapability && <span>{t('Other access · {role}', {
              role: t(roleName(share.effectiveCapability)),
            })}</span>}
          </div>
          {editable && <>
            <FileRole t={t} aria-label={t('Access for {email}', { email: share.recipientEmail })}
              value={share.capability} disabled={busy || share.active === false} onChange={event => onRole(share, event.target.value)} />
            <ProductAction variant="quiet" disabled={busy} onClick={() => onRemove(share)}>{t('Remove access')}</ProductAction>
            {onExpiry && <FileGrantEditor t={t} locale={locale} share={share} busy={busy} onSave={onExpiry} />}
          </>}
          {share.inherited && <ProductAction variant="quiet" disabled={busy} onClick={() => onSource(share)}>
            {share.sourceName || t('Open folder')}<ChevronRight size={16} aria-hidden="true" />
          </ProductAction>}
        </li>;
      })}
    </ul> : <p className="files-muted">{t('No individual grants yet.')}</p>}
  </>;
}

export function FileAccessRequest({ id, client, t, online, role = 'viewer' }) {
  const [requested, setRequested] = useState(role);
  const [state, setState] = useState('');
  async function send() {
    setState('sending');
    try {
      const receipt = await client.requestAccess(id, requested);
      setState(receipt?.received ? 'received' : 'error');
    } catch { setState('error'); }
  }
  return <div className="file-request">
    {state === 'received' ? <p role="status"><Check size={16} aria-hidden="true" /> {t('Request received. Try opening the file again later.')}</p> : <>
      <FileRole t={t} aria-label={t('Requested access')} disabled={state === 'sending'} value={requested} onChange={event => setRequested(event.target.value)} />
      <ProductAction disabled={!online} busy={state === 'sending'} onClick={send}>{t('Request access')}</ProductAction>
      {state === 'error' && <p role="alert">{t('Your changes could not be saved. Try again.')}</p>}
    </>}
  </div>;
}

export function FileInformation({ client, drafts, detail, onSaved, onLocation, t, locale, online }) {
  const { item, capabilities, accessSource, breadcrumbs = [] } = detail;
  const [editing, setEditing] = useState(() => capabilities.edit ? drafts.get(item.id) ?? null : null);
  const draft = capabilities.edit ? editing?.text ?? null : null;
  const changed = editing && editing.base !== (item.description || '');
  function setDraft(text, base = editing?.base ?? (item.description || '')) {
    const next = text === null ? null : { text, base };
    if (next) drafts.set(item.id, next);
    else drafts.delete(item.id);
    setEditing(next);
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const parent = breadcrumbs.filter(crumb => crumb.id !== item.id).at(-1);
  const Source = accessSource?.kind === 'folder' ? Folder : accessSource?.viaLink ? Link2 : LockKeyhole;
  async function save(event) {
    event.preventDefault();
    if (changed || !online || !capabilities.edit || busy) return;
    setBusy(true);
    setError(false);
    try {
      await client.describe(item.id, draft.trim(), undefined, editing.base);
      await onSaved(item.id);
      setDraft(null);
    } catch (reason) {
      if (reason?.code === 'description_changed') await onSaved(item.id);
      setError(true);
    }
    finally { setBusy(false); }
  }
  return <section className="file-information">
    <div className="file-role"><Source size={17} aria-hidden="true" />
      <span>{t(roleName(item.capability))}{accessSource?.kind === 'folder' ? ' · ' + t('Via {folder}', { folder: accessSource.name })
        : accessSource?.viaLink ? ' · ' + t('Via link') : ''}
        {accessSource?.expiresAt && ' · ' + t('Expires {date}', { date: grantTimeLabel(accessSource.expiresAt, locale) })}</span>
    </div>
    {!item.trashedAt && <button className="file-location" type="button" onClick={() => onLocation(item, parent?.id)}>
      <Folder size={17} aria-hidden="true" /><span dir="auto">{parent?.name || t(item.shared ? 'Shared with me' : 'My files')}</span>
      <ChevronRight size={16} aria-hidden="true" />
    </button>}
    {draft === null && (item.description || capabilities.edit) && <div className="file-description">
      <div><h3>{t('Description')}</h3>
        {capabilities.edit && <button type="button" className="files-icon-button" onClick={() => setDraft(item.description || '')} aria-label={t('Edit description')}>
          <Pencil size={16} aria-hidden="true" />
        </button>}
      </div>
      {item.description && <p dir="auto">{item.description}</p>}
    </div>}
    {draft !== null && capabilities.edit && <form className="file-description" onSubmit={save}>
      <label>{t('Description')}
        <textarea className="v-field" autoFocus rows={3} dir="auto" maxLength={1000} disabled={busy} value={draft} onChange={event => setDraft(event.target.value)} />
      </label>
      {changed ? <section role="alert">
        <p>{t('The saved description changed. Review it before saving your draft.')}</p>
        <p dir="auto">{item.description || t('No description')}</p>
        <ProductAction variant="quiet" onClick={() => { setDraft(draft, item.description || ''); setError(false); }}>{t('Keep my draft')}</ProductAction>
      </section> : error && <p role="alert">{t('Your changes could not be saved. Try again.')}</p>}
      <div>
        <ProductAction disabled={busy} variant="quiet" type="button" onClick={() => setDraft(null)}>{t('Cancel')}</ProductAction>
        <ProductAction busy={busy} disabled={!online || Boolean(changed)} type="submit">{t('Save')}</ProductAction>
      </div>
    </form>}
  </section>;
}

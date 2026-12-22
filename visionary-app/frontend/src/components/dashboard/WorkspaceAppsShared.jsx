import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, Check, CheckCircle2, Copy, History, Link2, LoaderCircle, MessageSquare, Plus, RotateCcw, Search, Send, Share2, X,
} from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { useWorkspace } from '@/hooks/useWorkspace';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { filePickerSources, pickerPageResults } from '@/lib/filePickerSources';
import { DeviceImportError } from '@/lib/deviceImport';
import { deviceImportCopy } from '@/lib/deviceImportCopy';
import { editorReturnKey } from '@/lib/homeActivity';
import { nativeLabels } from '@/lib/recentAppWork';
import { workspaceFilesCopy } from '@/lib/workspaceFilesCopy';
import { grantInstant, grantTimeLabel } from '@/lib/fileGrantExpiry';
import { FileGrantEditor, FileGrantField } from './FileGrantExpiry';
import '@/styles/workspace-files.css';

export function formatWhen(value, locale = 'en') {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function useNativeItem(client, queryRoot, itemId) {
  const { ctx } = useWorkspace();
  const lastOpen = useRef(null);
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...queryRoot, 'apps', 'item', itemId],
    enabled: Boolean(itemId),
    retry: false,
    queryFn: ({ signal }) => client.detail(itemId, signal),
  });
  // Older services only report modification times. Keep a single in-memory
  // return point once an editor is ready, even on a cache hit. Home rechecks access.
  const item = query.data?.item;
  useEffect(() => {
    if (!ctx?.role || !ctx.personId || !ctx.workspaceId || queryRoot[1] !== ctx.personId ||
      queryRoot[3] !== ctx.workspaceId || !query.isSuccess || query.isPlaceholderData ||
      query.isFetching || query.isPaused ||
      !itemId || item?.id !== itemId || item.trashedAt) return;
    const key = editorReturnKey(ctx);
    if (lastOpen.current?.id === itemId && lastOpen.current.scope === key.at(-1)) return;
    lastOpen.current = { id: itemId, scope: key.at(-1) };
    queryClient.setQueryData(key, { id: itemId, at: new Date().toISOString() });
  }, [ctx, queryRoot, queryClient, itemId, item, query.isSuccess, query.isPlaceholderData, query.isFetching, query.isPaused]);
  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps'] });
  };
  return { query, invalidate, queryClient };
}

export function NativeAppLibrary({ app, title, Icon, t, client, queryRoot, locale, templates = [], description, extraActions = null }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState('');
  const [templateId, setTemplateId] = useState('blank');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const listQuery = useQuery({
    queryKey: [...queryRoot, 'apps', app, 'list'],
    retry: false,
    queryFn: ({ signal }) => client.appList(app, {}, signal),
  });
  const items = (listQuery.data?.items || []).filter(item => !search.trim() || item.name.toLowerCase().includes(search.trim().toLowerCase()));
  const allTemplates = [{ id: 'blank', label: t('Blank'), description: t('Start with an empty canvas'), content: null }, ...templates];
  function openCreate() {
    setName(`${t('Untitled')} ${title}`); setTemplateId('blank'); setError(''); setDialogOpen(true);
  }
  async function create(event) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true); setError('');
    try {
      const template = allTemplates.find(row => row.id === templateId) || allTemplates[0];
      const content = typeof template.content === 'function' ? template.content(name.trim()) : template.content;
      const created = await client.appCreate(app, name.trim(), content ?? null);
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps'] });
      setDialogOpen(false);
      navigate('?item=' + encodeURIComponent(created.item.id));
    } catch (cause) { setError(cause?.message || t('Could not create item. Try again.')); }
    finally { setBusy(false); }
  }
  return <div className="v-page v-apps-page v-apps-library" lang={locale}>
    <header className="apps-library-header">
      <div className="apps-library-title">
        <span className="apps-app-icon" aria-hidden="true"><Icon size={24} strokeWidth={1.75} /></span>
        <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
      </div>
      <div className="apps-library-actions">
        <label className="apps-search">
          <Search size={17} strokeWidth={1.75} aria-hidden="true" />
          <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={t('Search {app}', { app: title })} aria-label={t('Search {app}', { app: title })} />
        </label>
        {extraActions}
        <ProductAction variant="primary" onClick={openCreate}><Plus size={17} aria-hidden="true" />{t('New')}</ProductAction>
      </div>
    </header>
    {listQuery.isPending && <div className="apps-library-state" role="status"><LoaderCircle className="apps-spin" size={20} aria-hidden="true" />{t('Loading…')}</div>}
    {listQuery.isError && <div className="apps-library-state" role="alert">
      <p>{listQuery.error?.message || t('Could not load items.')}</p>
      <ProductAction onClick={() => listQuery.refetch()}>{t('Try again')}</ProductAction>
    </div>}
    {!listQuery.isPending && !listQuery.isError && items.length === 0 && <div className="apps-library-empty">
      <span className="apps-empty-icon" aria-hidden="true"><Icon size={30} strokeWidth={1.6} /></span>
      <h2>{search ? t('No results') : t('No items yet')}</h2>
      <p>{search ? t('Try a different search.') : t('Create your first {app} to get started.', { app: title.toLowerCase() })}</p>
      {!search && <ProductAction variant="primary" onClick={openCreate}><Plus size={17} aria-hidden="true" />{t('New')}</ProductAction>}
    </div>}
    {!listQuery.isPending && !listQuery.isError && items.length > 0 && <ul className="apps-card-grid" aria-label={title}>
      {items.map(item => <li key={item.id}>
        <button type="button" className="apps-card" onClick={() => navigate('?item=' + encodeURIComponent(item.id))}>
          <span className="apps-card-icon" aria-hidden="true"><Icon size={22} strokeWidth={1.75} /></span>
          <span className="apps-card-copy">
            <strong dir="auto">{item.name}</strong>
            <span>{t('Edited {when}', { when: formatWhen(item.updatedAt, locale) })}{item.shared ? ` · ${t('Shared')}` : ''}</span>
          </span>
        </button>
      </li>)}
    </ul>}
    <Dialog open={dialogOpen} onOpenChange={open => { if (!busy) setDialogOpen(open); }}>
      <DialogContent className="files-dialog apps-new-dialog">
        <DialogHeader><DialogTitle>{t('New {app}', { app: title })}</DialogTitle><DialogDescription>{t('Name it and choose a starting point.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={create}>
          <label htmlFor="apps-new-name">{t('Name')}</label>
          <input id="apps-new-name" autoFocus className="v-field" maxLength={180} value={name} onChange={event => setName(event.target.value)} required />
          {allTemplates.length > 1 && <div className="apps-template-list" role="radiogroup" aria-label={t('Template')}>
            {allTemplates.map(template => <label key={template.id} className="apps-template-option" data-selected={templateId === template.id || undefined}>
              <input type="radio" name="apps-template" value={template.id} checked={templateId === template.id} onChange={() => setTemplateId(template.id)} />
              <span><strong>{template.label}</strong>{template.description && <em>{template.description}</em>}</span>
            </label>)}
          </div>}
          {error && <p className="files-dialog-error" role="alert">{error}</p>}
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" type="button" disabled={busy} onClick={() => setDialogOpen(false)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit" busy={busy} disabled={!name.trim()}>{t('Create')}</ProductAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}

export function FilesPickerDialog({ open, ...props }) {
  return <Dialog open={open} onOpenChange={props.onOpenChange}>
    {open && <FilePickerContent key={JSON.stringify([props.accountId, props.workspaceId, props.importText])} {...props} />}
  </Dialog>;
}

function FilePickerContent({ onOpenChange, onPick, t, workspaceId, accountId, filter = null, title, kinds = ['file'], importText = false }) {
  const locale = useWorkspace().ctx?.locale || 'en';
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const pending = useRef(null);
  useEffect(() => () => pending.current?.abort(), []);
  const acceptsNative = kinds.some(kind => kind !== 'file');
  const allowedKinds = useMemo(() => new Set(kinds), [kinds]);
  const list = useInfiniteQuery({
    queryKey: ['apps-file-picker', accountId, workspaceId, acceptsNative ? 'all' : 'file', importText],
    enabled: Boolean(accountId && workspaceId), gcTime: 0, staleTime: 0, retry: false, refetchOnWindowFocus: false,
    initialPageParam: null,
    getNextPageParam: (_, pages) => pickerPageResults(pages)?.nextCursor || undefined,
    queryFn: async ({ signal, pageParam }) => {
      const scope = { getAccountId: () => accountId, workspaceId };
      const page = await createWorkspaceFilesClient(scope).list({
        view: importText ? 'home' : 'my', owner: importText ? 'me' : undefined,
        type: acceptsNative ? 'all' : 'file', sort: 'updated', after: pageParam,
      }, signal);
      const source = await filePickerSources({ page, apps: createWorkspaceAppsClient(scope),
        workspaceId, accountId, acceptsNative, importText }, signal);
      return { ...source, nextCursor: ['copy', 'original'].includes(source.mode) ? page.nextCursor : null };
    },
  });
  const result = list.isSuccess ? pickerPageResults(list.data.pages) : null;
  const invalid = list.isError || (list.isSuccess && !result);
  const blocked = busy || list.isFetching || failure === 'uncertain';
  const files = (result?.items || []).filter(item => allowedKinds.has(item.kind) && (!filter || filter(item)) && (!query.trim() || item.name.toLowerCase().includes(query.trim().toLowerCase())));
  const copy = result?.mode === 'copy';
  const device = result?.mode === 'device';
  const native = result?.mode === 'native';
  const description = device ? t('Files on this computer cannot be linked here. To save a copy, choose Download in Visionary File.')
    : native ? t('Files on this computer cannot be linked here. Choose an item from your online workspace.')
      : copy ? t('The original stays on this computer. Importing saves a separate copy in your online workspace.')
        : t('Only files you can open in this workspace are shown.');
  async function pick(file) {
    if (blocked || pending.current || !files.includes(file)) return;
    if (!importText) { onPick(file); onOpenChange(false); return; }
    const request = pending.current = new AbortController();
    setBusy(true);
    setFailure('');
    try {
      await onPick(file, { computer: copy, signal: request.signal });
      if (!request.signal.aborted) onOpenChange(false);
    } catch (error) {
      if (!request.signal.aborted) setFailure(error instanceof DeviceImportError ? error.message : 'failed');
    } finally {
      if (!request.signal.aborted) { pending.current = null; setBusy(false); }
    }
  }
  function refresh() {
    setFailure('');
    setSelected(null);
    void list.refetch();
  }
  return <DialogContent className="files-dialog apps-picker-dialog" lang={locale}>
      <DialogHeader><DialogTitle>{title || t('Choose from Files')}</DialogTitle><DialogDescription aria-live="polite">{description}</DialogDescription></DialogHeader>
      {!device && <label className="apps-search"><Search size={16} aria-hidden="true" /><input type="search" value={query} readOnly={busy || failure === 'uncertain'}
        onChange={event => { setQuery(event.target.value); setSelected(null); setFailure(''); }} placeholder={t('Search Files')} aria-label={t('Search Files')} /></label>}
      {(list.isPending || list.isFetching) && <p className="apps-muted" role="status">{t('Loading…')}</p>}
      {invalid && <p className="files-dialog-error" role="alert">{t('Files could not be loaded.')}</p>}
      {result?.partial && <p className="apps-muted" role="status">{t('Some workspace items could not be loaded.')}</p>}
      {result && !device && !files.length && !list.isFetching && <p className="apps-muted" role="status">
        {list.hasNextPage ? t('Load more files to continue searching.') : t('No matching files.')}
      </p>}
      {!!files.length && <ul className="apps-picker-list">
        {files.map(file => <li key={file.id}>
          <button type="button" disabled={blocked} aria-pressed={copy ? selected === file : undefined}
            onClick={() => { if (copy) { setSelected(selected === file ? null : file); setFailure(''); } else void pick(file); }}>
            <strong dir="auto">{copy && selected === file && <Check size={16} aria-hidden="true" />}{file.name}</strong>
            <span>{file.mimeType || t(nativeLabels[file.kind] || 'File')} · {formatWhen(file.updatedAt, locale)}</span>
          </button>
        </li>)}
      </ul>}
      {result && list.hasNextPage && <ProductAction variant="quiet" disabled={blocked}
        onClick={() => void list.fetchNextPage({ cancelRefetch: false })}>{t('Load more')}</ProductAction>}
      {busy && <p className="apps-muted" role="status">{t('Importing…')}</p>}
      {failure && <p className="files-dialog-error" role="alert">{failure === 'unreadable'
        ? t('The selected version could not be verified. Refresh files and choose a version again.')
        : deviceImportCopy(locale)[failure] || t('Import failed.')}</p>}
      {(invalid || failure === 'unreadable' || failure === 'denied') &&
        <ProductAction variant="quiet" disabled={blocked} onClick={refresh}>{t('Refresh files')}</ProductAction>}
      <DialogFooter className="files-dialog-actions">
        <ProductAction variant="quiet" onClick={() => onOpenChange(false)}>{t('Close')}</ProductAction>
        {copy && <ProductAction variant="primary" busy={busy} disabled={blocked || !files.includes(selected)} onClick={() => void pick(selected)}>{t('Import copy')}</ProductAction>}
      </DialogFooter>
    </DialogContent>;
}

export function EditorHeader({ item, t, onBack, onShare, onHistory, onComments, saveState = 'saved', saveLabel, titleEditor = null, children }) {
  return <header className="apps-editor-head">
    <div className="apps-editor-head-left">
      <button type="button" className="apps-back" onClick={onBack} aria-label={t('Back to list')}><ArrowLeft size={19} aria-hidden="true" /></button>
      <div className="apps-editor-title">
        {titleEditor || <h1 dir="auto">{item?.name || t('Loading…')}</h1>}
        <span data-state={saveState} role="status">{saveLabel || t(saveState === 'saved' ? 'Saved' : saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Saving failed' : 'Unsaved changes')}</span>
      </div>
    </div>
    <div className="apps-editor-head-actions">
      {children}
      {onComments && <ProductAction variant="quiet" onClick={onComments}><MessageSquare size={16} aria-hidden="true" />{t('Comments')}</ProductAction>}
      {onHistory && <ProductAction variant="quiet" onClick={onHistory}><History size={16} aria-hidden="true" />{t('Version history')}</ProductAction>}
      {onShare && <ProductAction variant="secondary" onClick={onShare}><Share2 size={16} aria-hidden="true" />{t('Share')}</ProductAction>}
    </div>
  </header>;
}

export function ResourceShareDialog({ open, onOpenChange, item, workspaceId, accountId, t, locale }) {
  const filesClient = useMemo(() => createWorkspaceFilesClient({ getAccountId: () => accountId, workspaceId }), [accountId, workspaceId]);
  const fileText = workspaceFilesCopy(locale);
  const roleLabel = role => fileText(({ editor: 'Can edit', commenter: 'Can comment', viewer: 'Can view' })[role] || 'Can view');
  const [email, setEmail] = useState('');
  const [recipientExpiry, setRecipientExpiry] = useState(null);
  const [capability, setCapability] = useState('viewer');
  const [linkCapability, setLinkCapability] = useState('viewer');
  const [linkExpiry, setLinkExpiry] = useState('never');
  const [linkUrl, setLinkUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const sharesQuery = useQuery({
    queryKey: ['apps-share', accountId, workspaceId, item?.id, 'shares'], enabled: Boolean(open && item?.id), retry: false,
    refetchInterval: query => query.state.data?.shares?.some(row => row.expiresAt && row.active) ? 10000 : false,
    queryFn: ({ signal }) => filesClient.shares(item.id, signal),
  });
  const linksQuery = useQuery({
    queryKey: ['apps-share', accountId, workspaceId, item?.id, 'links'], enabled: Boolean(open && item?.id), retry: false,
    queryFn: ({ signal }) => filesClient.links(item.id, signal),
  });
  useEffect(() => { if (open) { setEmail(''); setRecipientExpiry(null); setCapability('viewer'); setLinkUrl(''); setError(''); setNotice(''); } }, [open, item?.id]);
  const refresh = () => { void sharesQuery.refetch(); void linksQuery.refetch(); };
  function permissionError(cause) {
    if (cause?.code === 'recipient_unavailable') return t('That account is not available.');
    if (cause?.code === 'share_changed') return fileText('This permission changed. Review the latest access.');
    if (cause?.code === 'invalid_share_expiry') return fileText('Choose a future time within 365 days.');
    return t('Share failed');
  }
  async function changeExpiry(share, expiresAt) {
    setBusy(true); setError(''); setNotice('');
    try {
      await filesClient.changeShare(item.id, share, { expiresAt });
      setNotice(t('Access updated'));
      return true;
    } catch (cause) {
      setError(permissionError(cause));
      return false;
    } finally { await sharesQuery.refetch(); setBusy(false); }
  }
  async function addPerson(event) {
    event.preventDefault(); if (!email.trim() || busy) return;
    const expiresAt = grantInstant(recipientExpiry);
    if (expiresAt === undefined) { document.getElementById('apps-recipient-expiry')?.focus(); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      await filesClient.addShare(item.id, email.trim(), capability, undefined, expiresAt ?? undefined);
      setEmail(''); setRecipientExpiry(null); refresh(); setNotice(t('Access updated'));
    } catch (cause) { setError(permissionError(cause)); }
    finally { setBusy(false); }
  }
  async function removeShare(shareId) {
    setBusy(true); setError('');
    try { await filesClient.revokeShare(item.id, shareId); refresh(); setNotice(t('Access removed')); }
    catch { setError(t('Share failed')); } finally { setBusy(false); }
  }
  async function createLink() {
    setBusy(true); setError('');
    try {
      const hours = linkExpiry === 'never' ? null : Number(linkExpiry);
      const result = await filesClient.createLink(item.id, linkCapability, hours);
      setLinkUrl(window.location.origin + result.url); refresh(); setNotice(t('Link created'));
    } catch (cause) { setError(cause?.message || t('Share failed')); } finally { setBusy(false); }
  }
  async function revokeLink(linkId) {
    setBusy(true); setError('');
    try { await filesClient.revokeLink(item.id, linkId); setLinkUrl(''); refresh(); setNotice(t('Link revoked')); }
    catch { setError(t('Share failed')); } finally { setBusy(false); }
  }
  async function copyLink() {
    try { await navigator.clipboard.writeText(linkUrl); setNotice(t('Link copied')); }
    catch { setError(t('Link could not be copied.')); }
  }
  return <Dialog open={open} onOpenChange={next => { if (!busy) onOpenChange(next); }}>
    <DialogContent className="files-dialog apps-share-dialog">
      <DialogHeader><DialogTitle>{t('Share')}</DialogTitle><DialogDescription>{item?.name}</DialogDescription></DialogHeader>
      <div className="files-share">
        <h3>{t('People with access')}</h3>
        {sharesQuery.isPending && <p className="files-muted" role="status">{t('Loading…')}</p>}
        {sharesQuery.isError ? <p className="files-dialog-error" role="alert">{t('Share failed')}</p>
          : sharesQuery.data?.shares?.length ? <ul className="files-share-list">
          {sharesQuery.data.shares.map(share => <li key={share.id}>
            <div>
              <strong dir="auto">{share.recipientEmail}</strong>
              <span>{share.expired ? fileText('Expired') : share.active === false ? fileText('Access suspended') : roleLabel(share.capability)}
                {share.viaLink && ' · ' + t('Via link')}{share.inherited && ' · ' + fileText('Inherited access')}</span>
              {share.expiresAt && <span><time dateTime={share.expiresAt}>{share.expired
                ? grantTimeLabel(share.expiresAt, locale)
                : fileText('Expires {date}', { date: grantTimeLabel(share.expiresAt, locale) })}</time></span>}
              {share.effectiveCapability && (share.active === false || share.effectiveCapability !== share.capability)
                && <span>{fileText('Other access · {role}', { role: roleLabel(share.effectiveCapability) })}</span>}
            </div>
            {!share.viaLink && !share.inherited && <>
              <ProductAction variant="quiet" disabled={busy} onClick={() => removeShare(share.id)}>{t('Remove access')}</ProductAction>
              {sharesQuery.data.canExpireDirectShares && <FileGrantEditor t={fileText} locale={locale}
                share={share} busy={busy} onSave={changeExpiry} />}
            </>}
          </li>)}
        </ul> : !sharesQuery.isPending && <p className="files-muted">{t('No one else has access yet.')}</p>}
        <section className="files-link-share" aria-labelledby="apps-link-title">
          <h3 id="apps-link-title"><Link2 size={16} aria-hidden="true" />{t('Link sharing')}</h3>
          {linksQuery.data?.links?.length > 0 && <ul className="files-link-list">
            {linksQuery.data.links.map(link => <li key={link.id} data-expired={link.expired || undefined}>
              <div><strong>{t(link.active ? 'Anyone with the link' : 'Expired')}</strong><span>{t(link.capability === 'editor' ? 'Can edit' : 'Can view')} · {link.expiresAt ? t('Expires {date}', { date: formatWhen(link.expiresAt, locale) }) : t('Never expires')}</span></div>
              <ProductAction variant="quiet" disabled={busy} onClick={() => revokeLink(link.id)}>{t(link.active ? 'Revoke link' : 'Remove link')}</ProductAction>
            </li>)}
          </ul>}
          <div className="files-link-controls">
            <select aria-label={t('Link access')} className="v-field" value={linkCapability} disabled={busy} onChange={event => setLinkCapability(event.target.value)}>
              <option value="viewer">{t('Can view')}</option><option value="editor">{t('Can edit')}</option>
            </select>
            <select aria-label={t('Link expiry')} className="v-field" value={linkExpiry} disabled={busy} onChange={event => setLinkExpiry(event.target.value)}>
              <option value="never">{t('Never expires')}</option><option value="24">{t('1 day')}</option><option value="168">{t('7 days')}</option><option value="720">{t('30 days')}</option>
            </select>
            <ProductAction variant="secondary" type="button" busy={busy} onClick={createLink}><Link2 size={16} aria-hidden="true" />{t('Create link')}</ProductAction>
          </div>
          {linkUrl && <div className="files-link-result">
            <input aria-label={t('Share link')} readOnly className="v-field" value={linkUrl} onFocus={event => event.target.select()} />
            <ProductAction variant="primary" type="button" onClick={copyLink}><Copy size={16} aria-hidden="true" />{t('Copy link')}</ProductAction>
          </div>}
          <p className="files-muted">{t('Only signed-in Visionary accounts can open this link.')}</p>
        </section>
        <form className="files-dialog-form files-share-form" onSubmit={addPerson}>
          <label htmlFor="apps-share-email">{t('Share with a person')}</label>
          <div className="files-share-row">
            <input id="apps-share-email" type="email" className="v-field" placeholder={t('Email address')} value={email} disabled={busy} onChange={event => setEmail(event.target.value)} required />
            <select aria-label={t('Access')} className="v-field" value={capability} disabled={busy} onChange={event => setCapability(event.target.value)}>
              <option value="viewer">{t('Can view')}</option><option value="editor">{t('Can edit')}</option>
            </select>
          </div>
          {(sharesQuery.data?.canExpireDirectShares || recipientExpiry !== null) &&
            <FileGrantField t={fileText} locale={locale} busy={busy} value={recipientExpiry}
              id="apps-recipient-expiry" onChange={value => { setRecipientExpiry(value); setError(''); }} />}
          {(error || notice) && <p className={error ? 'files-dialog-error' : 'files-muted'} role={error ? 'alert' : 'status'}>{error || notice}</p>}
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" type="button" disabled={busy} onClick={() => onOpenChange(false)}>{t('Close')}</ProductAction>
            <ProductAction variant="primary" type="submit" disabled={!email.trim()} busy={busy}>{t('Share')}</ProductAction>
          </DialogFooter>
        </form>
      </div>
    </DialogContent>
  </Dialog>;
}

export function CommentsPanel({ itemId, client, queryRoot, t, locale, currentUid, activeBlockId, onClose, defaultKind = 'comment', describeBlock = null, onAcceptSuggestion = null }) {
  const queryClient = useQueryClient();
  const [body, setBody] = useState('');
  const [kind, setKind] = useState(defaultKind === 'suggestion' ? 'suggestion' : 'comment');
  const [filter, setFilter] = useState('all');
  const [replyingTo, setReplyingTo] = useState(null);
  const [replyBody, setReplyBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [replyBusy, setReplyBusy] = useState(false);
  const [acceptingId, setAcceptingId] = useState(null);
  const [error, setError] = useState('');
  const queryKey = [...queryRoot, 'apps', 'comments', itemId];
  const query = useQuery({ queryKey, enabled: Boolean(itemId), retry: false, queryFn: ({ signal }) => client.comments(itemId, signal) });
  const comments = query.data?.comments || [];
  useEffect(() => { setKind(defaultKind === 'suggestion' ? 'suggestion' : 'comment'); }, [defaultKind]);
  const roots = comments.filter(comment => !comment.parentId);
  const repliesFor = id => comments.filter(comment => comment.parentId === id);
  const visible = roots.filter(comment => filter === 'all' || (filter === 'resolved' ? Boolean(comment.resolvedAt) : !comment.resolvedAt));
  async function add(event) {
    event.preventDefault(); if (!body.trim() || busy) return;
    setBusy(true); setError('');
    try { await client.addComment(itemId, { body: body.trim(), blockId: activeBlockId || null, kind, parentId: null }); setBody(''); await queryClient.invalidateQueries({ queryKey }); }
    catch (cause) { setError(cause?.message || t('Comment could not be saved.')); } finally { setBusy(false); }
  }
  async function toggleResolved(comment) {
    try { await client.resolveComment(comment.id, !comment.resolvedAt); await queryClient.invalidateQueries({ queryKey }); }
    catch { setError(t('Comment could not be updated.')); }
  }
  async function submitReply(event, parent) {
    event.preventDefault(); if (!replyBody.trim() || replyBusy) return;
    setReplyBusy(true); setError('');
    try {
      await client.addComment(itemId, { body: replyBody.trim(), blockId: parent.blockId || activeBlockId || null, kind: 'comment', parentId: parent.id });
      setReplyBody(''); setReplyingTo(null); await queryClient.invalidateQueries({ queryKey });
    } catch (cause) { setError(cause?.message || t('Reply could not be saved.')); }
    finally { setReplyBusy(false); }
  }
  async function acceptSuggestion(comment) {
    if (!onAcceptSuggestion || acceptingId) return;
    setAcceptingId(comment.id); setError('');
    try { await onAcceptSuggestion(comment); await queryClient.invalidateQueries({ queryKey }); }
    catch (cause) { setError(cause?.message || t('Suggestion could not be applied.')); }
    finally { setAcceptingId(null); }
  }
  function renderComment(comment, reply = false) {
    const children = reply ? [] : repliesFor(comment.id);
    const blockText = describeBlock && comment.blockId ? describeBlock(comment.blockId) : '';
    return <li key={comment.id} data-resolved={comment.resolvedAt || undefined} data-kind={comment.kind || 'comment'} data-reply={reply || undefined}>
      <div className="apps-comment-meta">
        <strong>{comment.authorUid === currentUid ? t('You') : t('Collaborator')}</strong>
        <span>{comment.kind === 'suggestion' ? t('Suggestion') + ' · ' : ''}{formatWhen(comment.createdAt, locale)}</span>
      </div>
      {blockText && <span className="apps-comment-context">{blockText}</span>}
      <p>{comment.body}</p>
      <div className="apps-comment-actions">
        {!reply && (!comment.resolvedAt ? <button type="button" onClick={() => toggleResolved(comment)}><CheckCircle2 size={14} aria-hidden="true" />{t('Resolve')}</button>
          : <><span className="apps-resolved"><Check size={14} aria-hidden="true" />{t('Resolved')}</span><button type="button" onClick={() => toggleResolved(comment)}><RotateCcw size={14} aria-hidden="true" />{t('Reopen')}</button></>)}
        {!reply && comment.kind === 'suggestion' && !comment.resolvedAt && onAcceptSuggestion && <button type="button" disabled={acceptingId === comment.id} onClick={() => void acceptSuggestion(comment)}><Check size={14} aria-hidden="true" />{t('Accept')}</button>}
        {!reply && <button type="button" onClick={() => { setReplyingTo(replyingTo === comment.id ? null : comment.id); setReplyBody(''); }}><MessageSquare size={14} aria-hidden="true" />{t('Reply')}</button>}
      </div>
      {!reply && children.length > 0 && <ul className="apps-comment-replies" aria-label={t('Replies')}>
        {children.map(child => renderComment(child, true))}
      </ul>}
      {!reply && replyingTo === comment.id && <form className="apps-comment-reply-form" onSubmit={event => submitReply(event, comment)}>
        <label htmlFor={`apps-reply-${comment.id}`} className="sr-only">{t('Reply')}</label>
        <textarea id={`apps-reply-${comment.id}`} className="v-field" rows={2} maxLength={4000} value={replyBody} onChange={event => setReplyBody(event.target.value)} placeholder={t('Reply to this thread…')} />
        <div className="apps-comment-form-row">
          <button type="button" className="apps-comment-cancel" onClick={() => { setReplyingTo(null); setReplyBody(''); }}>{t('Cancel reply')}</button>
          <ProductAction variant="primary" type="submit" busy={replyBusy} disabled={!replyBody.trim()}>{t('Reply')}</ProductAction>
        </div>
      </form>}
    </li>;
  }
  return <aside className="apps-side-panel apps-comments" aria-label={t('Comments')}>
    <header><h2><MessageSquare size={17} aria-hidden="true" />{t('Comments')}</h2><button type="button" className="apps-icon-btn" onClick={onClose} aria-label={t('Close')}><X size={18} aria-hidden="true" /></button></header>
    <div className="apps-side-scroll">
      <div className="apps-comment-filters" role="group" aria-label={t('Filter comments')}>
        {[['all', 'All'], ['open', 'Open'], ['resolved', 'Resolved']].map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{t(label)}</button>)}
      </div>
      {query.isPending && <p className="apps-muted" role="status">{t('Loading…')}</p>}
      {query.isError && <p className="files-dialog-error" role="alert">{t('Comments could not be loaded.')}</p>}
      {!query.isPending && !comments.length && <p className="apps-muted">{t('No comments yet. Select text or add a note for collaborators.')}</p>}
      {!query.isPending && comments.length > 0 && !visible.length && <p className="apps-muted">{t('No comments match this filter.')}</p>}
      <ul className="apps-comment-list">
        {visible.map(comment => renderComment(comment))}
      </ul>
      <form className="apps-comment-form" onSubmit={add}>
        <label htmlFor="apps-comment-body" className="sr-only">{t('Add a comment')}</label>
        <textarea id="apps-comment-body" className="v-field" rows={3} maxLength={4000} value={body} onChange={event => setBody(event.target.value)}
          placeholder={kind === 'suggestion' ? t('Write the suggested replacement text…') : activeBlockId ? t('Comment on this block…') : t('Add a comment…')} />
        <div className="apps-comment-form-row">
          <select className="v-field" aria-label={t('Comment type')} value={kind} onChange={event => setKind(event.target.value)}>
            <option value="comment">{t('Comment')}</option><option value="suggestion">{t('Suggestion')}</option>
          </select>
          <ProductAction variant="primary" type="submit" busy={busy} disabled={!body.trim()}><Send size={15} aria-hidden="true" />{t('Post')}</ProductAction>
        </div>
        {error && <p className="files-dialog-error" role="alert">{error}</p>}
      </form>
    </div>
  </aside>;
}

export function VersionHistoryPanel({ itemId, client, onRestored, t, locale, onClose }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const query = useQuery({ queryKey: ['apps-revisions', itemId], enabled: Boolean(itemId), retry: false, queryFn: ({ signal }) => client.revisions(itemId, signal) });
  async function restore(revision) {
    setBusy(true); setError('');
    try { const result = await client.restoreRevision(itemId, revision); await onRestored?.(result); }
    catch (cause) { setError(cause?.message || t('Version could not be restored.')); } finally { setBusy(false); }
  }
  return <aside className="apps-side-panel apps-history" aria-label={t('Version history')}>
    <header><h2><History size={17} aria-hidden="true" />{t('Version history')}</h2><button type="button" className="apps-icon-btn" onClick={onClose} aria-label={t('Close')}><X size={18} aria-hidden="true" /></button></header>
    <div className="apps-side-scroll">
      {query.isPending && <p className="apps-muted" role="status">{t('Loading…')}</p>}
      {query.isError && <p className="files-dialog-error" role="alert">{t('Version history could not be loaded.')}</p>}
      {error && <p className="files-dialog-error" role="alert">{error}</p>}
      <ol className="apps-history-list">
        {(query.data?.versions || []).map(version => <li key={version.revision} data-current={version.current || undefined}>
          <div><strong>{t('Version {number}', { number: version.revision })}</strong><span>{formatWhen(version.createdAt, locale)}</span></div>
          {version.current ? <span className="apps-current"><Check size={14} aria-hidden="true" />{t('Current')}</span>
            : <ProductAction variant="quiet" disabled={busy} onClick={() => restore(version.revision)}><RotateCcw size={14} aria-hidden="true" />{t('Restore')}</ProductAction>}
        </li>)}
      </ol>
    </div>
  </aside>;
}



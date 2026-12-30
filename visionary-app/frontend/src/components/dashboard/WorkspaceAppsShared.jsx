import { computerWorkspace } from '@/lib/workspaceProvider';
import { retryNativeDetail } from '@/lib/nativeItemRead';
import { libraryItems } from '@/lib/workspaceLibrary';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBlocker, useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, Check, CheckCircle2, ChevronDown, Copy, FilePlus, History, LayoutGrid, Link2, List, MessageSquare, Pencil, Plus, Printer, RotateCcw, Save, Send, Share2, Tag, Trash2, X,
} from 'lucide-react';
import { diffDocumentContent, documentToHtml, encodeCommentAnchor, parseCommentAnchor, runsText } from '@/lib/documentFormat';
import { SearchField, StateMessage, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import ProductAction from '@/components/ui/ProductAction';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { WorkspaceAppLogo } from '@/components/dashboard/WorkspaceAppLogos';
import { appForKind, nativeLabels, recentAppWork } from '@/lib/recentAppWork';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { editorReturnKey } from '@/lib/homeActivity';
import { useWorkspace } from '@/hooks/useWorkspace';
import { filePickerSources, pickerPageResults } from '@/lib/filePickerSources';
import { DeviceImportError } from '@/lib/deviceImport';
import { deviceImportCopy } from '@/lib/deviceImportCopy';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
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

// List dates stay short. Keep the exact local date and time for hover,
// assistive technology and the machine-readable timestamp.
export function RowTime({ value, locale, describe }) {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const today = new Date();
  const options = date.toDateString() === today.toDateString()
    ? { timeStyle: 'short' }
    : { day: 'numeric', month: 'short', year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric' };
  const when = formatWhen(date, locale);
  const label = describe ? describe(when) : when;
  return <time dateTime={date.toISOString()} title={label} aria-label={label}>
    {new Intl.DateTimeFormat(locale, options).format(date)}
  </time>;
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

export function useNativeItem(client, queryRoot, itemId, { verifyOnOpen = false } = {}) {
  const { ctx } = useWorkspace();
  const lastOpen = useRef(null);
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...queryRoot, 'apps', 'item', itemId],
    enabled: Boolean(itemId && ctx?.personId && ctx.workspaceId && queryRoot[1] === ctx.personId && queryRoot[3] === ctx.workspaceId),
    // A previous tab's cached item cannot establish current share permissions.
    // Editors opting in also reconcile pending drafts themselves on reconnect.
    ...(verifyOnOpen && { refetchOnMount: 'always', refetchOnReconnect: false, gcTime: 0 }),
    retry: (failures, error) => retryNativeDetail(failures, error, computerWorkspace()),
    retryDelay: 1000,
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

// Returning students can start a blank item or open the gallery from one place.
export function LibraryCreateMenu({ t, busy, blankLabel, onBlank, onGallery, onShowTemplates, triggerRef }) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <ProductAction ref={triggerRef} variant="primary" busy={busy}>
        <Plus size={17} aria-hidden="true" />{t('New')}<ChevronDown size={14} aria-hidden="true" />
      </ProductAction>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" sideOffset={6} className="files-action-menu">
      <DropdownMenuItem onSelect={onBlank}><FilePlus size={17} aria-hidden="true" />{blankLabel}</DropdownMenuItem>
      <DropdownMenuItem onSelect={onGallery}><LayoutGrid size={17} aria-hidden="true" />{t('Template gallery')}</DropdownMenuItem>
      {onShowTemplates && <DropdownMenuItem onSelect={onShowTemplates}><List size={17} aria-hidden="true"/>{t('Show all templates')}</DropdownMenuItem>}
    </DropdownMenuContent>
  </DropdownMenu>;
}

export function LibraryLayout({ layout, setLayout, label, gridLabel, listLabel, className = '' }) {
  return <div className={`library-layout ${className}`.trim()} role="group" aria-label={label}>
    <button type="button" aria-label={gridLabel} title={gridLabel} aria-pressed={layout === 'grid'} onClick={() => setLayout('grid')}><LayoutGrid size={17} aria-hidden="true" /></button>
    <button type="button" aria-label={listLabel} title={listLabel} aria-pressed={layout === 'list'} onClick={() => setLayout('list')}><List size={18} aria-hidden="true" /></button>
  </div>;
}

export function LibraryControls({ t, sort, setSort, layout, setLayout }) {
  return <>
    <select aria-label={t('Sort by')} value={sort} onChange={event => setSort(event.target.value)}>
      <option value="modified">{t('Last modified')}</option>
      <option value="name">{t('Name')}</option>
    </select>
    <LibraryLayout layout={layout} setLayout={setLayout} label={t('View')} gridLabel={t('Grid view')} listLabel={t('List view')} />
  </>;
}

export function NativeAppLibrary({ app, title, Icon, t, client, queryRoot, locale, templates = [], extraActions = null }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [layout, setLayout] = useState('grid');
  const [sort, setSort] = useState('modified');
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
  const term = search.trim();
  const starter = useRef(null);
  const student = useWorkspace().ctx?.role === 'student';
  const firstVisit = listQuery.isSuccess && !listQuery.data?.items?.length && !term;
  const items = libraryItems(listQuery.data?.items, { search, sort, locale });
  const emptyTitle = {
    documents: 'No documents yet', sheets: 'No spreadsheets yet', slides: 'No presentations yet',
    forms: 'No forms yet', canvas: 'No canvases yet', projects: 'No projects yet',
  }[app];
  const resourceKey = ({ documents: 'document', sheets: 'spreadsheet', slides: 'presentation', forms: 'form', canvas: 'canvas', projects: 'project' })[app];
  const resourceName = resourceKey ? t(resourceKey) : title;
  const allTemplates = [{ id: 'blank', label: t('Blank'), description: t('Start with a blank {app}', { app: resourceName }), content: null }, ...templates];
  const defaultName = template => template.id === 'blank' ? t('Untitled') + ' ' + resourceName : template.label;
  function chooseTemplate(template) {
    const previous = allTemplates.find(row => row.id === templateId);
    if (previous && name === defaultName(previous)) setName(defaultName(template));
    setTemplateId(template.id);
  }
  function openCreate(event, template = allTemplates[0]) {
    starter.current = event.currentTarget;
    setName(defaultName(template));
    setTemplateId(template.id);
    setError('');
    setDialogOpen(true);
  }
  async function create(event) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true); setError('');
    try {
      const template = allTemplates.find(row => row.id === templateId) || allTemplates[0];
      const content = typeof template.content === 'function' ? template.content(name.trim()) : template.content;
      const created = await client.appCreate(app, name.trim(), content ?? null);
      // Creation returns the full server-authorized editor model. Refresh only the library.
      queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
      void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', app, 'list'] });
      setDialogOpen(false);
      navigate('?item=' + encodeURIComponent(created.item.id));
    } catch (cause) { setError(cause?.message || t('Could not create item. Try again.')); }
    finally { setBusy(false); }
  }
  return <div className="v-page v-apps-page v-apps-library" lang={locale}>
    <header className="apps-library-header">
      <div className="apps-library-title">
        <div><h1>{title}</h1></div>
      </div>
      <div className="apps-library-actions">
        <SearchField label={t('Search {app}', { app: title })} value={search}
          onValueChange={setSearch} clearLabel={t('Clear search')} />
        {extraActions}
        {((student && !firstVisit) || term) && <ProductAction variant="primary" onClick={event => openCreate(event)} aria-haspopup="dialog">
          <Plus size={17} aria-hidden="true" />{t('New')}
        </ProductAction>}
      </div>
    </header>
    {(student ? firstVisit : !term) && <section className="library-start">
      <h2>{app === 'sheets' ? t('Start a new spreadsheet') : t('Start a new canvas')}</h2>
      <div className="library-templates">
        {allTemplates.map(template => <button key={template.id} type="button" onClick={event => openCreate(event, template)} aria-haspopup="dialog" title={template.description}>
          {template.id === 'blank' ? <Plus size={24} aria-hidden="true" /> : <Icon size={24} aria-hidden="true" />}
          <span>{template.label}</span>
        </button>)}
      </div>
    </section>}
    {(!student || !firstVisit) && <div className="library-collection">
      <h2>{term ? t('Search results') : app === 'sheets' ? t('Recent spreadsheets') : t('Recent canvases')}</h2>
      {items.length > 0 && <LibraryControls {...{ t, sort, setSort, layout, setLayout }} />}
    </div>}
    {listQuery.isPending && <WorkspaceSkeleton label={t('Loading…')} />}
    {listQuery.isError && <StateMessage tone="error" title={t('Could not load items.')}>
      <ProductAction onClick={() => listQuery.refetch()}>{t('Try again')}</ProductAction>
    </StateMessage>}
    {!listQuery.isPending && !listQuery.isError && items.length === 0 && <StateMessage
      icon={Icon} illustration={search.trim() ? undefined : app} title={t(search.trim() ? 'No results' : emptyTitle || 'No items yet')}
      detail={term ? t('Try a different search.') : undefined} />}
    {!listQuery.isPending && !listQuery.isError && items.length > 0 && <ul className="apps-card-grid" data-layout={layout} aria-label={title}>
      {items.map(item => <li key={item.id}>
        <button type="button" className="apps-card" onClick={() => navigate('?item=' + encodeURIComponent(item.id))}>
          <span className="apps-card-icon" aria-hidden="true"><Icon size={22} strokeWidth={1.75} /></span>
          <span className="apps-card-copy">
            <strong dir="auto">{item.name}</strong>
            <span><RowTime value={item.updatedAt} locale={locale} describe={when => t('Edited {when}', { when })} />{item.shared ? ` · ${t('Shared')}` : ''}</span>
          </span>
        </button>
      </li>)}
    </ul>}
    <Dialog open={dialogOpen} onOpenChange={open => { if (!busy) setDialogOpen(open); }}>
      <DialogContent className="files-dialog apps-new-dialog" onCloseAutoFocus={event => {
        if (starter.current?.isConnected) { event.preventDefault(); starter.current.focus(); }
      }}>
        <DialogHeader><DialogTitle>{resourceKey ? t('New ' + resourceKey) : t('New {app}', { app: title })}</DialogTitle><DialogDescription>{t('Name it and choose a starting point.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={create}>
          <label htmlFor="apps-new-name">{t('Name')}</label>
          <input id="apps-new-name" autoFocus onFocus={event => event.currentTarget.select()} readOnly={busy} className="v-field" maxLength={180} value={name} onChange={event => setName(event.target.value)} required />
          {allTemplates.length > 1 && <div className="apps-template-list" role="radiogroup" aria-label={t('Template')}>
            {allTemplates.map(template => <label key={template.id} className="apps-template-option" data-selected={templateId === template.id || undefined}>
              <input type="radio" name="apps-template" disabled={busy} value={template.id} checked={templateId === template.id} onChange={() => chooseTemplate(template)} />
              <span><strong>{template.label}</strong>{template.description && <em>{template.description}</em>}</span>
            </label>)}
          </div>}
          {error && <p className="files-dialog-error" role="alert">{error}</p>}
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" type="button" disabled={busy} onClick={() => setDialogOpen(false)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit" busy={busy} disabled={!name.trim()}>
              <span className="apps-submit-label" aria-live="polite">
                <span aria-hidden={busy}>{t('Create')}</span>
                <span aria-hidden={!busy}>{t('Creating…')}</span>
              </span>
            </ProductAction>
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

function FilePickerContent({ onOpenChange, onPick, t, workspaceId, accountId, filter = null, title, deviceImport = null, busy: deviceBusy = false, locale: chosenLocale, kinds = ['file'], importText = false }) {
  const { ctx } = useWorkspace();
  const locale = chosenLocale || ctx?.locale || 'en';
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const pending = useRef(null);
  useEffect(() => () => pending.current?.abort(), []);
  const computerMode = computerWorkspace();
  const acceptsNative = kinds.some(kind => kind !== 'file');
  const allowedKinds = useMemo(() => new Set(kinds), [kinds]);
  const list = useInfiniteQuery({
    queryKey: ['apps-file-picker', accountId, workspaceId, computerMode, acceptsNative ? 'all' : 'file', importText],
    enabled: Boolean(accountId && workspaceId), gcTime: 0, staleTime: 0, retry: false, refetchOnWindowFocus: false,
    initialPageParam: null,
    getNextPageParam: (_, pages) => pickerPageResults(pages)?.nextCursor || undefined,
    queryFn: async ({ signal, pageParam }) => {
      const scope = { getAccountId: () => accountId, workspaceId };
      let page;
      try {
        page = await createWorkspaceFilesClient(scope).list({
        view: importText ? 'home' : 'my', owner: importText ? 'me' : undefined,
        type: acceptsNative ? 'all' : 'file', sort: 'updated', after: pageParam,
        }, signal);
      } catch (error) {
        if (computerMode || error?.status !== 404 || error?.code !== 'files_unavailable' || pageParam) throw error;
        const saved = acceptsNative ? await recentAppWork(createWorkspaceAppsClient(scope), signal, { ownedOnly: true }) : null;
        return { mode: 'unavailable', items: saved?.items || [], partial: saved?.partial };
      }
      const source = await filePickerSources({ page, apps: createWorkspaceAppsClient(scope),
        workspaceId, accountId, acceptsNative, importText, computerMode }, signal);
      return { ...source, nextCursor: ['copy', 'original', 'workspace'].includes(source.mode) ? page.nextCursor : null };
    },
  });
  const result = list.isSuccess ? pickerPageResults(list.data.pages) : null;
  const invalid = list.isError || (list.isSuccess && !result);
  const blocked = busy || deviceBusy || list.isFetching || failure === 'uncertain';
  const files = (result?.items || []).filter(item => !item.shared && allowedKinds.has(item.kind) && (!filter || filter(item)) &&
    (!query.trim() || [item.name, t(nativeLabels[item.kind] || 'File')].some(text => text.toLowerCase().includes(query.trim().toLowerCase()))));
  const copy = result?.mode === 'copy';
  const unavailable = result?.mode === 'unavailable';
  const device = result?.mode === 'device' || (unavailable && !acceptsNative);
  const native = result?.mode === 'native';
  const description = unavailable ? (acceptsNative ? t('Only saved app items are available. Attaching one does not change access.') : t('File storage is not connected in this workspace yet.'))
    : device ? t('Files on this computer cannot be linked here. To save a copy, choose Download in Visionary File.')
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
      {deviceImport && !busy && failure !== 'uncertain' && result && deviceImport}
      {!device && <SearchField label={t('Search Files')} value={query}
        onValueChange={value => { if (!busy && !deviceBusy && failure !== 'uncertain') { setQuery(value); setSelected(null); setFailure(''); } }}
        clearLabel={t('Clear search')} />}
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
            <WorkspaceAppLogo app={appForKind[file.kind] || 'files'} />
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
      {(invalid || unavailable || result?.partial || failure === 'unreadable' || failure === 'denied') &&
        <ProductAction variant="quiet" disabled={blocked} onClick={refresh}>{t('Refresh files')}</ProductAction>}
      <DialogFooter className="files-dialog-actions">
        <ProductAction variant="quiet" disabled={deviceBusy || busy} onClick={() => onOpenChange(false)}>{t('Close')}</ProductAction>
        {copy && <ProductAction variant="primary" busy={busy} disabled={blocked || !files.includes(selected)} onClick={() => void pick(selected)}>{t('Import copy')}</ProductAction>}
      </DialogFooter>
    </DialogContent>;
}

// Leave the editor mounted until the last edit is acknowledged. The router
// remembers the exact destination, including browser Back and item changes.
function EditorNavigationGuard({ saveState, t }) {
  const pending = saveState !== 'saved' && saveState !== 'offline_queued';
  const conflict = saveState === 'conflict';
  const failed = saveState === 'error';
  const blocker = useBlocker(({ currentLocation, nextLocation }) => pending && (
    currentLocation.pathname !== nextLocation.pathname ||
    new URLSearchParams(currentLocation.search).get('item') !== new URLSearchParams(nextLocation.search).get('item')
  ));
  const [waiting, setWaiting] = useState(false);
  const blocked = blocker.state === 'blocked';
  useEffect(() => {
    if (!pending) return undefined;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending]);
  useEffect(() => {
    if (!blocked) return undefined;
    const timer = setTimeout(() => setWaiting(true), 600);
    return () => { clearTimeout(timer); setWaiting(false); };
  }, [blocked]);
  useEffect(() => {
    if (!pending && blocker.state === 'blocked') blocker.proceed();
  }, [pending, blocker]);
  if (!blocked || !pending || (!failed && !waiting)) return null;

  return <Dialog open onOpenChange={open => { if (!open) blocker.reset(); }}>
    <DialogContent className="files-dialog">
      <DialogHeader>
        <DialogTitle>{t(conflict ? 'Changed elsewhere' : failed ? 'Saving failed' : 'Saving…')}</DialogTitle>
        <DialogDescription>{t(conflict ? 'Reload the latest version or save your current changes as a separate copy.' : failed ? 'Leaving now will discard your unsaved changes.' : 'Your destination will open when your changes are saved.')}</DialogDescription>
      </DialogHeader>
      <DialogFooter className="files-dialog-actions">
        <ProductAction onClick={() => blocker.reset()}>{t('Keep editing')}</ProductAction>
        {failed && <ProductAction variant="quiet" onClick={() => blocker.proceed()}>{t('Leave without saving')}</ProductAction>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

export function EditorHeader({ item, capabilities, t, onBack, onShare, onHistory, onComments, saveState = 'saved', saveLabel, titleEditor = null, children,
  leading = null, statusAction = null, shareLabel, shareTitle, commentsCount = 0 }) {
  const status = {
    idle: capabilities?.edit === false ? 'Viewing' : 'Saved',
    dirty: 'Unsaved changes',
    saved: capabilities?.edit === false ? 'Viewing' : 'Saved',
    saving: 'Saving…',
    error: 'Saving failed',
    conflict: 'Changed elsewhere',
    offline_queued: 'Saved on this device',
  }[saveState] || 'Unsaved changes';
  return <header className="apps-editor-head">
    <EditorNavigationGuard saveState={saveState} t={t} />
    <div className="apps-editor-head-left">
      <button type="button" className="apps-back" onClick={onBack} aria-label={t('Back to list')} title={t('Back to list')}><ArrowLeft size={19} aria-hidden="true" /></button>
      {leading}
      <div className="apps-editor-title">
        {titleEditor || <h1 dir="auto">{item?.name || t('Loading…')}</h1>}
        {statusAction || <span data-state={saveState} role="status">{saveLabel || t(status)}</span>}
      </div>
    </div>
    <div className="apps-editor-head-actions">
      {children}
      {onComments && <ProductAction variant="quiet" onClick={onComments} title={t('Comments')} aria-label={commentsCount > 0 ? t('{count} open comments', { count: commentsCount }) : t('Comments')}>
        <MessageSquare size={16} aria-hidden="true" /><span className="editor-action-label">{t('Comments')}</span>
        {commentsCount > 0 && <span className="apps-head-count" aria-label={t('{count} open comments', { count: commentsCount })}>{commentsCount > 99 ? '99+' : commentsCount}</span>}
      </ProductAction>}
      {onHistory && <ProductAction variant="quiet" onClick={onHistory} aria-label={t('Version history')} title={t('Version history')}><History size={16} aria-hidden="true" /><span className="editor-action-label">{t('Version history')}</span></ProductAction>}
      {onShare && capabilities?.share === true && <ProductAction variant="secondary" onClick={onShare} aria-label={shareLabel || t('Share')} title={shareTitle || t('Share')}><Share2 size={16} aria-hidden="true" /><span className="editor-action-label">{shareLabel || t('Share')}</span></ProductAction>}
    </div>
  </header>;
}

export function ResourceShareDialog({ open, onOpenChange, item, workspaceId, accountId, t, locale }) {
  const filesClient = useMemo(() => createWorkspaceFilesClient({ getAccountId: () => accountId, workspaceId, onlineOnly: true }), [accountId, workspaceId]);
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
  async function changeRole(share, nextRole) {
    if (busy || nextRole === share.capability) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await filesClient.changeShare(item.id, share, { capability: nextRole });
      setNotice(t('Access updated'));
    } catch (cause) { setError(permissionError(cause)); }
    finally { await sharesQuery.refetch(); setBusy(false); }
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
  const shareIssues = [sharesQuery.error, linksQuery.error];
  const separateStorage = shareIssues.some(issue => issue?.code === 'online_files_required');
  const unavailable = shareIssues.some(issue => issue?.status === 503 || ['files_unavailable', 'computer_files_503'].includes(issue?.code));
  return <Dialog open={open} onOpenChange={next => { if (!busy) onOpenChange(next); }}>
    <DialogContent className="files-dialog apps-share-dialog" lang={locale} aria-busy={busy || undefined} closeDisabled={busy}>
      <DialogHeader><DialogTitle>{t('Share')}</DialogTitle><DialogDescription>{item?.name}</DialogDescription></DialogHeader>
      {sharesQuery.isError || linksQuery.isError ? <>
        <p className="files-muted" role="alert">{t(
          separateStorage ? 'This item is online. Sharing requires online File storage.'
            : unavailable ? 'Sharing is unavailable because workspace Files storage is not connected yet.'
              : shareIssues.some(issue => issue?.status === 404) ? 'This item is unavailable or your access has changed.'
                : 'Access could not be checked. Try again before sharing.'
        )}</p>
        {!separateStorage && <DialogFooter className="files-dialog-actions">
          <ProductAction variant="primary" busy={sharesQuery.isFetching || linksQuery.isFetching} onClick={refresh}>{t('Try again')}</ProductAction>
        </DialogFooter>}
      </> : sharesQuery.isPending || linksQuery.isPending ? <WorkspaceSkeleton label={t('Loading…')} variant="compact" rows={3} /> :
      <div className="files-share">
        <h3>{t('People with access')}</h3>
        {sharesQuery.data?.shares?.length ? <ul className="files-share-list">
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
              <select className="v-field apps-share-role" aria-label={t('Access for {email}', { email: share.recipientEmail })} disabled={busy || share.active === false}
                value={share.capability} onChange={event => void changeRole(share, event.target.value)}>
                <option value="viewer">{t('Can view')}</option><option value="commenter">{t('Can comment')}</option><option value="editor">{t('Can edit')}</option>
              </select>
              <ProductAction variant="quiet" disabled={busy} onClick={() => removeShare(share.id)}>{t('Remove access')}</ProductAction>
              {sharesQuery.data.canExpireDirectShares && <FileGrantEditor t={fileText} locale={locale}
                share={share} busy={busy} onSave={changeExpiry} />}
            </>}
          </li>)}
        </ul> : <p className="files-muted">{t('No one else has access yet.')}</p>}
        <section className="files-link-share" aria-labelledby="apps-link-title">
          <h3 id="apps-link-title"><Link2 size={16} aria-hidden="true" />{t('Link sharing')}</h3>
          {linksQuery.data?.links?.length > 0 && <ul className="files-link-list">
            {linksQuery.data.links.map(link => <li key={link.id} data-expired={link.expired || undefined}>
              <div><strong>{t(link.active ? 'Anyone with the link' : 'Expired')}</strong><span>{roleLabel(link.capability)} · {link.expiresAt ? t('Expires {date}', { date: formatWhen(link.expiresAt, locale) }) : t('Never expires')}</span></div>
              <ProductAction variant="quiet" disabled={busy} onClick={() => revokeLink(link.id)}>{t(link.active ? 'Revoke link' : 'Remove link')}</ProductAction>
            </li>)}
          </ul>}
          <div className="files-link-controls">
            <select aria-label={t('Link access')} className="v-field" value={linkCapability} disabled={busy} onChange={event => setLinkCapability(event.target.value)}>
              <option value="viewer">{t('Can view')}</option><option value="commenter">{t('Can comment')}</option><option value="editor">{t('Can edit')}</option>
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
              <option value="viewer">{t('Can view')}</option><option value="commenter">{t('Can comment')}</option><option value="editor">{t('Can edit')}</option>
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
      </div>}
    </DialogContent>
  </Dialog>;
}

// Keep only the nearest editor pane moving. Scrolling the entire document
// can move both the top bar and mobile navigation out of the viewport.
function focusEditorTarget(target, anchor = target) {
  target.focus({ preventScroll: true });
  let pane = anchor.parentElement;
  while (pane && pane.id !== 'main' && !['auto', 'scroll'].includes(getComputedStyle(pane).overflowY)) {
    pane = pane.parentElement;
  }
  if (!pane || pane === document.body) return;
  const bounds = pane.getBoundingClientRect();
  const rect = anchor.getBoundingClientRect();
  if (rect.top < bounds.top + 12 || rect.bottom > bounds.bottom - 12) {
    pane.scrollBy({ top: rect.top - bounds.top - 16, behavior: 'instant' });
  }
}

// Narrow editors stack these panels below the work. Move the reading position
// to the named section, then restore the initiating control on explicit close.
function EditorPanelHeader({ title, closeLabel, icon: Icon, onClose }) {
  const heading = useRef(null);
  const opener = useRef(null);
  useEffect(() => {
    opener.current = document.activeElement;
    const frame = requestAnimationFrame(() => {
      const title = heading.current;
      if (!title) return;
      const panel = title.closest('aside');
      focusEditorTarget(title, panel || title);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  function close() {
    const previous = opener.current;
    onClose();
    requestAnimationFrame(() => {
      if (previous?.isConnected && previous !== document.body) focusEditorTarget(previous);
    });
  }
  return <header>
    <h2 ref={heading} tabIndex={-1}><Icon size={17} aria-hidden="true" />{title}</h2>
    <button type="button" className="apps-icon-btn" onClick={close} aria-label={closeLabel}><X size={18} aria-hidden="true" /></button>
  </header>;
}

export function CommentsPanel({ itemId, client, queryRoot, t, locale, currentUid, activeBlockId, onClose, defaultKind = 'comment', describeBlock = null, onAcceptSuggestion = null,
  canComment = true, canEdit = false, commentLifecycle = false, commentReactions = false, commentAssignment = false,
  commentPlaceholder = null,
  activeAnchor = null, onClearAnchor = null, onFocusAnchor = null, onRejectSuggestion = null, initialFilter = 'all',
  onAcceptAllSuggestions = null, onRejectAllSuggestions = null, inlineSuggestions = [], onAcceptInlineSuggestion = null, onRejectInlineSuggestion = null,
  onFocusInlineSuggestion = null }) {
  const queryClient = useQueryClient();
  const [body, setBody] = useState('');
  const [kind, setKind] = useState(defaultKind === 'suggestion' ? 'suggestion' : 'comment');
  const [filter, setFilter] = useState(initialFilter);
  const [replyingTo, setReplyingTo] = useState(null);
  const [replyBody, setReplyBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [replyBusy, setReplyBusy] = useState(false);
  const [acceptingId, setAcceptingId] = useState(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editBody, setEditBody] = useState('');
  const [actionId, setActionId] = useState(null);
  const [reactionPickerId, setReactionPickerId] = useState(null);
  const [error, setError] = useState('');
  const queryKey = [...queryRoot, 'apps', 'comments', itemId];
  const query = useQuery({ queryKey, enabled: Boolean(itemId), retry: false, queryFn: ({ signal }) => client.comments(itemId, signal) });
  const comments = query.isSuccess ? query.data?.comments || [] : [];
  useEffect(() => { setKind(defaultKind === 'suggestion' ? 'suggestion' : 'comment'); }, [defaultKind]);
  useEffect(() => { setFilter(initialFilter); }, [initialFilter]);
  const roots = comments.filter(comment => !comment.parentId);
  const replies = new Map();
  for (const comment of comments) {
    if (!comment.parentId) continue;
    if (!replies.has(comment.parentId)) replies.set(comment.parentId, []);
    replies.get(comment.parentId).push(comment);
  }
  const openSuggestions = roots.filter(comment => comment.kind === 'suggestion' && !comment.resolvedAt);
  const openInline = Array.isArray(inlineSuggestions) ? inlineSuggestions : [];
  const openSuggestionCount = openSuggestions.length + openInline.length;
  const visible = roots.filter(comment => {
    if (filter === 'all') return true;
    if (filter === 'resolved') return Boolean(comment.resolvedAt);
    if (filter === 'suggestions') return comment.kind === 'suggestion' && !comment.resolvedAt;
    return !comment.resolvedAt;
  });
  const visibleInline = filter === 'resolved' ? [] : openInline;
  const hasAnyEntries = comments.length > 0 || openInline.length > 0;
  const hasVisibleEntries = visible.length > 0 || visibleInline.length > 0;
  const anchorLabel = activeAnchor?.quote ? `“${activeAnchor.quote}”` : activeAnchor ? t('Selected text') : '';
  async function add(event) {
    event.preventDefault(); if (!body.trim() || busy || !canComment) return;
    setBusy(true); setError('');
    try {
      const blockId = activeAnchor?.blockId
        ? encodeCommentAnchor(activeAnchor.blockId, activeAnchor.start, activeAnchor.end, activeAnchor.quote)
        : activeBlockId || null;
      await client.addComment(itemId, { body: body.trim(), blockId, kind, parentId: null });
      setBody(''); onClearAnchor?.();
      await queryClient.invalidateQueries({ queryKey });
    } catch (cause) { setError(cause?.message || t('Comment could not be saved.')); } finally { setBusy(false); }
  }
  async function toggleResolved(comment) {
    try { await client.resolveComment(comment.id, !comment.resolvedAt); await queryClient.invalidateQueries({ queryKey }); }
    catch { setError(t('Comment could not be updated.')); }
  }
  function beginEdit(comment) {
    setEditingId(comment.id); setEditBody(comment.body || ''); setError('');
  }
  async function saveEdit(event, comment) {
    event.preventDefault();
    if (!commentLifecycle || !editBody.trim() || actionId) return;
    setActionId(comment.id); setError('');
    try {
      await client.editComment(comment.id, editBody.trim());
      setEditingId(null); setEditBody('');
      await queryClient.invalidateQueries({ queryKey });
    } catch (cause) { setError(cause?.message || t('Comment could not be updated.')); }
    finally { setActionId(null); }
  }
  async function removeComment(comment) {
    if (!commentLifecycle || actionId) return;
    setActionId(comment.id); setError('');
    try {
      await client.deleteComment(comment.id);
      if (editingId === comment.id) { setEditingId(null); setEditBody(''); }
      await queryClient.invalidateQueries({ queryKey });
    } catch (cause) { setError(cause?.message || t('Comment could not be deleted.')); }
    finally { setActionId(null); }
  }
  async function toggleReaction(comment, emoji) {
    if (!commentReactions || actionId) return;
    setActionId(comment.id); setError('');
    try {
      await client.reactComment(comment.id, emoji);
      setReactionPickerId(null);
      await queryClient.invalidateQueries({ queryKey });
    } catch (cause) { setError(cause?.message || t('Reaction could not be updated.')); }
    finally { setActionId(null); }
  }
  async function setAssignment(comment, assigneeUid) {
    if (!commentAssignment || actionId) return;
    setActionId(comment.id); setError('');
    try {
      await client.assignComment(comment.id, assigneeUid);
      await queryClient.invalidateQueries({ queryKey });
    } catch (cause) { setError(cause?.message || t('Assignment could not be updated.')); }
    finally { setActionId(null); }
  }
  async function submitReply(event, parent) {
    event.preventDefault(); if (!replyBody.trim() || replyBusy || !canComment) return;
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
  async function rejectSuggestion(comment) {
    if (acceptingId) return;
    setAcceptingId(comment.id); setError('');
    try {
      if (onRejectSuggestion) await onRejectSuggestion(comment);
      else await client.resolveComment(comment.id, true);
      await queryClient.invalidateQueries({ queryKey });
    } catch (cause) { setError(cause?.message || t('Suggestion could not be dismissed.')); }
    finally { setAcceptingId(null); }
  }
  async function runBulk(action) {
    if (bulkBusy || !action) return;
    setBulkBusy(true); setError('');
    try { await action(); await queryClient.invalidateQueries({ queryKey }); }
    catch (cause) { setError(cause?.message || t('Suggestions could not be updated.')); }
    finally { setBulkBusy(false); }
  }
  async function actInline(suggestion, action) {
    if (acceptingId || !action) return;
    setAcceptingId('inline-' + suggestion.id); setError('');
    try { await action(suggestion); }
    catch (cause) { setError(cause?.message || t('Suggestion could not be updated.')); }
    finally { setAcceptingId(null); }
  }
  function renderInlineSuggestion(suggestion) {
    const proposed = runsText(suggestion.proposedRuns || []);
    const original = runsText(suggestion.originalRuns || []);
    const blockText = describeBlock ? describeBlock(suggestion.blockId) : '';
    return <li key={'inline-' + suggestion.id} data-kind="suggestion" data-inline="true">
      <div className="apps-comment-meta">
        <strong>{suggestion.authorUid && suggestion.authorUid === currentUid ? t('You') : t('Collaborator')}</strong>
        <span>{t('Suggestion')} · {formatWhen(suggestion.createdAt, locale)}</span>
      </div>
      {blockText && <button type="button" className="apps-comment-context" onClick={() => onFocusInlineSuggestion?.(suggestion)}>{blockText}</button>}
      <p className="apps-inline-suggestion-text"><span className="apps-inline-original">{original || t('Empty')}</span><span className="apps-inline-proposed">{proposed || t('Empty')}</span></p>
      <div className="apps-comment-actions">
        {onAcceptInlineSuggestion && <button type="button" disabled={acceptingId === 'inline-' + suggestion.id} onClick={() => void actInline(suggestion, onAcceptInlineSuggestion)}><Check size={14} aria-hidden="true" />{t('Accept')}</button>}
        {onRejectInlineSuggestion && <button type="button" disabled={acceptingId === 'inline-' + suggestion.id} onClick={() => void actInline(suggestion, onRejectInlineSuggestion)}><X size={14} aria-hidden="true" />{t('Reject')}</button>}
        {onFocusInlineSuggestion && <button type="button" onClick={() => onFocusInlineSuggestion(suggestion)}><MessageSquare size={14} aria-hidden="true" />{t('Show in document')}</button>}
      </div>
    </li>;
  }
  function renderComment(comment, reply = false) {
    const children = reply ? [] : replies.get(comment.id) || [];
    const anchor = parseCommentAnchor(comment.blockId);
    const blockText = describeBlock && anchor.blockId ? describeBlock(anchor.blockId) : '';
    const own = comment.authorUid === currentUid;
    const canModify = commentLifecycle && (own || canEdit);
    return <li key={comment.id} data-resolved={comment.resolvedAt || undefined} data-kind={comment.kind || 'comment'} data-reply={reply || undefined}
      data-ranged={anchor.ranged || undefined}>
      <div className="apps-comment-meta">
        <strong>{own ? t('You') : t('Collaborator')}</strong>
        <span>{comment.kind === 'suggestion' ? t('Suggestion') + ' · ' : ''}{formatWhen(comment.createdAt, locale)}{comment.edited ? ' · ' + t('Edited') : ''}</span>
        {comment.assigneeUid && <span className="apps-comment-assignee" title={comment.mentions?.length ? t('Mentions: {list}', { list: comment.mentions.join(', ') }) : undefined}>{comment.assigneeUid === currentUid ? t('Assigned to you') : t('Assigned')}</span>}
      </div>
      {anchor.ranged && anchor.quote ? <button type="button" className="apps-comment-quote" onClick={() => onFocusAnchor?.(anchor)} title={onFocusAnchor ? t('Show in document') : undefined}>“{anchor.quote}”</button>
        : blockText && <button type="button" className="apps-comment-context" onClick={() => onFocusAnchor?.(anchor)}>{blockText}</button>}
      {blockText && anchor.ranged && <span className="apps-comment-context">{blockText}</span>}
      {editingId === comment.id ? <form className="apps-comment-edit-form" onSubmit={event => saveEdit(event, comment)}>
        <label htmlFor={`apps-edit-${comment.id}`} className="sr-only">{t('Edit comment')}</label>
        <textarea id={`apps-edit-${comment.id}`} className="v-field" rows={2} maxLength={4000} value={editBody} onChange={event => setEditBody(event.target.value)} />
        <div className="apps-comment-form-row">
          <button type="button" className="apps-comment-cancel" onClick={() => { setEditingId(null); setEditBody(''); }}>{t('Cancel')}</button>
          <ProductAction variant="primary" type="submit" busy={actionId === comment.id} disabled={!editBody.trim()}><Save size={14} aria-hidden="true" />{t('Save')}</ProductAction>
        </div>
      </form> : <p>{comment.body}</p>}
      {commentReactions && <div className="apps-comment-reactions" aria-label={t('Reactions')}>
        {(comment.reactions || []).map(reaction => <button key={reaction.emoji} type="button" className="apps-comment-reaction" aria-pressed={reaction.mine} disabled={actionId === comment.id} onClick={() => void toggleReaction(comment, reaction.emoji)}>{reaction.emoji}<span>{reaction.count}</span></button>)}
        {reactionPickerId === comment.id && ['👍', '❤️', '🎉', '✅', '👀', '😀'].map(emoji => <button key={emoji} type="button" className="apps-comment-reaction-pick" disabled={actionId === comment.id} onClick={() => void toggleReaction(comment, emoji)} aria-label={t('React with {emoji}', { emoji })}>{emoji}</button>)}
        <button type="button" className="apps-comment-reaction-add" disabled={actionId === comment.id} onClick={() => setReactionPickerId(reactionPickerId === comment.id ? null : comment.id)} aria-label={t('Add reaction')} title={t('Add reaction')}>+</button>
      </div>}
      <div className="apps-comment-actions">
        {!reply && (!comment.resolvedAt ? <button type="button" onClick={() => toggleResolved(comment)}><CheckCircle2 size={14} aria-hidden="true" />{t('Resolve')}</button>
          : <><span className="apps-resolved"><Check size={14} aria-hidden="true" />{t('Resolved')}</span><button type="button" onClick={() => toggleResolved(comment)}><RotateCcw size={14} aria-hidden="true" />{t('Reopen')}</button></>)}
        {!reply && comment.kind === 'suggestion' && !comment.resolvedAt && onAcceptSuggestion && <button type="button" disabled={acceptingId === comment.id} onClick={() => void acceptSuggestion(comment)}><Check size={14} aria-hidden="true" />{t('Accept')}</button>}
        {!reply && comment.kind === 'suggestion' && !comment.resolvedAt && <button type="button" disabled={acceptingId === comment.id} onClick={() => void rejectSuggestion(comment)}><X size={14} aria-hidden="true" />{t('Reject')}</button>}
        {!reply && <button type="button" disabled={!canComment || Boolean(comment.resolvedAt)} title={!canComment ? t('You do not have permission to reply.') : comment.resolvedAt ? t('Reopen the conversation before replying.') : undefined} onClick={() => { setReplyingTo(replyingTo === comment.id ? null : comment.id); setReplyBody(''); }}><MessageSquare size={14} aria-hidden="true" />{t('Reply')}</button>}
        {commentLifecycle && own && <button type="button" disabled={actionId === comment.id} onClick={() => beginEdit(comment)}><Pencil size={14} aria-hidden="true" />{t('Edit')}</button>}
        {commentAssignment && canModify && !comment.assigneeUid && <button type="button" disabled={actionId === comment.id} onClick={() => void setAssignment(comment, currentUid)}><Tag size={14} aria-hidden="true" />{t('Assign to me')}</button>}
        {commentAssignment && canModify && comment.assigneeUid && <button type="button" disabled={actionId === comment.id} onClick={() => void setAssignment(comment, null)}><Tag size={14} aria-hidden="true" />{t('Unassign')}</button>}
        {canModify && <button type="button" disabled={actionId === comment.id} onClick={() => void removeComment(comment)}><Trash2 size={14} aria-hidden="true" />{t('Delete')}</button>}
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
  if (!query.isSuccess) return <aside className="apps-side-panel apps-comments" aria-label={t('Comments')}>
    <EditorPanelHeader icon={MessageSquare} title={t('Comments')} closeLabel={t('Close')} onClose={onClose} />
    <div className="apps-side-scroll">
      {query.isError ? <>
        <p className="files-dialog-error" role="alert">{t('Comments could not be loaded.')}</p>
        <ProductAction busy={query.isFetching} onClick={() => void query.refetch()}>{t('Try again')}</ProductAction>
      </> : <WorkspaceSkeleton label={t('Loading…')} variant="compact" rows={3} />}
    </div>
  </aside>;
  return <aside className="apps-side-panel apps-comments" aria-label={t('Comments')}>
    <EditorPanelHeader icon={MessageSquare} title={t('Comments')} closeLabel={t('Close')} onClose={onClose} />
    <div className="apps-side-scroll">
      <div className="apps-comment-filters" role="group" aria-label={t('Filter comments')}>
        {[['all', 'All'], ['open', 'Open'], ['suggestions', 'Suggestions'], ['resolved', 'Resolved']].map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{t(label)}</button>)}
      </div>
      {openSuggestionCount > 0 && (onAcceptAllSuggestions || onRejectAllSuggestions) && <div className="apps-comment-bulk">
        <span>{t('{count} open', { count: openSuggestionCount })}</span>
        {onRejectAllSuggestions && <button type="button" disabled={bulkBusy} onClick={() => void runBulk(onRejectAllSuggestions)}>{t('Reject all')}</button>}
        {onAcceptAllSuggestions && <button type="button" disabled={bulkBusy} onClick={() => void runBulk(onAcceptAllSuggestions)}>{t('Accept all')}</button>}
      </div>}
      {!hasAnyEntries && <p className="apps-muted">{t('No comments yet. Select text or add a note for collaborators.')}</p>}
      {hasAnyEntries && !hasVisibleEntries && <p className="apps-muted">{t('No comments match this filter.')}</p>}
      <ul className="apps-comment-list">
        {visibleInline.map(suggestion => renderInlineSuggestion(suggestion))}
        {visible.map(comment => renderComment(comment))}
      </ul>
      {canComment ? <form className="apps-comment-form" onSubmit={add}>
        {activeAnchor && <div className="apps-comment-anchor"><span>{t('Commenting on')} {anchorLabel}</span><button type="button" onClick={onClearAnchor} aria-label={t('Clear selection')}><X size={14} aria-hidden="true" /></button></div>}
        <label htmlFor="apps-comment-body" className="sr-only">{t('Add a comment')}</label>
        <textarea id="apps-comment-body" className="v-field" rows={3} maxLength={4000} value={body} onChange={event => setBody(event.target.value)}
          placeholder={kind === 'suggestion' ? t('Write the suggested replacement text…') : commentPlaceholder || (activeBlockId ? t('Comment on this block…') : t('Add a comment…'))} />
        <div className="apps-comment-form-row">
          <select className="v-field" aria-label={t('Comment type')} value={kind} onChange={event => setKind(event.target.value)}>
            <option value="comment">{t('Comment')}</option><option value="suggestion">{t('Suggestion')}</option>
          </select>
          <ProductAction variant="primary" type="submit" busy={busy} disabled={!body.trim()}><Send size={15} aria-hidden="true" />{t('Post')}</ProductAction>
        </div>
        {error && <p className="files-dialog-error" role="alert">{error}</p>}
      </form> : <p className="apps-muted apps-comment-readonly">{t('You can view comments but not add new ones.')}</p>}
    </div>
  </aside>;
}

export function VersionHistoryPanel({ canRestore, itemId, client, onRestored, t, locale, onClose, content = null, currentRevision = null,
  restoreBlocked = false, canRestoreNow = null, onHistoryChanged = null, onNameVersion = null, onMakeCopy = null, onPrintVersion = null, documentTitle = '', currentUid = null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selectedRevision, setSelectedRevision] = useState(null);
  const [onlyNamed, setOnlyNamed] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [nameBusy, setNameBusy] = useState(false);
  const query = useQuery({ queryKey: ['apps-revisions', itemId], enabled: Boolean(itemId), retry: false, gcTime: 0,
    refetchOnMount: 'always', queryFn: ({ signal }) => client.revisions(itemId, signal) });
  const versions = query.isSuccess ? query.data?.versions || [] : [];
  const head = versions.find(version => version.current)?.revision;
  const stale = currentRevision !== null && head != null && currentRevision !== head;
  const restoreDisabled = busy || nameBusy || restoreBlocked || query.isFetching || query.isError || !head || stale;
  useEffect(() => {
    if (!stale || restoreBlocked) return;
    if (head < currentRevision) void query.refetch();
    else void onHistoryChanged?.();
  }, [currentRevision, head, restoreBlocked]);
  const isDocument = Boolean(content && Array.isArray(content.tabs));
  const namedVersions = content?.namedVersions || {};
  const nameDirty = isDocument && nameDraft.trim() !== (namedVersions[String(currentRevision)] || '');
  // A background refresh that changes the head also ends the old review.
  const selected = (selectedRevision?.head === head && versions.find(version => version.revision === selectedRevision?.revision))
    || versions.find(version => version.current) || versions[0] || null;
  useEffect(() => {
    if (!isDocument) return;
    setNameDraft(namedVersions[String(currentRevision)] || '');
  }, [isDocument, namedVersions, currentRevision]);
  async function restore(revision) {
    if (!canRestore || restoreDisabled || nameDirty || revision >= head) return;
    if (canRestoreNow && !canRestoreNow(head)) {
      setError(t('Save your changes or resolve the conflict before restoring a version.'));
      return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await client.restoreRevision(itemId, revision, head);
      if (await onRestored?.(result, head) === false) {
        setError(t('Version history changed. Review the latest versions.'));
        await query.refetch();
        setSelectedRevision(null);
        return;
      }
      setNotice(t('Version restored'));
    } catch (cause) {
      if (cause?.code === 'revision_conflict' || cause?.code === 'history_changed') {
        setError(t('Version history changed. Review the latest versions.'));
        await Promise.all([query.refetch(), onHistoryChanged?.()]);
        setSelectedRevision(null);
      } else setError(t('Version could not be restored.'));
    } finally { setBusy(false); }
  }
  async function makeCopy(revision) {
    const version = versions.find(row => row.revision === revision);
    if (busy || !onMakeCopy || !version) return;
    setBusy(true); setError(''); setNotice('');
    try { await onMakeCopy(version); } catch (cause) { setError(cause?.message || t('Copy could not be created.')); } finally { setBusy(false); }
  }
  async function saveName(event, clearRevision = null) {
    event.preventDefault();
    if (!onNameVersion || restoreDisabled || (clearRevision === null && !nameDirty) || currentRevision === null) return;
    setNameBusy(true); setError(''); setNotice('');
    const name = clearRevision === null ? nameDraft.trim() : '';
    try {
      await onNameVersion(clearRevision ?? currentRevision, name);
      if (!name) setNameDraft('');
      setNotice(name ? t('Version named') : t('Version name cleared'));
    }
    catch (cause) { setError(cause?.message || t('Version could not be named.')); }
    finally { setNameBusy(false); }
  }
  if (!isDocument) return <aside className="apps-side-panel apps-history" aria-label={t('Version history')}>
    <EditorPanelHeader icon={History} title={t('Version history')} closeLabel={t('Close')} onClose={onClose} />
    <div className="apps-side-scroll">
      {query.isPending && <WorkspaceSkeleton label={t('Loading…')} variant="compact" rows={3} />}
      {query.isError && <p className="files-dialog-error" role="alert">{t('Version history could not be loaded.')}</p>}
      {error && <p className="files-dialog-error" role="alert">{error}</p>}
      <ol className="apps-history-list">
        {versions.map(version => <li key={version.revision} data-current={version.current || undefined}>
          <div><strong>{t('Version {number}', { number: version.revision })}</strong><span>{formatWhen(version.createdAt, locale)}</span></div>
          {version.current ? <span className="apps-current"><Check size={14} aria-hidden="true" />{t('Current')}</span>
            : canRestore && <ProductAction variant="quiet" disabled={restoreDisabled} onClick={() => restore(version.revision)}><RotateCcw size={14} aria-hidden="true" />{t('Restore')}</ProductAction>}
        </li>)}
      </ol>
    </div>
  </aside>;
  const previewTitle = selected ? `${documentTitle || content.title || t('Document')} · ${t('Version {number}', { number: selected.revision })}` : documentTitle;
  const visibleVersions = onlyNamed ? versions.filter(version => namedVersions[String(version.revision)]) : versions;
  const selectedName = selected ? namedVersions[String(selected.revision)] || '' : '';
  return <aside className="apps-side-panel apps-history doc-history-view" aria-label={t('Version history')}>
    <header className="doc-history-head">
      <h2 tabIndex={-1}><History size={17} aria-hidden="true" />{t('Version history')}</h2>
      <div className="doc-history-head-actions">
        <label className="doc-history-filter"><input type="checkbox" checked={onlyNamed} onChange={event => setOnlyNamed(event.target.checked)} />{t('Only named versions')}</label>
        <button type="button" className="apps-icon-btn" onClick={onClose} aria-label={t('Close')}><X size={18} aria-hidden="true" /></button>
      </div>
    </header>
    {error && <p className="files-dialog-error doc-history-error" role="alert">{error}</p>}
    {(restoreBlocked || nameDirty) && <p className="apps-muted doc-history-notice" role="status">{t('Save your changes or resolve the conflict before restoring a version.')}</p>}
    {stale && !restoreBlocked && !error && <p className="apps-muted doc-history-notice" role="status">{t('Version history changed. Review the latest versions.')}</p>}
    {notice && <p className="apps-muted doc-history-notice" role="status">{notice}</p>}
    {query.isPending && <WorkspaceSkeleton label={t('Loading…')} variant="editor" rows={4} />}
    {query.isError && <p className="files-dialog-error" role="alert">{t('Version history could not be loaded.')}</p>}
    {!query.isPending && !query.isError && <div className="doc-history-layout">
      <div className="doc-history-rail">
        {canRestore && onNameVersion && <form className="doc-history-name" onSubmit={saveName}>
          <label htmlFor="doc-current-version-name"><Tag size={14} aria-hidden="true" />{t('Name current version')}</label>
          <div>
            <input id="doc-current-version-name" className="v-field" maxLength={120} value={nameDraft} disabled={busy || nameBusy}
              onChange={event => setNameDraft(event.target.value)} placeholder={t('e.g. Reviewed draft')} />
            <ProductAction variant="secondary" type="submit" busy={nameBusy} disabled={restoreDisabled || !nameDirty}>{t('Save')}</ProductAction>
          </div>
        </form>}
        {!visibleVersions.length && <p className="apps-muted">{t('No named versions yet. Name the current version to keep an important milestone.')}</p>}
        <ol className="apps-history-list doc-history-list">
          {visibleVersions.map(version => {
            const previous = versions[versions.findIndex(row => row.revision === version.revision) + 1];
            const diff = previous?.revision === version.revision - 1 ? diffDocumentContent(previous.content, version.content) : null;
            const name = namedVersions[String(version.revision)];
            const authorYou = currentUid && version.createdBy === currentUid;
            return <li key={version.revision} data-current={version.current || undefined} data-selected={selected?.revision === version.revision || undefined}>
              <button type="button" className="doc-history-version" aria-current={selected?.revision === version.revision ? 'true' : undefined}
                onClick={() => setSelectedRevision({ revision: version.revision, head })}>
                <span className="doc-history-dot" data-you={authorYou || undefined} aria-hidden="true">{authorYou ? 'Y' : (version.createdBy || 'V').slice(0, 1).toUpperCase()}</span>
                <span className="doc-history-version-copy">
                  <strong>{name || t('Version {number}', { number: version.revision })}{version.current && <span className="apps-current"><Check size={12} aria-hidden="true" />{t('Current')}</span>}</strong>
                  <span>{authorYou ? t('You') : t('Collaborator')} · {formatWhen(version.createdAt, locale)}</span>
                  {diff && <small className="doc-history-diff">{diff.added ? `+${diff.added} ` : ''}{diff.removed ? `−${diff.removed} ` : ''}{diff.changed ? `~${diff.changed} ` : ''}{!diff.added && !diff.removed && !diff.changed ? t('No text changes') : t('changes')}</small>}
                </span>
              </button>
            </li>;
          })}
        </ol>
      </div>
      <div className="doc-history-preview">
        {selected ? <>
          <div className="doc-history-preview-bar">
            <div>
              <strong>{selectedName || t('Version {number}', { number: selected.revision })}</strong>
              <span>{formatWhen(selected.createdAt, locale)}{selected.current ? ' · ' + t('Current version') : ''}</span>
            </div>
            <div className="doc-history-preview-actions">
              {selectedName && canRestore && onNameVersion && <ProductAction variant="quiet" disabled={restoreDisabled}
                onClick={event => void saveName(event, selected.revision)}>{t('Clear version name')}</ProductAction>}
              {onPrintVersion && <button type="button" className="apps-tool" disabled={busy} onClick={() => onPrintVersion(selected)}><Printer size={15} aria-hidden="true" /><span>{t('Print')}</span></button>}
              {onMakeCopy && <button type="button" className="apps-tool" disabled={busy} onClick={() => void makeCopy(selected.revision)}><Copy size={15} aria-hidden="true" /><span>{t('Make a copy')}</span></button>}
              {canRestore && !selected.current && <ProductAction variant="primary" busy={busy} disabled={restoreDisabled || nameDirty} onClick={() => void restore(selected.revision)}><RotateCcw size={14} aria-hidden="true" />{t('Restore this version')}</ProductAction>}
            </div>
          </div>
          <iframe className="doc-history-frame" title={previewTitle} sandbox="allow-same-origin" srcDoc={documentToHtml(selected.content, documentTitle || content.title || 'Document')} />
        </> : <p className="apps-muted">{t('Select a version to preview it.')}</p>}
      </div>
    </div>}
  </aside>;
}



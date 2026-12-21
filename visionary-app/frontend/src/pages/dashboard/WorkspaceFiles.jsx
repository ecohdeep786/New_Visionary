import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, CalendarDays, Check, ChevronDown, ChevronRight, CircleAlert, ClipboardList, Clock, Copy, CornerUpRight, Download, Eye, File, FileImage,
  FileSpreadsheet, FileText, FolderInput, FolderKanban, FolderOpen, FolderPlus, HardDrive, History, Info, Keyboard,
  LayoutGrid, Link2, List, ListTodo, Loader2, MessageSquare, MoreHorizontal, NotebookPen, Pencil, Plus, Presentation, RotateCcw,
  Search, Settings, Share2, Shapes, Star, Trash2, UploadCloud, X, ZoomIn, ZoomOut,
} from 'lucide-react';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useSettingsAction } from '@/hooks/useSettingsAction';
import { workspaceFilesCopy } from '@/lib/workspaceFilesCopy';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import { collectFolderArchive } from '@/lib/workspaceFilesZip';
import ProductAction from '@/components/ui/ProductAction';
import { WorkspaceAppLogo } from '@/components/dashboard/WorkspaceAppLogos';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import '@/styles/workspace-files.css';

const views = ['home', 'my', 'shared', 'recent', 'starred', 'trash', 'storage'];
const sorts = ['name', 'updated', 'size'];
const dates = ['any', 'today', '7days', '30days', 'year', 'custom'];
const owners = ['any', 'me', 'others'];
const typeOptions = [
  ['all', 'All types'], ['folder', 'Folders'], ['file', 'Files'], ['shortcut', 'Shortcuts'], ['document', 'Documents'],
  ['sheet', 'Spreadsheets'], ['slide', 'Presentations'], ['form', 'Forms'], ['canvas', 'Canvases'], ['project', 'Projects'],
  ['pdf', 'PDFs'], ['image', 'Images'], ['text', 'Text files'],
  ['archive', 'Archives'], ['other', 'Other files'],
];
const dateOptions = [['any', 'Any time'], ['today', 'Today'], ['7days', 'Last 7 days'], ['30days', 'Last 30 days'], ['year', 'This year']];
const ownerOptions = [['any', 'Owned by anyone'], ['me', 'Owned by me'], ['others', 'Owned by others']];
const sortOptions = [['name', 'Name'], ['updated', 'Last modified'], ['size', 'Size']];
const quickFilters = [['folder', 'Folders'], ['document', 'Documents'], ['image', 'Images'], ['pdf', 'PDFs'], ['sheet', 'Spreadsheets']];
const folderColorOptions = [null, 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'gray'];
const colorLabels = { red: 'Red', orange: 'Orange', yellow: 'Yellow', green: 'Green', teal: 'Teal', blue: 'Blue', purple: 'Purple', pink: 'Pink', gray: 'Gray' };
const linkExpiryOptions = [['never', null], ['24', 24], ['168', 168], ['720', 720]];
const nativeRoutes = { document: '/dashboard/documents', note: '/dashboard/notes', sheet: '/dashboard/sheets', slide: '/dashboard/slides', form: '/dashboard/forms', canvas: '/dashboard/canvas', project: '/dashboard/projects', tasklist: '/dashboard/tasks' };
const nativeLabels = { document: 'Documents', note: 'Notes', sheet: 'Sheets', slide: 'Slides', form: 'Forms', canvas: 'Canvas', project: 'Projects', tasklist: 'Tasks' };
const nativeSingular = { documents: 'document', notes: 'note', sheets: 'spreadsheet', slides: 'presentation', forms: 'form', canvas: 'canvas', projects: 'project' };
const uploadsOnline = { subscribe: callback => { window.addEventListener('online', callback); window.addEventListener('offline', callback); return () => { window.removeEventListener('online', callback); window.removeEventListener('offline', callback); }; }, get: () => navigator.onLine, server: () => true };
const preferencesKey = 'visionary.files.preferences.v1';
const recentSearchesKey = 'visionary.files.recent-searches.v1';
const defaultPreferences = { startPage: 'home', density: 'comfortable', previewCards: true };

function readPreferences() {
  if (typeof window === 'undefined') return defaultPreferences;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(preferencesKey) || 'null');
    return {
      startPage: parsed?.startPage === 'my' ? 'my' : 'home',
      density: parsed?.density === 'compact' ? 'compact' : 'comfortable',
      previewCards: parsed?.previewCards !== false,
    };
  } catch { return defaultPreferences; }
}
function readRecentSearches() {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(recentSearchesKey) || '[]');
    return Array.isArray(parsed) ? parsed.filter(item => typeof item === 'string').slice(0, 5) : [];
  } catch { return []; }
}
function formatBytes(value, locale) {
  const bytes = Number(value) || 0;
  if (bytes < 1024) return new Intl.NumberFormat(locale, { style: 'unit', unit: 'byte', unitDisplay: 'narrow', maximumFractionDigits: 0 }).format(bytes);
  const units = ['kilobyte', 'megabyte', 'gigabyte'];
  let size = bytes, index = -1;
  while (size >= 1024 && index < units.length - 1) { size /= 1024; index += 1; }
  return new Intl.NumberFormat(locale, { style: 'unit', unit: units[index], unitDisplay: 'short', maximumFractionDigits: size >= 10 ? 0 : 1 }).format(size);
}
function formatDate(value, locale, withTime = false) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', ...(withTime && { timeStyle: 'short' }) }).format(date);
}
function dateInputValue(value) {
  if (!value) return '';
  return value.slice(0, 10);
}
function uploadError(error, t) {
  if (error?.code === 'unsupported_type') return t('This file type is not supported yet.');
  if (error?.code === 'too_large') return t('Files must be 25 MB or smaller.');
  if (error?.code === 'storage_quota') return t('Storage is full.');
  if (error?.code === 'upload_changed' || error?.code === 'upload_expired') return t('Upload failed.');
  if (error?.status === 413) return t('Files must be 25 MB or smaller.');
  return t('Upload failed.');
}
function actionError(error, t) {
  if (error?.code === 'recipient_unavailable') return t('That account is not available.');
  if (error?.code === 'storage_quota') return t('Storage is full.');
  if (error?.code === 'folder_cycle') return t('A folder cannot be moved inside itself.');
  if (error?.code === 'link_unavailable') return t('This link has expired or was turned off.');
  if (error?.code === 'file_unavailable') return t('This item is no longer available.');
  return t('Your changes could not be saved. Try again.');
}
function itemIcon(item) {
  if (item.kind === 'shortcut') return CornerUpRight;
  if (item.kind === 'folder') return FolderOpen;
  if (item.kind === 'document' || item.kind === 'note') return NotebookPen;
  if (item.kind === 'sheet') return FileSpreadsheet;
  if (item.kind === 'slide') return Presentation;
  if (item.kind === 'form') return ClipboardList;
  if (item.kind === 'canvas') return Shapes;
  if (item.kind === 'project') return FolderKanban;
  if (item.kind === 'tasklist') return ListTodo;
  if (item.previewKind === 'image') return FileImage;
  if (item.previewKind === 'text' || item.previewKind === 'pdf') return FileText;
  return File;
}
function itemSubtitle(item, locale, t) {
  const kind = item.kind === 'shortcut' ? t('Shortcut') : item.kind === 'folder' ? t('Folder') : item.kind !== 'file' ? t(nativeLabels[item.kind] || 'File') : (item.mimeType?.split('/').pop()?.toUpperCase() || t('File'));
  return `${kind} · ${formatDate(item.updatedAt, locale)}`;
}
function typeLabel(item, t) {
  if (item.kind === 'shortcut') return t('Shortcut');
  if (item.kind === 'folder') return t('Folder');
  if (item.kind !== 'file') return t(nativeLabels[item.kind] || 'File');
  if (!item.mimeType) return t('File');
  if (item.mimeType === 'application/pdf') return 'PDF';
  if (item.mimeType.startsWith('image/')) return t('Images');
  if (['text/plain', 'text/markdown', 'text/csv', 'application/json'].includes(item.mimeType)) return t('Text files');
  if (item.mimeType === 'application/zip') return t('Archives');
  if (item.mimeType.includes('wordprocessingml')) return 'DOCX';
  if (item.mimeType.includes('spreadsheetml')) return 'XLSX';
  if (item.mimeType.includes('presentationml')) return 'PPTX';
  return item.mimeType.split('/').pop()?.toUpperCase() || t('File');
}
function triggerDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = fileName; document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function recentGroup(value, locale, t) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return t('Older');
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const stamp = date.getTime();
  if (stamp >= startToday) return t('Today');
  if (stamp >= startToday - 24 * 60 * 60 * 1000) return t('Yesterday');
  if (stamp >= startToday - 7 * 24 * 60 * 60 * 1000) return t('Earlier this week');
  return t('Older');
}

function FileGlyph({ item, size = 20 }) {
  const Icon = itemIcon(item);
  return <span className="files-glyph" data-kind={item.kind} data-preview={item.previewKind || 'none'} data-color={item.color || undefined} aria-hidden="true"><Icon size={size} strokeWidth={1.75} /></span>;
}

function FileCover({ item, client, enabled, online }) {
  const isImage = item.kind === 'file' && item.previewKind === 'image';
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let active = true;
    let objectUrl = null;
    setUrl(null);
    if (!enabled || !isImage || !online || !client) return undefined;
    client.content(item.id).then(({ blob }) => {
      if (!active) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => undefined);
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [client, enabled, isImage, item.id, item.revision, online]);
  if (!enabled) return <span className="files-card-cover files-card-cover-plain" aria-hidden="true"><FileGlyph item={item} size={30} /></span>;
  if (url) return <span className="files-card-cover files-card-cover-image"><img src={url} alt="" /></span>;
  const visualKind = item.kind === 'shortcut' ? 'shortcut' : item.kind;
  return <span className="files-card-cover" data-visual={visualKind} data-color={item.color || undefined} aria-hidden="true">
    {item.kind === 'folder' || item.kind === 'shortcut' ? <FileGlyph item={item} size={34} />
      : item.kind === 'file' ? <FileGlyph item={item} size={30} />
        : <span className="files-cover-boards"><i /><i /><i /></span>}
  </span>;
}

function UploadPanel({ uploads, onCancel, onRetry, onDismiss, t }) {
  if (!uploads.length) return null;
  return <section className="files-upload-panel" aria-label={t('Uploading')}>
    <header className="files-upload-head">
      <strong>{t('Uploading')}</strong>
      <button type="button" className="files-icon-button" aria-label={t('Close')} onClick={onDismiss}><X size={17} aria-hidden="true" /></button>
    </header>
    <ul className="files-upload-list">
      {uploads.map(row => <li key={row.id} className="files-upload-row" data-status={row.status}>
        <div className="files-upload-copy">
          <strong>{row.name}</strong>
          <span>{row.status === 'uploading' ? t('Uploading {percent}%', { percent: row.progress })
            : row.status === 'uploaded' ? t('Uploaded') : row.status === 'cancelled' ? t('Upload cancelled') : row.message}</span>
        </div>
        {row.status === 'uploading' && <div className="files-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={row.progress} aria-label={row.name}>
          <span style={{ inlineSize: row.progress + '%' }} />
        </div>}
        <div className="files-upload-actions">
          {row.status === 'uploading' && <ProductAction variant="quiet" onClick={() => onCancel(row.id)}>{t('Cancel upload')}</ProductAction>}
          {row.status === 'error' && <ProductAction variant="quiet" onClick={() => onRetry(row)}>{t('Try again')}</ProductAction>}
        </div>
      </li>)}
    </ul>
    {uploads.every(row => row.status !== 'uploading') && <div className="files-upload-foot">
      <ProductAction variant="primary" onClick={onDismiss}>{t('Done')}</ProductAction>
    </div>}
  </section>;
}

function DownloadPanel({ downloads, onDismiss, onRetry, onDownloadAgain, t }) {
  if (!downloads.length) return null;
  return <section className="files-upload-panel files-download-panel" aria-label={t('Preparing download')}>
    <header className="files-upload-head">
      <strong>{downloads.some(row => row.status === 'preparing' || row.status === 'zipping') ? t('Preparing download') : t('Download ready')}</strong>
      <button type="button" className="files-icon-button" aria-label={t('Close')} onClick={onDismiss}><X size={17} aria-hidden="true" /></button>
    </header>
    <ul className="files-upload-list">
      {downloads.map(row => <li key={row.id} className="files-upload-row" data-status={row.status}>
        <div className="files-upload-copy">
          <strong>{row.name}</strong>
          <span>{row.status === 'ready' ? t('Download ready') : row.status === 'error' ? row.message : row.message || t('Preparing download…')}</span>
        </div>
        {(row.status === 'preparing' || row.status === 'zipping') && <div className="files-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={row.total ? Math.round((row.done / Math.max(1, row.total)) * 100) : 8} aria-label={row.name}>
          <span style={{ inlineSize: (row.total ? Math.max(6, Math.round((row.done / Math.max(1, row.total)) * 100)) : 12) + '%' }} />
        </div>}
        <div className="files-upload-actions">
          {row.status === 'error' && <ProductAction variant="quiet" onClick={() => onRetry(row)}>{t('Try again')}</ProductAction>}
          {row.status === 'ready' && <ProductAction variant="quiet" onClick={() => onDownloadAgain(row)}>{t('Download')}</ProductAction>}
        </div>
      </li>)}
    </ul>
  </section>;
}

function FilterMenu({ label, value, options, onChange, t }) {
  const current = options.find(option => option[0] === value) || options[0];
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <button type="button" className="files-filter-chip" data-active={value !== options[0][0] || undefined} aria-label={label}>
        <span>{t(current[1])}</span><ChevronDown size={14} aria-hidden="true" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" sideOffset={6} className="files-filter-menu">
      <DropdownMenuLabel>{label}</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
        {options.map(([optionValue, optionLabel]) => <DropdownMenuRadioItem key={optionValue} value={optionValue} className="files-filter-item">
          {t(optionLabel)}
        </DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>;
}

function FolderPicker({ folders, mode, item, busy, error, onSubmit, onCancel, t }) {
  const [tab, setTab] = useState('suggested');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(mode === 'move' ? (item?.parentId || '') : '');
  const byId = useMemo(() => new Map(folders.map(folder => [folder.id, folder])), [folders]);
  const pathOf = useCallback(folder => {
    const names = [folder.name];
    let parent = folder.parentId;
    let guard = 0;
    while (parent && byId.has(parent) && guard < 40) { names.unshift(byId.get(parent).name); parent = byId.get(parent).parentId; guard += 1; }
    return names.join(' / ');
  }, [byId]);
  const descendants = useMemo(() => {
    const blocked = new Set();
    if (mode !== 'move' || item?.kind !== 'folder') return blocked;
    let changed = true;
    blocked.add(item.id);
    while (changed) {
      changed = false;
      for (const folder of folders) {
        if (!blocked.has(folder.id) && folder.parentId && blocked.has(folder.parentId)) { blocked.add(folder.id); changed = true; }
      }
    }
    return blocked;
  }, [folders, item, mode]);
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return folders.filter(folder => {
      if (tab === 'suggested' && folder.parentId && !folder.starred) return false;
      if (tab === 'starred' && !folder.starred) return false;
      if (!term) return true;
      return folder.name.toLowerCase().includes(term) || pathOf(folder).toLowerCase().includes(term);
    }).map(folder => ({ ...folder, path: pathOf(folder), blocked: descendants.has(folder.id) }))
      .sort((a, b) => a.path.localeCompare(b.path));
  }, [descendants, folders, pathOf, query, tab]);
  const destinationFolder = selected ? byId.get(selected) : null;
  const destinationPath = selected ? (destinationFolder ? pathOf(destinationFolder) : '') : t('My files');
  const selectedBlocked = Boolean(selected && descendants.has(selected));
  const choose = id => { if (descendants.has(id)) return; setSelected(id); };
  return <form className="files-dialog-form files-picker" onSubmit={event => { event.preventDefault(); if (busy || selectedBlocked) return; onSubmit(selected || null); }}>
    <DialogHeader>
      <DialogTitle>{mode === 'move' ? t('Move to') : t('Add shortcut to {name}', { name: item?.name || '' })}</DialogTitle>
      <DialogDescription>{t('Current location')}: {destinationPath}</DialogDescription>
    </DialogHeader>
    <div className="files-picker-tabs" role="tablist" aria-label={t('Select a folder')}>
      {[['suggested', 'Suggested'], ['starred', 'Starred'], ['all', 'All locations']].map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className="files-picker-tab" onClick={() => setTab(key)}>{t(label)}</button>)}
    </div>
    <label className="files-picker-search">
      <Search size={16} aria-hidden="true" />
      <span className="sr-only">{t('Search folders')}</span>
      <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={t('Search folders')} aria-label={t('Search folders')} maxLength={80} />
    </label>
    <div className="files-picker-list" role="listbox" aria-label={t('Select a folder')}>
      <button type="button" role="option" aria-selected={selected === ''} className="files-picker-row" data-active={selected === '' || undefined} onClick={() => choose('')}>
        <FolderOpen size={18} aria-hidden="true" /><span><strong>{t('My files')}</strong><small>{t('Root folder')}</small></span>
        {selected === '' && <Check size={17} aria-hidden="true" />}
      </button>
      {visible.map(folder => <button key={folder.id} type="button" role="option" aria-selected={selected === folder.id} aria-disabled={folder.blocked || undefined} disabled={folder.blocked}
        className="files-picker-row" data-active={selected === folder.id || undefined} data-color={folder.color || undefined} onClick={() => choose(folder.id)}>
        <FolderOpen size={18} aria-hidden="true" /><span><strong>{folder.name}</strong><small>{folder.blocked ? t('A folder cannot be moved inside itself.') : folder.path}</small></span>
        {selected === folder.id && <Check size={17} aria-hidden="true" />}
      </button>)}
      {!visible.length && <p className="files-muted files-picker-empty">{t('No folders available.')}</p>}
    </div>
    {error && <p className="files-dialog-error" role="alert">{error}</p>}
    <DialogFooter className="files-dialog-actions">
      <ProductAction variant="quiet" type="button" disabled={busy} onClick={onCancel}>{t('Cancel')}</ProductAction>
      <ProductAction variant="primary" type="submit" busy={busy} disabled={selectedBlocked}>{mode === 'move' ? t('Move here') : t('Add shortcut here')}</ProductAction>
    </DialogFooter>
  </form>;
}

function Inspector({
  detail, query, preview, tab, onTab, onClose, onRename, onShare, onTrash, onRestore, onDelete, onDownload, onPreview, onOpenItem, onStar,
  onManageVersions, onDuplicate, t, locale, busy, online,
}) {
  const item = detail?.item;
  const versions = detail?.versions || [];
  const Icon = item ? itemIcon(item) : File;
  const events = useMemo(() => {
    if (!item) return [];
    const rows = [];
    rows.push({ key: 'created', time: item.createdAt, label: t('Created item'), detail: formatDate(item.createdAt, locale, true), icon: Plus });
    if (item.updatedAt && item.updatedAt !== item.createdAt) rows.push({ key: 'modified', time: item.updatedAt, label: t('Modified item'), detail: formatDate(item.updatedAt, locale, true), icon: Pencil });
    for (const version of versions) {
      if (version.revision === 1 && version.createdAt === item.createdAt) continue;
      rows.push({
        key: `v-${version.revision}`, time: version.createdAt,
        label: t('Version {number}', { number: version.revision }),
        detail: `${formatDate(version.createdAt, locale, true)} · ${formatBytes(version.sizeBytes, locale)}`,
        icon: History, restored: Boolean(item.kind === 'file' && version.revision > 1 && versions.some(old => old.revision < version.revision && old.digest === version.digest)),
      });
    }
    return rows.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
  }, [item, locale, t, versions]);
  return <>
    <button type="button" className="files-inspector-backdrop" aria-label={t('Close')} onClick={onClose} />
    <aside className="files-inspector" aria-label={item ? `${t('Details')} — ${item.name}` : t('Details')}>
      <header className="files-inspector-head">
        <div className="files-inspector-title">
          <span className="files-glyph" data-kind={item?.kind || 'file'} data-preview={item?.previewKind || 'none'} data-color={item?.color || undefined} aria-hidden="true"><Icon size={20} strokeWidth={1.75} /></span>
          <div>
            <strong dir="auto">{item?.name || (query.isPending ? t('Loading files…') : t('Details'))}</strong>
            {item && <span>{item.kind === 'folder' ? t('Folder') : formatBytes(item.sizeBytes, locale)}</span>}
          </div>
        </div>
        <button type="button" className="files-icon-button" aria-label={t('Close')} onClick={onClose}><X size={19} aria-hidden="true" /></button>
      </header>
      <div className="files-inspector-tabs" role="tablist" aria-label={t('Details')}>
        <button type="button" role="tab" aria-selected={tab === 'details'} className="files-inspector-tab" onClick={() => onTab('details')}>{t('Details')}</button>
        <button type="button" role="tab" aria-selected={tab === 'activity'} className="files-inspector-tab" onClick={() => onTab('activity')}>{t('Activity')}</button>
      </div>
      {query.isError && <div className="files-inspector-state" role="alert">
        <CircleAlert size={22} aria-hidden="true" /><p>{t('This item is no longer available.')}</p>
        <ProductAction variant="quiet" onClick={() => query.refetch()}>{t('Try again')}</ProductAction>
      </div>}
      {query.isPending && <div className="files-inspector-state" role="status"><p>{t('Loading files…')}</p></div>}
      {item && tab === 'details' && <>
        <div className="files-inspector-scroll">
          {item.kind === 'file' && <section className="files-preview" aria-label={t('Preview')}>
            {preview.loading && <div className="files-preview-placeholder" role="status">{t('Loading files…')}</div>}
            {preview.error && <div className="files-preview-empty"><FileText size={28} aria-hidden="true" /><p>{preview.error}</p>
              <ProductAction variant="quiet" onClick={() => onDownload(item)}><Download size={16} aria-hidden="true" />{t('Download')}</ProductAction></div>}
            {!preview.loading && !preview.error && preview.kind === 'text' && <pre className="files-preview-text" tabIndex={0}>{preview.text}</pre>}
            {!preview.loading && !preview.error && preview.kind === 'image' && preview.url && <img className="files-preview-image" src={preview.url} alt={item.name} />}
            {!preview.loading && !preview.error && preview.kind === 'pdf' && preview.url && <iframe className="files-preview-pdf" src={preview.url} title={`${t('Preview')} ${item.name}`} />}
            {!preview.loading && !preview.error && !preview.kind && <div className="files-preview-empty"><FileText size={28} aria-hidden="true" /><p>{t('Preview unavailable')}</p><span>{t('Download to view this file.')}</span>
              <ProductAction variant="quiet" onClick={() => onDownload(item)}><Download size={16} aria-hidden="true" />{t('Download')}</ProductAction></div>}
            {online && !preview.loading && !preview.error && preview.kind && <button type="button" className="files-preview-open" onClick={() => onPreview(item)}><Eye size={16} aria-hidden="true" />{t('Open preview')}</button>}
          </section>}
          <div className="files-inspector-actions">
            {item.kind === 'folder' && <ProductAction variant="primary" onClick={() => onOpenItem(item)}>{t('Open folder')}</ProductAction>}
            {item.kind === 'file' && <ProductAction variant="primary" onClick={() => onDownload(item)}><Download size={16} aria-hidden="true" />{t('Download')}</ProductAction>}
            {!['file', 'folder', 'shortcut'].includes(item.kind) && <ProductAction variant="primary" onClick={() => onOpenItem(item)}>{t('Open')}</ProductAction>}
            {item.kind === 'shortcut' && <ProductAction variant="primary" onClick={() => onOpenItem(item)}>{t('Open')}</ProductAction>}
            {item.kind === 'file' && <ProductAction variant="secondary" onClick={() => onPreview(item)}><Eye size={16} aria-hidden="true" />{t('Preview')}</ProductAction>}
            {detail.capabilities.share && <ProductAction onClick={() => onShare(item)}><Share2 size={16} aria-hidden="true" />{t('Share')}</ProductAction>}
            {detail.capabilities.edit && <ProductAction variant="quiet" onClick={() => onRename(item)}><Pencil size={16} aria-hidden="true" />{t('Rename')}</ProductAction>}
            {detail.capabilities.duplicate && <ProductAction variant="quiet" onClick={() => onDuplicate(item)}><Copy size={16} aria-hidden="true" />{t('Make a copy')}</ProductAction>}
            {!item.trashedAt && <ProductAction variant="quiet" onClick={() => onStar(item)}><Star size={16} fill={item.starred ? 'currentColor' : 'none'} aria-hidden="true" />{t(item.starred ? 'Remove star' : 'Star')}</ProductAction>}
            {detail.capabilities.trash && <ProductAction variant="quiet" onClick={() => onTrash(item)}><Trash2 size={16} aria-hidden="true" />{t('Move to trash')}</ProductAction>}
            {detail.capabilities.restore && <ProductAction variant="quiet" onClick={() => onRestore(item)}><RotateCcw size={16} aria-hidden="true" />{t('Restore')}</ProductAction>}
            {detail.capabilities.deleteForever && <ProductAction variant="quiet" onClick={() => onDelete(item)}><Trash2 size={16} aria-hidden="true" />{t('Delete forever')}</ProductAction>}
          </div>
          <section className="files-info" aria-labelledby="files-info-title">
            <h3 id="files-info-title">{t('Information')}</h3>
            <dl>
              <div><dt>{t('Type')}</dt><dd>{typeLabel(item, t)}</dd></div>
              {item.kind === 'file' && <div><dt>{t('File size')}</dt><dd>{formatBytes(item.sizeBytes, locale)}</dd></div>}
              <div><dt>{t('Modified')}</dt><dd><time dateTime={item.updatedAt}>{formatDate(item.updatedAt, locale, true)}</time></dd></div>
              <div><dt>{t('Created')}</dt><dd><time dateTime={item.createdAt}>{formatDate(item.createdAt, locale, true)}</time></dd></div>
              {item.kind === 'file' && <div><dt>{t('Version')}</dt><dd>{item.revision}</dd></div>}
              {item.kind === 'folder' && item.color && <div><dt>{t('Folder color')}</dt><dd>{t(colorLabels[item.color] || 'Default color')}</dd></div>}
              {item.kind === 'shortcut' && <div><dt>{t('Shortcut')}</dt><dd>{t('Open in folder')}</dd></div>}
              {item.shared && <div><dt>{t('Access')}</dt><dd>{t('Shared')}</dd></div>}
            </dl>
          </section>
          {item.kind === 'file' && <section className="files-versions-preview" aria-labelledby="files-versions-preview-title">
            <h3 id="files-versions-preview-title"><History size={16} aria-hidden="true" />{t('Version history')}</h3>
            <p className="files-muted">{versions.length ? `${t('Current')}: ${t('Version {number}', { number: item.revision })}` : t('There are no versions yet.')}</p>
            <ProductAction variant="secondary" onClick={() => onManageVersions(item)}><History size={16} aria-hidden="true" />{t('Manage versions')}</ProductAction>
          </section>}
        </div>
      </>}
      {item && tab === 'activity' && <div className="files-inspector-scroll">
        <section className="files-activity" aria-label={t('Activity')}>
          {events.length ? <ol className="files-activity-list">
            {events.map(event => {
              const EventIcon = event.icon;
              return <li key={event.key}>
                <span className="files-activity-icon" aria-hidden="true"><EventIcon size={15} /></span>
                <div><strong>{event.label}</strong><span>{event.detail}{event.restored ? ` · ${t('Restored from an earlier version')}` : ''}</span></div>
              </li>;
            })}
          </ol> : <p className="files-muted">{t('No activity yet.')}</p>}
        </section>
      </div>}
    </aside>
  </>;
}

function PreviewViewer({
  item, detail, preview, commentsQuery, commentValue, setCommentValue, commentBusy, onComment, onClose, onDownload, onShare,
  t, locale, accountId, online,
}) {
  const [zoom, setZoom] = useState(1);
  const closeRef = useRef(null);
  useEffect(() => { setZoom(1); closeRef.current?.focus(); }, [item?.id]);
  const comments = commentsQuery?.data?.comments || [];
  return <div className="files-viewer" role="dialog" aria-modal="true" aria-label={t('Preview of {name}', { name: item?.name || '' })}>
    <header className="files-viewer-bar">
      <div className="files-viewer-title">
        {item && <FileGlyph item={item} size={18} />}
        <strong dir="auto">{item?.name || t('Loading files…')}</strong>
      </div>
      <div className="files-viewer-tools" role="toolbar" aria-label={t('Preview')}>
        <button type="button" className="files-viewer-button" aria-label={t('Zoom out')} onClick={() => setZoom(value => Math.max(0.5, Math.round((value - 0.25) * 100) / 100))}><ZoomOut size={18} aria-hidden="true" /></button>
        <span className="files-viewer-zoom" aria-live="polite">{Math.round(zoom * 100)}%</span>
        <button type="button" className="files-viewer-button" aria-label={t('Zoom in')} onClick={() => setZoom(value => Math.min(3, Math.round((value + 0.25) * 100) / 100))}><ZoomIn size={18} aria-hidden="true" /></button>
        <button type="button" className="files-viewer-button" aria-label={t('Reset zoom')} onClick={() => setZoom(1)}><RotateCcw size={17} aria-hidden="true" /></button>
        {item && <button type="button" className="files-viewer-button" aria-label={t('Download')} onClick={() => onDownload(item)}><Download size={18} aria-hidden="true" /></button>}
        {detail?.capabilities?.share && item && <button type="button" className="files-viewer-button" aria-label={t('Share')} onClick={() => onShare(item)}><Share2 size={18} aria-hidden="true" /></button>}
      </div>
      <button ref={closeRef} type="button" className="files-viewer-button files-viewer-close" aria-label={t('Close preview')} onClick={onClose}><X size={21} aria-hidden="true" /></button>
    </header>
    <div className="files-viewer-body">
      <section className="files-viewer-stage" aria-label={t('Preview')}>
        {preview.loading && <div className="files-viewer-placeholder" role="status"><Loader2 size={26} className="files-spin" aria-hidden="true" /><span>{t('Loading files…')}</span></div>}
        {preview.error && <div className="files-viewer-placeholder"><FileText size={36} aria-hidden="true" /><strong>{preview.error}</strong><span>{t('Download to view this file.')}</span></div>}
        {!preview.loading && !preview.error && preview.kind === 'text' && <pre className="files-viewer-text" style={{ fontSize: `${Math.round(14 * zoom)}px` }} tabIndex={0}>{preview.text}</pre>}
        {!preview.loading && !preview.error && preview.kind === 'image' && preview.url && <img className="files-viewer-image" src={preview.url} alt={item?.name || ''} style={{ transform: `scale(${zoom})` }} />}
        {!preview.loading && !preview.error && preview.kind === 'pdf' && preview.url && <iframe className="files-viewer-pdf" src={preview.url} title={`${t('Preview')} ${item?.name || ''}`} style={{ transform: `scale(${zoom})` }} />}
        {!preview.loading && !preview.error && !preview.kind && <div className="files-viewer-placeholder"><FileText size={36} aria-hidden="true" /><strong>{t('Preview unavailable')}</strong><span>{t('Download to view this file.')}</span></div>}
      </section>
      {item?.kind === 'file' && <aside className="files-viewer-comments" aria-label={t('Comments')}>
        <header><h2>{t('Comments')}</h2><span>{t('Anyone with access can view comments.')}</span></header>
        <div className="files-viewer-comment-list">
          {commentsQuery?.isPending && <p className="files-muted" role="status">{t('Loading files…')}</p>}
          {commentsQuery?.isError && <p className="files-dialog-error" role="alert">{t('Comments could not be loaded.')}</p>}
          {!commentsQuery?.isPending && !commentsQuery?.isError && comments.length === 0 && <p className="files-muted">{t('No comments yet. Start the conversation.')}</p>}
          {comments.map(comment => <article key={comment.id} className="files-viewer-comment">
            <header><strong>{comment.authorUid === accountId ? t('You') : t('Collaborator')}</strong><time dateTime={comment.createdAt}>{formatDate(comment.createdAt, locale, true)}</time></header>
            <p dir="auto">{comment.body}</p>
          </article>)}
        </div>
        <form className="files-viewer-comment-form" onSubmit={event => { event.preventDefault(); if (!commentBusy && commentValue.trim() && online) onComment(); }}>
          <label htmlFor="files-viewer-comment" className="sr-only">{t('Add a comment…')}</label>
          <textarea id="files-viewer-comment" rows={3} maxLength={2000} value={commentValue} disabled={commentBusy}
            onChange={event => setCommentValue(event.target.value)} placeholder={t('Add a comment…')} />
          <div className="files-viewer-comment-actions">
            <ProductAction variant="quiet" type="button" disabled={commentBusy || !commentValue} onClick={() => setCommentValue('')}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit" disabled={!commentValue.trim() || !online} busy={commentBusy}>{commentBusy ? t('Posting…') : t('Comment')}</ProductAction>
          </div>
        </form>
      </aside>}
    </div>
  </div>;
}

const shortcutGroups = [
  ['Navigation', [
    ['Move down', 'J / ↓'], ['Move up', 'K / ↑'], ['Open item', 'Enter'], ['Show details', 'Ctrl / ⌘ + Shift + D'], ['Show shortcuts', '?'], ['Close dialogs', 'Esc'],
  ]],
  ['Selection', [
    ['Select item', 'X / Space'], ['Select all', 'Ctrl / ⌘ + A'], ['Extend selection down', 'Shift + ↓'], ['Extend selection up', 'Shift + ↑'], ['Clear selection', 'Esc'],
  ]],
  ['Actions', [
    ['Rename item', 'F2'], ['Move to trash', 'Delete'], ['Upload file', 'Ctrl / ⌘ + U'], ['Search files', 'Ctrl / ⌘ + F'],
  ]],
];

function KeyboardShortcutsDialog({ t, onClose }) {
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const groups = shortcutGroups.map(([group, rows]) => [group, rows.filter(([label, keys]) => !term || t(label).toLowerCase().includes(term) || keys.toLowerCase().includes(term))]).filter(([, rows]) => rows.length);
  return <>
    <DialogHeader>
      <DialogTitle>{t('Keyboard shortcuts')}</DialogTitle>
      <DialogDescription>{t('Press ? to open this list from Files.')}</DialogDescription>
    </DialogHeader>
    <label className="files-picker-search">
      <Search size={16} aria-hidden="true" />
      <span className="sr-only">{t('Search shortcuts')}</span>
      <input autoFocus type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={t('Search shortcuts')} aria-label={t('Search shortcuts')} maxLength={80} />
    </label>
    <div className="files-shortcuts-scroll">
      {groups.length ? groups.map(([group, rows]) => <section key={group} className="files-shortcuts-group" aria-label={t(group)}>
        <h3>{t(group)}</h3>
        <dl>{rows.map(([label, keys]) => <div key={label}><dt>{t(label)}</dt><dd><kbd>{keys}</kbd></dd></div>)}</dl>
      </section>) : <p className="files-muted">{t('No shortcuts found.')}</p>}
    </div>
    <DialogFooter className="files-dialog-actions">
      <ProductAction variant="primary" type="button" onClick={onClose}>{t('Close')}</ProductAction>
    </DialogFooter>
  </>;
}

function FilesSettingsDialog({ t, locale, preferences, onPreferences, preference, saveAccountSettings, onClose, navigate, onShortcuts }) {
  const action = useSettingsAction();
  const disabled = action.pending;
  const theme = preference?.settings?.theme || 'system';
  const interfaceLocale = preference?.settings?.interfaceLocale || locale;
  const run = payload => {
    if (disabled || !preference || !saveAccountSettings) return;
    void action.run(payload, preference.revision, saveAccountSettings);
  };
  const updateLocal = patch => onPreferences({ ...preferences, ...patch });
  return <>
    <DialogHeader>
      <DialogTitle>{t('Files settings')}</DialogTitle>
      <DialogDescription>{t('Files preferences are saved on this device.')}</DialogDescription>
    </DialogHeader>
    <div className="files-settings">
      <section className="files-settings-group" aria-labelledby="files-settings-start-title">
        <h3 id="files-settings-start-title">{t('Start page')}</h3>
        <div className="files-choice-row" role="radiogroup" aria-labelledby="files-settings-start-title">
          {[['home', 'Home'], ['my', 'My files']].map(([value, label]) => <label key={value} className="files-choice" data-checked={preferences.startPage === value || undefined}>
            <input type="radio" name="files-start-page" value={value} checked={preferences.startPage === value} onChange={() => updateLocal({ startPage: value })} />
            <span>{t(label)}</span>
          </label>)}
        </div>
      </section>
      <section className="files-settings-group" aria-labelledby="files-settings-density-title">
        <h3 id="files-settings-density-title">{t('Density')}</h3>
        <div className="files-choice-row" role="radiogroup" aria-labelledby="files-settings-density-title">
          {[['comfortable', 'Comfortable'], ['compact', 'Compact']].map(([value, label]) => <label key={value} className="files-choice" data-checked={preferences.density === value || undefined}>
            <input type="radio" name="files-density" value={value} checked={preferences.density === value} onChange={() => updateLocal({ density: value })} />
            <span>{t(label)}</span>
          </label>)}
        </div>
      </section>
      <section className="files-settings-group" aria-labelledby="files-settings-preview-title">
        <h3 id="files-settings-preview-title">{t('Show preview cards')}</h3>
        <label className="files-settings-check">
          <input type="checkbox" checked={preferences.previewCards} onChange={event => updateLocal({ previewCards: event.target.checked })} />
          <span>{t('Show file previews in grid view.')}</span>
        </label>
      </section>
      <section className="files-settings-group" aria-labelledby="files-settings-appearance-title">
        <h3 id="files-settings-appearance-title">{t('Appearance')}</h3>
        <div className="files-choice-row" role="radiogroup" aria-labelledby="files-settings-appearance-title">
          {[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']].map(([value, label]) => <label key={value} className="files-choice" data-checked={theme === value || undefined}>
            <input type="radio" name="files-theme" value={value} checked={theme === value} disabled={disabled || !saveAccountSettings}
              onChange={() => { if (theme !== value) run({ theme: value }); }} />
            <span>{t(label)}</span>
          </label>)}
        </div>
      </section>
      <section className="files-settings-group" aria-labelledby="files-settings-language-title">
        <h3 id="files-settings-language-title">{t('Language')}</h3>
        <div className="files-choice-row" role="radiogroup" aria-labelledby="files-settings-language-title">
          {[['en', 'English'], ['hi', 'Hindi'], ['bn', 'Bengali']].map(([value, label]) => <label key={value} className="files-choice" data-checked={interfaceLocale === value || undefined}>
            <input type="radio" name="files-language" value={value} checked={interfaceLocale === value} disabled={disabled || !saveAccountSettings}
              onChange={() => { if (interfaceLocale !== value) run({ interfaceLocale: value }); }} />
            <span lang={value}>{t(label)}</span>
          </label>)}
        </div>
      </section>
      {action.pending && <p className="files-muted" role="status">{t('Saving…')}</p>}
      {action.status === 'saved' && <p className="files-muted" role="status">{t('Preferences saved')}</p>}
      {action.status && action.status !== 'saved' && <p className="files-dialog-error" role="alert">{t('Preferences could not be saved.')}</p>}
      <div className="files-settings-links">
        <ProductAction variant="quiet" type="button" onClick={onShortcuts}><Keyboard size={16} aria-hidden="true" />{t('Keyboard shortcuts')}</ProductAction>
        <ProductAction variant="quiet" type="button" onClick={() => { onClose(); navigate('/dashboard/settings'); }}>{t('Open full settings')}</ProductAction>
        <ProductAction variant="quiet" type="button" onClick={() => { onClose(); navigate('/dashboard/support'); }}><MessageSquare size={16} aria-hidden="true" />{t('Help & feedback')}</ProductAction>
      </div>
    </div>
    <DialogFooter className="files-dialog-actions">
      <ProductAction variant="primary" type="button" onClick={onClose}>{t('Done')}</ProductAction>
    </DialogFooter>
  </>;
}

export default function WorkspaceFiles() {
  const workspaceScope = useWorkspace();
  const { ctx, preference, saveAccountSettings } = workspaceScope;
  const { account, user } = useAuth();
  const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceFilesCopy(locale), [locale]);
  const online = useSyncExternalStore(uploadsOnline.subscribe, uploadsOnline.get, uploadsOnline.server);
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [preferences, setPreferences] = useState(readPreferences);
  useEffect(() => {
    try { window.localStorage.setItem(preferencesKey, JSON.stringify(preferences)); } catch { /* device preference only */ }
  }, [preferences]);
  const rawView = params.get('view');
  const view = views.includes(rawView) ? rawView : preferences.startPage;
  const folderId = params.get('folder') || null;
  const selectedId = params.get('item') || null;
  const search = params.get('q') || '';
  const type = typeOptions.some(option => option[0] === params.get('type')) ? params.get('type') : 'all';
  const sort = sorts.includes(params.get('sort')) ? params.get('sort') : ((view === 'home' || view === 'recent') ? 'updated' : 'name');
  const date = dates.includes(params.get('date')) ? params.get('date') : 'any';
  const fromDate = dateInputValue(params.get('from') || '');
  const toDate = dateInputValue(params.get('to') || '');
  const owner = owners.includes(params.get('owner')) ? params.get('owner') : 'any';
  const display = params.get('display') === 'grid' ? 'grid' : 'list';
  const linkToken = params.get('link') || '';
  const [searchInput, setSearchInput] = useState(search);
  const [searchPanelOpen, setSearchPanelOpen] = useState(false);
  const [recentSearches, setRecentSearches] = useState(readRecentSearches);
  const searchWrapRef = useRef(null);
  const [notice, setNotice] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogError, setDialogError] = useState('');
  const [dialogValue, setDialogValue] = useState('');
  const [dialogCapability, setDialogCapability] = useState('viewer');
  const [linkCapability, setLinkCapability] = useState('viewer');
  const [linkExpiry, setLinkExpiry] = useState('never');
  const [linkUrl, setLinkUrl] = useState('');
  const [openingLink, setOpeningLink] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [uploads, setUploads] = useState([]);
  const uploadsRef = useRef(new Map());
  const fileInput = useRef(null);
  const versionInput = useRef(null);
  const [versionTarget, setVersionTarget] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [preview, setPreview] = useState({ loading: false, error: null, kind: null, url: null, text: null });
  const [viewerOpen, setViewerOpen] = useState(false);
  const [commentValue, setCommentValue] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [inspectorTab, setInspectorTab] = useState('details');
  const [downloads, setDownloads] = useState([]);
  const downloadsRef = useRef(new Map());
  const [dateDraft, setDateDraft] = useState({ from: '', to: '' });
  const [activeIndex, setActiveIndex] = useState(-1);
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(false);
  const rowRefs = useRef(new Map());
  const keyboardFocusRef = useRef(false);

  const workspaceId = ctx?.workspaceId;
  const accountId = account?.id;
  const client = useMemo(() => createWorkspaceFilesClient({
    getAccountId: () => accountId,
    workspaceId,
  }), [accountId, workspaceId]);
  const queryRoot = useMemo(() => ['account', accountId, 'workspace-files', workspaceId], [accountId, workspaceId]);
  const appsClient = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => accountId, workspaceId }), [accountId, workspaceId]);

  const updateParams = useCallback((changes, { replace = false } = {}) => {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      for (const [key, value] of Object.entries(changes)) {
        if (value === null || value === undefined || value === '') next.delete(key);
        else next.set(key, String(value));
      }
      return next;
    }, { replace });
  }, [setParams]);
  useEffect(() => { setSearchInput(search); }, [search]);
  useEffect(() => {
    function closePanel(event) {
      if (searchWrapRef.current && !searchWrapRef.current.contains(event.target)) setSearchPanelOpen(false);
    }
    document.addEventListener('mousedown', closePanel);
    return () => document.removeEventListener('mousedown', closePanel);
  }, []);

  const listView = view === 'storage' ? 'home' : view;
  const sharedFolder = view === 'shared' && Boolean(folderId);
  const listQuery = useInfiniteQuery({
    queryKey: [...queryRoot, 'list', listView, folderId, search, type, sort, date, owner, fromDate, toDate],
    enabled: Boolean(accountId && workspaceId && online && !linkToken && view !== 'storage'),
    retry: false,
    staleTime: 5000,
    refetchInterval: 20000,
    initialPageParam: null,
    queryFn: ({ signal, pageParam }) => client.list({
      view: listView,
      parentId: ['my', 'home', 'shared'].includes(listView) ? folderId : null,
      q: search,
      type,
      sort, date, owner,
      ...(fromDate ? { from: fromDate } : {}),
      ...(toDate ? { to: toDate } : {}),
      after: pageParam,
    }, signal),
    getNextPageParam: last => last.nextCursor || undefined,
  });
  const storageQuery = useQuery({
    queryKey: [...queryRoot, 'storage', sort],
    enabled: Boolean(accountId && workspaceId && online && view === 'storage'),
    retry: false,
    staleTime: 5000,
    queryFn: ({ signal }) => client.list({ view: 'home', type: 'file', sort: 'size' }, signal),
  });
  const detailTarget = dialog?.type === 'versions' ? dialog.item?.id : selectedId;
  const detailQuery = useQuery({
    queryKey: [...queryRoot, 'detail', detailTarget],
    enabled: Boolean(accountId && workspaceId && detailTarget && online),
    retry: false,
    staleTime: 3000,
    queryFn: ({ signal }) => client.detail(detailTarget, signal),
  });
  const moveFolders = useQuery({
    queryKey: [...queryRoot, 'folders'],
    enabled: Boolean(accountId && workspaceId && (dialog?.type === 'move' || dialog?.type === 'shortcut') && online),
    retry: false,
    staleTime: 0,
    queryFn: ({ signal }) => client.folders(signal),
  });
  const sharesQuery = useQuery({
    queryKey: [...queryRoot, 'shares', dialog?.item?.id],
    enabled: Boolean(accountId && workspaceId && dialog?.type === 'share' && dialog?.item?.id && online),
    retry: false,
    queryFn: ({ signal }) => client.shares(dialog.item.id, signal),
  });
  const linksQuery = useQuery({
    queryKey: [...queryRoot, 'links', dialog?.item?.id],
    enabled: Boolean(accountId && workspaceId && dialog?.type === 'share' && dialog?.item?.id && online),
    retry: false,
    queryFn: ({ signal }) => client.links(dialog.item.id, signal),
  });
  const commentsQuery = useQuery({
    queryKey: [...queryRoot, 'comments', selectedId],
    enabled: Boolean(accountId && workspaceId && selectedId && viewerOpen && online),
    retry: false,
    staleTime: 0,
    queryFn: ({ signal }) => client.comments(selectedId, signal),
  });

  const refresh = useCallback(async (detailId = null) => {
    await queryClient.invalidateQueries({ queryKey: queryRoot });
    if (detailId) await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'detail', detailId] });
  }, [queryClient, queryRoot]);
  useEffect(() => {
    if (dialog?.type !== 'share' || !dialog?.item?.id) return;
    void queryClient.refetchQueries({ queryKey: [...queryRoot, 'shares', dialog.item.id], exact: true });
    void queryClient.refetchQueries({ queryKey: [...queryRoot, 'links', dialog.item.id], exact: true });
  }, [dialog?.type, dialog?.item?.id, queryClient, queryRoot]);
  useEffect(() => {
    if (!linkToken || !accountId || !workspaceId) return undefined;
    let cancelled = false;
    setOpeningLink(true);
    client.redeemLink(linkToken).then(result => {
      if (cancelled) return;
      setOpeningLink(false);
      const item = result?.item;
      if (!item?.id) {
        updateParams({ link: null }, { replace: true });
        announce(t('This link has expired or was turned off.'), 'error');
        return;
      }
      if (nativeRoutes[item.kind]) {
        announce(t('Link opened'));
        navigate(nativeRoutes[item.kind] + '?item=' + encodeURIComponent(item.id), { replace: true });
        return;
      }
      if (item.kind === 'shortcut' && item.shortcutTargetId) {
        client.detail(item.shortcutTargetId).then(target => {
          if (cancelled) return;
          const actual = target?.item;
          if (!actual) { announce(t('This item is no longer available.'), 'error'); return; }
          updateParams({
            view: 'shared', folder: actual.kind === 'folder' ? actual.id : null, item: actual.kind === 'file' ? actual.id : null,
            link: null, q: null, type: 'all', date: null, owner: null, sort: 'name',
          }, { replace: true });
          announce(t('Link opened'));
          void refresh();
        }).catch(error => { if (!cancelled) announce(actionError(error, t), 'error'); });
        return;
      }
      updateParams({
        view: 'shared', folder: item.kind === 'folder' ? item.id : null, item: item.kind === 'file' ? item.id : null,
        link: null, q: null, type: 'all', date: null, owner: null, sort: 'name',
      }, { replace: true });
      announce(t('Link opened'));
      void refresh();
    }).catch(error => {
      if (cancelled) return;
      setOpeningLink(false);
      updateParams({ link: null }, { replace: true });
      announce(actionError(error, t), 'error');
      void refresh();
    });
    return () => { cancelled = true; };
  }, [linkToken, accountId, workspaceId, client, updateParams, refresh, t, navigate]);

  const detail = detailQuery.data?.item;
  useEffect(() => {
    let mounted = true;
    let objectUrl = null;
    setPreview({ loading: false, error: null, kind: null, url: null, text: null });
    if (!detail || detail.kind !== 'file' || !selectedId) return undefined;
    if (!online) { setPreview({ loading: false, error: t('Reconnect to load your files.'), kind: null, url: null, text: null }); return undefined; }
    const controller = new AbortController();
    setPreview({ loading: true, error: null, kind: null, url: null, text: null });
    client.content(detail.id, { signal: controller.signal }).then(async ({ blob }) => {
      if (!mounted) return;
      if (detail.previewKind === 'text') {
        const text = await blob.text();
        if (mounted) setPreview({ loading: false, error: null, kind: 'text', url: null, text });
      } else if (detail.previewKind === 'image' || detail.previewKind === 'pdf') {
        objectUrl = URL.createObjectURL(blob);
        if (mounted) setPreview({ loading: false, error: null, kind: detail.previewKind, url: objectUrl, text: null });
      } else {
        setPreview({ loading: false, error: null, kind: null, url: null, text: null });
      }
    }).catch(error => {
      if (!mounted || error?.name === 'AbortError') return;
      setPreview({ loading: false, error: t('Preview unavailable'), kind: null, url: null, text: null });
    });
    return () => { mounted = false; controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [client, detail?.id, detail?.revision, detail?.previewKind, online, selectedId, t]);

  useEffect(() => () => {
    for (const entry of uploadsRef.current.values()) entry.controller.abort();
    uploadsRef.current.clear();
    for (const entry of downloadsRef.current.values()) if (entry.url) URL.revokeObjectURL(entry.url);
    downloadsRef.current.clear();
  }, []);
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(null), notice.action ? 8500 : 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => { setInspectorTab('details'); setActiveIndex(-1); setCommentValue(''); }, [selectedId, view, folderId]);
  useEffect(() => { if (!viewerOpen) return undefined; const onKey = event => { if (event.key === 'Escape') { setViewerOpen(false); } }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, [viewerOpen]);

  const canAdd = (view === 'home' || view === 'my') && !sharedFolder;
  const addParentId = view === 'my' ? folderId : null;
  const selectable = view !== 'shared' && view !== 'storage';
  const pages = listQuery.data?.pages || [];
  const firstPage = pages[0];
  const items = pages.flatMap(page => page.items || []);
  const storageItems = storageQuery.data?.items || [];
  const usage = view === 'storage' ? (storageQuery.data?.usage || { usedBytes: 0, limitBytes: 500 * 1024 * 1024 }) : (firstPage?.usage || { usedBytes: 0, limitBytes: 500 * 1024 * 1024 });
  const breadcrumbs = firstPage?.breadcrumbs || [];
  const currentViewTitle = sharedFolder ? (breadcrumbs.at(-1)?.name || t('Shared with me'))
    : (view === 'my' && folderId ? (breadcrumbs.at(-1)?.name || t('My files'))
      : view === 'home' ? t('Home') : view === 'my' ? t('My files') : view === 'shared' ? t('Shared with me')
      : view === 'recent' ? t('Recent') : view === 'starred' ? t('Starred') : view === 'storage' ? t('Storage') : t('Trash'));
  const quotaPercent = Math.min(100, Math.round((usage.usedBytes / Math.max(1, usage.limitBytes)) * 100));
  const selectedItems = selectable ? items.filter(item => selectedIds.has(item.id)) : [];
  const hasActiveFilters = Boolean(search || type !== 'all' || date !== 'any' || owner !== 'any' || fromDate || toDate);
  const homeSections = view === 'home' && !folderId && !hasActiveFilters && !suggestionsDismissed && items.length > 0;
  const suggestedFolders = homeSections ? items.filter(item => item.kind === 'folder' || item.kind === 'shortcut') : [];
  const suggestedFiles = homeSections ? items.filter(item => item.kind !== 'folder' && item.kind !== 'shortcut') : [];
  const orderedItems = homeSections ? [...suggestedFolders, ...suggestedFiles] : items;

  useEffect(() => {
    setSelectedIds(new Set());
  }, [view, folderId, search, type, sort, date, owner, fromDate, toDate, display]);
  useEffect(() => {
    setActiveIndex(index => {
      if (!orderedItems.length) return -1;
      if (index < 0) return -1;
      return Math.min(index, orderedItems.length - 1);
    });
  }, [orderedItems.length]);
  useEffect(() => {
    if (!keyboardFocusRef.current) return;
    keyboardFocusRef.current = false;
    const item = orderedItems[activeIndex];
    if (item) rowRefs.current.get(item.id)?.focus();
  }, [activeIndex, orderedItems]);

  function announce(text, tone = 'info', action = null) { setNotice({ text, tone, action }); }
  function updatePreferences(next) { setPreferences(next); }
  async function openItem(item) {
    if (item.kind === 'shortcut' && item.shortcutTargetId) {
      try {
        const result = await client.detail(item.shortcutTargetId);
        if (result?.item?.trashedAt) { announce(t('This item is no longer available.'), 'error'); return; }
        if (result?.item) return openItem(result.item);
      } catch (error) { announce(actionError(error, t), 'error'); return; }
      return;
    }
    if (nativeRoutes[item.kind]) { navigate(nativeRoutes[item.kind] + '?item=' + encodeURIComponent(item.id)); return; }
    if (item.kind === 'folder') {
      if (view === 'shared') updateParams({ folder: item.id, item: null, q: null });
      else updateParams({ view: 'my', folder: item.id, item: null, q: null, type: 'all' });
      return;
    }
    updateParams({ item: item.id });
  }
  function openPreview(item) {
    if (item.kind !== 'file') { void openItem(item); return; }
    if (selectedId !== item.id) updateParams({ item: item.id });
    setViewerOpen(true);
  }
  function selectView(next) {
    updateParams({ view: next, folder: null, item: null, q: null, type: 'all', date: null, owner: null, from: null, to: null, sort: next === 'home' || next === 'recent' ? 'updated' : 'name' });
  }
  function runSearch(value) {
    const term = value.trim();
    setSearchInput(term);
    setSearchPanelOpen(false);
    updateParams({ q: term || null, folder: null, item: null });
    if (term) {
      setRecentSearches(previous => {
        const next = [term, ...previous.filter(row => row !== term)].slice(0, 5);
        try { window.localStorage.setItem(recentSearchesKey, JSON.stringify(next)); } catch { /* device preference only */ }
        return next;
      });
    }
  }
  function submitSearch(event) {
    event.preventDefault();
    runSearch(searchInput);
  }
  function clearFilters() {
    setSearchInput('');
    updateParams({ q: null, type: null, date: null, owner: null, from: null, to: null });
  }
  function updateType(value) { updateParams({ type: value === 'all' ? null : value }); }
  function updateDate(value) { updateParams({ date: value === 'any' ? null : value, from: null, to: null }); }
  function updateOwner(value) { updateParams({ owner: value === 'any' ? null : value }); }
  function updateSort(value) { updateParams({ sort: value }); }
  function removeFilter(changes) { updateParams(changes); if (changes.q !== undefined) setSearchInput(''); }

  async function createNativeResource(app) {
    try {
      const name = `${t('Untitled')} ${t(nativeSingular[app] || nativeLabels[app])}`;
      const created = await appsClient.appCreate(app, name, null);
      navigate(nativeRoutes[app] + '?item=' + encodeURIComponent(created.item.id));
    } catch (error) { announce(actionError(error, t), 'error'); }
  }
  async function downloadItem(item) {
    if (item.kind === 'folder') { await downloadFolder(item); return; }
    if (item.kind === 'shortcut') { await openItem(item); return; }
    if (item.kind !== 'file') { await openItem(item); return; }
    try {
      const { blob } = await client.content(item.id, { download: true });
      triggerDownload(blob, item.name);
    } catch (error) { announce(actionError(error, t), 'error'); }
  }
  async function downloadVersion(item, version) {
    try {
      const { blob } = await client.content(item.id, { version: version.revision, download: true });
      triggerDownload(blob, version.name || item.name);
    } catch (error) { announce(actionError(error, t), 'error'); }
  }
  async function downloadFolder(item) {
    const id = crypto.randomUUID();
    const fileName = `${item.name}.zip`;
    const entry = { id, item, name: fileName, status: 'preparing', message: t('Preparing download…'), done: 0, total: 0 };
    downloadsRef.current.set(id, entry);
    setDownloads(rows => [...rows, { id, name: fileName, status: 'preparing', message: t('Preparing download…'), done: 0, total: 0 }]);
    const update = patch => setDownloads(rows => rows.map(row => row.id === id ? { ...row, ...patch } : row));
    try {
      const result = await collectFolderArchive(item, client, progress => {
        if (progress.phase === 'zipping') update({ status: 'zipping', message: t('Zipping {done} of {total}', { done: progress.done, total: progress.total }), done: progress.done, total: progress.total });
        else if (progress.phase === 'packaging') update({ status: 'zipping', message: t('Packaging ZIP file…') });
      });
      const url = URL.createObjectURL(result.blob);
      downloadsRef.current.set(id, { ...entry, url });
      update({ status: 'ready', message: t('Download ready'), url, done: result.files, total: result.files });
      triggerDownload(result.blob, result.fileName);
      announce(result.skipped.length ? t('Some Visionary items are not included in ZIP downloads yet.') : t('Downloaded {count} files', { count: result.files }));
    } catch (error) {
      update({ status: 'error', message: error?.code === 'folder_too_large' ? t('Folder is too large to download at once.') : t('Download failed') });
      announce(error?.code === 'folder_too_large' ? t('Folder is too large to download at once.') : t('Download failed'), 'error');
    }
  }
  function retryDownload(row) {
    const entry = downloadsRef.current.get(row.id);
    if (!entry?.item) return;
    setDownloads(rows => rows.filter(item => item.id !== row.id));
    downloadsRef.current.delete(row.id);
    if (entry.url) URL.revokeObjectURL(entry.url);
    void downloadFolder(entry.item);
  }
  function downloadAgain(row) {
    const entry = downloadsRef.current.get(row.id);
    if (!entry?.url) return;
    const link = document.createElement('a'); link.href = entry.url; link.download = row.name; document.body.appendChild(link); link.click(); link.remove();
  }
  async function copyItemLink(item) {
    if (!item || item.shared || item.capability === 'viewer' || item.trashedAt) return;
    try {
      const created = await client.createLink(item.id, 'viewer', null);
      const url = window.location.origin + created.url;
      await navigator.clipboard.writeText(url);
      announce(t('Link copied'), 'info', { label: t('Manage access'), onClick: () => openDialog({ type: 'share', item }) });
    } catch (error) {
      if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') announce(t('Could not copy the link.'), 'error');
      else announce(actionError(error, t), 'error');
    }
  }
  async function toggleStar(item) {
    try {
      await client.star(item.id, !item.starred);
      await refresh(item.id);
    } catch (error) { announce(actionError(error, t), 'error'); }
  }
  async function updateColor(item, color) {
    try {
      await client.color(item.id, color);
      await refresh(item.id);
      announce(t('Folder color updated'));
    } catch (error) { announce(actionError(error, t), 'error'); }
  }
  async function duplicateItem(item, parentId = null) {
    try {
      await client.duplicate(item.id, parentId);
      await refresh();
      announce(t('Copied to Files'));
    } catch (error) { announce(actionError(error, t), 'error'); }
  }
  function toggleSelected(id) {
    setSelectedIds(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function toggleSelectAll() {
    setSelectedIds(previous => previous.size >= items.length ? new Set() : new Set(items.map(item => item.id)));
  }
  async function runBulk(action) {
    const targets = items.filter(item => selectedIds.has(item.id));
    if (!targets.length || bulkBusy) return;
    setBulkBusy(true);
    let failed = 0;
    try {
      for (const item of targets) {
        try {
          if (action === 'star') await client.star(item.id, !targets.every(row => row.starred));
          else if (action === 'trash') await client.trash(item.id);
          else if (action === 'restore') await client.restore(item.id);
          else if (action === 'delete') await client.deleteForever(item.id);
        } catch { failed += 1; }
      }
      setSelectedIds(new Set());
      if (action === 'delete') setDialog(null);
      await refresh(selectedId && targets.some(item => item.id === selectedId) && action !== 'delete' ? selectedId : null);
      if (failed) announce(t('Some items could not be updated.'), 'error');
      else announce(t(action === 'star' ? 'Favorites updated' : action === 'trash' ? 'Items moved to trash'
        : action === 'restore' ? 'Items restored' : 'Items deleted'));
    } finally { setBulkBusy(false); }
  }
  async function trashItem(item) {
    setDialogBusy(true); setDialogError('');
    try {
      await client.trash(item.id);
      setDialog(null); updateParams({ item: null });
      await refresh();
      announce(t('Moved to trash'), 'info', {
        label: t('Undo'), onClick: async () => {
          try { await client.restore(item.id); await refresh(); announce(t('Restored')); }
          catch (error) { announce(actionError(error, t), 'error'); }
        },
      });
    } catch (error) { setDialogError(actionError(error, t)); }
    finally { setDialogBusy(false); }
  }
  function showLocation(item) {
    if (!item) return;
    updateParams({ view: 'my', folder: item.parentId || null, item: null, q: null, type: null, date: null, owner: null, from: null, to: null });
  }
  async function restoreItem(item) {
    try {
      await client.restore(item.id);
      updateParams({ item: null });
      await refresh();
      announce(t('Restored'), 'info', { label: t('Show file location'), onClick: () => showLocation(item) });
    } catch (error) { announce(actionError(error, t), 'error'); }
  }
  async function deleteForever(item) {
    setDialogBusy(true); setDialogError('');
    try {
      await client.deleteForever(item.id);
      setDialog(null); updateParams({ item: null });
      await refresh();
      announce(t('Deleted'));
    } catch (error) { setDialogError(actionError(error, t)); }
    finally { setDialogBusy(false); }
  }
  async function allTrashItems() {
    const rows = [];
    let after = null;
    for (let page = 0; page < 20; page += 1) {
      const result = await client.list({ view: 'trash', sort: 'updated', after: after || undefined });
      rows.push(...(result.items || []));
      if (!result.nextCursor) break;
      after = result.nextCursor;
    }
    return rows;
  }
  async function emptyBin() {
    setDialogBusy(true); setDialogError('');
    let failed = 0;
    try {
      const rows = await allTrashItems();
      for (const item of rows) { try { await client.deleteForever(item.id); } catch { failed += 1; } }
      setDialog(null);
      await refresh();
      if (failed) announce(t('Some items could not be updated.'), 'error');
      else announce(t('Items deleted'));
    } catch (error) { setDialogError(actionError(error, t)); }
    finally { setDialogBusy(false); }
  }
  async function restoreVersion(item, version) {
    setDialogBusy(true); setDialogError('');
    try {
      await client.restoreVersion(item.id, version.revision);
      await refresh(item.id);
      announce(t('Version restored'));
    } catch (error) { announce(t('Version could not be restored.'), 'error'); }
    finally { setDialogBusy(false); }
  }
  function openDialog(next) {
    setDialog(next); setDialogError(''); setDialogBusy(false);
    if (next.type === 'folder') setDialogValue('');
    else if (next.type === 'rename') setDialogValue(next.item?.name || '');
    else if (next.type === 'move' || next.type === 'shortcut') setDialogValue(next.item?.parentId || '');
    else if (next.type === 'share') setDialogValue('');
    else if (next.type === 'date') setDateDraft({ from: fromDate, to: toDate });
    if (next.type === 'share') {
      setDialogCapability('viewer');
      setLinkCapability('viewer');
      setLinkExpiry('never');
      setLinkUrl('');
    }
  }
  async function submitFolder(event) {
    event.preventDefault();
    if (!dialogValue.trim()) return;
    setDialogBusy(true); setDialogError('');
    try {
      const result = await client.createFolder({ name: dialogValue.trim(), parentId: addParentId });
      setDialog(null);
      await refresh();
      announce(t('Folder created'));
      if (result?.item?.id && view === 'home') updateParams({ view: 'my', folder: result.item.parentId || null, item: null, q: null });
    } catch (error) { setDialogError(error?.code === 'storage_quota' ? t('Storage is full.') : t('Folder could not be created.')); }
    finally { setDialogBusy(false); }
  }
  async function submitRename(event) {
    event.preventDefault();
    if (!dialog?.item || !dialogValue.trim()) return;
    const item = dialog.item;
    const previousName = item.name;
    setDialogBusy(true); setDialogError('');
    try {
      await client.rename(item.id, dialogValue.trim());
      setDialog(null);
      await refresh(item.id);
      announce(t('Item renamed'), 'info', {
        label: t('Undo'), onClick: async () => {
          try { await client.rename(item.id, previousName); await refresh(item.id); announce(t('Item renamed')); }
          catch (error) { announce(actionError(error, t), 'error'); }
        },
      });
    } catch (error) { setDialogError(error?.status ? actionError(error, t) : t('Rename failed')); }
    finally { setDialogBusy(false); }
  }
  async function submitMove(parentId) {
    if (!dialog?.item) return;
    const item = dialog.item;
    const previousParent = item.parentId || null;
    setDialogBusy(true); setDialogError('');
    try {
      await client.move(item.id, parentId || null);
      setDialog(null);
      await refresh();
      announce(t('Item moved'), 'info', {
        label: t('Undo'), onClick: async () => {
          try { await client.move(item.id, previousParent); await refresh(); announce(t('Item moved')); }
          catch (error) { announce(actionError(error, t), 'error'); }
        },
      });
    } catch (error) { setDialogError(actionError(error, t)); }
    finally { setDialogBusy(false); }
  }
  async function submitShortcut(parentId) {
    if (!dialog?.item) return;
    const item = dialog.item;
    setDialogBusy(true); setDialogError('');
    try {
      await client.shortcut(item.id, parentId || null);
      setDialog(null);
      await refresh();
      announce(t('Shortcut added'), 'info', { label: t('Show file location'), onClick: () => updateParams({ view: 'my', folder: parentId || null, item: null, q: null, type: null, date: null, owner: null, from: null, to: null }) });
    } catch (error) { setDialogError(actionError(error, t)); }
    finally { setDialogBusy(false); }
  }
  function applyCustomDate(event) {
    event.preventDefault();
    if (dateDraft.from && dateDraft.to && dateDraft.from > dateDraft.to) { setDialogError(t('No files match these filters.')); return; }
    const hasRange = Boolean(dateDraft.from || dateDraft.to);
    updateParams({ date: hasRange ? 'custom' : null, from: dateDraft.from || null, to: dateDraft.to || null });
    setDialog(null); setDialogError('');
  }
  async function submitShare(event) {
    event.preventDefault();
    if (!dialog?.item || !dialogValue.trim()) return;
    setDialogBusy(true); setDialogError('');
    try {
      await client.addShare(dialog.item.id, dialogValue.trim(), dialogCapability);
      setDialogValue('');
      await sharesQuery.refetch();
      await refresh(dialog.item.id);
      announce(t('Access updated'));
    } catch (error) { setDialogError(actionError(error, t)); }
    finally { setDialogBusy(false); }
  }
  async function revokeShare(share) {
    if (!dialog?.item) return;
    setDialogBusy(true); setDialogError('');
    try {
      await client.revokeShare(dialog.item.id, share.id);
      await sharesQuery.refetch();
      await refresh(dialog.item.id);
      announce(t('Access removed'));
    } catch (error) { setDialogError(actionError(error, t)); }
    finally { setDialogBusy(false); }
  }
  async function createLink() {
    if (!dialog?.item) return;
    setDialogBusy(true); setDialogError('');
    try {
      const hours = linkExpiryOptions.find(([value]) => value === linkExpiry)?.[1] ?? null;
      const result = await client.createLink(dialog.item.id, linkCapability, hours);
      setLinkUrl(window.location.origin + result.url);
      await linksQuery.refetch();
      await refresh(dialog.item.id);
      announce(t('Link created'));
    } catch (error) { setDialogError(actionError(error, t)); }
    finally { setDialogBusy(false); }
  }
  async function revokeLink(link) {
    if (!dialog?.item) return;
    setDialogBusy(true); setDialogError('');
    try {
      await client.revokeLink(dialog.item.id, link.id);
      setLinkUrl('');
      await linksQuery.refetch();
      await refresh(dialog.item.id);
      announce(t('Link revoked'));
    } catch (error) { setDialogError(actionError(error, t)); }
    finally { setDialogBusy(false); }
  }
  async function copyLink() {
    if (!linkUrl) return;
    try {
      await navigator.clipboard.writeText(linkUrl);
      announce(t('Link copied'));
    } catch { setDialogError(t('Link could not be copied.')); }
  }
  async function submitComment() {
    if (!selectedId || !commentValue.trim() || commentBusy) return;
    setCommentBusy(true);
    try {
      await client.addComment(selectedId, commentValue.trim());
      setCommentValue('');
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'comments', selectedId] });
      announce(t('Comment posted'));
    } catch (error) { announce(t('Comment could not be posted.'), 'error'); }
    finally { setCommentBusy(false); }
  }

  function updateUpload(id, patch) {
    setUploads(rows => rows.map(row => row.id === id ? { ...row, ...patch } : row));
  }
  async function startUpload(file, options = {}) {
    if (!file || !client || !online) return;
    if (view === 'shared' || (options.parentId === undefined && !canAdd && !options.targetItemId)) {
      announce(t('Files is not available in this workspace yet.'), 'error'); return;
    }
    const parentId = options.parentId !== undefined ? options.parentId : addParentId;
    const targetItemId = options.targetItemId || null;
    const id = options.rowId || crypto.randomUUID();
    const controller = new AbortController();
    const entry = { controller, file, parentId, targetItemId, uploadId: null };
    uploadsRef.current.set(id, entry);
    if (options.rowId) updateUpload(id, { status: 'uploading', progress: 0, message: '' });
    else setUploads(rows => [...rows, { id, name: file.name, progress: 0, status: 'uploading', message: '', file, parentId, targetItemId }]);
    try {
      const result = await client.upload(file, {
        parentId: targetItemId ? null : parentId, targetItemId, signal: controller.signal,
        onStart: uploadId => { entry.uploadId = uploadId; },
        onProgress: ({ received, total }) => updateUpload(id, { progress: total ? Math.round((received / total) * 100) : 0 }),
      });
      if (uploadsRef.current.get(id) !== entry) return;
      updateUpload(id, { status: 'uploaded', progress: 100, itemId: result?.item?.id || null });
      await refresh(targetItemId);
      const uploaded = result?.item;
      if (targetItemId) announce(t('A new version was added'));
      else if (uploaded?.kind === 'file') announce(t('Uploaded to Files'), 'info', { label: t('Open preview'), onClick: () => openPreview(uploaded) });
      else announce(t('Uploaded to Files'));
    } catch (error) {
      if (controller.signal.aborted || error?.name === 'AbortError') {
        if (entry.uploadId) client.cancelUpload(entry.uploadId).catch(() => {});
        else updateUpload(id, { status: 'cancelled', message: t('Upload cancelled') });
      } else {
        updateUpload(id, { status: 'error', message: uploadError(error, t) });
      }
    } finally {
      if (uploadsRef.current.get(id) === entry) uploadsRef.current.delete(id);
    }
  }
  function cancelUploadRow(id) {
    const entry = uploadsRef.current.get(id);
    if (!entry) return;
    entry.controller.abort();
    if (entry.uploadId) client.cancelUpload(entry.uploadId).catch(() => {});
    uploadsRef.current.delete(id);
    updateUpload(id, { status: 'cancelled', message: t('Upload cancelled') });
  }
  function retryUploadRow(row) {
    startUpload(row.file, { parentId: row.parentId, targetItemId: row.targetItemId, rowId: row.id });
  }
  function chooseFiles() { if (canAdd) fileInput.current?.click(); }
  function onFileInput(event) {
    const files = [...(event.target.files || [])];
    event.target.value = '';
    for (const file of files) void startUpload(file);
  }
  function onDrop(event) {
    event.preventDefault(); setDragOver(false);
    if (!canAdd) return;
    const files = [...(event.dataTransfer?.files || [])];
    for (const file of files) void startUpload(file);
  }
  function openVersionPicker(item) { setVersionTarget(item.id); versionInput.current?.click(); }
  function onVersionInput(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (file && versionTarget) void startUpload(file, { targetItemId: versionTarget });
    setVersionTarget(null);
  }

  useEffect(() => {
    function onShortcut(event) {
      if (dialog || viewerOpen) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      const key = event.key;
      const lower = key.toLowerCase();
      const mod = event.ctrlKey || event.metaKey;
      if (key === '?' || (event.shiftKey && key === '/') || (mod && key === '/')) { event.preventDefault(); openDialog({ type: 'shortcuts' }); return; }
      if (mod && lower === 'u' && canAdd) { event.preventDefault(); chooseFiles(); return; }
      if (mod && lower === 'f') { event.preventDefault(); searchWrapRef.current?.querySelector('input')?.focus(); setSearchPanelOpen(true); return; }
      if (mod && lower === 'a' && selectable && orderedItems.length) { event.preventDefault(); setSelectedIds(new Set(orderedItems.map(item => item.id))); return; }
      if (mod && event.shiftKey && lower === 'd' && orderedItems[activeIndex]) { event.preventDefault(); updateParams({ item: orderedItems[activeIndex].id }); setInspectorTab('details'); return; }
      if (mod || event.altKey) return;
      const activeItem = orderedItems[activeIndex];
      const move = delta => {
        if (!orderedItems.length) return;
        const current = activeIndex < 0 ? (delta > 0 ? -1 : orderedItems.length) : activeIndex;
        const next = Math.min(orderedItems.length - 1, Math.max(0, current + delta));
        if (event.shiftKey && selectable && activeIndex >= 0) {
          setSelectedIds(previous => {
            const set = new Set(previous);
            const [start, end] = [Math.min(activeIndex, next), Math.max(activeIndex, next)];
            for (let index = start; index <= end; index += 1) set.add(orderedItems[index].id);
            return set;
          });
        }
        keyboardFocusRef.current = true;
        setActiveIndex(next);
      };
      if (lower === 'j' || key === 'ArrowDown') { event.preventDefault(); move(1); return; }
      if (lower === 'k' || key === 'ArrowUp') { event.preventDefault(); move(-1); return; }
      if (key === 'Home') { event.preventDefault(); if (orderedItems.length) { keyboardFocusRef.current = true; setActiveIndex(0); } return; }
      if (key === 'End') { event.preventDefault(); if (orderedItems.length) { keyboardFocusRef.current = true; setActiveIndex(orderedItems.length - 1); } return; }
      if (key === 'Enter' && activeItem) { event.preventDefault(); void openItem(activeItem); return; }
      if ((key === 'x' || lower === 'x' || key === ' ') && activeItem && selectable) { event.preventDefault(); toggleSelected(activeItem.id); return; }
      if (key === 'Escape') { if (selectedIds.size) { event.preventDefault(); setSelectedIds(new Set()); setActiveIndex(-1); } return; }
      if (key === 'F2' && activeItem) { event.preventDefault(); if (activeItem.capability !== 'viewer' && !activeItem.shared && !activeItem.trashedAt) openDialog({ type: 'rename', item: activeItem }); return; }
      if ((key === 'Delete' || key === 'Backspace') && activeItem) {
        event.preventDefault();
        if (view === 'trash') return;
        if (selectedIds.has(activeItem.id) && selectedItems.length > 0) void runBulk('trash');
        else if (activeItem.capability !== 'viewer' && !activeItem.shared) openDialog({ type: 'trash', item: activeItem });
      }
    }
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [dialog, viewerOpen, orderedItems, activeIndex, selectedIds, selectedItems, selectable, canAdd, view]);

  function renderItemRow(item, index, asGrid = display === 'grid') {
    const trashed = Boolean(item.trashedAt) || view === 'trash';
    const canEdit = item.capability !== 'viewer' && !item.shared;
    const canOrganize = canEdit && !trashed;
    const menu = <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="files-icon-button" aria-label={`${t('More actions')} — ${item.name}`}><MoreHorizontal size={18} aria-hidden="true" /></button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="files-action-menu">
        <DropdownMenuLabel className="files-action-menu-label">{item.name}</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => void openItem(item)}><FolderOpen size={16} aria-hidden="true" />{t('Open')}<span className="files-menu-shortcut" aria-hidden="true">Enter</span></DropdownMenuItem>
        {item.kind === 'file' && <DropdownMenuItem onSelect={() => openPreview(item)}><Eye size={16} aria-hidden="true" />{t('Preview')}</DropdownMenuItem>}
        {item.kind === 'file' && <DropdownMenuItem onSelect={() => void downloadItem(item)}><Download size={16} aria-hidden="true" />{t('Download')}</DropdownMenuItem>}
        {item.kind === 'folder' && <DropdownMenuItem onSelect={() => void downloadFolder(item)}><Download size={16} aria-hidden="true" />{t('Download')}</DropdownMenuItem>}
        {canEdit && !trashed && <DropdownMenuItem onSelect={() => void copyItemLink(item)}><Link2 size={16} aria-hidden="true" />{t('Copy link')}</DropdownMenuItem>}
        {canEdit && !trashed && <DropdownMenuItem onSelect={() => openDialog({ type: 'rename', item })}><Pencil size={16} aria-hidden="true" />{t('Rename')}<span className="files-menu-shortcut" aria-hidden="true">F2</span></DropdownMenuItem>}
        {canOrganize && !trashed && <DropdownMenuItem onSelect={() => openDialog({ type: 'move', item })}><FolderInput size={16} aria-hidden="true" />{t('Move')}</DropdownMenuItem>}
        {canOrganize && item.kind !== 'shortcut' && !trashed && <DropdownMenuItem onSelect={() => openDialog({ type: 'shortcut', item })}><CornerUpRight size={16} aria-hidden="true" />{t('Add shortcut')}</DropdownMenuItem>}
        {!trashed && <DropdownMenuItem onSelect={() => void toggleStar(item)}><Star size={16} fill={item.starred ? 'currentColor' : 'none'} aria-hidden="true" />{t(item.starred ? 'Remove star' : 'Star')}</DropdownMenuItem>}
        {canOrganize && item.kind === 'folder' && !trashed && <DropdownMenuSub>
          <DropdownMenuSubTrigger className="files-action-subtrigger"><span className="files-color-dot" data-color={item.color || 'default'} aria-hidden="true" />{t('Folder color')}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="files-action-menu files-color-menu">
            <DropdownMenuLabel className="files-action-menu-label">{t('Folder color')}</DropdownMenuLabel>
            {folderColorOptions.map(color => <DropdownMenuItem key={color || 'default'} onSelect={() => void updateColor(item, color)} className="files-color-item">
              <span className="files-color-swatch" data-color={color || 'default'} aria-hidden="true" />
              <span>{color ? t(colorLabels[color]) : t('Default color')}</span>
              {item.color === color && <Check size={15} aria-hidden="true" />}
            </DropdownMenuItem>)}
          </DropdownMenuSubContent>
        </DropdownMenuSub>}
        <DropdownMenuItem disabled={!canOrganize || !['file', 'folder'].includes(item.kind)} onSelect={() => void duplicateItem(item, item.shared ? null : item.parentId || null)}><Copy size={16} aria-hidden="true" />{t('Make a copy')}</DropdownMenuItem>
        {canEdit && !trashed && <DropdownMenuItem onSelect={() => openDialog({ type: 'share', item })}><Share2 size={16} aria-hidden="true" />{t('Share')}</DropdownMenuItem>}
        {item.kind === 'file' && !trashed && <DropdownMenuItem onSelect={() => openDialog({ type: 'versions', item })}><History size={16} aria-hidden="true" />{t('Manage versions')}</DropdownMenuItem>}
        <DropdownMenuSeparator />
        {!trashed && <DropdownMenuItem onSelect={() => { updateParams({ item: item.id }); setInspectorTab('details'); }}><Info size={16} aria-hidden="true" />{t('Details')}</DropdownMenuItem>}
        {!trashed && canEdit && <DropdownMenuItem onSelect={() => openDialog({ type: 'trash', item })}><Trash2 size={16} aria-hidden="true" />{t('Move to trash')}<span className="files-menu-shortcut" aria-hidden="true">Del</span></DropdownMenuItem>}
        {trashed && <DropdownMenuItem onSelect={() => void restoreItem(item)}><RotateCcw size={16} aria-hidden="true" />{t('Restore')}</DropdownMenuItem>}
        {trashed && <DropdownMenuItem onSelect={() => openDialog({ type: 'delete', item })}><Trash2 size={16} aria-hidden="true" />{t('Delete forever')}</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>;
    return <li key={item.id} className="files-row" data-selected={selectedId === item.id || undefined} data-checked={selectedIds.has(item.id) || undefined}
      data-active={activeIndex === index || undefined} data-kind={item.kind} data-color={item.color || undefined} data-shortcut={item.kind === 'shortcut' || undefined}>
      {selectable && <label className="files-check">
        <input type="checkbox" checked={selectedIds.has(item.id)} onChange={() => toggleSelected(item.id)} aria-label={t('Select {name}', { name: item.name })} />
      </label>}
      <button ref={node => { if (node) rowRefs.current.set(item.id, node); else rowRefs.current.delete(item.id); }} type="button" className="files-row-main" onClick={() => void openItem(item)} aria-label={`${t('Open')} ${item.name}`}>
        {asGrid ? <FileCover item={item} client={client} enabled={preferences.previewCards} online={online} /> : <FileGlyph item={item} />}
        <span className="files-row-copy">
          <span className="files-row-name" dir="auto">{item.name}</span>
          <span className="files-row-sub">{itemSubtitle(item, locale, t)}{item.shared && <> · <em>{t('Shared')}</em></>}</span>
        </span>
      </button>
      <time className="files-row-date" dateTime={trashed ? item.trashedAt || item.updatedAt : item.updatedAt}>{formatDate(trashed ? item.trashedAt || item.updatedAt : item.updatedAt, locale)}</time>
      <span className="files-row-size">{item.kind === 'folder' || item.kind === 'shortcut' ? '—' : formatBytes(item.sizeBytes, locale)}</span>
      <span className="files-row-actions">
        {!trashed && <button type="button" className="files-icon-button files-star" aria-label={`${t(item.starred ? 'Remove star' : 'Star')} ${item.name}`}
          aria-pressed={item.starred} onClick={() => void toggleStar(item)}>
          <Star size={17} strokeWidth={1.75} fill={item.starred ? 'currentColor' : 'none'} aria-hidden="true" />
        </button>}
        {menu}
      </span>
    </li>;
  }

  function renderItemList(list, label, { grid = null, heading = null, headingAction = null } = {}) {
    if (!list.length) return null;
    const useGrid = grid === null ? display === 'grid' : grid;
    return <section className="files-section">
      {heading && <div className="files-section-head">
        <h2 className="files-section-title">{heading}</h2>
        {headingAction}
      </div>}
      <ul className="files-list" data-display={useGrid ? 'grid' : display} data-selectable={selectable || undefined} aria-label={label}>
        {list.map(item => renderItemRow(item, orderedItems.findIndex(row => row.id === item.id), useGrid))}
      </ul>
    </section>;
  }

  const activeFilters = [];
  if (search) activeFilters.push({ key: 'q', label: t('Search: {query}', { query: search }), clear: { q: null } });
  if (type !== 'all') activeFilters.push({ key: 'type', label: t('Type: {value}', { value: t(typeOptions.find(option => option[0] === type)?.[1] || 'All types') }), clear: { type: null } });
  if (date !== 'any') activeFilters.push({
    key: 'date',
    label: t('Date: {value}', { value: date === 'custom'
      ? [fromDate && formatDate(fromDate + 'T00:00:00', locale), toDate && formatDate(toDate + 'T00:00:00', locale)].filter(Boolean).join(' – ') || t('Custom range')
      : t(dateOptions.find(option => option[0] === date)?.[1] || 'Any time') }),
    clear: { date: null, from: null, to: null },
  });
  if (owner !== 'any') activeFilters.push({ key: 'owner', label: t('Owner: {value}', { value: t(ownerOptions.find(option => option[0] === owner)?.[1] || 'Owned by anyone') }), clear: { owner: null } });
  const currentDateLabel = date === 'custom' ? t('Custom range') : t(dateOptions.find(option => option[0] === date)?.[1] || 'Any time');
  const recentGroups = [];
  if (view === 'recent' && items.length) {
    for (const item of items) {
      const label = recentGroup(item.updatedAt, locale, t);
      const last = recentGroups.at(-1);
      if (last && last.label === label) last.items.push(item); else recentGroups.push({ label, items: [item] });
    }
  }
  const loading = view === 'storage' ? storageQuery.isPending : listQuery.isPending;
  const queryError = view === 'storage' ? storageQuery.error : listQuery.error;
  const fetching = view === 'storage' ? storageQuery.isFetching : listQuery.isFetching;
  const shownItems = view === 'storage' ? storageItems : items;

  return (<div className="v-page v-files-page" lang={locale} data-density={preferences.density}
    onDragEnter={event => { if (canAdd && event.dataTransfer?.types?.includes('Files')) { event.preventDefault(); setDragOver(true); } }}
    onDragOver={event => { if (canAdd && event.dataTransfer?.types?.includes('Files')) event.preventDefault(); }}
    onDragLeave={event => { if (event.currentTarget === event.target) setDragOver(false); }}
    onDrop={onDrop} data-dragging={dragOver || undefined}>
    <input ref={fileInput} type="file" className="sr-only" multiple tabIndex={-1} aria-hidden="true"
      accept=".txt,.md,.csv,.json,.pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.pptx,.zip" onChange={onFileInput} />
    <input ref={versionInput} type="file" className="sr-only" tabIndex={-1} aria-hidden="true"
      accept=".txt,.md,.csv,.json,.pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.pptx,.zip" onChange={onVersionInput} />
    <aside className="files-rail" aria-label={t('Files')}>
      {canAdd && <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="files-new-button" disabled={!online}>
            <Plus size={18} strokeWidth={2} aria-hidden="true" />{t('New')}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu">
          <DropdownMenuItem onSelect={() => openDialog({ type: 'folder' })}><FolderPlus size={16} aria-hidden="true" />{t('New folder')}</DropdownMenuItem>
          <DropdownMenuItem onSelect={chooseFiles}><UploadCloud size={16} aria-hidden="true" />{t('Upload file')}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void createNativeResource('documents')}><WorkspaceAppLogo app="documents" className="files-new-app-logo" />{t('New document')}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void createNativeResource('notes')}><WorkspaceAppLogo app="notes" className="files-new-app-logo" />{t('New note')}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void createNativeResource('sheets')}><WorkspaceAppLogo app="sheets" className="files-new-app-logo" />{t('New spreadsheet')}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void createNativeResource('slides')}><WorkspaceAppLogo app="slides" className="files-new-app-logo" />{t('New presentation')}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void createNativeResource('forms')}><WorkspaceAppLogo app="forms" className="files-new-app-logo" />{t('New form')}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void createNativeResource('canvas')}><WorkspaceAppLogo app="canvas" className="files-new-app-logo" />{t('New canvas')}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void createNativeResource('projects')}><WorkspaceAppLogo app="projects" className="files-new-app-logo" />{t('New project')}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>}
      <nav className="files-nav" aria-label={t('Files')}>
        {[
          ['home', 'Home', FolderOpen], ['my', 'My files', FolderOpen], ['shared', 'Shared with me', Share2],
          ['recent', 'Recent', Clock], ['starred', 'Starred', Star], ['trash', 'Trash', Trash2],
        ].map(([key, label, Icon]) => <button key={key} type="button" className="files-nav-item"
          aria-current={view === key ? 'page' : undefined} onClick={() => selectView(key)}>
          <Icon size={18} strokeWidth={1.75} aria-hidden="true" /><span>{t(label)}</span>
        </button>)}
        <button type="button" className="files-nav-item files-nav-storage" aria-current={view === 'storage' ? 'page' : undefined} onClick={() => selectView('storage')}>
          <HardDrive size={18} strokeWidth={1.75} aria-hidden="true" /><span>{t('Storage')}</span>
        </button>
      </nav>
      <section className="files-storage" aria-label={t('Storage')}>
        <div className="files-storage-head"><span>{t('Storage')}</span><strong>{quotaPercent}%</strong></div>
        <div className="files-storage-bar" role="progressbar" aria-label={t('Storage')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={quotaPercent}>
          <span style={{ inlineSize: quotaPercent + '%' }} />
        </div>
        <p>{t('{used} of {limit} used', { used: formatBytes(usage.usedBytes, locale), limit: formatBytes(usage.limitBytes, locale) })}</p>
      </section>
      <div className="files-sidebar-footer">
        <button type="button" className="files-nav-item" onClick={() => openDialog({ type: 'settings' })}>
          <Settings size={18} strokeWidth={1.75} aria-hidden="true" /><span>{t('Files settings')}</span>
        </button>
        <button type="button" className="files-nav-item" onClick={() => openDialog({ type: 'shortcuts' })}>
          <Keyboard size={18} strokeWidth={1.75} aria-hidden="true" /><span>{t('Keyboard shortcuts')}</span>
        </button>
      </div>
    </aside>

    <main className="files-canvas">
      <header className="files-header">
        <div className="files-heading">
          {sharedFolder && <button type="button" className="files-back" onClick={() => updateParams({ folder: null, item: null })} aria-label={t('Back')}><ArrowLeft size={18} aria-hidden="true" /></button>}
          {view === 'my' && folderId && <button type="button" className="files-back" onClick={() => updateParams({ folder: breadcrumbs.length > 1 ? breadcrumbs.at(-2).id : null, item: null })} aria-label={t('Back')}><ArrowLeft size={18} aria-hidden="true" /></button>}
          <h1>{currentViewTitle}</h1>
        </div>
        <div className="files-header-actions">
          <div className="files-search-wrap" ref={searchWrapRef}>
            <form className="files-search" role="search" onSubmit={submitSearch}>
              <Search size={17} strokeWidth={1.75} aria-hidden="true" />
              <input type="search" value={searchInput} onChange={event => { setSearchInput(event.target.value); setSearchPanelOpen(true); }}
                onFocus={() => setSearchPanelOpen(true)}
                onKeyDown={event => { if (event.key === 'Escape') { setSearchPanelOpen(false); event.currentTarget.blur(); } }}
                placeholder={t('Search files and folders')} aria-label={t('Search files and folders')} maxLength={100}
                aria-expanded={searchPanelOpen} aria-controls="files-search-suggestions" />
              {searchInput && <button type="button" aria-label={t('Clear search')} onClick={() => { setSearchInput(''); setSearchPanelOpen(false); updateParams({ q: null, folder: null }); }}><X size={15} aria-hidden="true" /></button>}
            </form>
            {searchPanelOpen && <section id="files-search-suggestions" className="files-search-panel" aria-label={t('Search suggestions')}>
              {searchInput.trim() && <button type="button" className="files-suggestion files-suggestion-primary" onMouseDown={event => event.preventDefault()} onClick={() => runSearch(searchInput)}>
                <Search size={16} aria-hidden="true" /><span>{t('Search for {query}', { query: searchInput.trim() })}</span>
              </button>}
              <div className="files-suggestion-group">
                <span className="files-suggestion-label">{t('Quick filters')}</span>
                <div className="files-suggestion-chips">
                  {quickFilters.map(([value, label]) => <button key={value} type="button" className="files-suggestion-chip" onMouseDown={event => event.preventDefault()}
                    onClick={() => { updateParams({ type: value }); setSearchPanelOpen(false); }}>{t(label)}</button>)}
                </div>
              </div>
              {recentSearches.length > 0 && <div className="files-suggestion-group">
                <span className="files-suggestion-label">{t('Recent searches')}</span>
                {recentSearches.map(term => <button key={term} type="button" className="files-suggestion" onMouseDown={event => event.preventDefault()} onClick={() => runSearch(term)}>
                  <Clock size={15} aria-hidden="true" /><span>{term}</span>
                </button>)}
              </div>}
            </section>}
          </div>
          {canAdd && <>
            <ProductAction variant="secondary" onClick={() => openDialog({ type: 'folder' })} disabled={!online}>
              <FolderPlus size={17} aria-hidden="true" /><span className="files-action-label">{t('New folder')}</span>
            </ProductAction>
            <ProductAction variant="primary" onClick={chooseFiles} disabled={!online}>
              <UploadCloud size={17} aria-hidden="true" /><span className="files-action-label">{t('Upload')}</span>
            </ProductAction>
          </>}
          <button type="button" className="files-icon-button files-header-settings" aria-label={t('Files settings')} onClick={() => openDialog({ type: 'settings' })}>
            <Settings size={19} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </header>

      {breadcrumbs.length > 0 && (view === 'my' || view === 'shared') && <nav className="files-breadcrumbs" aria-label={t('Files')}>
        <button type="button" onClick={() => updateParams({ folder: null, item: null })}>{t(view === 'shared' ? 'Shared with me' : 'My files')}</button>
        {breadcrumbs.map((crumb, index) => <span key={crumb.id} className="files-crumb">
          <ChevronRight size={14} aria-hidden="true" />
          <button type="button" aria-current={index === breadcrumbs.length - 1 ? 'location' : undefined}
            onClick={() => { if (index < breadcrumbs.length - 1) updateParams({ folder: crumb.id, item: null }); }}>{crumb.name}</button>
        </span>)}
      </nav>}

      {view !== 'storage' && <>
        <div className="files-toolbar">
          <div className="files-toolbar-filters">
            <FilterMenu label={t('Filter by type')} value={type} options={typeOptions} onChange={updateType} t={t} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="files-filter-chip" data-active={date !== 'any' || undefined} aria-label={t('Filter by date')}>
                  <span>{currentDateLabel}</span><ChevronDown size={14} aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" sideOffset={6} className="files-filter-menu">
                <DropdownMenuLabel>{t('Filter by date')}</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={date === 'custom' ? '' : date} onValueChange={updateDate}>
                  {dateOptions.map(([value, label]) => <DropdownMenuRadioItem key={value} value={value} className="files-filter-item">{t(label)}</DropdownMenuRadioItem>)}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => openDialog({ type: 'date' })} className="files-filter-item"><CalendarDays size={16} aria-hidden="true" />{t('Custom date range')}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <FilterMenu label={t('Filter by owner')} value={owner} options={ownerOptions} onChange={updateOwner} t={t} />
            <FilterMenu label={t('Sort by')} value={sort} options={sortOptions} onChange={updateSort} t={t} />
          </div>
          <div className="files-toolbar-end">
            {selectable && items.length > 0 && <button type="button" className="files-select-all" aria-pressed={selectedItems.length >= items.length}
              onClick={toggleSelectAll}>{t(selectedItems.length >= items.length ? 'Deselect all' : 'Select all')}</button>}
            <div className="files-view-toggle" role="group" aria-label={t('View')}>
              <button type="button" aria-label={t('List view')} aria-pressed={display === 'list'} onClick={() => updateParams({ display: null })}><List size={18} aria-hidden="true" /></button>
              <button type="button" aria-label={t('Grid view')} aria-pressed={display === 'grid'} onClick={() => updateParams({ display: 'grid' })}><LayoutGrid size={18} aria-hidden="true" /></button>
            </div>
          </div>
        </div>

        {activeFilters.length > 0 && <div className="files-active-filters" role="region" aria-label={t('Active filters')}>
          {activeFilters.map(filter => <button key={filter.key} type="button" className="files-filter-tag" aria-label={`${t('Remove filter')}: ${filter.label}`}
            onClick={() => removeFilter(filter.clear)}><span>{filter.label}</span><X size={13} aria-hidden="true" /></button>)}
          <button type="button" className="files-clear-filters" onClick={clearFilters}>{t('Clear filters')}</button>
        </div>}

        {selectable && selectedItems.length > 0 && <div className="files-bulk-bar" role="region" aria-label={t('Selected items')}>
          <strong>{t('{count} selected', { count: selectedItems.length })}</strong>
          <div className="files-bulk-actions">
            {view !== 'trash' && <ProductAction variant="quiet" disabled={bulkBusy} onClick={() => runBulk('star')}>
              <Star size={16} fill={selectedItems.every(item => item.starred) ? 'currentColor' : 'none'} aria-hidden="true" />
              {t(selectedItems.every(item => item.starred) ? 'Remove star' : 'Star')}
            </ProductAction>}
            {view === 'trash' && <ProductAction variant="quiet" disabled={bulkBusy} onClick={() => runBulk('restore')}>
              <RotateCcw size={16} aria-hidden="true" />{t('Restore')}
            </ProductAction>}
            {view !== 'trash' && <ProductAction variant="quiet" disabled={bulkBusy} onClick={() => runBulk('trash')}>
              <Trash2 size={16} aria-hidden="true" />{t('Move to trash')}
            </ProductAction>}
            {view === 'trash' && <ProductAction variant="quiet" disabled={bulkBusy} onClick={() => openDialog({ type: 'bulkDelete' })}>
              <Trash2 size={16} aria-hidden="true" />{t('Delete forever')}
            </ProductAction>}
            <button type="button" className="files-bulk-clear" onClick={() => setSelectedIds(new Set())}>{t('Clear selection')}</button>
          </div>
        </div>}
      </>}

      {notice && <div className="files-notice" data-tone={notice.tone} role={notice.tone === 'error' ? 'alert' : 'status'}>
        {notice.tone === 'error' ? <CircleAlert size={17} aria-hidden="true" /> : <Check size={17} aria-hidden="true" />}
        <span>{notice.text}</span>
        {notice.action && <button type="button" className="files-notice-action" onClick={() => { const run = notice.action.onClick; setNotice(null); void run(); }}>{notice.action.label}</button>}
        <button type="button" className="files-notice-close" aria-label={t('Close')} onClick={() => setNotice(null)}><X size={15} aria-hidden="true" /></button>
      </div>}
      {!online && <div className="files-notice" role="status"><CircleAlert size={17} aria-hidden="true" /><span>{t('Reconnect to load your files.')}</span></div>}
      {dragOver && <div className="files-drop-overlay" aria-hidden="true"><UploadCloud size={30} /><strong>{t('Drop a file here or choose one')}</strong></div>}

      {view === 'storage' ? <section className="files-content files-storage-view" aria-busy={storageQuery.isPending || (storageQuery.isFetching && !storageQuery.isPending) || undefined}>
        {storageQuery.isError && <div className="files-empty" role="alert">
          <span className="files-empty-icon"><CircleAlert size={26} aria-hidden="true" /></span>
          <h2>{t('Files could not be loaded.')}</h2><p>{online ? t('Your changes could not be saved. Try again.') : t('Reconnect to load your files.')}</p>
          <ProductAction variant="primary" onClick={() => storageQuery.refetch()} disabled={!online}>{t('Try again')}</ProductAction>
        </div>}
        {storageQuery.isPending && <div className="files-skeleton" role="status" aria-label={t('Loading files…')}>
          {Array.from({ length: 4 }).map((_, index) => <div key={index} className="files-skeleton-row"><span /><div><i /><b /></div></div>)}<span className="sr-only">{t('Loading files…')}</span>
        </div>}
        {!storageQuery.isPending && !storageQuery.isError && <>
          <section className="files-storage-hero" aria-labelledby="files-storage-usage-title">
            <div className="files-storage-hero-head">
              <div><h2 id="files-storage-usage-title">{t('Storage usage')}</h2><p>{t('{used} of {limit} used', { used: formatBytes(usage.usedBytes, locale), limit: formatBytes(usage.limitBytes, locale) })}</p></div>
              <span className="files-storage-hero-percent">{quotaPercent}%</span>
            </div>
            <div className="files-storage-bar files-storage-bar-large" role="progressbar" aria-label={t('Storage')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={quotaPercent}><span style={{ inlineSize: quotaPercent + '%' }} /></div>
            <p className="files-muted">{t('Storage limit is set by your workspace.')}</p>
            <div className="files-storage-hero-actions">
              <ProductAction variant="primary" onClick={() => navigate('/dashboard/subscription')}><HardDrive size={16} aria-hidden="true" />{t('Manage storage plan')}</ProductAction>
              <ProductAction variant="secondary" onClick={() => selectView('trash')}><Trash2 size={16} aria-hidden="true" />{t('Free up space')}</ProductAction>
            </div>
          </section>
          <section className="files-storage-files" aria-labelledby="files-largest-files-title">
            <div className="files-section-head"><h2 id="files-largest-files-title" className="files-section-title">{t('Largest files')}</h2><span className="files-section-meta">{t('Files by size')}</span></div>
            {shownItems.length === 0 ? <div className="files-empty files-empty-compact"><span className="files-empty-icon"><HardDrive size={26} aria-hidden="true" /></span>
              <h2>{t('No stored files yet.')}</h2><p>{t('Uploaded files use workspace storage.')}</p>
              {canAdd && <div className="files-empty-actions"><ProductAction variant="primary" onClick={chooseFiles}><UploadCloud size={17} aria-hidden="true" />{t('Upload')}</ProductAction></div>}
            </div> : <ul className="files-list files-storage-list" aria-label={t('Largest files')}>
              {shownItems.filter(item => item.kind !== 'folder' && item.kind !== 'shortcut').map(item => <li key={item.id} className="files-row" data-kind={item.kind} data-color={item.color || undefined}>
                <button type="button" className="files-row-main" onClick={() => { updateParams({ item: item.id, view: 'my' }); setInspectorTab('details'); }}>
                  <FileGlyph item={item} />
                  <span className="files-row-copy"><span className="files-row-name" dir="auto">{item.name}</span><span className="files-row-sub">{itemSubtitle(item, locale, t)}</span></span>
                </button>
                <time className="files-row-date" dateTime={item.updatedAt}>{formatDate(item.updatedAt, locale)}</time>
                <span className="files-row-size">{formatBytes(item.sizeBytes, locale)}</span>
                <span className="files-row-actions"><button type="button" className="files-icon-button" aria-label={`${t('Move to trash')} ${item.name}`} onClick={() => openDialog({ type: 'trash', item })}><Trash2 size={17} aria-hidden="true" /></button></span>
              </li>)}
            </ul>}
          </section>
        </>}
      </section> : <section className="files-content" aria-busy={openingLink || linkToken || listQuery.isPending || (listQuery.isFetching && !listQuery.isFetchingNextPage) || undefined}>
        {(linkToken || openingLink) && <div className="files-empty" role="status">
          <span className="files-empty-icon"><Link2 size={26} aria-hidden="true" /></span>
          <h2>{t('Opening shared link…')}</h2>
          <p>{t('Loading files…')}</p>
        </div>}
        {!linkToken && !openingLink && <>
          {listQuery.isPending && <div className="files-skeleton" role="status" aria-label={t('Loading files…')}>
            {Array.from({ length: 5 }).map((_, index) => <div key={index} className="files-skeleton-row"><span /><div><i /><b /></div></div>)}
            <span className="sr-only">{t('Loading files…')}</span>
          </div>}
          {listQuery.isError && !listQuery.isPending && <div className="files-empty" role="alert">
            <span className="files-empty-icon"><CircleAlert size={26} aria-hidden="true" /></span>
            <h2>{listQuery.error?.code === 'files_unavailable' ? t('Files is not available in this workspace yet.') : listQuery.error?.code === 'file_unavailable' ? t('This workspace is unavailable.') : t('Files could not be loaded.')}</h2>
            <p>{listQuery.error?.code === 'files_unavailable' ? t('File storage is not connected in this workspace yet.') : online ? t('Your changes could not be saved. Try again.') : t('Reconnect to load your files.')}</p>
            <ProductAction variant="primary" onClick={() => listQuery.refetch()} disabled={!online}>{t('Try again')}</ProductAction>
          </div>}
          {!listQuery.isPending && !listQuery.isError && items.length === 0 && <div className="files-empty">
            <span className="files-empty-icon" aria-hidden="true">
              {search || hasActiveFilters ? <Search size={26} /> : view === 'trash' ? <Trash2 size={26} /> : view === 'starred' ? <Star size={26} /> : view === 'shared' ? <Share2 size={26} /> : view === 'recent' ? <Clock size={26} /> : <FolderOpen size={26} />}
            </span>
            <h2>{hasActiveFilters ? t('No files match these filters.') : search ? t('No results') : folderId ? t('This folder is empty.') : view === 'shared' ? t('No shared files') : view === 'recent' ? t('No recent files') : view === 'starred' ? t('No starred items') : view === 'trash' ? t('Trash is empty') : t('No files yet')}</h2>
            {!folderId && <p>{search || hasActiveFilters ? t('Try another search, or clear filters to see everything.') : view === 'shared' ? t('Files shared with you will appear here.') : view === 'recent' ? t('Files you add will appear here.') : view === 'starred' ? t('Star items to find them quickly.') : view === 'trash' ? t('Deleted items appear here.') : t('Upload a file or create a folder to get started.')}</p>}
            {hasActiveFilters && <div className="files-empty-actions"><ProductAction variant="secondary" onClick={clearFilters}>{t('Clear filters')}</ProductAction></div>}
            {canAdd && !search && !hasActiveFilters && <div className="files-empty-actions">
              <ProductAction variant="primary" onClick={chooseFiles}><UploadCloud size={17} aria-hidden="true" />{t('Upload')}</ProductAction>
              <ProductAction onClick={() => openDialog({ type: 'folder' })}><FolderPlus size={17} aria-hidden="true" />{t('New folder')}</ProductAction>
            </div>}
          </div>}
          {!listQuery.isPending && !listQuery.isError && items.length > 0 && <>
            {display === 'list' && !homeSections && <div className="files-list-columns" data-selectable={selectable || undefined}>
              {selectable && <span className="files-col-spacer" />}
              <span className="files-col-name"><button type="button" aria-pressed={sort === 'name'} onClick={() => updateSort('name')}>{t('Name')}</button></span>
              <span className="files-col-date"><button type="button" aria-pressed={sort === 'updated'} onClick={() => updateSort('updated')}>{t(view === 'trash' ? 'Date binned' : 'Date modified')}</button></span>
              <span className="files-col-size"><button type="button" aria-pressed={sort === 'size'} onClick={() => updateSort('size')}>{t('Size')}</button></span>
              <span className="files-col-spacer" />
            </div>}
            {view === 'trash' && <div className="files-trash-banner" role="status">
              <span>{t('Items in the bin stay here until you delete them forever.')}</span>
              <ProductAction variant="quiet" disabled={!online || bulkBusy} onClick={() => openDialog({ type: 'emptyBin' })}><Trash2 size={16} aria-hidden="true" />{t('Empty bin')}</ProductAction>
            </div>}
            {homeSections && <>
              {suggestedFolders.length > 0 && renderItemList(suggestedFolders, t('Suggested folders'), { grid: true, heading: t('Suggested folders'), headingAction: <button type="button" className="files-section-action" onClick={() => { setSuggestionsDismissed(true); announce(t('Suggestion dismissed')); }}>{t('Not helpful')}</button> })}
              {suggestedFiles.length > 0 && renderItemList(suggestedFiles, t('Suggested files'), { grid: display === 'grid', heading: t('Suggested files'), headingAction: suggestedFolders.length ? null : <button type="button" className="files-section-action" onClick={() => { setSuggestionsDismissed(true); announce(t('Suggestion dismissed')); }}>{t('Not helpful')}</button> })}
            </>}
            {!homeSections && view === 'recent' && recentGroups.map(group => <div key={group.label} className="files-recent-group">
              <h2 className="files-section-title">{group.label}</h2>
              <ul className="files-list" data-display={display} data-selectable={selectable || undefined} aria-label={group.label}>
                {group.items.map(item => renderItemRow(item, orderedItems.findIndex(row => row.id === item.id)))}
              </ul>
            </div>)}
            {!homeSections && !(view === 'recent') && renderItemList(items, currentViewTitle)}
            {!homeSections && view === 'recent' && items.length === 0 && renderItemList(items, currentViewTitle)}
          </>}
          {!listQuery.isPending && !listQuery.isError && items.length > 0 && listQuery.hasNextPage && <div className="files-load-more">
            <ProductAction variant="secondary" disabled={!online} busy={listQuery.isFetchingNextPage} onClick={() => listQuery.fetchNextPage()}>
              {t('Load more')}
            </ProductAction>
          </div>}
        </>}
      </section>}
    </main>

    {selectedId && !viewerOpen && <Inspector detail={detailQuery.data} query={detailQuery} preview={preview}
      tab={inspectorTab} onTab={setInspectorTab}
      onClose={() => updateParams({ item: null })} onRename={item => openDialog({ type: 'rename', item })}
      onShare={item => openDialog({ type: 'share', item })} onTrash={item => openDialog({ type: 'trash', item })}
      onRestore={restoreItem} onDelete={item => openDialog({ type: 'delete', item })} onDownload={downloadItem} onPreview={openPreview} onOpenItem={openItem}
      onStar={toggleStar} onManageVersions={item => openDialog({ type: 'versions', item })}
      onDuplicate={item => duplicateItem(item, item.shared ? null : item.parentId || null)}
      t={t} locale={locale} busy={dialogBusy} online={online} />}

    {viewerOpen && selectedId && detail?.kind === 'file' && <PreviewViewer
      item={detail} detail={detailQuery.data} preview={preview} commentsQuery={commentsQuery}
      commentValue={commentValue} setCommentValue={setCommentValue} commentBusy={commentBusy} onComment={submitComment}
      onClose={() => setViewerOpen(false)} onDownload={downloadItem} onShare={item => { setViewerOpen(false); openDialog({ type: 'share', item }); }}
      t={t} locale={locale} accountId={accountId} online={online} />}

    <UploadPanel uploads={uploads} onCancel={cancelUploadRow} onRetry={retryUploadRow} onDismiss={() => setUploads(rows => rows.filter(row => row.status === 'uploading'))} t={t} />
    <DownloadPanel downloads={downloads} onDismiss={() => setDownloads(rows => rows.filter(row => row.status === 'preparing' || row.status === 'zipping'))}
      onRetry={retryDownload} onDownloadAgain={downloadAgain} t={t} />

    <Dialog open={Boolean(dialog)} onOpenChange={open => { if (!open && !dialogBusy && !bulkBusy) setDialog(null); }}>
      <DialogContent className="files-dialog" aria-busy={dialogBusy || undefined}>
        {dialog?.type === 'folder' && <>
          <DialogHeader><DialogTitle>{t('New folder')}</DialogTitle><DialogDescription>{t('Add a file or folder')}</DialogDescription></DialogHeader>
          <form className="files-dialog-form" onSubmit={submitFolder}>
            <label htmlFor="files-folder-name">{t('Folder name')}</label>
            <input id="files-folder-name" autoFocus className="v-field" maxLength={180} value={dialogValue} disabled={dialogBusy}
              onChange={event => setDialogValue(event.target.value)} required />
            {dialogError && <p className="files-dialog-error" role="alert">{dialogError}</p>}
            <DialogFooter className="files-dialog-actions">
              <ProductAction variant="quiet" disabled={dialogBusy} onClick={() => setDialog(null)}>{t('Cancel')}</ProductAction>
              <ProductAction variant="primary" type="submit" disabled={!dialogValue.trim()} busy={dialogBusy}>{dialogBusy ? t('Creating…') : t('Create')}</ProductAction>
            </DialogFooter>
          </form>
        </>}
        {dialog?.type === 'rename' && <>
          <DialogHeader><DialogTitle>{t('Rename this item')}</DialogTitle><DialogDescription>{dialog.item?.name}</DialogDescription></DialogHeader>
          <form className="files-dialog-form" onSubmit={submitRename}>
            <label htmlFor="files-rename-name">{t('Name')}</label>
            <input id="files-rename-name" autoFocus className="v-field" maxLength={180} value={dialogValue} disabled={dialogBusy}
              onChange={event => setDialogValue(event.target.value)} required />
            {dialogError && <p className="files-dialog-error" role="alert">{dialogError}</p>}
            <DialogFooter className="files-dialog-actions">
              <ProductAction variant="quiet" disabled={dialogBusy} onClick={() => setDialog(null)}>{t('Cancel')}</ProductAction>
              <ProductAction variant="primary" type="submit" disabled={!dialogValue.trim()} busy={dialogBusy}>{dialogBusy ? t('Saving…') : t('Save')}</ProductAction>
            </DialogFooter>
          </form>
        </>}
        {(dialog?.type === 'move' || dialog?.type === 'shortcut') && <>
          {moveFolders.isPending && <div className="files-dialog-loading" role="status"><Loader2 size={20} className="files-spin" aria-hidden="true" />{t('Loading files…')}</div>}
          {moveFolders.isError && <div className="files-dialog-form">
            <DialogHeader><DialogTitle>{dialog.type === 'move' ? t('Move to') : t('Add shortcut to {name}', { name: dialog.item?.name || '' })}</DialogTitle></DialogHeader>
            <p className="files-dialog-error" role="alert">{t('No folders available.')}</p>
            <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" onClick={() => setDialog(null)}>{t('Close')}</ProductAction></DialogFooter>
          </div>}
          {moveFolders.isSuccess && <FolderPicker key={dialog.item?.id + dialog.type} folders={moveFolders.data || []} mode={dialog.type} item={dialog.item}
            busy={dialogBusy} error={dialogError} onSubmit={dialog.type === 'move' ? submitMove : submitShortcut} onCancel={() => setDialog(null)} t={t} />}
        </>}
        {dialog?.type === 'date' && <>
          <DialogHeader><DialogTitle>{t('Custom date range')}</DialogTitle><DialogDescription>{t('Date modified')}</DialogDescription></DialogHeader>
          <form className="files-dialog-form" onSubmit={applyCustomDate}>
            <div className="files-date-fields">
              <label htmlFor="files-date-from">{t('From')}</label>
              <input id="files-date-from" type="date" className="v-field" value={dateDraft.from} onChange={event => setDateDraft(draft => ({ ...draft, from: event.target.value }))} />
              <label htmlFor="files-date-to">{t('To')}</label>
              <input id="files-date-to" type="date" className="v-field" value={dateDraft.to} onChange={event => setDateDraft(draft => ({ ...draft, to: event.target.value }))} />
            </div>
            {dialogError && <p className="files-dialog-error" role="alert">{dialogError}</p>}
            <DialogFooter className="files-dialog-actions">
              <ProductAction variant="quiet" type="button" disabled={dialogBusy} onClick={() => setDialog(null)}>{t('Cancel')}</ProductAction>
              <ProductAction variant="primary" type="submit">{t('Apply')}</ProductAction>
            </DialogFooter>
          </form>
        </>}
        {dialog?.type === 'trash' && <>
          <DialogHeader><DialogTitle>{t('Move to trash')}</DialogTitle><DialogDescription>{dialog.item?.name}</DialogDescription></DialogHeader>
          {dialogError && <p className="files-dialog-error" role="alert">{dialogError}</p>}
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" disabled={dialogBusy} onClick={() => setDialog(null)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" className="files-danger" busy={dialogBusy} onClick={() => trashItem(dialog.item)}>{t('Move to trash')}</ProductAction>
          </DialogFooter>
        </>}
        {dialog?.type === 'delete' && <>
          <DialogHeader><DialogTitle>{t('Delete forever?')}</DialogTitle><DialogDescription>{t('This action cannot be undone.')} {dialog.item?.name}</DialogDescription></DialogHeader>
          {dialogError && <p className="files-dialog-error" role="alert">{dialogError}</p>}
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" disabled={dialogBusy} onClick={() => setDialog(null)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" className="files-danger" busy={dialogBusy} onClick={() => deleteForever(dialog.item)}>{t('Delete forever')}</ProductAction>
          </DialogFooter>
        </>}
        {dialog?.type === 'bulkDelete' && <>
          <DialogHeader><DialogTitle>{t('Delete selected items?')}</DialogTitle>
            <DialogDescription>{t('This action cannot be undone.')} {t('{count} selected', { count: selectedItems.length })}</DialogDescription></DialogHeader>
          {dialogError && <p className="files-dialog-error" role="alert">{dialogError}</p>}
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" disabled={bulkBusy} onClick={() => setDialog(null)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" className="files-danger" busy={bulkBusy} onClick={() => runBulk('delete')}>{t('Delete forever')}</ProductAction>
          </DialogFooter>
        </>}
        {dialog?.type === 'emptyBin' && <>
          <DialogHeader><DialogTitle>{t('Delete forever?')}</DialogTitle><DialogDescription>{t("All items in the bin will be deleted forever. This can't be undone.")}</DialogDescription></DialogHeader>
          {dialogError && <p className="files-dialog-error" role="alert">{dialogError}</p>}
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" disabled={dialogBusy} onClick={() => setDialog(null)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" className="files-danger" busy={dialogBusy} onClick={emptyBin}>{t('Delete all')}</ProductAction>
          </DialogFooter>
        </>}
        {dialog?.type === 'versions' && <>
          <DialogHeader><DialogTitle>{t('Manage versions')}</DialogTitle><DialogDescription>{t('Manage versions for {name}', { name: dialog.item?.name || '' })}</DialogDescription></DialogHeader>
          <p className="files-muted">{t('Versions are kept in the order they were uploaded. Restoring an older version creates a new current version.')}</p>
          {detailQuery.isPending && <div className="files-dialog-loading" role="status"><Loader2 size={20} className="files-spin" aria-hidden="true" />{t('Loading files…')}</div>}
          {detailQuery.isError && <p className="files-dialog-error" role="alert">{t('This item is no longer available.')}</p>}
          {detailQuery.data && <>
            <div className="files-versions-toolbar">
              <ProductAction variant="secondary" type="button" disabled={dialogBusy} onClick={() => openVersionPicker(detailQuery.data.item)}><UploadCloud size={16} aria-hidden="true" />{t('Upload new version')}</ProductAction>
            </div>
            {detailQuery.data.versions?.length ? <ol className="files-versions-list">
              {detailQuery.data.versions.map(version => <li key={version.revision} data-current={version.current || undefined}>
                <div className="files-version-copy">
                  <strong>{t('Version {number}', { number: version.revision })}{version.current ? <span className="files-current-badge"><Check size={13} aria-hidden="true" />{t('Current')}</span> : null}</strong>
                  <span>{formatDate(version.createdAt, locale, true)} · {formatBytes(version.sizeBytes, locale)}</span>
                </div>
                <div className="files-version-actions">
                  <button type="button" className="files-icon-button" aria-label={`${t('Download version')} ${version.revision}`} onClick={() => void downloadVersion(detailQuery.data.item, version)}><Download size={17} aria-hidden="true" /></button>
                  {!version.current && detailQuery.data.capabilities?.edit && <ProductAction variant="quiet" disabled={dialogBusy} onClick={() => restoreVersion(detailQuery.data.item, version)}><RotateCcw size={15} aria-hidden="true" />{t('Restore')}</ProductAction>}
                </div>
              </li>)}
            </ol> : <p className="files-muted">{t('There are no versions yet.')}</p>}
          </>}
          {dialogError && <p className="files-dialog-error" role="alert">{dialogError}</p>}
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="primary" type="button" disabled={dialogBusy} onClick={() => setDialog(null)}>{t('Done')}</ProductAction>
          </DialogFooter>
        </>}
        {dialog?.type === 'share' && <>
          <DialogHeader><DialogTitle>{t('Share')}</DialogTitle><DialogDescription>{dialog.item?.name}</DialogDescription></DialogHeader>
          <div className="files-share">
            <h3>{t('People with access')}</h3>
            {sharesQuery.isPending && <p role="status" className="files-muted">{t('Loading files…')}</p>}
            {sharesQuery.isError && <p className="files-dialog-error" role="alert">{t('Share failed')}</p>}
            {sharesQuery.data?.shares?.length ? <ul className="files-share-list">
              {sharesQuery.data.shares.map(share => <li key={share.id}>
                <div>
                  <strong>{share.recipientEmail}</strong>
                  <span>{t(share.capability === 'editor' ? 'Can edit' : 'Can view')}{share.viaLink ? ` · ${t('Via link')}` : ''}</span>
                </div>
                {!share.viaLink && <ProductAction variant="quiet" disabled={dialogBusy} onClick={() => revokeShare(share)}>{t('Remove access')}</ProductAction>}
              </li>)}
            </ul> : !sharesQuery.isPending && <p className="files-muted">{t('No one else has access yet.')}</p>}
            <section className="files-link-share" aria-labelledby="files-link-title">
              <h3 id="files-link-title"><Link2 size={16} aria-hidden="true" />{t('Link sharing')}</h3>
              {linksQuery.isError && <p className="files-dialog-error" role="alert">{t('Share failed')}</p>}
              {linksQuery.data?.links?.length > 0 && <ul className="files-link-list">
                {linksQuery.data.links.map(link => <li key={link.id} data-expired={link.expired || undefined}>
                  <div>
                    <strong>{t(link.active ? 'Anyone with the link' : 'Expired')}</strong>
                    <span>{t(link.capability === 'editor' ? 'Can edit' : 'Can view')} · {link.expiresAt
                      ? t('Expires {date}', { date: formatDate(link.expiresAt, locale, true) }) : t('Never expires')}</span>
                  </div>
                  <ProductAction variant="quiet" disabled={dialogBusy} onClick={() => revokeLink(link)}>
                    {t(link.active ? 'Revoke link' : 'Remove link')}
                  </ProductAction>
                </li>)}
              </ul>}
              <div className="files-link-controls">
                <select aria-label={t('Link access')} className="v-field" value={linkCapability} disabled={dialogBusy || (linksQuery.data?.links?.length || 0) >= 5}
                  onChange={event => setLinkCapability(event.target.value)}>
                  <option value="viewer">{t('Can view')}</option><option value="editor">{t('Can edit')}</option>
                </select>
                <select aria-label={t('Link expiry')} className="v-field" value={linkExpiry} disabled={dialogBusy || (linksQuery.data?.links?.length || 0) >= 5}
                  onChange={event => setLinkExpiry(event.target.value)}>
                  {linkExpiryOptions.map(([value, hours]) => <option key={value} value={value}>
                    {hours === null ? t('Never expires') : hours === 24 ? t('1 day') : t('{days} days', { days: hours / 24 })}
                  </option>)}
                </select>
                <ProductAction variant="secondary" type="button" busy={dialogBusy} disabled={(linksQuery.data?.links?.length || 0) >= 5} onClick={createLink}>
                  <Link2 size={16} aria-hidden="true" />{t('Create link')}
                </ProductAction>
              </div>
              {linkUrl && <div className="files-link-result">
                <label htmlFor="files-link-url" className="sr-only">{t('Share link')}</label>
                <input id="files-link-url" readOnly className="v-field" value={linkUrl} onFocus={event => event.target.select()} />
                <ProductAction variant="primary" type="button" onClick={copyLink}><Copy size={16} aria-hidden="true" />{t('Copy link')}</ProductAction>
              </div>}
              <p className="files-muted">{t('Only signed-in Visionary accounts can open this link.')}</p>
            </section>
            <form className="files-dialog-form files-share-form" onSubmit={submitShare}>
              <label htmlFor="files-share-email">{t('Share with a person')}</label>
              <div className="files-share-row">
                <input id="files-share-email" type="email" autoFocus className="v-field" placeholder={t('Email address')} value={dialogValue}
                  disabled={dialogBusy} onChange={event => setDialogValue(event.target.value)} required />
                <select aria-label={t('Access')} className="v-field" value={dialogCapability} disabled={dialogBusy}
                  onChange={event => setDialogCapability(event.target.value)}>
                  <option value="viewer">{t('Can view')}</option><option value="editor">{t('Can edit')}</option>
                </select>
              </div>
              {dialogError && <p className="files-dialog-error" role="alert">{dialogError}</p>}
              <DialogFooter className="files-dialog-actions">
                <ProductAction variant="quiet" disabled={dialogBusy} onClick={() => setDialog(null)}>{t('Close')}</ProductAction>
                <ProductAction variant="primary" type="submit" disabled={!dialogValue.trim()} busy={dialogBusy}>{t('Share')}</ProductAction>
              </DialogFooter>
            </form>
          </div>
        </>}
        {dialog?.type === 'settings' && <FilesSettingsDialog t={t} locale={locale} preferences={preferences} onPreferences={updatePreferences}
          preference={preference} saveAccountSettings={saveAccountSettings} onClose={() => setDialog(null)} navigate={navigate} onShortcuts={() => openDialog({ type: 'shortcuts' })} />}
        {dialog?.type === 'shortcuts' && <KeyboardShortcutsDialog t={t} onClose={() => setDialog(null)} />}
      </DialogContent>
    </Dialog>
  </div>);
}

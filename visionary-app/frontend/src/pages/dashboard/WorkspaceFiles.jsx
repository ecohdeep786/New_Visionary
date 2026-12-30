import { lazy, Suspense, useLayoutEffect, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity, ArrowDown, ArrowUp, ArrowLeft, ArrowRight, CalendarDays, Check, ChevronDown, ChevronRight, CircleAlert, ClipboardList, Clock, Cloud, Copy, CornerUpRight, Download, ExternalLink, Eye, File, FileImage,
  FileSpreadsheet, FileText, Folder, FolderInput, FolderKanban, FolderOpen, FolderPlus, HardDrive, History, Home, Info, Keyboard,
  LayoutGrid, Link2, List, ListTodo, Loader2, LockKeyhole, Menu, MessageSquare, MoreVertical, NotebookPen, Pencil, Plus, Presentation, RotateCcw,
  Search, Settings, Share2, Shapes, SlidersHorizontal, Star, Trash2, Triangle, UploadCloud, Users, X, ZoomIn, ZoomOut,
} from 'lucide-react';
import { canReadAppWork, failedFileLink, isFailedFileLink, nativeLabels, storageDisconnected } from '@/lib/recentAppWork';
import SavedAppLibrary from '@/components/dashboard/SavedAppLibrary';
import { conversationName } from '@/lib/messageFormat';
import { forgetRenamedItem } from '@/lib/editorWrites';
import { nativeAppForKind, NATIVE_ROUTES, canAttachInChat, chatShareBody, copyNativeItemWith, isNativeAppKind, isNativeCopyKind, itemShareLink } from '@/lib/fileCrossApp';
import { linkExpiryPresets, linkExpiryRequest, linkExpiryDraft, linkExpiryInstant, linkState, linkStateLabel, linkExpirySummary, grantInstant, grantTimeLabel, grantTimeLimits, suggestedGrantTime } from '@/lib/fileLinkExpiry';
import { activitySummary, activityActor } from '@/lib/fileActivity';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useSettingsAction } from '@/hooks/useSettingsAction';
import { workspaceFilesCopy } from '@/lib/workspaceFilesCopy';
import { checkedUsage, storagePercent, storageSize } from '@/lib/fileStorage';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import { useFileTransferSound } from '@/hooks/useFileTransferSound';
import { readFilePreferences, cacheFilePreferences } from '@/services/continuityCache';
import { dispatchFileBatch, prepareFileBatch } from '@/lib/fileBatch';
import { fileRecipients, recipientError } from '@/lib/fileRecipients';
import { scopedFileSearch, typeOptions, parseFileSearch } from '@/lib/fileSearch';
import { FileGrantField, FileLinkExpiryField } from '@/components/dashboard/FileGrantExpiry';
import { WorkspaceAppLogo } from '@/components/dashboard/WorkspaceAppLogos';
import { collectFolderArchive, createStoredZip } from '@/lib/workspaceFilesZip';
import { officePreviewType, prepareOfficePreview } from '@/lib/officePreviewClient';
import { SearchField, StateMessage, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import ProductAction from '@/components/ui/ProductAction';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import FileDestinationPicker from '@/components/dashboard/FileDestinationPicker';
import { FileFolderDialog } from '@/components/dashboard/FileFolderTree';
import { canMoveFile, moveConsent, rememberDestination, reviewIdentity } from '@/lib/fileMoveReview';
import { canOfferFileShare, nativeFileQuery } from '@/lib/fileStorageScope';
import { computerWorkspace } from '@/lib/workspaceProvider';
import FileVersionHistory from '@/components/dashboard/FileVersionHistory';
import FileMedia from '@/components/dashboard/FileMedia';
import { FileAccessRequest, FileInformation, FilePeople, FileRequests, FileRole, roleName } from '@/components/dashboard/FileAccess';
import { createDirectoryWriter, droppedFiles, matchingUpload, pickedFiles } from '@/lib/fileTransfers';
import '@/styles/workspace-files.css';
import '@/styles/file-storage.css';
import '@/styles/files-google-material3.css';

const FilePdf = lazy(() => import('@/components/dashboard/FilePdf'));
const FileOffice = lazy(() => import('@/components/dashboard/FileOffice'));
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
// Drive's left rail order. Destinations without a server-backed view
// (Activity, Workspaces, Shared drives, Spam) and the Visionary-only Access
// requests review stay routable but are omitted from the Drive rail.
const fileLocations = [
  ['home', 'Home', Home], ['activity', 'Activity', Activity], ['my', 'My files', Triangle], ['shared', 'Shared with me', Users],
  ['recent', 'Recent', Clock], ['starred', 'Starred', Star], ['trash', 'Bin', Trash2], ['storage', 'Storage', Cloud],
];
const sourceLocations = fileLocations.filter(([key]) => key !== 'activity');
const views = [...fileLocations.map(([key]) => key), 'requests'];
const sorts = ['name', 'updated', 'size', 'relevance'];
const dates = ['any', 'today', 'yesterday', '7days', '30days', '90days', 'year', 'custom'];
const owners = ['any', 'me', 'others'];
const dateOptions = [['any', 'Any time'], ['today', 'Today'], ['yesterday', 'Yesterday'], ['7days', 'Last 7 days'], ['30days', 'Last 30 days'], ['90days', 'Last 90 days'], ['year', 'This year']];
const ownerOptions = [['any', 'Owned by anyone'], ['me', 'Owned by me'], ['others', 'Owned by others']];
const sortOptions = [['name', 'Name'], ['updated', 'Date modified'], ['size', 'Size']];
const searchTypes = typeOptions.map(([id]) => id);
const folderColorOptions = [null, 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'gray'];
const colorLabels = { red: 'Red', orange: 'Orange', yellow: 'Yellow', green: 'Green', teal: 'Teal', blue: 'Blue', purple: 'Purple', pink: 'Pink', gray: 'Gray' };
const nativeRoutes = NATIVE_ROUTES;
const nativeSingular = { documents: 'document', notes: 'note', sheets: 'spreadsheet', slides: 'presentation', forms: 'form', canvas: 'canvas', projects: 'project' };
const uploadsOnline = { subscribe: callback => { window.addEventListener('online', callback); window.addEventListener('offline', callback); return () => { window.removeEventListener('online', callback); window.removeEventListener('offline', callback); }; }, get: () => navigator.onLine, server: () => true };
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
  if (error?.code === 'file_not_cleared') return t('The file did not pass inspection. Choose another file.');
  if (error?.code === 'unsupported_type') return t('This file type is not supported yet.');
  if (error?.code === 'too_large') return t('Files must be 25 MB or smaller.');
  if (error?.code === 'empty_file') return t('This file is empty. Add some content and choose it again.');
  if (error?.code === 'storage_quota') return t('There is not enough space. Free up storage, then try again.');
  if (error?.code === 'version_conflict') return t('A newer version exists. Review it before replacing this file.');
  if (error?.code === 'upload_changed' || error?.code === 'upload_expired') return t('Upload failed.');
  if (error?.status === 413) return t('Files must be 25 MB or smaller.');
  return t('Upload failed.');
}
function fileNameProblem(value, t) {
  const name = value.trim();
  if (name.length > 180) return t('Shorten the name to 180 characters or fewer.');
  if (value && !name) return t('Enter a name.');
  if (/[\/\\\p{Surrogate}]/u.test(name) || Array.from(name).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) {
    return t('Remove slashes and control characters from the name.');
  }
  return '';
}
function actionError(error, t) {
  if (error?.code === 'protected_history') return t('Restore this item and remove version protection before deleting it forever.');
  if (error?.code === 'item_changed') return t('The item changed. Reopen it to review the latest version.');
  if (error?.code === 'audience_changed') return t('Folder access changed. Review who can open the folder before moving.');
  if (error?.code === 'recipient_unavailable') return t('That account is not available.');
  if (error?.code === 'storage_quota') return t('Storage is full.');
  if (error?.code === 'folder_cycle') return t('A folder cannot be moved inside itself.');
  if (error?.code === 'link_unavailable') return t('This link has expired or was turned off.');
  if (error?.code === 'link_changed') return t('This link changed. Review the latest link settings.');
  if (error?.code === 'link_limit') return t('You can keep up to 5 links on an item. Revoke one first.');
  if (error?.code === 'invalid_share_expiry') return t('Choose a future time within 365 days.');
  if (error?.code === 'file_unavailable') return t('This item is no longer available.');
  return t('Your changes could not be saved. Try again.');
}
function itemIcon(item) {
  if (item.kind === 'shortcut') return CornerUpRight;
  if (item.kind === 'folder') return Folder;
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
function typeLabel(item, t) {
  if (item.kind === 'shortcut') return t('Shortcut');
  if (item.kind === 'folder') return t('Folder');
  if (item.kind !== 'file') return t(nativeLabels[item.kind] || 'File');
  if (!item.mimeType) return t('File');
  if (item.mimeType === 'application/pdf') return 'PDF';
  if (item.mimeType.startsWith('audio/')) return t('Audio');
  if (item.mimeType.startsWith('video/')) return t('Video file');
  if (item.mimeType.startsWith('image/')) return t('Image file');
  if (['text/plain', 'text/markdown', 'text/csv', 'application/json'].includes(item.mimeType)) return t('Text file');
  if (item.mimeType === 'application/zip') return 'ZIP';
  if (item.mimeType.includes('wordprocessingml')) return 'DOCX';
  if (item.mimeType.includes('spreadsheetml')) return 'XLSX';
  if (item.mimeType.includes('presentationml')) return 'PPTX';
  if (item.mimeType.includes('opendocument.presentation')) return 'ODP';
  return item.mimeType.split('/').pop()?.toUpperCase() || t('File');
}
function triggerDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = fileName; document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function archiveEntryName(name, used) {
  let safe = String(name || 'File').normalize('NFC').replace(/[\\/:*?"<>|]+/g, '-').replace(/[. ]+$/, '');
  if (!safe || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(safe)) safe = '_' + safe;
  const dot = safe.lastIndexOf('.');
  const stem = dot > 0 ? safe.slice(0, dot) : safe;
  const ext = dot > 0 ? safe.slice(dot) : '';
  let candidate = safe;
  for (let n = 2; used.has(candidate.toLowerCase()); n += 1) candidate = stem + ' (' + n + ')' + ext;
  used.add(candidate.toLowerCase());
  return candidate;
}
function FileGlyph({ item, size = 20 }) {
  const Icon = itemIcon(item);
  return <span className="files-glyph" data-kind={item.kind} data-preview={item.previewKind || 'none'} data-color={item.color || undefined} aria-hidden="true"><Icon size={size} strokeWidth={1.75} /></span>;
}

// Drive cards show a real content thumbnail where one can be produced
// (images and a short text extract today) and an honest typed placeholder
// for everything else.
function FileCover({ item, client, online }) {
  const isImage = item.kind === 'file' && item.previewKind === 'image';
  const isText = item.kind === 'file' && item.previewKind === 'text' && (item.sizeBytes || 0) <= 1024 * 1024;
  const [cover, setCover] = useState(null);
  useEffect(() => {
    let active = true;
    let objectUrl = null;
    setCover(null);
    if ((!isImage && !isText) || !online || !client) return undefined;
    client.content(item.id).then(async ({ blob }) => {
      if (!active) return;
      if (isImage) {
        objectUrl = URL.createObjectURL(blob);
        setCover({ kind: 'image', url: objectUrl });
      } else {
        const text = (await blob.text()).replace(/\s+/gu, ' ').trim().slice(0, 220);
        if (active && text) setCover({ kind: 'text', text });
      }
    }).catch(() => undefined);
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [client, isImage, isText, item.id, item.revision, online]);
  if (cover?.kind === 'image') return <span className="files-card-cover files-card-cover-image" aria-hidden="true"><img src={cover.url} alt="" /></span>;
  if (cover?.kind === 'text') return <span className="files-card-cover files-card-cover-text" aria-hidden="true"><span>{cover.text}</span></span>;
  const visualKind = item.kind === 'shortcut' ? 'shortcut' : item.kind;
  return <span className="files-card-cover files-card-cover-plain" data-visual={visualKind} data-color={item.color || undefined} aria-hidden="true">
    <FileGlyph item={item} size={30} />
  </span>;
}

// Native app items do not have a remote thumbnail in Files. This card gives
// the Drive preview and details panel an honest, useful preview: the owning
// app's glyph and name, owner/updated/size/folder metadata, and Open in {app}.
function NativePreviewCard({ item, detail, locale, t, accountId, profileName, canCopy = false, viewer = false, onOpen, onShare, onShareChat, onCopy }) {
  const ownerLabel = item.ownerUid && item.ownerUid === accountId ? (profileName || t('You')) : t('Another workspace member');
  const parent = (detail?.breadcrumbs || []).filter(crumb => crumb?.id !== item.id).at(-1);
  const locationLabel = parent?.name || t(item.shared ? 'Shared with me' : 'My files');
  const appLabel = t(nativeLabels[item.kind] || 'Open');
  return <section className={`files-native-preview${viewer ? ' files-native-preview-viewer' : ''}`} data-kind={item.kind} aria-label={t('Preview')}>
    <div className="files-native-preview-hero">
      <span className="files-native-preview-glyph"><FileGlyph item={item} size={viewer ? 48 : 36} /></span>
      <div className="files-native-preview-heading">
        <span className="files-native-preview-type">{t('App file')} · {typeLabel(item, t)}</span>
        <strong dir="auto">{item.name}</strong>
        <p>{t('This app file opens in {app}. Preview its details here, then open the app to view or edit it.', { app: appLabel })}</p>
      </div>
    </div>
    <dl className="files-native-preview-meta">
      <div><dt>{t('Owner')}</dt><dd dir="auto">{ownerLabel}</dd></div>
      <div><dt>{t('Modified')}</dt><dd><time dateTime={item.updatedAt}>{formatDate(item.updatedAt, locale, true)}</time></dd></div>
      <div><dt>{t('Size')}</dt><dd>{item.kind === 'file' ? formatBytes(item.sizeBytes, locale) : '—'}</dd></div>
      <div><dt>{t('Location')}</dt><dd dir="auto">{locationLabel}</dd></div>
    </dl>
    <div className="files-native-preview-actions">
      <ProductAction variant="primary" onClick={() => onOpen(item)}><ExternalLink size={16} aria-hidden="true" />{t('Open in {app}', { app: t(nativeLabels[item.kind] || 'Open') })}</ProductAction>
      {onShare && <ProductAction variant="secondary" onClick={() => onShare(item)}><Share2 size={16} aria-hidden="true" />{t('Share')}</ProductAction>}
      {onShareChat && <ProductAction variant="secondary" onClick={() => onShareChat(item)}><MessageSquare size={16} aria-hidden="true" />{t('Share in Chat')}</ProductAction>}
      {canCopy && onCopy && <ProductAction variant="quiet" onClick={() => onCopy(item)}><Copy size={16} aria-hidden="true" />{t('Make a copy')}</ProductAction>}
    </div>
  </section>;
}

function UploadPanel({ uploads, remaining, onStop, onCancel, onRetry, onDismiss, onDuplicate, t }) {
  if (!uploads.length && !remaining) return null;
  const pending = uploads.some(row => ['uploading', 'duplicate'].includes(row.status));
  return <section className="files-upload-panel" aria-label={t('Uploading')}>
    <header className="files-upload-head">
      <strong role="status">{remaining ? t('{count} waiting', { count: remaining }) : t(pending ? 'Uploading' : 'Uploads')}</strong>
      {remaining > 0 && <ProductAction variant="quiet" onClick={onStop}>{t('Cancel remaining uploads')}</ProductAction>}
    </header>
    <ul className="files-upload-list">
      {uploads.map(row => <li key={row.id} className="files-upload-row" data-status={row.status}>
        <div className="files-upload-copy">
          <strong>{row.name}</strong>
          <span role={row.status === 'error' || row.status === 'conflict' ? 'alert' : row.status !== 'uploading' || row.hashing || row.finishing ? 'status' : undefined}>{row.status === 'uploading' ? (row.hashing ? t('Checking file…') : row.finishing ? t('Verifying upload…') : t('Uploading {percent}%', { percent: row.progress }))
            : row.status === 'uploaded' ? t('Uploaded') : row.status === 'cancelled' ? t('Upload cancelled') : row.message}</span>
        </div>
        {row.status === 'uploading' && <div className="files-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={row.hashing || row.finishing ? undefined : row.progress}
          aria-label={row.name} aria-valuetext={row.hashing ? t('Checking file…') : row.finishing ? t('Verifying upload…') : undefined}>
          <span style={{ inlineSize: row.progress + '%' }} />
        </div>}
        <div className="files-upload-actions">
          {row.status === 'duplicate' && <>
            {!row.duplicate?.ambiguous && <ProductAction variant="secondary" onClick={() => onDuplicate(row, true)}>{t('Upload new version')}</ProductAction>}
            <ProductAction variant="quiet" onClick={() => onDuplicate(row, false)}>{t('Keep both')}</ProductAction>
          </>}
          {['uploading', 'duplicate'].includes(row.status) && !row.finishing && <ProductAction variant="quiet" onClick={() => onCancel(row.id)}>{t('Cancel upload')}</ProductAction>}
          {row.status === 'error' && <ProductAction variant="quiet" onClick={() => onRetry(row)}>{t('Try again')}</ProductAction>}
        </div>
      </li>)}
    </ul>
    {!pending && !remaining && <div className="files-upload-foot">
      <ProductAction variant="primary" onClick={onDismiss}>{t('Done')}</ProductAction>
    </div>}
  </section>;
}

function DownloadPanel({ downloads, onDismiss, onRetry, onDownloadAgain, t }) {
  if (!downloads.length) return null;
  const pending = downloads.some(row => row.status === 'preparing' || row.status === 'zipping');
  const failed = downloads.some(row => row.status === 'error');
  return <section className="files-upload-panel files-download-panel" aria-label={t('Preparing download')}>
    <header className="files-upload-head">
      <strong>{pending ? t('Preparing download') : failed ? t('Download failed') : t('Download ready')}</strong>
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

// Drive keeps the chip label fixed (Type, People, Modified, Source) and shows
// the applied value inside the menu instead of rewriting the chip.
function FilterMenu({ label, value, options, onChange, t, neutral = false }) {
  const active = !neutral && value !== options[0][0];
  const current = options.find(option => option[0] === value) || options[0];
  return <DropdownMenu modal={false}>
    <DropdownMenuTrigger asChild>
      <button type="button" className="files-filter-chip" data-active={active || undefined} aria-label={active ? `${label}, ${t(current[1])}` : label}>
        <span>{label}</span><ChevronDown size={14} aria-hidden="true" />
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

function FolderColorMenu({ item, onChange, t }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef(null);
  return <DropdownMenuSub open={open} onOpenChange={setOpen}>
    <DropdownMenuSubTrigger ref={trigger} className="files-action-subtrigger"><span className="files-color-dot" data-color={item.color || 'default'} aria-hidden="true" />{t('Folder colour')}</DropdownMenuSubTrigger>
    <DropdownMenuSubContent className="files-action-menu files-color-menu" onEscapeKeyDown={event => {
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    }}>
      <DropdownMenuLabel className="files-action-menu-label">{t('Folder colour')}</DropdownMenuLabel>
      {folderColorOptions.map(color => <DropdownMenuItem role="menuitemradio" aria-checked={item.color === color} key={color || 'default'} onSelect={() => void onChange(item, color)} className="files-color-item">
        <span className="files-color-swatch" data-color={color || 'default'} aria-hidden="true" />
        <span>{color ? t(colorLabels[color]) : t('Default color')}</span>
        {item.color === color && <Check size={15} aria-hidden="true" />}
      </DropdownMenuItem>)}
    </DropdownMenuSubContent>
  </DropdownMenuSub>;
}

function ManualAddress({ address, t }) {
  const field = useRef(null);
  useEffect(() => { field.current?.focus(); field.current?.select(); }, [address]);
  return <div className="files-dialog-form">
    <label role="status" htmlFor="files-restricted-address">{t('Copy this address manually.')}</label>
    <input ref={field} id="files-restricted-address" className="v-field" dir="ltr" readOnly value={address} onFocus={event => event.currentTarget.select()} />
  </div>;
}

function Inspector({
  detail, query, preview, tab, onTab, onClose, onRename, onShare, onShareChat, onTrash, onRestore, onDelete, onDownload, onPreview, onOpenItem, onStar,
  onManageVersions, onDuplicate, client, drafts, onSaved, onLocation, selectedId, title, t, locale, online, accountId, profileName,
}) {
  const item = !query.isError && detail?.item;
  const canCopyItem = Boolean(detail?.capabilities?.duplicate
    || (item && !item.trashedAt && isNativeCopyKind(item.kind) && (detail?.capabilities?.edit || item.shared)));
  const aside = useRef(null);
  useBrowserLayoutEffect(() => {
    const node = aside.current;
    const page = node.closest('.v-files-page');
    const covered = [...page.querySelectorAll(':scope > .files-topbar, :scope > .files-header, :scope > .files-rail, :scope > .files-canvas')];
    const narrow = window.matchMedia('(max-width: 1023px)');
    const update = () => {
      for (const el of covered) el.inert = narrow.matches;
      if (narrow.matches && !node.contains(document.activeElement)) node.querySelector('.files-inspector-head button')?.focus({ preventScroll: true });
    };
    update();
    narrow.addEventListener('change', update);
    if ((document.activeElement === document.body && (selectedId || narrow.matches)) || document.activeElement?.closest('.files-row')) {
      node.querySelector('.files-inspector-head button')?.focus({ preventScroll: true });
    }
    return () => {
      narrow.removeEventListener('change', update);
      for (const el of covered) el.inert = false;
    };
  }, [selectedId]);
  function tabKey(event) {
    const index = ['ArrowLeft', 'Home'].includes(event.key) ? 0 : ['ArrowRight', 'End'].includes(event.key) ? 1 : -1;
    if (index < 0) return;
    event.preventDefault();
    const next = event.key.startsWith('Arrow') ? Number(tab === 'details') : index;
    onTab(next ? 'activity' : 'details');
    event.currentTarget.querySelectorAll('[role="tab"]')[next]?.focus();
  }
  const versions = detail?.versions || [];
  const shares = detail?.shares || [];
  const events = useMemo(() => {
    if (!item) return [];
    const rows = [];
    rows.push({ key: 'created', time: item.createdAt, label: t('Created item'), detail: formatDate(item.createdAt, locale, true), icon: Plus });
    if (item.updatedAt && item.updatedAt !== item.createdAt) rows.push({ key: 'modified', time: item.updatedAt, label: t('Modified item'), detail: formatDate(item.updatedAt, locale, true), icon: Pencil });
    if (item.openedAt) rows.push({ key: 'opened', time: item.openedAt, label: t('Opened by you'), detail: formatDate(item.openedAt, locale, true), icon: Eye });
    for (const share of shares) {
      if (!share.createdAt || share.viaLink || !share.active) continue;
      rows.push({ key: `share-${share.id}`, time: share.createdAt, label: t('Shared with {email}', { email: share.recipientEmail }),
        detail: `${formatDate(share.createdAt, locale, true)} · ${t(roleName(share.capability))}`, icon: Share2 });
    }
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
  }, [item, locale, t, versions, shares]);
  return <>
    <button type="button" className="files-inspector-backdrop" tabIndex={-1} aria-hidden="true" onClick={onClose} />
    <aside ref={aside} className="files-inspector" aria-label={item ? `${t('Details')} — ${item.name}` : t('Details')}>
      <header className="files-inspector-head">
        <div className="files-inspector-title">
          <span className="files-inspector-head-icon" aria-hidden="true">{item ? <FileGlyph item={item} size={18} /> : <FolderOpen size={18} />}</span>
          <strong dir="auto">{item?.name || title}</strong>
        </div>
        <button type="button" className="files-icon-button" aria-label={t('Close details')} onClick={onClose}><X size={19} aria-hidden="true" /></button>
      </header>
      <div className="files-inspector-tabs" onKeyDown={tabKey} role="tablist" aria-label={t('Details')}>
        <button type="button" role="tab" id="file-tab-details" aria-controls="file-panel-details" tabIndex={tab === 'details' ? 0 : -1} aria-selected={tab === 'details'} className="files-inspector-tab" onClick={() => onTab('details')}>{t('Details')}</button>
        <button type="button" role="tab" id="file-tab-activity" aria-controls="file-panel-activity" tabIndex={tab === 'activity' ? 0 : -1} aria-selected={tab === 'activity'} className="files-inspector-tab" onClick={() => onTab('activity')}>{t('Activity')}</button>
      </div>
      {item && <div hidden role="tabpanel" id={tab === 'details' ? 'file-panel-activity' : 'file-panel-details'} />}
      {!online && <div className="files-inspector-state" role="status">
        <CircleAlert size={22} aria-hidden="true" />
        <p>{t('Reconnect to load your files.')}</p>
        {drafts.has(selectedId) && <p>{t('Your unsaved description is kept in this tab while File is open.')}</p>}
      </div>}
      {online && selectedId && query.isError && <div className="files-inspector-state" role="alert">
        <CircleAlert size={22} aria-hidden="true" /><p>{t('This item is no longer available.')}</p>
        {query.error?.code === 'file_unavailable' && <FileAccessRequest key={selectedId} id={selectedId} client={client} t={t} online={online} />}
        <ProductAction variant="quiet" onClick={() => query.refetch()}>{t('Try again')}</ProductAction>
      </div>}
      {online && selectedId && query.isPending && <div className="files-inspector-state" role="status"><p>{t('Loading files…')}</p></div>}
      {online && !selectedId && <div className="files-inspector-empty" role="tabpanel" id={tab === 'activity' ? 'file-panel-activity' : 'file-panel-details'} aria-labelledby={tab === 'activity' ? 'file-tab-activity' : 'file-tab-details'}>
        <svg className="files-inspector-art" viewBox="0 0 180 140" aria-hidden="true" fill="none">
          <circle cx="34" cy="34" r="10" fill="#188038" />
          <rect x="44" y="22" width="82" height="98" rx="8" fill="#c2e7ff" />
          <rect x="58" y="40" width="46" height="6" rx="3" fill="#a8c7fa" />
          <rect x="58" y="54" width="34" height="6" rx="3" fill="#a8c7fa" />
          <rect x="58" y="68" width="42" height="6" rx="3" fill="#a8c7fa" />
          <circle cx="100" cy="80" r="30" fill="#fff" stroke="#f9ab00" strokeWidth="10" />
          <rect x="82" y="64" width="26" height="4" rx="2" fill="#f9ab00" transform="rotate(45 82 64)" />
          <rect x="118" y="96" width="34" height="20" rx="5" fill="#fde293" />
          <rect x="136" y="36" width="26" height="26" rx="6" fill="#f8bbd0" />
        </svg>
        <p>{t('Select an item to see the details')}</p>
      </div>}
      {item && tab === 'details' && <>
        <div className="files-inspector-scroll" role="tabpanel" tabIndex={0} id="file-panel-details" aria-labelledby="file-tab-details">
          {item.kind === 'file' && <section className="files-preview" aria-label={t('Preview')}>
            {preview.loading && <div className="files-preview-placeholder" role="status">{t('Loading files…')}</div>}
            {preview.error && <div className="files-preview-empty"><FileText size={28} aria-hidden="true" /><p>{preview.error}</p>
            </div>}
            {!preview.loading && !preview.error && preview.kind === 'text' && <pre className="files-preview-text" tabIndex={0}>{preview.text}</pre>}
            {['audio', 'video'].includes(preview.kind) && preview.blob &&
              <FileMedia key={preview.key + item.capability} file={preview.blob} kind={preview.kind} name={item.name} locale={locale} t={t} compact />}
            {!preview.loading && !preview.error && preview.kind === 'image' && preview.url && <img className="files-preview-image" src={preview.url} alt={item.name} />}
            {!preview.loading && !preview.error && preview.kind === 'pdf' && preview.blob && <Suspense fallback={<p role="status">{t('Loading files…')}</p>}>
              <FilePdf key={preview.key} file={preview.blob} name={item.name} t={t} compact />
            </Suspense>}
            {preview.kind === 'office' && <Suspense fallback={<p role="status">{t('Loading files…')}</p>}>
              <FileOffice key={preview.key} document={preview.document} name={item.name} t={t} locale={locale} compact />
            </Suspense>}
            {!preview.loading && !preview.error && !preview.kind && <div className="files-preview-empty"><FileText size={28} aria-hidden="true" /><p>{t('Preview unavailable')}</p><span>{t('Download to view this file.')}</span>
            </div>}
          </section>}
          {isNativeAppKind(item.kind) && <NativePreviewCard item={item} detail={detail} locale={locale} t={t} accountId={accountId}
            profileName={profileName} canCopy={false} onOpen={onOpenItem} />}
          <div className="files-inspector-actions">
            {item.kind === 'folder' && <ProductAction variant="primary" onClick={() => onOpenItem(item)}>{t('Open folder')}</ProductAction>}
            {item.kind === 'file' && <ProductAction variant="primary" onClick={() => onDownload(item)}><Download size={16} aria-hidden="true" />{t('Download')}</ProductAction>}
            {item.kind === 'shortcut' && <ProductAction variant="primary" onClick={() => onOpenItem(item)}>{t('Open')}</ProductAction>}
            {item.kind === 'file' && <ProductAction className="files-preview-open" variant="secondary" disabled={!online || preview.loading || Boolean(preview.error) || !preview.kind} onClick={() => onPreview(item)}><Eye size={16} aria-hidden="true" />{t('Preview')}</ProductAction>}
            {isNativeAppKind(item.kind) && !item.trashedAt && <ProductAction className="files-preview-open" variant="secondary" disabled={!online} onClick={() => onPreview(item)}><Eye size={16} aria-hidden="true" />{t('Preview')}</ProductAction>}
            {onShare && detail.capabilities.share && <ProductAction onClick={() => onShare(item)}><Share2 size={16} aria-hidden="true" />{t('Share')}</ProductAction>}
            {onShareChat && !item.trashedAt && online && <ProductAction variant="quiet" onClick={() => onShareChat(item)}><MessageSquare size={16} aria-hidden="true" />{t('Share in Chat')}</ProductAction>}
            {detail.capabilities.edit && <ProductAction variant="quiet" onClick={() => onRename(item)}><Pencil size={16} aria-hidden="true" />{t('Rename')}</ProductAction>}
            {canCopyItem && <ProductAction variant="quiet" onClick={() => onDuplicate(item)}><Copy size={16} aria-hidden="true" />{t('Make a copy')}</ProductAction>}
            {!item.trashedAt && <ProductAction variant="quiet" onClick={() => onStar(item)}><Star size={16} fill={item.starred ? 'currentColor' : 'none'} aria-hidden="true" />{t(item.starred ? 'Remove from starred' : 'Mark as starred')}</ProductAction>}
            {detail.capabilities.trash && <ProductAction variant="quiet" onClick={() => onTrash(item)}><Trash2 size={16} aria-hidden="true" />{t('Move to bin')}</ProductAction>}
            {detail.capabilities.restore && <ProductAction variant="quiet" onClick={() => onRestore(item)}><RotateCcw size={16} aria-hidden="true" />{t('Restore')}</ProductAction>}
            {detail.capabilities.deleteForever && <ProductAction variant="quiet" onClick={() => onDelete(item)}><Trash2 size={16} aria-hidden="true" />{t('Delete forever')}</ProductAction>}
          </div>
          <FileInformation client={client} drafts={drafts} detail={detail} key={item.id} onSaved={onSaved} onLocation={onLocation} t={t} locale={locale} online={online} />
          <section className="files-info" aria-labelledby="files-info-title">
            <h3 id="files-info-title">{t('Information')}</h3>
            <dl>
              <div><dt>{t('Type')}</dt><dd>{typeLabel(item, t)}</dd></div>
              {item.kind === 'file' && <div><dt>{t('File size')}</dt><dd>{formatBytes(item.sizeBytes, locale)}</dd></div>}
              <div><dt>{t('Modified')}</dt><dd><time dateTime={item.updatedAt}>{formatDate(item.updatedAt, locale, true)}</time></dd></div>
              <div><dt>{t('Created')}</dt><dd><time dateTime={item.createdAt}>{formatDate(item.createdAt, locale, true)}</time></dd></div>
              {item.openedAt && <div><dt>{t('Date opened')}</dt><dd><time dateTime={item.openedAt}>{formatDate(item.openedAt, locale, true)}</time></dd></div>}
              {item.kind === 'file' && <div><dt>{t('Version')}</dt><dd>{item.revision}</dd></div>}
              {item.kind === 'folder' && item.color && <div><dt>{t('Folder color')}</dt><dd>{t(colorLabels[item.color] || 'Default color')}</dd></div>}
              {item.kind === 'shortcut' && <div><dt>{t('Shortcut')}</dt><dd>{t('Open in folder')}</dd></div>}
              {item.trashedAt && item.trashPurgeAt && <div><dt>{t('Auto-delete')}</dt>
                <dd><time dateTime={item.trashPurgeAt}>{t('Deletes {date}', { date: formatDate(item.trashPurgeAt, locale, true) })}</time>
                  {' · '}{t(item.trashDaysRemaining <= 1 ? '1 day left' : '{days} days left', { days: item.trashDaysRemaining })}</dd></div>}

            </dl>
          </section>
          {detail.capabilities.history && item.kind === 'file' && <section className="files-versions-preview" aria-labelledby="files-versions-preview-title">
            <h3 id="files-versions-preview-title"><History size={16} aria-hidden="true" />{t('Version history')}</h3>
            <p className="files-muted">{versions.length ? `${t('Current')}: ${t('Version {number}', { number: item.revision })}` : t('There are no versions yet.')}</p>
            <ProductAction variant="secondary" onClick={() => onManageVersions(item)}><History size={16} aria-hidden="true" />{t('Version history')}</ProductAction>
          </section>}
        </div>
      </>}
      {item && tab === 'activity' && <div className="files-inspector-scroll" role="tabpanel" tabIndex={0} id="file-panel-activity" aria-labelledby="file-tab-activity">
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

// Drive-style preview lightbox: file title, navigation, zoom, download, share
// and the real preview stage only. Comments stay in the editors.
function PreviewViewer({
  item, preview, onClose, onDownload, onShare, onShareChat, t, locale, previous, next, onStep,
}) {
  const [zoom, setZoom] = useState(1);
  const closeRef = useRef(null);
  useEffect(() => { setZoom(1); closeRef.current?.focus(); }, [item?.id]);
  const media = ['audio', 'video'].includes(preview.kind);
  useEffect(() => {
    const node = closeRef.current?.closest('[role="dialog"]');
    if (!node) return undefined;
    function navigatePreview(event) {
      if (event.key === 'Tab') {
        const buttons = [...node.querySelectorAll('button:enabled,select:enabled,[tabindex="0"],iframe,video,audio')].filter(el => el.getClientRects().length);
        const from = event.shiftKey ? buttons[0] : buttons.at(-1);
        if (event.target === from) {
          event.preventDefault();
          (event.shiftKey ? buttons.at(-1) : buttons[0])?.focus();
        }
      }
      if (event.target.closest('video,audio,input,select,.file-office,.file-media')) return;
      if (event.key === 'ArrowLeft' && previous) onStep(previous);
      if (event.key === 'ArrowRight' && next) onStep(next);
    }
    node.addEventListener('keydown', navigatePreview);
    return () => node.removeEventListener('keydown', navigatePreview);
  }, [previous, next, onStep]);
  return <div className="files-viewer" role="dialog" aria-modal="true" aria-label={t('Preview of {name}', { name: item?.name || '' })}>
    <header className="files-viewer-bar">
      <div className="files-viewer-title">
        {item && <FileGlyph item={item} size={18} />}
        <strong dir="auto">{item?.name || t('Loading files…')}</strong>
      </div>
      <div className="files-viewer-tools" role="toolbar" aria-label={t('Preview')}>
        {(previous || next) && <>
          <button type="button" className="files-viewer-button" aria-label={t('Previous file')} disabled={!previous} onClick={() => onStep(previous)}><ArrowLeft size={18} aria-hidden="true" /></button>
          <button type="button" className="files-viewer-button" aria-label={t('Next file')} disabled={!next} onClick={() => onStep(next)}><ArrowRight size={18} aria-hidden="true" /></button>
        </>}
        {!media && <>
          <button type="button" className="files-viewer-button" aria-label={t('Zoom out')} onClick={() => setZoom(value => Math.max(0.5, Math.round((value - 0.25) * 100) / 100))}><ZoomOut size={18} aria-hidden="true" /></button>
          <span className="files-viewer-zoom" aria-live="polite">{Math.round(zoom * 100)}%</span>
          <button type="button" className="files-viewer-button" aria-label={t('Zoom in')} onClick={() => setZoom(value => Math.min(3, Math.round((value + 0.25) * 100) / 100))}><ZoomIn size={18} aria-hidden="true" /></button>
          <button type="button" className="files-viewer-button" aria-label={t('Reset zoom')} onClick={() => setZoom(1)}><RotateCcw size={17} aria-hidden="true" /></button>
        </>}
        {item && <button type="button" className="files-viewer-button" aria-label={t('Download')} onClick={() => onDownload(item)}><Download size={18} aria-hidden="true" /></button>}
        {item && onShareChat && <button type="button" className="files-viewer-button" aria-label={t('Share in Chat')} title={t('Share in Chat')} onClick={() => onShareChat(item)}><MessageSquare size={18} aria-hidden="true" /></button>}
        {item && onShare && <button type="button" className="files-viewer-button" aria-label={t('Share')} onClick={() => onShare(item)}><Share2 size={18} aria-hidden="true" /></button>}
      </div>
      <button ref={closeRef} type="button" className="files-viewer-button files-viewer-close" aria-label={t('Close preview')} onClick={onClose}><X size={21} aria-hidden="true" /></button>
    </header>
    <div className="files-viewer-body">
      <section className="files-viewer-stage" aria-label={t('Preview')}>
        {preview.loading && <div className="files-viewer-placeholder" role="status"><Loader2 size={26} className="files-spin" aria-hidden="true" /><span>{t('Loading files…')}</span></div>}
        {preview.error && <div className="files-viewer-placeholder"><FileText size={36} aria-hidden="true" /><strong>{preview.error}</strong><span>{t('Download to view this file.')}</span></div>}
        {!preview.loading && !preview.error && preview.kind === 'text' && <pre className="files-viewer-text" style={{ fontSize: `${Math.round(14 * zoom)}px` }} tabIndex={0}>{preview.text}</pre>}
        {media && preview.blob && item &&
          <FileMedia key={preview.key + item.capability} file={preview.blob} kind={preview.kind} name={item.name} locale={locale} t={t} />}
        {!preview.loading && !preview.error && preview.kind === 'image' && preview.url && item &&
          <img className="files-viewer-image" src={preview.url} alt={item.name} style={{ transform: `scale(${zoom})` }} />}
        {!preview.loading && !preview.error && preview.kind === 'pdf' && preview.blob && item && <Suspense fallback={<p role="status">{t('Loading files…')}</p>}>
          <FilePdf key={preview.key} file={preview.blob} name={item.name} t={t} zoom={zoom} />
        </Suspense>}
        {preview.kind === 'office' && item && <Suspense fallback={<p role="status">{t('Loading files…')}</p>}>
          <FileOffice key={preview.key} document={preview.document} name={item.name} t={t} locale={locale} zoom={zoom} />
        </Suspense>}
        {!preview.loading && !preview.error && !preview.kind && <div className="files-viewer-placeholder"><FileText size={36} aria-hidden="true" /><strong>{t('Preview unavailable')}</strong><span>{t('Download to view this file.')}</span></div>}
      </section>
    </div>
  </div>;
}

// Drive preview overlay for native app items: metadata card with a clear
// "Open in {app}" action instead of redirecting the preview action to the app.
function NativePreviewViewer({ item, detail, onClose, onOpen, onShare, onShareChat, onCopy, canCopy, accountId, profileName, t, locale }) {
  const closeRef = useRef(null);
  useEffect(() => { closeRef.current?.focus(); }, [item?.id]);
  return <div className="files-viewer files-native-viewer" role="dialog" aria-modal="true" aria-label={t('Preview of {name}', { name: item?.name || '' })}>
    <header className="files-viewer-bar">
      <div className="files-viewer-title">
        {item && <FileGlyph item={item} size={18} />}
        <strong dir="auto">{item?.name || ''}</strong>
      </div>
      <div className="files-viewer-tools" role="toolbar" aria-label={t('Preview')}>
        {onShare && <button type="button" className="files-viewer-button" aria-label={t('Share')} title={t('Share')} onClick={() => onShare(item)}><Share2 size={18} aria-hidden="true" /></button>}
        {onShareChat && <button type="button" className="files-viewer-button" aria-label={t('Share in Chat')} title={t('Share in Chat')} onClick={() => onShareChat(item)}><MessageSquare size={18} aria-hidden="true" /></button>}
        {onCopy && canCopy && <button type="button" className="files-viewer-button" aria-label={t('Make a copy')} title={t('Make a copy')} onClick={() => onCopy(item)}><Copy size={18} aria-hidden="true" /></button>}
      </div>
      <button ref={closeRef} type="button" className="files-viewer-button files-viewer-close" aria-label={t('Close preview')} onClick={onClose}><X size={21} aria-hidden="true" /></button>
    </header>
    <div className="files-viewer-body">
      <section className="files-viewer-stage" aria-label={t('Preview')}>
        <NativePreviewCard viewer item={item} detail={detail} locale={locale} t={t} accountId={accountId} profileName={profileName}
          canCopy={canCopy} onOpen={onOpen} onShare={onShare} onShareChat={onShareChat} onCopy={onCopy} />
      </section>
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
    ['Move selected items', 'M'], ['Rename item', 'F2'], ['Move to bin', 'Delete'], ['Upload files', 'Ctrl / ⌘ + U'], ['Search files', 'Ctrl / ⌘ + F'],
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
    <SearchField value={query} onValueChange={setQuery} label={t('Search shortcuts')} clearLabel={t('Clear search')}
      inputProps={{ autoFocus: true, maxLength: 80 }} />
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

function FilesSettingsDialog({ t, locale, cachedPreferences, preferences, onPreferences, preference, displaySettings, updateDisplaySettings, onClose, navigate, onShortcuts }) {
  const action = useSettingsAction();
  const disabled = action.pending;
  const theme = displaySettings?.theme || 'system';
  const interfaceLocale = displaySettings?.interfaceLocale || locale;
  const run = payload => {
    if (disabled || !updateDisplaySettings) return;
    void action.run(payload, preference?.revision ?? 0, updateDisplaySettings);
  };
  const updateLocal = patch => onPreferences({ ...preferences, ...patch });
  return <>
    <DialogHeader>
      <DialogTitle>{t('Settings')}</DialogTitle>
      <DialogDescription aria-live="polite" aria-atomic="true">
        {t(cachedPreferences ? 'File preferences are saved on this device.' : 'This device could not save File preferences. Changes last until you reload.')}
      </DialogDescription>
      {!cachedPreferences && <ProductAction variant="quiet" type="button" onClick={() => updateLocal({})}>{t('Try again')}</ProductAction>}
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
      <section className="files-settings-group" aria-labelledby="files-settings-appearance-title">
        <h3 id="files-settings-appearance-title">{t('Appearance')}</h3>
        <p className="files-muted">{t('Appearance and language follow your account across devices.')}</p>
        <div className="files-choice-row" role="radiogroup" aria-labelledby="files-settings-appearance-title">
          {[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']].map(([value, label]) => <label key={value} className="files-choice" data-checked={theme === value || undefined}>
            <input type="radio" name="files-theme" value={value} checked={theme === value} disabled={disabled || !updateDisplaySettings}
              onChange={() => { if (theme !== value) run({ theme: value }); }} />
            <span>{t(label)}</span>
          </label>)}
        </div>
      </section>
      <section className="files-settings-group" aria-labelledby="files-settings-language-title">
        <h3 id="files-settings-language-title">{t('Language')}</h3>
        <div className="files-choice-row" role="radiogroup" aria-labelledby="files-settings-language-title">
          {[['en', 'English'], ['hi', 'Hindi'], ['bn', 'Bengali']].map(([value, label]) => <label key={value} className="files-choice" data-checked={interfaceLocale === value || undefined}>
            <input type="radio" name="files-language" value={value} checked={interfaceLocale === value} disabled={disabled || !updateDisplaySettings}
              onChange={() => { if (interfaceLocale !== value) run({ interfaceLocale: value }); }} />
            <span lang={value}>{t(label)}</span>
          </label>)}
        </div>
      </section>
      {action.pending && <p className="files-muted" role="status">{t('Saving…')}</p>}
      {action.status === 'saved' && <p className="files-muted" role="status">{preference?.settings ? t('Preferences saved') : t('Applied until you reload')}</p>}
      {action.status && action.status !== 'saved' && <p className="files-dialog-error" role="alert">{t('Preferences could not be saved.')}</p>}
      <div className="files-settings-links">
        <ProductAction variant="quiet" type="button" onClick={onShortcuts}><Keyboard size={16} aria-hidden="true" />{t('Keyboard shortcuts')}</ProductAction>
        <ProductAction variant="quiet" type="button" onClick={() => { onClose(); navigate('/dashboard/settings'); }}>{t('Open full settings')}</ProductAction>
      </div>
    </div>
    <DialogFooter className="files-dialog-actions">
      <ProductAction variant="primary" type="button" onClick={onClose}>{t('Done')}</ProductAction>
    </DialogFooter>
  </>;
}

export default function WorkspaceFiles() {
  const [params] = useSearchParams();
  if (isFailedFileLink(params)) return <FileLinkFailure reason={params.get('linkError')} />;
  return <FileBrowser />;
}

function FileLinkFailure({ reason }) {
  const locale = useWorkspace().ctx?.locale || 'en';
  const t = workspaceFilesCopy(locale);
  return <div className="v-page v-apps-page saved-library" lang={locale}>
    <h1 className="v-title">{t('File')}</h1>
    <StateMessage tone="error" icon={CircleAlert} title={t(reason === 'expired'
      ? 'This link has expired or was turned off.' : reason === 'storage' ? 'Files unavailable'
        : 'This link could not be opened. Try again from the original link.')}>
      <ProductAction to="/dashboard/files" replace>{t('Open File')}</ProductAction>
    </StateMessage>
  </div>;
}

function FileBrowser() {
  const workspaceScope = useWorkspace();
  const { ctx, preference, displaySettings, updateDisplaySettings } = workspaceScope;
  const { account, user } = useAuth();
  const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceFilesCopy(locale), [locale]);
  const online = useSyncExternalStore(uploadsOnline.subscribe, uploadsOnline.get, uploadsOnline.server);
  const [params, setParams] = useSearchParams();
  const { state: routeState } = useLocation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [preferences, setPreferences] = useState(readFilePreferences);
  const transferSound = useFileTransferSound(preferences.transferSounds);
  const [cachedPreferences, setCachedPreferences] = useState(true);
  useEffect(() => {
    setCachedPreferences(cacheFilePreferences(preferences));
  }, [preferences]);
  const rawView = params.get('view');
  const view = views.includes(rawView) ? rawView : preferences.startPage;
  const reviewing = view === 'requests';
  const folderId = reviewing ? null : params.get('folder') || null;
  const selectedId = params.get('item') || null;
  const workspaceId = ctx?.workspaceId;
  const accountId = account?.id;
  const searchHistory = scopedFileSearch(queryClient, JSON.stringify([accountId, workspaceId, ctx?.role]));
  const peopleKey = params.get('people');
  const privateSearch = searchHistory.read(peopleKey);
  const expiredSearch = params.has('people') && !privateSearch;
  const people = privateSearch?.people || {};
  const search = privateSearch?.q || params.get('q') || '';
  const titleTerm = privateSearch?.title || params.get('title') || '';
  const recursive = params.get('depth') === 'tree';
  const starredOnly = params.get('star') === '1';
  const advanced = Boolean(peopleKey || expiredSearch || recursive || starredOnly || titleTerm);
  const type = typeOptions.some(option => option[0] === params.get('type')) ? params.get('type') : 'all';
  // Drive's default order is Date modified, newest first.
  const sortParam = params.get('sort');
  const sort = sortParam === 'relevance' && !search ? 'updated' : sorts.includes(sortParam) ? sortParam : 'updated';
  const direction = ['asc', 'desc'].includes(params.get('direction')) ? params.get('direction') : sort === 'name' ? 'asc' : 'desc';
  const searchScope = params.get('scope') === 'name' ? 'name' : 'all';
  const date = dates.includes(params.get('date')) ? params.get('date') : 'any';
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const timeZone = date !== 'any' || params.has('from') || params.has('to') ? zone : undefined;
  const fromDate = dateInputValue(params.get('from') || '');
  const toDate = dateInputValue(params.get('to') || '');
  const owner = owners.includes(params.get('owner')) ? params.get('owner') : 'any';
  // My files opens as Drive's card grid unless the person explicitly picks list.
  const display = params.get('display') === 'list' ? 'list' : 'grid';
  const linkToken = params.get('link') || '';
  const [searchInput, setSearchInput] = useState(search);
  const [operatorError, setOperatorError] = useState('');
  const [creating, setCreating] = useState(false);
  const [searchPanelOpen, setSearchPanelOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  // A docked inspector must not cover the whole workspace after a resize.
  useEffect(() => {
    const compact = window.matchMedia('(max-width: 1023px)');
    const closeDock = () => { if (compact.matches) setDetailsOpen(false); };
    closeDock();
    compact.addEventListener('change', closeDock);
    return () => compact.removeEventListener('change', closeDock);
  }, []);
  const [railOpen, setRailOpen] = useState(false);
  const [recentSearches, setRecentSearches] = useState([]);
  const searchWrapRef = useRef(null);
  const [notice, setNotice] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogError, setDialogError] = useState('');
  const [dialogValue, setDialogValue] = useState('');
  const naming = dialog?.type === 'rename' || dialog?.type === 'folder';
  const nameProblem = naming ? fileNameProblem(dialogValue, t) : '';
  const [dialogCapability, setDialogCapability] = useState('viewer');
  const [recipientExpiry, setRecipientExpiry] = useState(null);
  const [linkCapability, setLinkCapability] = useState('viewer');
  const [linkExpiry, setLinkExpiry] = useState('24');
  const [linkCustomExpiry, setLinkCustomExpiry] = useState(suggestedGrantTime);
  const [linkUrls, setLinkUrls] = useState({});
  const [linkEdit, setLinkEdit] = useState(null);
  const [linkError, setLinkError] = useState('');
  const [shareStatus, setShareStatus] = useState('');
  const reviewHeading = useRef(null);
  const recipientAlert = useRef(null);
  const recipientPlan = dialog?.type === 'share' ? dialog.recipientPlan : null;
  const recipients = dialog?.type === 'share' ? fileRecipients(dialogValue) : null;
  useLayoutEffect(() => {
    if (recipientPlan) reviewHeading.current?.focus();
  }, [recipientPlan]);
  useEffect(() => {
    if (dialog?.type === 'share' && !dialogBusy && dialogError) {
      if (recipientPlan) recipientAlert.current?.focus();
      else if (recipients?.error || dialogValue) document.getElementById('files-share-email')?.focus();
    }
  }, [dialog?.type, dialogBusy, dialogError, recipientPlan, recipients?.error, dialogValue]);
  const [linkUrl, setLinkUrl] = useState('');
  const [chatConversationId, setChatConversationId] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState('');
  const [chatStatus, setChatStatus] = useState('');
  const [openingLink, setOpeningLink] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const bulkRequest = useRef(null);
  const dialogTrigger = useRef(null);
  const newTrigger = useRef(null), locationTrigger = useRef(null), nameInput = useRef(null);
  useBrowserLayoutEffect(() => {
    if (naming && !dialogBusy && dialogError) nameInput.current?.focus();
  }, [naming, dialogBusy, dialogError]);
  const [uploads, setUploads] = useState([]);
  const uploadsRef = useRef(new Map());
  const fileInput = useRef(null);
  const folderInput = useRef(null);
  const longPress = useRef(null);
  const fileSurface = useRef(null);
  const heldRow = useRef(null);
  // Suppress compatibility clicks only for a completed long press.
  const finishHold = useCallback(event => {
    if (heldRow.current?.contains(event.target) && event.cancelable) event.preventDefault();
    heldRow.current = null;
  }, []);
  const attachFileSurface = useCallback(surface => {
    fileSurface.current?.removeEventListener('touchend', finishHold);
    fileSurface.current = surface;
    heldRow.current = null;
    surface?.addEventListener('touchend', finishHold, { passive: false });
  }, [finishHold]);
  const dragged = useRef(null);
  const range = useRef(null);
  const selectionAnchor = useRef(null);
  const shiftSelect = useRef(false);
  const copyAttempt = useRef(null);
  const bulkCopyAttempts = useRef({});
  const moveAttempt = useRef(null);
  const [recentDestinations, setRecentDestinations] = useState([]);
  const [rowMenu, setRowMenu] = useState(null);
  const escapeRow = useRef(null);
  const versionInput = useRef(null);
  const versionTarget = useRef(null);
  const [dragOver, setDragOver] = useState(false);
  const [previewData, setPreviewData] = useState({ loading: false, error: null, kind: null, url: null, text: null });
  const [viewerOpen, setViewerOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState('details');
  const [downloads, setDownloads] = useState([]);
  const downloadsRef = useRef(new Map());
  const [dateDraft, setDateDraft] = useState({ from: '', to: '' });
  const [activeIndex, setActiveIndex] = useState(-1);
  const rowRefs = useRef(new Map());
  const requestOrigin = useRef(null);
  const keyboardFocusRef = useRef(false);

  useEffect(() => {
    range.current = null;
    selectionAnchor.current = null;
    shiftSelect.current = false;
    requestOrigin.current = null;
    moveAttempt.current = null;
    setRecentDestinations([]);
    setBulkBusy(false);
    dialogTrigger.current = null;
    escapeRow.current = null;
    setRowMenu(null);
    dragged.current = null;
    setRecentSearches([]);
    setSearchInput('');
    setOperatorError('');
    setSearchPanelOpen(false);
    setNotice(null);
    setDialog(null);
    setChatConversationId('');
    setChatBusy(false);
    setChatError('');
    setChatStatus('');
    setUploads([]);
    setDownloads([]);
    return () => {
      bulkRequest.current?.abort();
      bulkRequest.current = null;
      pendingBatch.current?.abort();
      for (const { controller } of uploadsRef.current.values()) controller.abort();
      uploadsRef.current.clear();
      for (const download of downloadsRef.current.values()) if (download.url) URL.revokeObjectURL(download.url);
      downloadsRef.current.clear();
    };
  }, [accountId, workspaceId]);
  const client = useMemo(() => createWorkspaceFilesClient({
    getAccountId: () => accountId,
    workspaceId,
  }), [accountId, workspaceId]);
  const drafts = useMemo(() => new Map(), [accountId, workspaceId]);
  const queryRoot = useMemo(() => ['account', accountId, 'workspace-files', workspaceId], [accountId, workspaceId]);
  const appsClient = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => accountId, workspaceId }), [accountId, workspaceId]);

  const updateParams = useCallback((changes, { replace = false } = {}) => {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      // Entering a folder from search resumes normal browsing. Explicit
      // searches always carry their own people key, even when it is null.
      if ('folder' in changes && !('people' in changes) && ['title', 'people', 'depth', 'star'].some(key => next.has(key))) {
        for (const key of ['q', 'type', 'date', 'owner', 'from', 'to', 'scope', 'title', 'people', 'depth', 'star']) next.delete(key);
      }
      for (const [key, value] of Object.entries(changes)) {
        if (value === null || value === undefined || value === '') next.delete(key);
        else next.set(key, String(value));
      }
      return next;
    }, { replace, state: routeState?.connect ? { connect: routeState.connect } : null });
  }, [setParams, routeState]);
  useEffect(() => { setSearchInput(search); setOperatorError(''); }, [search, accountId, workspaceId]);
  useEffect(() => {
    function closePanel(event) {
      if (searchWrapRef.current && !searchWrapRef.current.contains(event.target)) setSearchPanelOpen(false);
    }
    document.addEventListener('mousedown', closePanel);
    return () => document.removeEventListener('mousedown', closePanel);
  }, []);

  const listView = view === 'storage' || view === 'activity' ? view : ((search || advanced) && view === 'my' && !folderId && !recursive) ? 'home' : view;
  const sharedFolder = view === 'shared' && Boolean(folderId);
  const listQuery = useInfiniteQuery({
    queryKey: [...queryRoot, 'list', listView, folderId, peopleKey, params.get('q'), params.get('title'), recursive, starredOnly, type, sort, direction, searchScope, date, owner, fromDate, toDate, timeZone],
    enabled: Boolean(accountId && workspaceId && online && !linkToken && !expiredSearch && view !== 'storage' && view !== 'activity'),
    retry: false,
    staleTime: 0, gcTime: 0,
    refetchOnWindowFocus: query => !storageDisconnected(query.state.error),
    refetchInterval: query => storageDisconnected(query.state.error) ? false : ['shared', 'requests'].includes(listView) ? 5000 : 20000,
    initialPageParam: null,
    queryFn: ({ signal, pageParam }) => client.list({
      view: listView,
      parentId: ['my', 'home', 'shared'].includes(listView) ? folderId : null,
      q: search, title: titleTerm, people, recursive, starred: starredOnly,
      type,
      sort, direction, scope: searchScope, date, owner, timeZone, folders: 'mixed',
      ...(fromDate ? { from: fromDate } : {}),
      ...(toDate ? { to: toDate } : {}),
      after: pageParam,
    }, signal),
    getNextPageParam: last => last.nextCursor || undefined,
  });
  const [suggestionText, setSuggestionText] = useState('');
  useEffect(() => {
    setSuggestionText('');
    const q = searchInput.trim();
    if (!online || !searchPanelOpen || q.length < 2 || q.length > 100 || /[:@"]/u.test(q)) return undefined;
    const timer = setTimeout(() => setSuggestionText(q), 240);
    return () => clearTimeout(timer);
  }, [searchInput, searchPanelOpen, online, accountId, workspaceId]);
  const suggestView = view === 'storage' || view === 'activity' ? 'home' : view === 'my' && !folderId && !recursive ? 'home' : view;
  const matches = useQuery({
    queryKey: [...queryRoot, 'suggest', suggestView, folderId, peopleKey, params.get('title'), recursive, starredOnly, suggestionText, type, owner, date, fromDate, toDate, timeZone],
    enabled: Boolean(suggestionText && online && !expiredSearch && searchPanelOpen && accountId && workspaceId && listQuery.isSuccess),
    staleTime: 0, retry: false, gcTime: 0, refetchOnWindowFocus: 'always', refetchInterval: 5000,
    queryFn: ({ signal }) => client.list({ view: suggestView, parentId: folderId, q: suggestionText, title: titleTerm, people, recursive, starred: starredOnly, type, date, owner, timeZone,
      from: fromDate || null, to: toDate || null, scope: 'name', sort: 'name' }, signal),
  });
  const suggestedNames = matches.isSuccess && !matches.isFetching && online && suggestionText === searchInput.trim()
    ? matches.data.items.slice(0, 4) : [];
  const storageQuery = useInfiniteQuery({
    queryKey: [...queryRoot, 'storage'],
    enabled: Boolean(accountId && workspaceId && online && view === 'storage'),
    retry: false,
    staleTime: 0, gcTime: 0, refetchOnWindowFocus: 'always',
    initialPageParam: null,
    queryFn: ({ signal, pageParam }) => client.list({ view: 'storage', type: 'file', sort: 'size', direction: 'desc', after: pageParam }, signal),
    getNextPageParam: last => last.nextCursor || undefined,
  });
  const activityQuery = useInfiniteQuery({
    queryKey: [...queryRoot, 'activity'],
    enabled: Boolean(accountId && workspaceId && online && !linkToken && view === 'activity'),
    retry: false,
    staleTime: 0, gcTime: 0,
    refetchOnWindowFocus: 'always',
    initialPageParam: null,
    queryFn: ({ signal, pageParam }) => client.activity(pageParam, signal),
    getNextPageParam: last => last.nextCursor || undefined,
  });
  const detailTarget = dialog?.type === 'versions' ? dialog.item?.id : selectedId;
  const detailQuery = useQuery({
    queryKey: [...queryRoot, 'detail', detailTarget, online],
    enabled: Boolean(accountId && workspaceId && detailTarget && online),
    retry: false,
    staleTime: 0, gcTime: 0,
    refetchOnWindowFocus: 'always',
    refetchInterval: query => query.state.error || query.state.data?.item?.capability === 'owner' ? false : 5000,
    queryFn: ({ signal }) => client.detail(detailTarget, signal),
  });
  const moveFolders = useQuery({
    queryKey: [...queryRoot, 'folders'],
    enabled: Boolean(accountId && workspaceId && ['move', 'copy', 'shortcut'].includes(dialog?.type) && online),
    retry: false,
    staleTime: 0,
    queryFn: ({ signal }) => client.folders(signal),
  });
  const sharesQuery = useQuery({
    queryKey: [...queryRoot, 'shares', dialog?.item?.id],
    enabled: Boolean(accountId && workspaceId && ['share', 'requests'].includes(dialog?.type) && dialog?.item?.id && online),
    retry: false,
    refetchInterval: 10000, gcTime: 0,
    queryFn: ({ signal }) => client.shares(dialog.item.id, signal),
  });
  const linksQuery = useQuery({
    queryKey: [...queryRoot, 'links', dialog?.item?.id],
    enabled: Boolean(accountId && workspaceId && dialog?.type === 'share' && dialog?.item?.id && online),
    retry: false,
    queryFn: ({ signal }) => client.links(dialog.item.id, signal),
  });
  const conversationsQuery = useQuery({
    queryKey: [...queryRoot, 'chat-conversations'],
    enabled: Boolean(accountId && workspaceId && dialog?.type === 'chat' && online),
    retry: false, staleTime: 0, gcTime: 0,
    queryFn: ({ signal }) => appsClient.conversations(signal),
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
        navigate(failedFileLink(), { replace: true });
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
          if (!actual) { navigate(failedFileLink(), { replace: true }); return; }
          updateParams({
            view: 'shared', folder: actual.kind === 'folder' ? actual.id : null, item: actual.kind === 'file' ? actual.id : null,
            link: null, q: null, type: 'all', date: null, owner: null, sort: 'name',
          }, { replace: true });
          announce(t('Link opened'));
          void refresh();
        }).catch(error => { if (!cancelled) navigate(failedFileLink(error), { replace: true }); });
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
      navigate(failedFileLink(error), { replace: true });
    });
    return () => { cancelled = true; };
  }, [linkToken, accountId, workspaceId, client, updateParams, refresh, t, navigate]);

  const readable = online && detailQuery.isSuccess && !detailQuery.isError;
  const detail = readable ? detailQuery.data?.item : null;
  useEffect(() => {
    if (!online || !detailTarget) return;
    if (detailQuery.error?.code === 'file_unavailable' || (readable && !detailQuery.data?.capabilities?.edit)) drafts.delete(detailTarget);
  }, [online, detailTarget, detailQuery.error, detailQuery.data, readable, drafts]);
  // Never render the previous item under the next item's title, even for one frame.
  const previewKey = JSON.stringify([accountId, workspaceId, selectedId, detail?.revision, detail?.mimeType, detail?.name, online]);
  const preview = detail?.id === selectedId && previewData.key === previewKey ? previewData : { loading: true };
  useEffect(() => {
    if (online && !detailQuery.isError) return;
    setViewerOpen(false);
    setSelectedIds(new Set());
    if (detailQuery.isError && !dialog) void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'list'] });
    if (dialog?.type === 'versions') setDialog(null);
  }, [online, detailQuery.isError, dialog?.type]);
  useEffect(() => {
    if (!detail || detail.id !== selectedId || detail.trashedAt) return;
    void client.opened(selectedId).then(() => queryClient.invalidateQueries({
      queryKey: [...queryRoot, 'list', 'home', null], type: 'active',
    })).catch(() => undefined);
  }, [client, selectedId, detail?.id, detail?.trashedAt, queryClient, queryRoot]);
  useEffect(() => {
    if (selectedId) return;
    setViewerOpen(false);
  }, [selectedId]);
  useEffect(() => {
    let mounted = true;
    let objectUrl = null;
    const setPreview = value => setPreviewData({ ...value, key: previewKey });
    setPreview({ loading: false, error: null, kind: null, url: null, text: null });
    if (!detail || detail.kind !== 'file' || !selectedId || detail.id !== selectedId) return undefined;
    const office = officePreviewType(detail);
    if (!office && !['image', 'pdf', 'audio', 'video', 'text'].includes(detail.previewKind)) return undefined;
    if (!online) { setPreview({ loading: false, error: t('Reconnect to load your files.'), kind: null, url: null, text: null }); return undefined; }
    const controller = new AbortController();
    setPreview({ loading: true, error: null, kind: null, url: null, text: null });
    const version = ['image', 'pdf'].includes(detail.previewKind) ? detail.revision : null;
    client.content(detail.id, { version, signal: controller.signal }).then(async ({ blob }) => {
      if (!mounted) return;
      if (office) {
        const document = await prepareOfficePreview(detail, blob, controller.signal);
        if (mounted) setPreview({ loading: false, error: null, kind: 'office', document });
      } else if (detail.previewKind === 'text') {
        const text = await blob.text();
        if (mounted) setPreview({ loading: false, error: null, kind: 'text', url: null, text });
      } else if (['pdf', 'audio', 'video'].includes(detail.previewKind)) {
        setPreview({ loading: false, error: null, kind: detail.previewKind, blob });
      } else if (detail.previewKind === 'image') {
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
  }, [client, detail?.id, detail?.revision, detail?.previewKind, detail?.mimeType, detail?.name, detail?.sizeBytes, online, selectedId, previewKey, t]);

  useEffect(() => () => {
    clearTimeout(longPress.current);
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
  useEffect(() => { setInspectorTab('details'); setActiveIndex(-1); }, [selectedId, view, folderId]);
  useEffect(() => { if (!viewerOpen) return undefined; const onKey = event => { if (event.key === 'Escape') { setViewerOpen(false); } }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, [viewerOpen]);

  const activeQuery = view === 'storage' ? storageQuery : view === 'activity' ? activityQuery : listQuery;
  const blocked = activeQuery.error?.code === 'files_unavailable';
  const disconnected = storageDisconnected(activeQuery.error);
  const searchUnavailable = activeQuery.error?.code === 'file_search_unavailable';
  const activityUnavailable = view === 'activity' && [404, 405].includes(activeQuery.error?.status);
  const computerMode = computerWorkspace();
  const nativeFiles = nativeFileQuery(activeQuery, computerMode);
  const shareAllowed = canOfferFileShare(activeQuery, computerMode);
  const chatAllowed = nativeFiles && shareAllowed;
  const requestedShare = params.get('share') === '1';
  useEffect(() => {
    if (!requestedShare || !selectedId || detailQuery.isPending || activeQuery.isFetching || activeQuery.isPending) return;
    if (shareAllowed && detail?.id === selectedId && detailQuery.data?.capabilities?.share) openDialog({ type: 'share', item: detail });
    updateParams({ share: null }, { replace: true });
  }, [requestedShare, selectedId, shareAllowed, activeQuery.isFetching, activeQuery.isPending, detailQuery.isPending, detail, detailQuery.data, updateParams]);

  const onComputer = activeQuery.isSuccess && activeQuery.data?.pages[0]?.storageLocation === 'computer';
  const canBrowse = !expiredSearch && !blocked && !openingLink && !linkToken;
  const canAdd = canBrowse && online && listQuery.isSuccess && (view === 'home' || view === 'my');
  const canCreate = canBrowse && online && view !== 'requests';
  const addParentId = view === 'my' ? folderId : null;
  const selectable = !reviewing && view !== 'shared' && view !== 'storage' && view !== 'activity';
  const pages = online && listQuery.isSuccess ? listQuery.data?.pages || [] : [];
  const firstPage = pages[0];
  const trashRetention = firstPage?.trashRetentionDays === 30;
  const items = pages.flatMap(page => page.items || []).filter(item => view !== 'recent' || Boolean(item.openedAt));
  const storagePages = online && storageQuery.isSuccess ? storageQuery.data?.pages || [] : [];
  const storageItems = storagePages.flatMap(page => page.items || []).filter(item => item.kind === 'file');
  const activityEvents = (activityQuery.data?.pages || []).flatMap(page => page.items || []);
  const usage = checkedUsage((view === 'storage' ? storagePages[0] : firstPage)?.usage);
  const storageSummary = usage && t('{used} of {limit} used', {
    used: storageSize(usage.usedBytes, locale), limit: storageSize(usage.limitBytes, locale),
  });
  const storageMeter = usage && {
    role: 'meter', 'aria-label': t('Storage'), 'aria-valuetext': storageSummary,
    'aria-valuemin': 0, 'aria-valuemax': Math.max(usage.limitBytes, usage.usedBytes), 'aria-valuenow': usage.usedBytes,
  };
  const categories = usage?.breakdown && [
    [t('Current files'), usage.breakdown.currentBytes],
    [t('Earlier versions'), usage.breakdown.historyBytes],
    [t('Bin'), usage.breakdown.trashBytes],
  ];
  const hasTrashedBytes = usage?.breakdown?.trashBytes > 0;
  const breadcrumbs = firstPage?.breadcrumbs || [];
  const currentViewTitle = sharedFolder ? (breadcrumbs.at(-1)?.name || t('Shared with me'))
    : (view === 'my' && folderId ? (breadcrumbs.at(-1)?.name || t('My files'))
      : view === 'home' ? t('Home') : view === 'activity' ? t('Activity') : view === 'my' ? t('My files') : view === 'shared' ? t('Shared with me')
      : reviewing ? t('Access requests') : view === 'recent' ? t('Recent') : view === 'starred' ? t('Starred') : view === 'storage' ? t('Storage') : t('Bin'));
  const quotaPercent = usage && storagePercent(usage.percent, locale);
  const selectedItems = selectable ? items.filter(item => selectedIds.has(item.id)) : [];
  const moveSelectionAllowed = online && !bulkBusy && !dialogBusy && view !== 'trash'
    && selectedItems.length > 0 && selectedItems.every(canMoveFile);
  const hasActiveFilters = Boolean(advanced || searchScope === 'name' || search || type !== 'all' || date !== 'any' || owner !== 'any' || fromDate || toDate);
  // Drive keeps folders in their own strip above the file grid, even when the sort key would interleave them.
  const visibleItems = display === 'grid' ? [...items.filter(item => item.kind === 'folder'), ...items.filter(item => item.kind !== 'folder')] : items;
  const order = new Map(visibleItems.map((item, index) => [item.id, index]));
  const previewItems = items.filter(item => item.kind === 'file' && !item.trashedAt);
  const locationSorts = view === 'trash' || view === 'recent' ? sortOptions.map(option => option[0] === 'updated' ? ['updated', view === 'trash' ? 'Date binned' : 'Date opened'] : option) : sortOptions;
  const sortLabel = sort === 'relevance' ? t('Relevance') : t(locationSorts.find(option => option[0] === sort)?.[1] || 'Date modified');
  const previewIndex = previewItems.findIndex(item => item.id === selectedId);
  const sourceValue = sourceLocations.some(([key]) => key === view) ? view : 'my';
  const dialogLinks = linksQuery.data?.links || [];
  const chatConversations = Array.isArray(conversationsQuery.data?.conversations)
    ? conversationsQuery.data.conversations.filter(conversation => conversation?.id) : [];
  const chatItem = dialog?.type === 'chat' ? dialog.item : null;
  const chatLink = chatItem ? itemShareLink(chatItem, typeof window !== 'undefined' ? window.location.origin : '') : '';
  const activeLinkCount = dialogLinks.filter(link => link.active).length;
  const managedLinkCount = dialogLinks.filter(link => !link.revoked).length;
  const linkAtLimit = managedLinkCount >= 5;
  const linkCreateValue = linkExpiryRequest(linkExpiry, linkCustomExpiry);
  const linkCreateInvalid = linkExpiry === 'custom' && linkCreateValue === undefined;
  const profileName = user?.full_name || account?.full_name || '';

  useEffect(() => {
    // List and grid project the same records. Reset only when their scope or ordering changes.
    range.current = null;
    selectionAnchor.current = null;
    shiftSelect.current = false;
    setSelectedIds(new Set());
  }, [view, folderId, search, type, sort, direction, searchScope, date, owner, fromDate, toDate, peopleKey, recursive, starredOnly, titleTerm]);
  useEffect(() => {
    setActiveIndex(index => {
      if (!items.length) return -1;
      if (index < 0) return -1;
      return Math.min(index, items.length - 1);
    });
  }, [items.length]);
  useEffect(() => {
    if (!keyboardFocusRef.current) return;
    keyboardFocusRef.current = false;
    const item = items[activeIndex];
    if (item) rowRefs.current.get(item.id)?.focus();
  }, [activeIndex, items]);

  function announce(text, tone = 'info', action = null) { setNotice({ text, tone, action }); }
  function updatePreferences(next) {
    if (!next.rememberSearches) setRecentSearches([]);
    setPreferences(next);
  }
  function activateRow(item) {
    if (reviewing) {
      requestOrigin.current = item.id;
      openDialog({ type: 'requests', item });
    } else void openItem(item);
  }
  function restoreReviewFocus(event) {
    if (dialogTrigger.current) {
      const origin = dialogTrigger.current;
      dialogTrigger.current = null;
      if (origin?.isConnected) { event.preventDefault(); origin.focus(); return; }
    }
    if (!requestOrigin.current) return;
    const origin = rowRefs.current.get(requestOrigin.current);
    requestOrigin.current = null;
    const next = origin || document.querySelector('.v-files-page .files-list .files-row-main') ||
      document.querySelector('.files-nav-item[aria-current="page"]');
    const target = next?.getClientRects().length ? next : document.querySelector('.files-heading .files-location-toggle');
    if (target) {
      event.preventDefault();
      target.focus();
    }
  }
  async function openItem(item) {
    if (item.kind === 'shortcut' && item.shortcutTargetId) {
      try {
        const result = await client.detail(item.shortcutTargetId);
        if (result?.item?.trashedAt) { announce(t('This item is no longer available.'), 'error'); return; }
        if (result?.item) return openItem(result.item);
      } catch (error) { announce(actionError(error, t), 'error'); return; }
      return;
    }
    if (nativeRoutes[item.kind]) {
      if (!nativeFiles) {
        const separate = onComputer && !computerMode && activeQuery.data?.pages[0]?.workspaceApps !== true;
        announce(t(separate ? 'This item is on this computer. On Home, open Connect and switch from Online apps to Use this computer.' : 'This item is no longer available.'), 'error');
        return;
      }
      void client.opened(item.id).catch(() => undefined);
      navigate(nativeRoutes[item.kind] + '?item=' + encodeURIComponent(item.id));
      return;
    }
    if (item.kind === 'folder') {
      if (item.shared) updateParams({ view: 'shared', folder: item.id, item: null, q: null, type: null });
      else updateParams({ view: 'my', folder: item.id, item: null, q: null, type: 'all' });
      void client.opened(item.id).catch(() => undefined);
      return;
    }
    if (preferences.fullPdf && item.previewKind === 'pdf') { openPreview(item); return; }
    setDetailsOpen(true);
    updateParams({ item: item.id });
  }
  function openActivityItem(event) {
    const item = event?.item;
    if (!item) return;
    if (item.trashedAt) {
      updateParams({ view: 'trash', folder: null, item: item.id, q: null, type: null });
      setDetailsOpen(true);
      return;
    }
    if (nativeRoutes[item.kind]) { void openItem(item); return; }
    if (item.kind === 'folder') {
      updateParams({ view: item.shared ? 'shared' : 'my', folder: item.id, item: null, q: null, type: 'all' });
      void client.opened(item.id).catch(() => undefined);
      return;
    }
    if (item.kind === 'shortcut') { void openItem(item); return; }
    setDetailsOpen(true);
    updateParams({ view: item.shared ? 'shared' : 'my', folder: null, item: item.id, q: null, type: null });
  }
  const lastFocus = useRef({ viewer: false, selection: null });
  useBrowserLayoutEffect(() => {
    const last = lastFocus.current;
    lastFocus.current = { viewer: viewerOpen, selection: selectedId };
    if (dialog || viewerOpen) return;
    if (last.viewer && selectedId) {
      const opener = document.querySelector('.files-inspector .files-preview-open:enabled');
      (opener || document.querySelector('.files-inspector-head button'))?.focus({ preventScroll: true });
    } else if (last.selection && !selectedId && document.activeElement === document.body) {
      const origin = rowRefs.current.get(last.selection);
      (origin || document.querySelector('.files-heading button'))?.focus({ preventScroll: true });
    }
  }, [viewerOpen, selectedId, dialog]);
  function openPreview(item) {
    if (item.kind !== 'file' && !isNativeAppKind(item.kind)) { void openItem(item); return; }
    if (selectedId !== item.id) updateParams({ item: item.id });
    if (isNativeAppKind(item.kind)) { setDetailsOpen(true); setInspectorTab('details'); }
    setViewerOpen(true);
  }
  function selectView(next, folder = null) {
    setSearchInput('');
    setOperatorError('');
    setSearchPanelOpen(false);
    setRailOpen(false);
    updateParams({ view: next, folder, item: null, q: null, type: 'all', date: null, owner: null, from: null, to: null, direction: null, scope: null, sort: null });
  }
  const directory = {
    t, online, workspaceId, client, queryRoot, current: view === 'my' ? folderId : null,
    available: Boolean(canBrowse && accountId && workspaceId && !activeQuery.isError),
    onOpen(id) {
      if (dialog?.type === 'directory') setDialog(null);
      selectView('my', id);
      void client.opened(id).catch(() => undefined);
    },
  };
  function searchChanges(fields, nextPeople = people) {
    const q = fields.q === undefined ? search : fields.q;
    const title = fields.title === undefined ? titleTerm : fields.title;
    return { ...fields, ...searchHistory.save(nextPeople, q, title) };
  }
  function commitSearch(fields, nextPeople) {
    setOperatorError('');
    setSearchInput(fields.q || '');
    setSearchPanelOpen(false);
    updateParams({
      ...searchChanges(fields, nextPeople), item: null,
      ...(view === 'storage' || view === 'activity' ? { view: 'home', type: null, date: null } : {}),
      ...(fields.q ? { sort: 'relevance', direction: 'desc' } : (sortParam === 'relevance' || sort === 'relevance') ? { sort: null, direction: null } : {}),
    });
  }
  function parseSearch(value) {
    // Already applied literal text may contain operator-looking filenames.
    if (value === search) return { filters: { q: search || null }, nextPeople: people };
    const { filters, issue, people: parsedPeople } = parseFileSearch(value, searchTypes);
    if (issue) return { issue };
    const nextPeople = { ...people };
    if (filters.owner) delete nextPeople.owner;
    Object.assign(nextPeople, parsedPeople);
    if (nextPeople.from === 'me' && nextPeople.to === 'me') return { issue: 'Choose a different sender or recipient.' };
    if (filters.view) filters.depth = ['shared', 'my'].includes(filters.view) ? 'tree' : null;
    return { filters, nextPeople };
  }
  function runSearch(value) {
    const term = value.trim();
    const { filters, nextPeople, issue } = parseSearch(term);
    if (issue) {
      setOperatorError(issue);
      setSearchPanelOpen(true);
      searchWrapRef.current?.querySelector('input')?.focus();
      return;
    }
    commitSearch(filters, nextPeople);
    if (term && !term.includes('@') && preferences.rememberSearches) {
      setRecentSearches(previous => [term, ...previous.filter(row => row !== term)].slice(0, 5));
    }
  }
  function submitSearch(event) {
    event.preventDefault();
    runSearch(searchInput);
  }
  function clearFilters() {
    setSearchInput('');
    setOperatorError('');
    setSearchPanelOpen(false);
    updateParams({ q: null, type: null, date: null, owner: null, from: null, to: null, scope: null, people: null, star: null, depth: null, title: null,
      ...(recursive ? { folder: null, view: 'home' } : {}), ...(sortParam === 'relevance' || sort === 'relevance' ? { sort: null, direction: null } : {}) });
  }
  function clearSearchInput() {
    setSearchInput('');
    setOperatorError('');
    setSearchPanelOpen(false);
    if (search) removeFilter({ q: null });
    else searchWrapRef.current?.querySelector('input')?.focus();
  }
  function updateType(value) { updateParams({ type: value === 'all' ? null : value }); }
  function updateDate(value) { updateParams({ date: value === 'any' ? null : value, from: null, to: null }); }
  function updateOwner(value) {
    const remaining = { ...people };
    delete remaining.owner;
    updateParams(searchChanges({ owner: value === 'any' ? null : value }, remaining));
  }
  function updateSort(value) {
    updateParams({ sort: value, direction: value === sort ? (direction === 'asc' ? 'desc' : 'asc') : null });
  }
  function removeFilter({ person, ...rest }) {
    const remaining = { ...people };
    if (person) delete remaining[person];
    // Clearing the query also ends Drive's relevance ordering.
    const fields = rest.q !== undefined && (sortParam === 'relevance' || sort === 'relevance') ? { ...rest, sort: null, direction: null } : rest;
    updateParams(searchChanges(fields, remaining));
    if (fields.q !== undefined) setSearchInput('');
  }

  async function createNativeResource(app) {
    if (!canCreate || !nativeFiles || creating) return;
    setCreating(true);
    try {
      const name = `${t('Untitled')} ${t(nativeSingular[app] || nativeLabels[app])}`;
      const created = await appsClient.appCreate(app, name, null, undefined, addParentId);
      // The create endpoint returns a full item, including its singular kind.
      // The application key ('documents') differs from the item kind ('document').
      queryClient.setQueryData(['account', accountId, 'workspace-apps', workspaceId, 'apps', 'item', created.item.id], created);
      void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'list'] });
      await openItem(created.item);
    } catch (error) { announce(actionError(error, t), 'error'); }
    finally { setCreating(false); }
  }
  async function downloadItem(item) {
    transferSound.prepare();
    if (item.kind === 'folder') { await downloadFolder(item); return; }
    if (item.kind === 'shortcut') { await openItem(item); return; }
    if (item.kind !== 'file') { await openItem(item); return; }
    try {
      const { blob } = await client.content(item.id, { download: true });
      triggerDownload(blob, item.name);
      transferSound.complete();
    } catch (error) { announce(actionError(error, t), 'error'); }
  }
  async function downloadVersion(item, version) {
    transferSound.prepare();
    try {
      const { blob } = await client.content(item.id, { version: version.revision, download: true });
      triggerDownload(blob, version.name || item.name);
      transferSound.complete();
    } catch (error) { announce(actionError(error, t), 'error'); }
  }
  async function downloadFolder(item) {
    transferSound.prepare();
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
      transferSound.complete();
      announce(result.skipped.length ? t('Some Visionary items are not included in ZIP downloads yet.')
        : t(result.files === 1 ? 'Downloaded 1 file' : 'Downloaded {count} files', { count: result.files }));
    } catch (error) {
      update({ status: 'error', message: error?.code === 'folder_too_large' ? t('Folder is too large to download at once.') : t('Download failed') });
      announce(error?.code === 'folder_too_large' ? t('Folder is too large to download at once.') : t('Download failed'), 'error');
    }
  }
  function retryDownload(row) {
    const entry = downloadsRef.current.get(row.id);
    if (!entry || (!entry.item && !entry.items)) return;
    setDownloads(rows => rows.filter(item => item.id !== row.id));
    downloadsRef.current.delete(row.id);
    if (entry.url) URL.revokeObjectURL(entry.url);
    if (entry.item) void downloadFolder(entry.item);
    else void downloadSelection(entry.items);
  }
  function downloadAgain(row) {
    const entry = downloadsRef.current.get(row.id);
    if (!entry?.url) return;
    const link = document.createElement('a'); link.href = entry.url; link.download = row.name; document.body.appendChild(link); link.click(); link.remove();
  }
  async function downloadSelection(selection = selectedItems) {
    if (!online || !selection.length) return;
    if (selection.length === 1) { await downloadItem(selection[0]); return; }
    transferSound.prepare();
    const id = crypto.randomUUID();
    const fileName = t('Files') + '.zip';
    const entry = { id, name: fileName, status: 'preparing', message: t('Preparing download…'), done: 0, total: 0, items: selection };
    downloadsRef.current.set(id, entry);
    setDownloads(rows => [...rows, { id, name: fileName, status: 'preparing', message: t('Preparing download…'), done: 0, total: 0 }]);
    const update = patch => setDownloads(rows => rows.map(row => row.id === id ? { ...row, ...patch } : row));
    try {
      const entries = [];
      const skipped = [];
      const used = new Set();
      let nodes = 0;
      const tooLarge = () => Object.assign(new Error('Selection is too large.'), { code: 'folder_too_large' });
      async function collect(item, path, depth) {
        if ((nodes += 1) > 400 || depth > 24) throw tooLarge();
        if (item.kind === 'folder') {
          entries.push({ name: path + '/', bytes: new Uint8Array(0), directory: true });
          const childUsed = new Set();
          const response = await client.children(item.id, { sort: 'name' });
          if (response.nextCursor) throw tooLarge();
          for (const child of response.items) await collect(child, path + '/' + archiveEntryName(child.name, childUsed), depth + 1);
        } else if (item.kind === 'file') {
          entries.push({ name: path, item });
        } else skipped.push(item.name);
      }
      for (const item of selection) await collect(item, archiveEntryName(item.name, used), 0);
      if (!entries.length) {
        downloadsRef.current.delete(id);
        setDownloads(rows => rows.filter(row => row.id !== id));
        announce(t('Some Visionary items are not included in ZIP downloads yet.'), 'error');
        return;
      }
      const files = entries.filter(row => row.item);
      const parts = [];
      let done = 0;
      for (const row of entries) {
        if (!row.item) { parts.push(row); continue; }
        update({ status: 'zipping', message: t('Zipping {done} of {total}', { done, total: files.length }), done, total: files.length });
        const { blob } = await client.content(row.item.id);
        parts.push({ name: row.name, bytes: new Uint8Array(await blob.arrayBuffer()) });
        done += 1;
        update({ status: 'zipping', message: t('Zipping {done} of {total}', { done, total: files.length }), done, total: files.length });
      }
      update({ status: 'zipping', message: t('Packaging ZIP file…'), done: files.length, total: files.length });
      const blob = createStoredZip(parts);
      const url = URL.createObjectURL(blob);
      downloadsRef.current.set(id, { ...entry, url });
      update({ status: 'ready', message: t('Download ready'), url, done: files.length, total: files.length });
      triggerDownload(blob, fileName);
      transferSound.complete();
      announce(skipped.length ? t('Some Visionary items are not included in ZIP downloads yet.')
        : t(files.length === 1 ? 'Downloaded 1 file' : 'Downloaded {count} files', { count: files.length }));
    } catch (error) {
      const message = error?.code === 'folder_too_large' ? t('Folder is too large to download at once.') : t('Download failed');
      update({ status: 'error', message });
      announce(message, 'error');
    }
  }
  async function copyItemLink(item) {
    if (!item || item.trashedAt) return;
    const href = itemShareLink(item, window.location.origin);
    try {
      await navigator.clipboard.writeText(href);
      if (dialog?.type === 'share') setShareStatus(t('Link copied'));
      announce(t('Link copied'), 'info', item.shared || !shareAllowed ? null : { label: t('Manage access'), onClick: () => openDialog({ type: 'share', item }) });
    } catch {
      // An ordinary route contains no grant. Never create a bearer link as a fallback.
      setDialog(current => {
        if (dialog?.type === 'share') return current === dialog ? { ...current, manualAddress: href } : current;
        return current || { type: 'manualAddress', manualAddress: href };
      });
    }
  }
  async function copyChatLink() {
    if (!chatAllowed || !chatItem) return;
    try {
      await navigator.clipboard.writeText(itemShareLink(chatItem, window.location.origin));
      setChatError(''); setChatStatus(t('Link copied'));
    } catch { setChatError(t('Link could not be copied.')); }
  }
  async function sendToChat() {
    if (!chatAllowed || !chatItem || chatBusy) return;
    const conversation = chatConversations.find(row => row.id === chatConversationId);
    if (!conversation) return;
    setChatBusy(true); setChatError(''); setChatStatus('');
    try {
      const link = itemShareLink(chatItem, window.location.origin);
      const payload = { body: chatShareBody(chatItem, link) };
      if (canAttachInChat(chatItem)) payload.attachmentItemIds = [chatItem.id];
      await appsClient.sendMessage(conversation.id, payload);
      setDialog(null);
      announce(t('Shared in Chat'));
    } catch (error) {
      setChatError(error?.code === 'file_unavailable' || error?.status === 404
        ? t('This item or conversation is no longer available.') : t('Could not share in Chat. Try again.'));
    } finally { setChatBusy(false); }
  }
  async function toggleStar(item) {
    try {
      await client.star(item.id, !item.starred);
      await refresh(item.id);
      announce(t(item.starred ? 'Removed from Starred' : 'Added to Starred'));
    } catch (error) { announce(actionError(error, t), 'error'); }
  }
  async function updateColor(item, color) {
    try {
      await client.color(item.id, color);
      await refresh(item.id);
      announce(t('Folder color updated'));
    } catch (error) { announce(actionError(error, t), 'error'); }
  }
  function copyNative(item, parentId) {
    if (!nativeFiles) throw Object.assign(new Error('File unavailable'), { code: 'file_unavailable' });
    return copyNativeItemWith(appsClient, item, parentId, t);
  }
  async function submitCopy(parentId, audience) {
    const item = dialog?.item;
    if (!item || dialogBusy) return;
    setDialogBusy(true); setDialogError('');
    try {
      if (isNativeCopyKind(item.kind)) {
        const created = await copyNative(item, parentId);
        queryClient.setQueryData(['account', accountId, 'workspace-apps', workspaceId, 'apps', 'item', created.item.id], created);
        setRecentDestinations(previous => rememberDestination(previous, parentId));
        setDialog(null);
        await refresh();
        setDetailsOpen(true); setInspectorTab('details');
        updateParams({ item: created.item.id });
        announce(t('Copied to Files'));
        return;
      }
      const key = JSON.stringify([item.id, item.updatedAt, parentId, audience]);
      if (copyAttempt.current?.key !== key) copyAttempt.current = { key, id: crypto.randomUUID() };
      await client.duplicate(item.id, parentId, undefined, item.updatedAt, audience, copyAttempt.current.id);
      setRecentDestinations(previous => rememberDestination(previous, parentId));
      setDialog(null);
      await refresh();
      announce(t('Copied to Files'));
    } catch (error) {
      setDialogError(actionError(error, t));
      if (error?.code === 'audience_changed') await moveFolders.refetch();
    } finally { setDialogBusy(false); }
  }
  async function duplicateItem(item, parentId = null) {
    const native = isNativeCopyKind(item.kind);
    try {
      if (native) {
        const created = await copyNative(item, parentId);
        queryClient.setQueryData(['account', accountId, 'workspace-apps', workspaceId, 'apps', 'item', created.item.id], created);
        await refresh();
        setDetailsOpen(true); setInspectorTab('details');
        updateParams({ item: created.item.id });
        announce(t('Copied to Files'), 'info', {
          label: t('Open in {app}', { app: t(nativeLabels[created.item.kind] || 'Open') }),
          onClick: () => void openItem(created.item),
        });
        return;
      }
      await client.duplicate(item.id, parentId, undefined, item.updatedAt);
      await refresh();
      announce(t('Copied to Files'));
    } catch (error) {
      if (error?.code === 'audience_changed' && !native) openDialog({ type: 'copy', item, destination: parentId });
      else if (native && (error?.code === 'file_unavailable' || error?.status === 404)) announce(t('This item is no longer available.'), 'error');
      else announce(actionError(error, t), 'error');
    }
  }
  async function submitBulkCopy(parentId, audience) {
    if (!dialog?.selection?.length || dialogBusy) return;
    setDialogBusy(true); setDialogError('');
    let failed = 0;
    try {
      for (const item of dialog.selection) {
        if (isNativeCopyKind(item.kind)) {
          try {
            const created = await copyNative(item, parentId);
            queryClient.setQueryData(['account', accountId, 'workspace-apps', workspaceId, 'apps', 'item', created.item.id], created);
          } catch { failed += 1; }
          continue;
        }
        if (!['file', 'folder'].includes(item.kind)) { failed += 1; continue; }
        try {
          const key = JSON.stringify([item.id, item.updatedAt, parentId, audience]);
          if (bulkCopyAttempts.current[item.id]?.key !== key) bulkCopyAttempts.current[item.id] = { key, id: crypto.randomUUID() };
          await client.duplicate(item.id, parentId, undefined, item.updatedAt, audience, bulkCopyAttempts.current[item.id].id);
        } catch (error) {
          if (error?.code === 'audience_changed') { setDialogError(actionError(error, t)); return; }
          failed += 1;
        }
      }
      setRecentDestinations(previous => rememberDestination(previous, parentId));
      setDialog(null);
      await refresh();
      if (failed) announce(t('Some items could not be updated.'), 'error');
      else announce(t('Copied to Files'));
    } finally { setDialogBusy(false); }
  }
  function toggleSelected(id, extend = false) {
    if (extend && selectionAnchor.current) {
      const anchorIndex = visibleItems.findIndex(row => row.id === selectionAnchor.current);
      const targetIndex = visibleItems.findIndex(row => row.id === id);
      if (anchorIndex >= 0 && targetIndex >= 0) {
        range.current = null;
        setSelectedIds(previous => {
          const next = new Set(previous);
          const adding = !next.has(id);
          for (let index = Math.min(anchorIndex, targetIndex); index <= Math.max(anchorIndex, targetIndex); index += 1) {
            if (adding) next.add(visibleItems[index].id); else next.delete(visibleItems[index].id);
          }
          return next;
        });
        return;
      }
    }
    selectionAnchor.current = id;
    range.current = null;
    setSelectedIds(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function toggleSelectAll() {
    range.current = null;
    selectionAnchor.current = null;
    shiftSelect.current = false;
    setSelectedIds(previous => previous.size >= items.length ? new Set() : new Set(items.map(item => item.id)));
  }
  function reviewMoveSelection(selection, destination) {
    if (!online || bulkBusy || dialogBusy || !selection.length || !selection.every(canMoveFile)) return;
    openDialog({ type: 'move', item: selection[0], selection, destination });
  }
  async function runBulk(action, movePlan) {
    if (!online || bulkRequest.current || bulkBusy) return;
    if (!selectedItems.length) return;
    if (action === 'trash' && selectedItems.some(item => item.shared || !['owner', 'editor'].includes(item.capability))) return;
    const planned = action === 'move' ? movePlan : action === 'delete' ? dialog.batch : prepareFileBatch(action, selectedItems);
    if (!planned || !planned.rows.some(row => row.status === 'pending')) return;
    const controller = new AbortController();
    bulkRequest.current = controller;
    setBulkBusy(true);
    setNotice(null);
    if (action === 'move') setDialog(null);
    try {
      const result = await dispatchFileBatch(client, planned, controller.signal, () => undefined);
      if (!result || controller.signal.aborted) return;
      if (action === 'move' && result.rows.some(row => row.status === 'complete')) {
        setRecentDestinations(previous => rememberDestination(previous, result.parentId));
      }
      const affected = new Set(action === 'move' ? dialog.selection.map(row => row.id) : result.rows.map(row => row.id));
      selectionAnchor.current = null;
      setSelectedIds(previous => new Set([...previous].filter(id => !affected.has(id))));
      if (action === 'delete') setDialog(null);
      await refresh(selectedId && affected.has(selectedId) && action !== 'delete' ? selectedId : null);
      if (controller.signal.aborted) return;
      const failed = result.rows.filter(row => row.status !== 'complete');
      if (failed.length) announce(t('Some items could not be updated.'), 'error');
      else if (action !== 'move' && result.rows.length === 1) {
        announce(t(action === 'star' ? 'Favorites updated' : action === 'trash' ? 'Moved to bin'
          : action === 'restore' ? 'Items restored' : 'Items deleted'));
      }
    } finally {
      if (bulkRequest.current === controller) {
        bulkRequest.current = null;
        setBulkBusy(false);
      }
    }
  }
  async function trashItem(item) {
    setDialogBusy(true); setDialogError('');
    try {
      const removed = await client.trash(item.id);
      setDialog(null); updateParams({ item: null });
      await refresh();
      announce(t('Moved to bin'), 'info', {
        label: t('Undo'), onClick: async () => {
          try { await client.restore(item.id, undefined, removed.trashToken); await refresh(); announce(t('Restored')); }
          catch (error) { announce(actionError(error, t), 'error'); }
        },
      });
    } catch (error) { setDialogError(actionError(error, t)); }
    finally { setDialogBusy(false); }
  }
  function showLocation(item, parent) {
    if (!item) return;
    updateParams({ view: item.shared ? 'shared' : 'my', folder: parent || (item.shared ? null : item.parentId || null), item: null, q: null, type: null, date: null, owner: null, from: null, to: null });
  }
  async function restoreItem(item) {
    try {
      const restored = await client.restore(item.id);
      updateParams({ item: null });
      await refresh();
      announce(t('Restored'), 'info', { label: t('Show file location'), onClick: () => showLocation(restored?.item || item) });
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
      try {
        await client.emptyBin();
      } catch (error) {
        if (![404, 405].includes(error?.status)) throw error;
        // Older servers do not expose the bulk route yet. Keep the per-item
        // delete fallback while the new backend rolls out.
        const rows = await allTrashItems();
        for (const item of rows) { try { await client.deleteForever(item.id); } catch { failed += 1; } }
      }
      setDialog(null);
      await refresh();
      if (failed) announce(t('Some items could not be updated.'), 'error');
      else announce(t('Items deleted'));
    } catch (error) { setDialogError(actionError(error, t)); }
    finally { setDialogBusy(false); }
  }
  async function restoreVersion(item, version, expectedHead) {
    setDialogBusy(true); setDialogError('');
    try {
      await client.restoreVersion(item.id, version.revision, expectedHead);
      await refresh(item.id);
      announce(t('Version restored'));
      return { key: 'Version restored' };
    } catch (error) {
      const changed = error?.code === 'history_changed';
      if (changed) await refresh(item.id);
      const key = changed ? 'Version history changed. Review the latest versions.' : 'Version could not be restored.';
      announce(t(key), 'error');
      return { key, error: true };
    }
    finally { setDialogBusy(false); }
  }
  function openDialog(next) {
    if (next.type === 'chat' && !chatAllowed) return;
    copyAttempt.current = null;
    moveAttempt.current = null;
    bulkCopyAttempts.current = {};
    setDialog(next); setDialogError(''); setDialogBusy(false);
    if (next.type === 'folder') setDialogValue('');
    else if (next.type === 'rename') setDialogValue(next.item?.name || '');
    else if (next.type === 'move' || next.type === 'shortcut') setDialogValue(next.item?.parentId || '');
    else if (next.type === 'share' || next.type === 'copy') setDialogValue('');
    else if (next.type === 'date') setDateDraft({ from: fromDate, to: toDate });
    if (next.type === 'share' || next.type === 'requests') {
      setDialogCapability('viewer');
      setRecipientExpiry(null);
      setShareStatus('');
      setLinkCapability('viewer');
      setLinkExpiry('24');
      setLinkCustomExpiry(suggestedGrantTime());
      setLinkUrl('');
      setLinkUrls({});
      setLinkEdit(null);
      setLinkError('');
    }
    if (next.type === 'chat') {
      setChatConversationId('');
      setChatBusy(false);
      setChatError('');
      setChatStatus('');
    }
  }
  async function submitFolder(event) {
    event.preventDefault();
    if (nameProblem || !dialogValue.trim()) return;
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
    if (!dialog?.item || nameProblem || !dialogValue.trim()) return;
    const item = dialog.item;
    const previousName = item.name;
    setDialogBusy(true); setDialogError('');
    try {
      const changed = await client.rename(item.id, dialogValue.trim(), undefined, item.updatedAt);
      const clearEditor = () => {
        if (nativeFiles) forgetRenamedItem(queryClient, accountId, workspaceId, item.id, nativeAppForKind(item.kind));
      };
      clearEditor();
      setDialog(null);
      await refresh(item.id);
      announce(t('Item renamed'), 'info', {
        label: t('Undo'), onClick: async () => {
          try { await client.rename(item.id, previousName, undefined, changed.item.updatedAt); clearEditor(); await refresh(item.id); announce(t('Item renamed')); }
          catch (error) { announce(actionError(error, t), 'error'); }
        },
      });
    } catch (error) { setDialogError(error?.status ? actionError(error, t) : t('Rename failed')); }
    finally { setDialogBusy(false); }
  }
  async function undoMove(item, destination, reviewed) {
    const reopen = () => openDialog({ type: 'move', item, destination });
    try {
      const review = reviewed ? await client.reviewMove(item.id, destination) : null;
      if (review && review.expectedUpdatedAt !== item.updatedAt) {
        announce(t('The item changed. Reopen it to review the latest version.'), 'error');
        return;
      }
      if (review && moveConsent(review)) { reopen(); return; }
      await client.move(item.id, destination, undefined, item.updatedAt, review?.audience, review?.sourceAudience);
      await refresh(item.id);
      announce(t('Move undone'));
    } catch (error) {
      if (error?.code === 'audience_changed') reopen();
      else if (error?.code === 'file_unavailable' || error?.status === 404) {
        announce(t('Could not undo. The item or its previous folder is no longer available.'), 'error');
      }
      else announce(actionError(error, t), 'error');
    }
  }
  async function submitMove(parentId, audience, review) {
    if (!dialog?.item || dialogBusy) return;
    const item = dialog.item;
    const previousParent = item.parentId || null;
    if (previousParent === parentId || ((dialog.suggested || firstPage?.canReviewMoves) && !review)) return;
    const destination = parentId ? moveFolders.data?.find(folder => folder.id === parentId)?.name : t('My files');
    const key = review ? reviewIdentity(review) : JSON.stringify([item.id, item.updatedAt, parentId, audience]);
    if (moveAttempt.current?.key !== key) moveAttempt.current = { key, id: crypto.randomUUID() };
    setDialogBusy(true); setDialogError('');
    try {
      const changed = await client.move(item.id, parentId, undefined, item.updatedAt,
        review ? review.audience : audience, review?.sourceAudience, moveAttempt.current.id);
      setDialog(null);
      setRecentDestinations(previous => rememberDestination(previous, parentId));
      await refresh(item.id);
      announce(t('Item moved'), 'info', {
        detail: destination && t('Moved {name} to {folder}', { name: item.name, folder: destination }),
        label: t('Undo'), onClick: () => undoMove(changed.item, previousParent, Boolean(review)),
      });
    } catch (error) {
      setDialogError(actionError(error, t));
      if (error?.code === 'audience_changed' || error?.code === 'item_changed') {
        await moveFolders.refetch();
        await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'list'] });
        return true;
      }
    } finally { setDialogBusy(false); }
  }
  async function submitShortcut(parentId) {
    if (!dialog?.item) return;
    const item = dialog.item;
    setDialogBusy(true); setDialogError('');
    try {
      await client.shortcut(item.id, parentId || null);
      setRecentDestinations(previous => rememberDestination(previous, parentId));
      setDialog(null);
      await refresh();
      announce(t('Shortcut added'), 'info', { label: t('Show file location'), onClick: () => updateParams({ view: 'my', folder: parentId || null, item: null, q: null, type: null, date: null, owner: null, from: null, to: null }) });
    } catch (error) { setDialogError(actionError(error, t)); }
    finally { setDialogBusy(false); }
  }
  function applyCustomDate(event) {
    event.preventDefault();
    if (dateDraft.from && dateDraft.to && dateDraft.from > dateDraft.to) {
      setDialogError(t('Choose an end date on or after the start date.'));
      event.currentTarget.elements.namedItem('files-date-to')?.focus();
      return;
    }
    const hasRange = Boolean(dateDraft.from || dateDraft.to);
    updateParams({ date: hasRange ? 'custom' : null, from: dateDraft.from || null, to: dateDraft.to || null });
    setDialog(null); setDialogError('');
  }
  function shareError(error) {
    if (error?.code === 'invalid_share_expiry') return t('Choose a future time within 365 days.');
    if (error?.code === 'share_changed') return t('This permission changed. Review the latest access.');
    if (error?.code === 'link_changed') return t('This link changed. Review the latest link settings.');
    if (error?.code === 'link_limit') return t('You can keep up to 5 links on an item. Revoke one first.');
    return recipientPlan ? t(recipientError(error?.code)) : actionError(error, t);
  }
  async function submitShare(event) {
    event.preventDefault();
    if (dialogBusy || !dialog?.item || !dialogValue.trim()) return;
    setShareStatus('');
    setDialogError('');
    if (!recipientPlan && recipients.error) {
      setDialogError(t(recipients.error));
      document.getElementById('files-share-email')?.focus();
      return;
    }
    const expiresAt = grantInstant(recipientExpiry);
    if (!recipientPlan && expiresAt === undefined) {
      document.getElementById('file-recipient-expiry')?.focus();
      return;
    }
    if (!recipientPlan && recipients.multiple) {
      setDialog({ ...dialog, recipientPlan: {
        commandId: crypto.randomUUID(), emails: recipients.emails, capability: dialogCapability,
        ...(expiresAt && { expiresAt }),
      } });
      return;
    }
    setDialogBusy(true);
    try {
      if (recipientPlan) await client.addShares(dialog.item.id, recipientPlan);
      else await client.addShare(dialog.item.id, recipients.emails[0], dialogCapability, undefined, expiresAt ?? undefined);
      setDialogValue('');
      setDialogCapability('viewer');
      setRecipientExpiry(null);
      await sharesQuery.refetch();
      await refresh(dialog.item.id);
      if (recipientPlan) {
        setDialog({ ...dialog, recipientPlan: null });
        setShareStatus(t('Sharing confirmed for {count} people.', { count: recipientPlan.emails.length }));
      }
      announce(t('Access updated'));
    } catch (error) {
      if (error?.code === 'share_changed') await sharesQuery.refetch();
      setDialogError(shareError(error));
    } finally { setDialogBusy(false); }
  }
  async function decideRequest(request, decision) {
    const itemId = dialog.item.id;
    setDialogBusy(true);
    setDialogError('');
    setShareStatus('');
    try {
      await client.resolveAccess(itemId, request.id, decision);
      setShareStatus(decision === 'approve' ? t('Request approved') : t('Request denied'));
    } catch (error) {
      setDialogError(error?.code === 'file_unavailable' || error?.code === 'request_changed'
        ? t('This request changed. Check the latest requests.') : actionError(error, t));
    } finally {
      // Another manager or the requester may have changed the decision while this dialog was open.
      await refresh(itemId);
      setDialogBusy(false);
    }
  }
  async function changeAccess(action) {
    setDialogBusy(true);
    setDialogError('');
    setShareStatus('');
    try {
      await action();
      await refresh(dialog.item.id);
      announce(t('Access updated'));
      return true;
    } catch (error) {
      await sharesQuery.refetch();
      setDialogError(shareError(error));
      return false;
    }
    finally { setDialogBusy(false); }
  }
  async function revokeShare(share) {
    if (!dialog?.item) return;
    setDialogBusy(true); setDialogError('');
    try {
      await client.revokeShare(dialog.item.id, share.id);
      await sharesQuery.refetch();
      await refresh(dialog.item.id);
      announce(t('Direct access removed'));
    } catch (error) { setDialogError(actionError(error, t)); }
    finally { setDialogBusy(false); }
  }
  async function createLink() {
    if (!dialog?.item) return;
    const expiry = linkExpiryRequest(linkExpiry, linkCustomExpiry);
    if (expiry === undefined) {
      setLinkError(t('Choose a future time within 365 days.'));
      return;
    }
    setDialogBusy(true); setDialogError(''); setLinkError('');
    try {
      const result = await client.createLink(dialog.item.id, linkCapability, expiry);
      const url = window.location.origin + result.url;
      setLinkUrl(url);
      if (result?.link?.id) setLinkUrls(previous => ({ ...previous, [result.link.id]: url }));
      await linksQuery.refetch();
      await refresh(dialog.item.id);
      announce(t('Link created'));
    } catch (error) { setDialogError(shareError(error)); }
    finally { setDialogBusy(false); }
  }
  function beginEditLink(link) {
    setLinkError('');
    setLinkEdit({ id: link.id, capability: link.capability, expiry: linkExpiryDraft(link) });
  }
  async function saveLink(link) {
    if (!dialog?.item || !linkEdit) return;
    const expiry = linkExpiryInstant(linkEdit.expiry);
    if (expiry === undefined) {
      setLinkError(t('Choose a future time within 365 days.'));
      return;
    }
    setDialogBusy(true); setDialogError(''); setLinkError('');
    try {
      await client.updateLink(dialog.item.id, link.id, {
        capability: linkEdit.capability, expiresAt: expiry,
        expectedCapability: link.capability, expectedExpiresAt: link.expiresAt,
      });
      setLinkEdit(null);
      await linksQuery.refetch();
      await refresh(dialog.item.id);
      announce(t('Link updated'));
    } catch (error) {
      const message = shareError(error);
      setLinkError(message);
      if (error?.code === 'link_changed') await linksQuery.refetch();
    } finally { setDialogBusy(false); }
  }
  async function revokeLink(link) {
    if (!dialog?.item) return;
    setDialogBusy(true); setDialogError(''); setLinkError('');
    try {
      await client.revokeLink(dialog.item.id, link.id);
      setLinkUrl('');
      setLinkEdit(null);
      await linksQuery.refetch();
      await refresh(dialog.item.id);
      announce(t('Link revoked'));
    } catch (error) { setDialogError(shareError(error)); }
    finally { setDialogBusy(false); }
  }
  async function copyLink(url = linkUrl) {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setShareStatus(t('Link copied'));
      announce(t('Link copied'));
    } catch { setDialogError(t('Link could not be copied.')); }
  }
  function updateUpload(id, patch) {
    setUploads(rows => rows.map(row => row.id === id ? { ...row, ...patch } : row));
  }
  async function startUpload(file, options = {}) {
    if (!file || !client || !online) { announce(t('Reconnect to load your files.'), 'error'); return; }
    const { rowId: id = crypto.randomUUID(), parentId = addParentId, targetItemId = null,
      expectedRevision, transfer = {}, directory, parents = [], confirmed = false } = options;
    if (uploadsRef.current.has(id)) return;
    transferSound.prepare();
    const controller = new AbortController();
    const { signal } = controller;
    const entry = { controller, transfer };
    uploadsRef.current.set(id, entry);
    const row = { id, name: [...parents, file.name].join(' / '), progress: 0, status: 'uploading', message: '', finishing: false, hashing: true,
      file, parentId, targetItemId, expectedRevision, transfer, directory, parents, confirmed };
    if (options.rowId) updateUpload(id, row);
    else setUploads(rows => [...rows, row]);
    try {
      const destination = parents.length ? await directory(parents, signal) : parentId;
      if (!targetItemId && !confirmed && !transfer.started && !parents.length) {
        const duplicate = await matchingUpload(client, destination, file.name, signal);
        signal.throwIfAborted();
        if (duplicate) {
          updateUpload(id, { status: 'duplicate', duplicate, message: t(duplicate.ambiguous ? 'Several files have this name. Choose a file and use Version history to update it.' : 'This name is already in this folder.') });
          return;
        }
      }
      const result = await client.upload(file, {
        parentId: targetItemId ? null : destination, targetItemId, expectedRevision, signal, transfer,
        onProgress: ({ received, total, state }) => updateUpload(id, {
          progress: total ? Math.min(99, Math.floor(received * 100 / total)) : 0, finishing: state === 'finishing', hashing: state === 'hashing',
        }),
      });
      if (uploadsRef.current.get(id) !== entry) return;
      updateUpload(id, { status: 'uploaded', progress: 100, file: null, itemId: result.item.id });
      if (!options.batch || options.last) transferSound.complete();
      if (!options.batch) await refresh(targetItemId);
      if (targetItemId) announce(t('A new version was added'));
      else if (!options.batch) announce(t('Uploaded to Files'), 'info', { label: t('Open preview'), onClick: () => openPreview(result.item) });
    } catch (error) {
      if (signal.aborted || error?.name === 'AbortError') return;
      // A full workspace releases this session's parts. Keep the local File
      // and destination for a deliberate retry, with fresh command IDs.
      // An ambiguous transport failure still needs the original receipt.
      if (['upload_expired', 'storage_quota', 'upload_state'].includes(error?.code)) {
        updateUpload(id, { transfer: {}, finishing: false, hashing: false });
      }
      updateUpload(id, { status: error?.code === 'version_conflict' ? 'conflict' : 'error', message: uploadError(error, t) });
    } finally {
      if (uploadsRef.current.get(id) === entry) uploadsRef.current.delete(id);
    }
  }
  function cancelUploadRow(id) {
    const entry = uploadsRef.current.get(id);
    if (entry?.transfer.finishing) return;
    entry?.controller.abort();
    if (entry?.transfer.uploadId) void client.cancelUpload(entry.transfer.uploadId).catch(() => {
      announce(t('Reconnect and check the folder before retrying.'), 'error');
    });
    uploadsRef.current.delete(id);
    updateUpload(id, { status: 'cancelled', file: null, message: t('Upload cancelled') });
  }
  function retryUploadRow(row) {
    void startUpload(row.file, { ...row, rowId: row.id });
  }
  function confirmDuplicate(row, replace) {
    if (replace && (!row.duplicate?.id || row.duplicate.ambiguous)) return;
    void startUpload(row.file, { ...row, rowId: row.id, confirmed: true,
      targetItemId: replace ? row.duplicate.id : null, expectedRevision: replace ? row.duplicate.revision : undefined });
  }
  const pendingBatch = useRef(null);
  const [batchActive, setBatchActive] = useState(false);
  const [remaining, setRemaining] = useState(0);
  function stopQueue() {
    pendingBatch.current?.abort();
    setRemaining(0);
    announce(t('Waiting uploads cancelled. Completed files were kept.'));
  }
  useEffect(() => () => pendingBatch.current?.abort(), []);
  async function enqueueFiles(selection, destinationParentId = addParentId) {
    if (!canCreate || pendingBatch.current) return;
    const controller = new AbortController();
    pendingBatch.current = controller;
    setBatchActive(true);
    const directory = createDirectoryWriter(client, destinationParentId);
    try {
      const entries = await selection;
      const batch = entries.length > 1 || entries.some(row => row.parents.length > 0);
      let waiting = entries.filter(entry => entry.file).length;
      setRemaining(waiting);
      for (const { file, parents } of entries) {
        if (controller.signal.aborted) break;
        if (file) setRemaining(--waiting);
        if (!file) await directory(parents, controller.signal);
        else await startUpload(file, { parents, directory, batch, last: waiting === 0, parentId: destinationParentId });
      }
      if (batch) await refresh();
    } catch (error) {
      if (!controller.signal.aborted) announce(actionError(error, t), 'error');
    } finally {
      pendingBatch.current = null;
      setRemaining(0);
      setBatchActive(false);
    }
  }
  function chooseFiles() { if (canCreate) fileInput.current?.click(); }
  function onFileInput(event) {
    const files = pickedFiles(event.target.files || []);
    event.target.value = '';
    void enqueueFiles(files);
  }
  function onDrop(event) {
    if (event.dataTransfer.types.includes('application/x-visionary-file')) { event.preventDefault(); return; }
    event.preventDefault(); setDragOver(false);
    if (canAdd && !pendingBatch.current) void enqueueFiles(droppedFiles(event.dataTransfer));
    else if (canAdd) announce(t('Wait for the current upload to finish.'), 'error');
  }
  function openVersionPicker(item) { versionTarget.current = item; versionInput.current?.click(); }
  function onVersionInput(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    const target = versionTarget.current;
    versionTarget.current = null;
    if (file && target) void startUpload(file, { targetItemId: target.id, expectedRevision: target.revision });
  }

  useEffect(() => {
    function onShortcut(event) {
      if (dialog || viewerOpen || !canBrowse || event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], .file-tree, .files-topbar-search, .files-app-work')) return;
      const key = event.key;
      const lower = key.toLowerCase();
      const mod = event.ctrlKey || event.metaKey;
      if (key === '?' || (event.shiftKey && key === '/') || (mod && key === '/')) { event.preventDefault(); openDialog({ type: 'shortcuts' }); return; }
      if (mod && lower === 'u' && canCreate) { event.preventDefault(); chooseFiles(); return; }
      if (((mod && lower === 'f') || key === '/') && searchWrapRef.current) { event.preventDefault(); searchWrapRef.current?.querySelector('input')?.focus(); setSearchPanelOpen(true); return; }
      if (mod && lower === 'a' && selectable && visibleItems.length) { event.preventDefault(); selectionAnchor.current = null; setSelectedIds(new Set(visibleItems.map(item => item.id))); return; }
      if (mod && event.shiftKey && lower === 'd' && visibleItems[activeIndex]) { event.preventDefault(); updateParams({ item: visibleItems[activeIndex].id }); setInspectorTab('details'); setDetailsOpen(true); return; }
      if (key === 'Escape' && selectedId && !rowMenu) { event.preventDefault(); updateParams({ item: null }); return; }
      if (mod || event.altKey) return;
      if (target instanceof Element && target.closest('button, a') && !target.closest('.files-row-main')) return;
      const activeItem = visibleItems[activeIndex];
      if (lower === 'm' && !event.shiftKey && moveSelectionAllowed && target instanceof Element && target.closest('.files-row-main')) {
        event.preventDefault();
        reviewMoveSelection(selectedItems);
        return;
      }
      if ((key === 'ContextMenu' || (key === 'F10' && event.shiftKey)) && activeItem) {
        event.preventDefault(); setRowMenu({ id: activeItem.id, context: true }); return;
      }
      const move = delta => {
        if (!visibleItems.length) return;
        const current = activeIndex < 0 ? (delta > 0 ? -1 : visibleItems.length) : activeIndex;
        const next = Math.min(visibleItems.length - 1, Math.max(0, current + delta));
        if (event.shiftKey && selectable && activeIndex >= 0) {
          if (!range.current || range.current.lastId !== visibleItems[activeIndex]?.id || !order.has(range.current.anchor)) {
            range.current = { anchor: visibleItems[activeIndex].id, before: new Set(selectedIds) };
          }
          const anchor = order.get(range.current.anchor);
          const set = new Set(range.current.before);
          range.current.lastId = visibleItems[next].id;
          for (let index = Math.min(anchor, next); index <= Math.max(anchor, next); index += 1) set.add(visibleItems[index].id);
          setSelectedIds(set);
        } else range.current = null;
        keyboardFocusRef.current = true;
        setActiveIndex(next);
      };
      if (lower === 'j' || key === 'ArrowDown') { event.preventDefault(); move(1); return; }
      if (lower === 'k' || key === 'ArrowUp') { event.preventDefault(); move(-1); return; }
      if (key === 'Home') { event.preventDefault(); if (visibleItems.length) { keyboardFocusRef.current = true; setActiveIndex(0); } return; }
      if (key === 'End') { event.preventDefault(); if (visibleItems.length) { keyboardFocusRef.current = true; setActiveIndex(visibleItems.length - 1); } return; }
      if (key === 'Enter' && activeItem) { event.preventDefault(); activateRow(activeItem); return; }
      if ((key === 'x' || lower === 'x' || key === ' ') && activeItem && selectable) { event.preventDefault(); toggleSelected(activeItem.id); return; }
      if (key === 'Escape') { if (selectedIds.size) { event.preventDefault(); selectionAnchor.current = null; setSelectedIds(new Set()); setActiveIndex(-1); } return; }
      if (key === 'F2' && activeItem) { event.preventDefault(); if (['owner', 'editor'].includes(activeItem.capability) && !activeItem.trashedAt) openDialog({ type: 'rename', item: activeItem }); return; }
      if ((key === 'Delete' || key === 'Backspace') && activeItem) {
        event.preventDefault();
        if (view === 'trash') return;
        if (selectedIds.has(activeItem.id) && selectedItems.length > 0) void runBulk('trash');
        else if (['owner', 'editor'].includes(activeItem.capability) && !activeItem.shared) openDialog({ type: 'trash', item: activeItem });
      }
    }
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [dialog, viewerOpen, visibleItems, activeIndex, selectedIds, selectedItems, selectable, moveSelectionAllowed, canCreate, canBrowse, view, client, online, selectedId, rowMenu]);

  function renderItemRow(item, index, asGrid = display === 'grid') {
    const trashed = Boolean(item.trashedAt) || view === 'trash';
    const when = trashed ? item.trashedAt || item.updatedAt : view === 'recent' ? item.openedAt : item.updatedAt;
    // Bin items show their automatic deletion countdown under the name.
    const binExpiry = trashed && item.trashPurgeAt
      ? t(item.trashDaysRemaining <= 1 ? '1 day left' : '{days} days left', { days: item.trashDaysRemaining }) : '';
    // Drive list rows keep one line; only review/shared/bin markers sit under the name.
    const subtitle = reviewing ? t('Review requests') : (!trashed && item.shared ? t('Shared') : binExpiry);
    const canEdit = item.capability === 'owner' || item.capability === 'editor';
    const canOrganize = canEdit && !item.shared && !trashed;
    const canCopy = !trashed && (['file', 'folder'].includes(item.kind) || isNativeCopyKind(item.kind)) && (canEdit || item.shared);
    const menu = <DropdownMenu modal={false} open={rowMenu?.id === item.id} onOpenChange={value =>
      setRowMenu(previous => value ? { id: item.id } : previous?.id === item.id ? null : previous)}>
      <DropdownMenuTrigger asChild>
        <button type="button" className="files-icon-button" aria-label={`${t('More actions')} — ${item.name}`}><MoreVertical size={18} aria-hidden="true" /></button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="files-action-menu"
        onEscapeKeyDown={() => { escapeRow.current = rowMenu?.context ? item.id : null; }}
        onCloseAutoFocus={event => {
          if (escapeRow.current !== item.id) return;
          escapeRow.current = null;
          const origin = rowRefs.current.get(item.id);
          if (origin?.isConnected) { event.preventDefault(); origin.focus(); }
        }}>
        <DropdownMenuLabel className="files-action-menu-label">{item.name}</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => void openItem(item)}><FolderOpen size={16} aria-hidden="true" />{t('Open')}{!reviewing && <span className="files-menu-shortcut" aria-hidden="true">Enter</span>}</DropdownMenuItem>
        {!trashed && (item.kind === 'file' || isNativeAppKind(item.kind)) && <DropdownMenuItem onSelect={() => openPreview(item)}><Eye size={16} aria-hidden="true" />{t('Preview')}</DropdownMenuItem>}
        {item.kind === 'file' && <DropdownMenuItem onSelect={() => void downloadItem(item)}><Download size={16} aria-hidden="true" />{t('Download')}</DropdownMenuItem>}
        {item.kind === 'folder' && <DropdownMenuItem onSelect={() => void downloadFolder(item)}><Download size={16} aria-hidden="true" />{t('Download')}</DropdownMenuItem>}
        {!trashed && <DropdownMenuItem onSelect={() => void copyItemLink(item)}><Link2 size={16} aria-hidden="true" />{t('Copy link')}</DropdownMenuItem>}
        {canEdit && !trashed && <DropdownMenuItem onSelect={() => openDialog({ type: 'rename', item })}><Pencil size={16} aria-hidden="true" />{t('Rename')}<span className="files-menu-shortcut" aria-hidden="true">F2</span></DropdownMenuItem>}
        {canOrganize && shareAllowed && <DropdownMenuItem onSelect={() => openDialog({ type: 'share', item })}><Share2 size={16} aria-hidden="true" />{t('Share')}</DropdownMenuItem>}
        {chatAllowed && !trashed && online && <DropdownMenuItem onSelect={() => openDialog({ type: 'chat', item })}><MessageSquare size={16} aria-hidden="true" />{t('Share in Chat')}</DropdownMenuItem>}
        {canOrganize && <DropdownMenuItem onSelect={() => openDialog({ type: 'move', item })}><FolderInput size={16} aria-hidden="true" />{t('Move to')}</DropdownMenuItem>}
        {canOrganize && item.kind !== 'shortcut' && <DropdownMenuItem onSelect={() => openDialog({ type: 'shortcut', item })}><CornerUpRight size={16} aria-hidden="true" />{t('Add shortcut')}</DropdownMenuItem>}
        {!trashed && <DropdownMenuItem onSelect={() => void toggleStar(item)}><Star size={16} fill={item.starred ? 'currentColor' : 'none'} aria-hidden="true" />{t(item.starred ? 'Remove from starred' : 'Mark as starred')}</DropdownMenuItem>}
        {canOrganize && item.kind === 'folder' && <FolderColorMenu item={item} onChange={updateColor} t={t} />}
        <DropdownMenuItem disabled={!canCopy} onSelect={() => void duplicateItem(item, item.shared ? null : item.parentId || null)}><Copy size={16} aria-hidden="true" />{t('Make a copy')}</DropdownMenuItem>
        {canEdit && item.kind === 'file' && !trashed && <DropdownMenuItem onSelect={() => openDialog({ type: 'versions', item })}><History size={16} aria-hidden="true" />{t('Version history')}</DropdownMenuItem>}
        <DropdownMenuSeparator />
        {!trashed && <DropdownMenuItem onSelect={() => { updateParams({ item: item.id }); setInspectorTab('details'); setDetailsOpen(true); }}><Info size={16} aria-hidden="true" />{t('Details')}</DropdownMenuItem>}
        {canOrganize && <DropdownMenuItem onSelect={() => openDialog({ type: 'trash', item })}><Trash2 size={16} aria-hidden="true" />{t('Move to bin')}<span className="files-menu-shortcut" aria-hidden="true">Del</span></DropdownMenuItem>}
        {trashed && <DropdownMenuItem onSelect={() => void restoreItem(item)}><RotateCcw size={16} aria-hidden="true" />{t('Restore')}</DropdownMenuItem>}
        {trashed && <DropdownMenuItem onSelect={() => openDialog({ type: 'delete', item })}><Trash2 size={16} aria-hidden="true" />{t('Delete forever')}</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>;
    const inSelection = selectedIds.has(item.id);
    const draggable = canOrganize && online && !bulkBusy && !dialogBusy && (!inSelection || moveSelectionAllowed);
    const acceptsDrop = event => dragged.current?.client === client && !dragged.current.ids.has(item.id) &&
      item.kind === 'folder' && canOrganize && online && !bulkBusy && !dialogBusy && event.dataTransfer.types.includes('application/x-visionary-file');
    const acceptsUpload = event => item.kind === 'folder' && !item.shared && canCreate && online && !bulkBusy && !dialogBusy &&
      ['home', 'my'].includes(view) && event.dataTransfer?.types?.includes('Files');
    return <li key={item.id} className="files-row"
      onDragOver={event => {
        if (acceptsDrop(event)) {
          event.preventDefault(); event.stopPropagation();
          event.dataTransfer.dropEffect = 'move';
          event.currentTarget.dataset.drop = 'true';
        } else if (acceptsUpload(event)) {
          event.preventDefault(); event.stopPropagation();
          event.dataTransfer.dropEffect = 'copy';
          event.currentTarget.dataset.drop = 'upload';
        }
      }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) { delete event.currentTarget.dataset.drop; } }}
      onDrop={event => {
        const upload = acceptsUpload(event);
        const move = acceptsDrop(event);
        delete event.currentTarget.dataset.drop;
        if (!upload && !move) return;
        event.stopPropagation(); event.preventDefault();
        if (upload) { void enqueueFiles(droppedFiles(event.dataTransfer), item.id); return; }
        reviewMoveSelection(dragged.current.items, item.id);
        dragged.current = null;
      }}
      onContextMenu={event => { event.preventDefault(); setActiveIndex(index); setRowMenu({ id: item.id, context: true }); }}
      onPointerDown={event => {
        clearTimeout(longPress.current);
        heldRow.current = null;
        if (event.pointerType !== 'touch' || !event.isPrimary || !event.target.closest('.files-row-main')) return;
        const row = event.currentTarget;
        longPress.current = setTimeout(() => {
          if (!row.isConnected) return;
          heldRow.current = row;
          setActiveIndex(index);
          setRowMenu({ id: item.id, context: true });
        }, 550);
      }}
      onPointerMove={() => clearTimeout(longPress.current)}
      onPointerUp={() => clearTimeout(longPress.current)}
      onPointerCancel={() => { clearTimeout(longPress.current); heldRow.current = null; }} data-selected={selectedId === item.id || undefined} data-checked={selectedIds.has(item.id) || undefined}
      data-active={activeIndex === index || undefined} data-kind={item.kind} data-color={item.color || undefined} data-shortcut={item.kind === 'shortcut' || undefined}>
      {selectable && <label className="files-check" onMouseDown={event => { shiftSelect.current = event.shiftKey; }}>
        <input type="checkbox" checked={selectedIds.has(item.id)} onChange={event => {
          toggleSelected(item.id, shiftSelect.current || Boolean(event.nativeEvent?.shiftKey));
          shiftSelect.current = false;
        }} aria-label={t('Select {name}', { name: item.name })} />
      </label>}
      <button ref={node => { if (node) rowRefs.current.set(item.id, node); else rowRefs.current.delete(item.id); }} type="button" className="files-row-main"
        draggable={draggable}
        onDragStart={event => {
          if (!draggable) { event.preventDefault(); return; }
          const moving = inSelection ? selectedItems : [item];
          if (!inSelection && selectedItems.length) setSelectedIds(new Set());
          dragged.current = { items: moving, ids: new Set(moving.map(row => row.id)), client };
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('application/x-visionary-file', 'move');
        }}
        onDragEnd={() => { dragged.current = null; }}
        onFocus={() => setActiveIndex(index)}
        onClick={event => {
          if (heldRow.current?.contains(event.currentTarget) && event.detail > 0) return;
          if (selectable && (event.shiftKey || event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            toggleSelected(item.id, event.shiftKey);
            return;
          }
          activateRow(item);
        }}>
        {asGrid ? (item.kind === 'folder' ? <>
          <span className="files-grid-folder-icon"><FileGlyph item={item} size={22} /></span>
          <span className="files-row-copy"><span className="files-row-name" dir="auto">{item.name}</span></span>
        </> : <>
          <span className="files-card-head">
            <span className="files-row-name" dir="auto" title={item.name}>{item.name}</span>
          </span>
          <FileCover item={item} client={client} online={online} />
        </>) : <>
          <FileGlyph item={item} />
          <span className="files-row-copy">
            <span className="files-row-name" dir="auto">{item.name}</span>
            {subtitle && <span className="files-row-sub"><em>{subtitle}</em></span>}
          </span>
        </>}
      </button>
      <time className="files-row-date" dateTime={when}>{formatDate(when, locale)}</time>
      <span className="files-row-size">{item.kind === 'folder' || item.kind === 'shortcut' ? '—' : formatBytes(item.sizeBytes, locale)}</span>
      <span className="files-row-actions">
        {!trashed && <button type="button" className="files-icon-button files-star" aria-label={`${t(item.starred ? 'Remove from starred' : 'Mark as starred')} ${item.name}`}
          aria-pressed={item.starred} onClick={() => void toggleStar(item)}>
          <Star size={17} strokeWidth={1.75} fill={item.starred ? 'currentColor' : 'none'} aria-hidden="true" />
        </button>}
        {menu}
      </span>
    </li>;
  }

  function renderItemList(list, label, { grid = null } = {}) {
    if (!list.length) return null;
    const useGrid = grid === null ? display === 'grid' : grid;
    if (useGrid) {
      const folders = list.filter(item => item.kind === 'folder');
      const others = list.filter(item => item.kind !== 'folder');
      if (folders.length && others.length) return <section className="files-section">
        <ul className="files-list" data-display="grid" data-grid-section="folders" data-selectable={selectable || undefined} aria-label={label}>
          {folders.map(item => renderItemRow(item, order.get(item.id), true))}
        </ul>
        <ul className="files-list" data-display="grid" data-grid-section="files" data-selectable={selectable || undefined} aria-label={label}>
          {others.map(item => renderItemRow(item, order.get(item.id), true))}
        </ul>
      </section>;
    }
    return <section className="files-section">
      <ul className="files-list" data-display={display} data-selectable={selectable || undefined} aria-label={label}>
        {list.map(item => renderItemRow(item, order.get(item.id), useGrid))}
      </ul>
    </section>;
  }

  const emptyTitle = search || hasActiveFilters ? (search ? t('No results') : t('No files match these filters.'))
    : folderId ? t('This folder is empty.')
    : reviewing ? t('No pending requests')
    : view === 'shared' ? t('No shared files')
    : view === 'recent' ? t('No recent files')
    : view === 'starred' ? t('No starred items')
    : view === 'trash' ? t('Bin is empty')
    : t('No files yet');
  const emptyDetail = hasActiveFilters ? t('Try another search, or clear filters to see everything.')
    : reviewing ? t('When someone asks for access to your work, you can review it here.')
    : view === 'shared' ? t('Files shared with you will appear here.')
    : view === 'recent' ? t('Files and folders you open appear here.')
    : view === 'starred' ? t('Star items to find them quickly.')
    : view === 'trash' ? t(trashRetention ? 'Items in bin are deleted forever after 30 days. You can restore them any time before then.' : 'Items in the bin stay here until you delete them forever.')
    : '';

  if (!computerMode && !advanced && accountId && workspaceId &&
    canReadAppWork(activeQuery.error, { online, view, folderId, selectedId, linkToken, params })) {
    return <SavedAppLibrary key={JSON.stringify([accountId, workspaceId, ctx?.role, search])}
      client={appsClient} queryRoot={queryRoot} role={ctx?.role} t={t} locale={locale}
      view={view} namesOnly={searchScope === 'name'} search={search} />;
  }

  return (<div ref={attachFileSurface} className="v-page v-files-page" lang={locale} data-density={preferences.density}
    data-rail-open={railOpen || undefined} data-details={detailsOpen || undefined}
    onDragEnter={event => { if (canAdd && event.dataTransfer?.types?.includes('Files')) { event.preventDefault(); setDragOver(true); } }}
    onDragOver={event => { if (canAdd && event.dataTransfer?.types?.includes('Files')) event.preventDefault(); }}
    onDragLeave={event => { if (event.currentTarget === event.target) setDragOver(false); }}
    onDrop={onDrop} data-dragging={dragOver || undefined}>
    <input ref={fileInput} type="file" hidden multiple tabIndex={-1} aria-hidden="true"
      accept=".txt,.md,.csv,.json,.pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.pptx,.odp,.zip,.mp3,.wav,.mp4,.webm" onChange={onFileInput} />
    <input ref={folderInput} type="file" webkitdirectory="" multiple hidden tabIndex={-1} aria-hidden="true" onChange={onFileInput} />
    <input ref={versionInput} type="file" hidden tabIndex={-1} aria-hidden="true"
      accept=".txt,.md,.csv,.json,.pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.pptx,.odp,.zip,.mp3,.wav,.mp4,.webm" onChange={onVersionInput} />

    <header className="files-topbar">
      <div className="files-topbar-start">
        <button type="button" className="files-icon-button files-topbar-menu" aria-label={t('Navigation')} aria-expanded={railOpen}
          onClick={() => setRailOpen(value => !value)}><Menu size={20} aria-hidden="true" /></button>
      </div>
      <div className="files-topbar-search" ref={searchWrapRef}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setSearchPanelOpen(false); }}
        onKeyDown={event => {
          if (searchPanelOpen && ['ArrowDown', 'ArrowUp'].includes(event.key) && !event.nativeEvent.isComposing) {
            const rows = [...event.currentTarget.querySelectorAll('.files-search-panel button, .files-search-panel input')];
            const index = rows.indexOf(event.target);
            if (rows.length) {
              event.preventDefault();
              const next = index < 0 ? (event.key === 'ArrowDown' ? 0 : rows.length - 1) : index + (event.key === 'ArrowDown' ? 1 : -1);
              (rows[next] || searchWrapRef.current?.querySelector('input'))?.focus();
            }
          }
          if (event.key === 'Escape' && searchPanelOpen) {
            event.preventDefault();
            searchWrapRef.current?.querySelector('input')?.focus();
            setSearchPanelOpen(false);
          }
        }}>
        <form role="search" className="files-search-bar" onSubmit={submitSearch}>
          <span className="files-search-spark" aria-hidden="true"><Search size={18} /></span>
          <label htmlFor="files-topbar-search-input" className="sr-only">{t('Search files and folders')}</label>
          <input id="files-topbar-search-input" type="search" enterKeyHint="search" autoComplete="off"
            placeholder={t('Search files and folders')} value={searchInput} maxLength={1280}
            aria-invalid={operatorError ? true : undefined} aria-controls={searchPanelOpen ? 'files-search-suggestions' : undefined}
            aria-describedby={operatorError && searchPanelOpen ? 'files-operator-error' : undefined}
            onFocus={() => setSearchPanelOpen(true)}
            onChange={event => {
              const value = event.target.value;
              setSearchInput(value);
              setOperatorError('');
              setSearchPanelOpen(true);
              if (!value && search) removeFilter({ q: null });
            }} />
          {searchInput && <button type="button" className="files-icon-button files-search-clear" aria-label={t('Clear search')} title={t('Clear search')} onClick={clearSearchInput}>
            <X size={18} aria-hidden="true" />
          </button>}
          <button type="button" className="files-icon-button files-search-options" aria-label={t('Search options')} title={t('Search options')}
            aria-expanded={searchPanelOpen} onClick={() => {
              setSearchPanelOpen(value => !value);
              searchWrapRef.current?.querySelector('input')?.focus();
            }}>
            <SlidersHorizontal size={18} aria-hidden="true" />
          </button>
        </form>
        {searchPanelOpen && <section id="files-search-suggestions" className="files-search-panel files-topbar-panel" aria-label={t('Search suggestions')}>
          {operatorError && <p id="files-operator-error" className="files-dialog-error" role="alert">{t(operatorError)}</p>}
          {searchInput.trim() && <button type="button" className="files-suggestion files-suggestion-primary" onMouseDown={event => event.preventDefault()} onClick={() => runSearch(searchInput)}>
            <Search size={16} aria-hidden="true" /><span>{t('Search for {query}', { query: searchInput.trim() })}</span>
          </button>}
          {suggestedNames.length > 0 && <div className="files-suggestion-group">
            <span className="files-suggestion-label">{t('Matching names')}</span>
            {suggestedNames.map(item => <button key={item.id} type="button" className="files-suggestion file-suggestion-name"
              onMouseDown={event => event.preventDefault()} onClick={() => {
                setSearchPanelOpen(false);
                setSearchInput(search);
                activateRow(item);
              }}>
              <FileGlyph item={item} /><span dir="auto">{item.name}</span>
            </button>)}
          </div>}
          {recentSearches.length > 0 && <div className="files-suggestion-group">
            <span className="files-suggestion-label">{t('Recent searches')}</span>
            <button type="button" className="files-suggestion" onClick={() => setRecentSearches([])}>{t('Clear recent searches')}</button>
            {recentSearches.map(term => <button key={term} type="button" className="files-suggestion" onMouseDown={event => event.preventDefault()} onClick={() => runSearch(term)}>
              <Clock size={15} aria-hidden="true" /><span>{term}</span>
            </button>)}
          </div>}
        </section>}
      </div>
      <div className="files-topbar-actions">
        <button type="button" className="files-icon-button files-topbar-hide-mobile" aria-label={t('Settings')} title={t('Settings')} onClick={() => openDialog({ type: 'settings' })}>
          <Settings size={20} aria-hidden="true" />
        </button>
      </div>
    </header>

    <header className="files-header">
      <div className="files-heading">
        {canBrowse && sharedFolder && <button type="button" className="files-back" onClick={() => updateParams({ folder: null, item: null })} aria-label={t('Back')}><ArrowLeft size={18} aria-hidden="true" /></button>}
        {canBrowse && view === 'my' && folderId && <button type="button" className="files-back" onClick={() => updateParams({ folder: breadcrumbs.length > 1 ? breadcrumbs.at(-2).id : null, item: null })} aria-label={t('Back')}><ArrowLeft size={18} aria-hidden="true" /></button>}
        <h1>{blocked ? t('File') : currentViewTitle}</h1>
        {canBrowse && <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button ref={locationTrigger} type="button" className="files-icon-button files-location-toggle" aria-label={t('All locations')} title={t('All locations')}>
              <ChevronDown size={18} aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu">
            <DropdownMenuLabel>{t('Locations')}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={view} onValueChange={selectView}>
              {fileLocations.map(([key, label]) => <DropdownMenuRadioItem key={key} value={key}>{t(label)}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => { dialogTrigger.current = locationTrigger.current; openDialog({ type: 'directory' }); }}>
              <FolderOpen size={16} aria-hidden="true" />{t('Folders')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
      </div>
      <div className="files-header-actions">
        {canBrowse && view !== 'storage' && <div className="files-view-toggle" role="group" aria-label={t('View')}>
          <button type="button" aria-label={t('List view')} aria-pressed={display === 'list'} onClick={() => updateParams({ display: 'list' })}><List size={18} aria-hidden="true" /></button>
          <button type="button" aria-label={t('Grid view')} aria-pressed={display === 'grid'} onClick={() => updateParams({ display: null })}><LayoutGrid size={18} aria-hidden="true" /></button>
        </div>}
        {canBrowse && <button type="button" className="files-icon-button files-info-button" aria-label={detailsOpen ? t('Close details') : t('Open details')} aria-pressed={detailsOpen} title={t('Details')} onClick={() => setDetailsOpen(value => !value)}>
          <Info size={19} aria-hidden="true" />
        </button>}
      </div>
    </header>

    {canBrowse && <aside className="files-rail" aria-label={t('Files')}>
      <nav className="files-nav" aria-label={t('Files')}>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button ref={newTrigger} type="button" className="files-new-button" disabled={!canCreate || creating} aria-busy={creating || undefined}>
              <Plus size={20} strokeWidth={2} aria-hidden="true" />{t('New')}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu files-new-menu">
            <DropdownMenuItem onSelect={() => { dialogTrigger.current = newTrigger.current; setRailOpen(false); openDialog({ type: 'folder' }); }}><FolderPlus size={16} aria-hidden="true" />{t('New folder')}</DropdownMenuItem>
            <DropdownMenuItem disabled={batchActive} onSelect={chooseFiles}><UploadCloud size={16} aria-hidden="true" />{t('Upload files')}</DropdownMenuItem>
            <DropdownMenuItem disabled={batchActive} onSelect={() => folderInput.current?.click()}><FolderInput size={16} aria-hidden="true" />{t('Upload folder')}</DropdownMenuItem>
            {nativeFiles && <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void createNativeResource('documents')}><WorkspaceAppLogo app="documents" className="files-new-app-logo" />{t('Document')}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void createNativeResource('sheets')}><WorkspaceAppLogo app="sheets" className="files-new-app-logo" />{t('Spreadsheet')}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void createNativeResource('slides')}><WorkspaceAppLogo app="slides" className="files-new-app-logo" />{t('Presentation')}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void createNativeResource('forms')}><WorkspaceAppLogo app="forms" className="files-new-app-logo" />{t('Form')}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="files-action-subtrigger">{t('More')}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="files-action-menu">
                  <DropdownMenuItem onSelect={() => void createNativeResource('notes')}><WorkspaceAppLogo app="notes" className="files-new-app-logo" />{t('Note')}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void createNativeResource('canvas')}><WorkspaceAppLogo app="canvas" className="files-new-app-logo" />{t('Canvas')}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void createNativeResource('projects')}><WorkspaceAppLogo app="projects" className="files-new-app-logo" />{t('Project')}</DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </>}
          </DropdownMenuContent>
        </DropdownMenu>
        {fileLocations.map(([key, label, Icon]) => <button key={key} type="button" className="files-nav-item" data-group-start={['my', 'shared', 'bin'].includes(key) || undefined}
          aria-current={view === key ? 'page' : undefined} onClick={() => selectView(key)}>
          <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
          <span className="files-nav-copy">
            <span>{t(label)}</span>
            {key === 'storage' && usage && !activeQuery.isError && <small>{t('{used} used', { used: formatBytes(usage.usedBytes, locale) })}</small>}
          </span>
        </button>)}
      </nav>
    </aside>}

    <div className="files-canvas">
      {canBrowse && breadcrumbs.length > 0 && (view === 'my' || view === 'shared') && <nav className="files-breadcrumbs" aria-label={t('Files')}>
        <button type="button" onClick={() => updateParams({ folder: null, item: null })}>{t(view === 'shared' ? 'Shared with me' : 'My files')}</button>
        {breadcrumbs.map((crumb, index) => <span key={crumb.id} className="files-crumb">
          <ChevronRight size={14} aria-hidden="true" />
          <button type="button" aria-current={index === breadcrumbs.length - 1 ? 'location' : undefined}
            onClick={() => { if (index < breadcrumbs.length - 1) updateParams({ folder: crumb.id, item: null }); }}>{crumb.name}</button>
        </span>)}
      </nav>}

      {canBrowse && view !== 'storage' && view !== 'activity' && <>
        <div className="files-toolbar files-filter-row" role="group" aria-label={t('Filters')}>
          <FilterMenu label={t('Type')} value={type} options={typeOptions} onChange={updateType} t={t} />
          <FilterMenu label={t('People')} value={owner} options={ownerOptions} onChange={updateOwner} t={t} />
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <button type="button" className="files-filter-chip" data-active={date !== 'any' || undefined}
                aria-label={date !== 'any' ? `${t('Modified')}, ${date === 'custom' ? t('Custom date range') : t(dateOptions.find(option => option[0] === date)?.[1] || 'Any time')}` : t('Modified')}>
                <span>{t('Modified')}</span><ChevronDown size={14} aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={6} className="files-filter-menu">
              <DropdownMenuLabel>{t('Modified')}</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={date === 'custom' ? '' : date} onValueChange={updateDate}>
                {dateOptions.map(([value, label]) => <DropdownMenuRadioItem key={value} value={value} className="files-filter-item">{t(label)}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => openDialog({ type: 'date' })} className="files-filter-item"><CalendarDays size={16} aria-hidden="true" />{t('Custom date range')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <FilterMenu label={t('Source')} value={sourceValue} options={sourceLocations.map(([key, label]) => [key, label])} onChange={next => selectView(next)} t={t} neutral />
          {hasActiveFilters && <button type="button" className="files-clear-filters" onClick={clearFilters}>{t('Clear filters')}</button>}
        </div>
        <div className="files-sort-row">
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <button type="button" className="files-sort-label">{sortLabel}</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={6} className="files-filter-menu">
              <DropdownMenuLabel>{t('Sort by')}</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={sort} onValueChange={value => updateParams({ sort: value, direction: value === 'name' ? 'asc' : 'desc' })}>
                {(search ? [...locationSorts, ['relevance', 'Relevance']] : locationSorts).map(([value, label]) =>
                  <DropdownMenuRadioItem key={value} value={value} className="files-filter-item">{t(label)}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <button type="button" className="files-sort-direction" aria-label={t(direction === 'asc' ? 'Sort descending' : 'Sort ascending')}
            onClick={() => updateParams({ direction: direction === 'asc' ? 'desc' : 'asc' })}>
            {direction === 'asc' ? <ArrowUp size={16} aria-hidden="true" /> : <ArrowDown size={16} aria-hidden="true" />}
          </button>
        </div>

        {selectable && selectedItems.length > 0 && <div className="files-bulk-bar" role="region" aria-label={t('Selected items')}>
          <strong>{t('{count} selected', { count: selectedItems.length })}</strong>
          <div className="files-bulk-actions">
            {view !== 'trash' && selectedItems.some(item => item.kind === 'file' || item.kind === 'folder') && <ProductAction variant="quiet" disabled={!online || bulkBusy} onClick={() => void downloadSelection()}>
              <Download size={16} aria-hidden="true" />{t('Download')}
            </ProductAction>}
            {view !== 'trash' && selectedItems.every(canMoveFile) && <ProductAction variant="quiet" disabled={!moveSelectionAllowed}
              aria-label={t('Move selected items')} aria-keyshortcuts="M" onClick={() => reviewMoveSelection(selectedItems)}>
              <FolderInput size={16} aria-hidden="true" />{t('Move')}
            </ProductAction>}
            {view !== 'trash' && selectedItems.every(item => ['file', 'folder'].includes(item.kind) || isNativeCopyKind(item.kind)) && <ProductAction variant="quiet" disabled={!online || bulkBusy}
              onClick={() => openDialog({ type: 'copy', item: selectedItems[0], selection: selectedItems, destination: null })}>
              <Copy size={16} aria-hidden="true" />{t('Copy')}
            </ProductAction>}
            {view !== 'trash' && <ProductAction variant="quiet" disabled={bulkBusy} onClick={() => runBulk('star')}>
              <Star size={16} fill={selectedItems.every(item => item.starred) ? 'currentColor' : 'none'} aria-hidden="true" />
              {t(selectedItems.every(item => item.starred) ? 'Remove from starred' : 'Mark as starred')}
            </ProductAction>}
            {view === 'trash' && <ProductAction variant="quiet" disabled={bulkBusy} onClick={() => runBulk('restore')}>
              <RotateCcw size={16} aria-hidden="true" />{t('Restore')}
            </ProductAction>}
            {view !== 'trash' && selectedItems.every(item => !item.shared && item.capability !== 'viewer' && item.capability !== 'commenter') && <ProductAction variant="quiet" disabled={bulkBusy} onClick={() => runBulk('trash')}>
              <Trash2 size={16} aria-hidden="true" />{t('Move to bin')}
            </ProductAction>}
            {view === 'trash' && <ProductAction variant="quiet" disabled={bulkBusy} onClick={event => { dialogTrigger.current = event.currentTarget; openDialog({ type: 'bulkDelete', batch: prepareFileBatch('delete', selectedItems) }); }}>
              <Trash2 size={16} aria-hidden="true" />{t('Delete forever')}
            </ProductAction>}
            <button type="button" className="files-bulk-clear" onClick={() => { selectionAnchor.current = null; setSelectedIds(new Set()); }}>{t('Clear selection')}</button>
          </div>
        </div>}
      </>}

      {notice && <div className="files-notice" data-tone={notice.tone} role={notice.tone === 'error' ? 'alert' : 'status'}>
        {notice.tone === 'error' ? <CircleAlert size={17} aria-hidden="true" /> : <Check size={17} aria-hidden="true" />}
        <span><span>{notice.text}</span>{notice.action?.detail && <small className="file-notice-detail" dir="auto">{notice.action.detail}</small>}</span>
        {notice.action && <button type="button" className="files-notice-action" onClick={() => { const run = notice.action.onClick; setNotice(null); void run(); }}>{notice.action.label}</button>}
        <button type="button" className="files-notice-close" aria-label={t('Close')} onClick={() => setNotice(null)}><X size={15} aria-hidden="true" /></button>
      </div>}
      {!online && <div className="files-notice" role="status"><CircleAlert size={17} aria-hidden="true" /><span>{t('Reconnect to load your files.')}</span></div>}
      {canAdd && dragOver && <div className="files-drop-overlay" aria-hidden="true"><UploadCloud size={30} /><strong>{t('Drop a file here or choose one')}</strong></div>}

      {!online && activeQuery.isPending ? null : expiredSearch || searchUnavailable ? <StateMessage tone="error" icon={Search}
        title={t(expiredSearch ? 'Re-enter your private search' : 'Advanced search is unavailable in this workspace.')}
        detail={t(expiredSearch ? 'For privacy, email filters stay in this tab until you reload.' : 'Your filters could not be applied. No results were shown.')}>
        <ProductAction onClick={clearFilters}>{t('Clear filters')}</ProductAction>
        {!expiredSearch && <ProductAction onClick={() => activeQuery.refetch()} busy={activeQuery.isFetching}>{t('Try again')}</ProductAction>}
      </StateMessage> : activeQuery.isError ? <StateMessage
        tone={disconnected ? 'blocked' : 'error'} icon={CircleAlert}
        title={disconnected ? t('Files unavailable') : activityUnavailable ? t('Activity is unavailable in this workspace.') : activeQuery.error?.code === 'file_unavailable' ? t('This workspace is unavailable.') : t('Files could not be loaded.')}
        detail={activeQuery.error?.status === 429 ? t('Too many requests. Wait a moment and try again.') : disconnected ? t('File storage is not connected in this workspace yet.') : activityUnavailable ? t('Activity needs a newer Files backend.') : t('Check your connection and try again.')}>
        <ProductAction variant="primary" onClick={() => activeQuery.refetch()} disabled={!online} busy={activeQuery.isFetching}>{t('Try again')}</ProductAction>
        {disconnected && !computerMode
          ? <ProductAction variant="quiet" to="/dashboard/files?view=recent">{t('Open File')}</ProductAction>
          : blocked && <ProductAction variant="quiet" to="/dashboard/support">{t('Help & feedback')}</ProductAction>}
      </StateMessage> : view === 'storage' ? <section className="files-content files-storage-view" aria-busy={storageQuery.isPending || (storageQuery.isFetching && !storageQuery.isPending) || undefined}>
        {storageQuery.isPending && <div className="files-skeleton" role="status" aria-label={t('Loading files…')}>
          {Array.from({ length: 4 }).map((_, index) => <div key={index} className="files-skeleton-row"><span /><div><i /><b /></div></div>)}<span className="sr-only">{t('Loading files…')}</span>
        </div>}
        {usage && !storageQuery.isError && <section className="files-storage-hero" aria-labelledby="files-storage-usage-title">
          <div className="files-storage-hero-head">
            <div><h2 id="files-storage-usage-title">{t('Storage usage')}</h2><p>{storageSummary}</p></div>
            <span className="files-storage-hero-percent">{quotaPercent}</span>
          </div>
          <div className="files-storage-bar files-storage-bar-large" {...storageMeter}>
            {(categories || [[t('Storage'), usage.usedBytes]]).map(([label, amount]) =>
              <span key={label} style={{ inlineSize: amount / Math.max(usage.limitBytes, usage.usedBytes) * 100 + '%', minInlineSize: amount ? '2px' : 0 }} />)}
          </div>
          {categories && <dl className="file-usage">
            {categories.map(([label, bytes]) =>
              <div key={label}><dt>{label}</dt><dd>{storageSize(bytes, locale)}</dd></div>)}
          </dl>}
          <p className="file-space-remaining">
            <span>{t('{amount} available', { amount: storageSize(usage.remaining, locale) })}</span>
            {hasTrashedBytes && t('Files in bin still use storage.')}
          </p>
          {(!onComputer || hasTrashedBytes) && <div className="files-storage-hero-actions">
            {!onComputer && <ProductAction variant="primary" onClick={() => navigate('/dashboard/subscription')}><HardDrive size={16} aria-hidden="true" />{t('Manage storage plan')}</ProductAction>}
            {hasTrashedBytes && <ProductAction variant="secondary" onClick={() => selectView('trash')}><Trash2 size={16} aria-hidden="true" />{t('Review bin')}</ProductAction>}
          </div>}
        </section>}
        {usage && !storageQuery.isError && storageItems.length > 0 && <section className="files-storage-files" aria-labelledby="files-storage-largest-title">
          <div className="files-storage-section-head">
            <h3 id="files-storage-largest-title">{t('Largest files')}</h3>
            <p className="files-muted">{t('Files are sorted by the storage they use.')}</p>
          </div>
          <ul className="files-storage-list">
            {storageItems.map(item => <li key={item.id}>
              <button type="button" className="files-storage-row" onClick={() => { setDetailsOpen(true); updateParams({ item: item.id }); }}>
                <FileGlyph item={item} />
                <span className="files-storage-name" dir="auto">{item.name}</span>
                <span className="files-storage-size">{formatBytes(item.retainedBytes ?? item.sizeBytes, locale)}</span>
                <time dateTime={item.updatedAt}>{formatDate(item.updatedAt, locale)}</time>
              </button>
            </li>)}
          </ul>
          {storageQuery.hasNextPage && <div className="files-load-more">
            <ProductAction variant="secondary" disabled={!online} busy={storageQuery.isFetchingNextPage} onClick={() => storageQuery.fetchNextPage()}>
              {t('Load more')}
            </ProductAction>
          </div>}
        </section>}
      </section> : view === 'activity' ? <section className="files-content files-activity-view" aria-busy={activityQuery.isPending || (activityQuery.isFetching && !activityQuery.isFetchingNextPage) || undefined}>
        {activityQuery.isPending && <div className="files-skeleton" role="status" aria-label={t('Loading files…')}>
          {Array.from({ length: 4 }).map((_, index) => <div key={index} className="files-skeleton-row"><span /><div><i /><b /></div></div>)}<span className="sr-only">{t('Loading files…')}</span>
        </div>}
        {!activityQuery.isPending && activityEvents.length === 0 && <StateMessage className="files-empty" icon={Activity}
          title={t('No activity yet')} detail={t('Recent file activity will appear here.')} />}
        {!activityQuery.isPending && activityEvents.length > 0 && <ul className="files-activity-feed" aria-label={t('Activity')}>
          {activityEvents.map(event => <li key={event.id}>
            <button type="button" className="files-activity-row" onClick={() => openActivityItem(event)}>
              <FileGlyph item={event.item} size={18} />
              <span className="files-activity-copy">
                <strong dir="auto">{activitySummary(event.kind, event.item.name, t)}</strong>
                <span>{formatDate(event.at, locale, true)}
                  {event.actorUid !== accountId && ` · ${activityActor(event.actorUid, accountId, t)}`}
                  {event.item.trashedAt && ` · ${t('In bin')}`}</span>
              </span>
            </button>
          </li>)}
        </ul>}
        {activityQuery.hasNextPage && <div className="files-load-more">
          <ProductAction variant="secondary" disabled={!online} busy={activityQuery.isFetchingNextPage} onClick={() => activityQuery.fetchNextPage()}>
            {t('Load more')}
          </ProductAction>
        </div>}
      </section> : <section className="files-content" aria-busy={openingLink || Boolean(linkToken) || listQuery.isPending || (listQuery.isFetching && !listQuery.isFetchingNextPage) || undefined}>
        {(linkToken || openingLink) && <WorkspaceSkeleton label={t('Opening shared link…')} />}
        {!linkToken && !openingLink && <>
          {listQuery.isPending && <div className="files-skeleton" role="status" aria-label={t('Loading files…')}>
            {Array.from({ length: 5 }).map((_, index) => <div key={index} className="files-skeleton-row"><span /><div><i /><b /></div></div>)}
            <span className="sr-only">{t('Loading files…')}</span>
          </div>}
          {listQuery.isSuccess && items.length === 0 && <StateMessage className="files-empty"
            illustration={!hasActiveFilters && !folderId && ['home', 'my'].includes(view) ? 'project' : undefined}
            icon={hasActiveFilters ? Search : reviewing ? Users : view === 'trash' ? Trash2 : view === 'starred' ? Star : view === 'shared' ? Users : view === 'recent' ? Clock : FolderOpen}
            title={emptyTitle}
            detail={emptyDetail || undefined}>
            {!hasActiveFilters && canCreate && ['home', 'my'].includes(view) &&
              <ProductAction variant="primary" disabled={batchActive || creating} onClick={chooseFiles}>
                <UploadCloud size={18} aria-hidden="true" />{t('Upload files')}
              </ProductAction>}
            {hasActiveFilters && <ProductAction variant="secondary" onClick={clearFilters}>{t('Clear filters')}</ProductAction>}
          </StateMessage>}
          {!listQuery.isPending && !listQuery.isError && items.length > 0 && <>
            {display === 'list' && <div className="files-list-columns" data-selectable={selectable || undefined}>
              {selectable && <label className="files-check files-check-all">
                <input type="checkbox" checked={items.length > 0 && selectedItems.length >= items.length}
                  ref={node => { if (node) node.indeterminate = selectedItems.length > 0 && selectedItems.length < items.length; }}
                  onChange={toggleSelectAll} aria-label={t(selectedItems.length >= items.length ? 'Deselect all' : 'Select all')} />
              </label>}
              <span className="files-col-name"><button type="button" aria-pressed={sort === 'name'} onClick={() => updateSort('name')}>{t('Name')}</button></span>
              <span className="files-col-date"><button type="button" aria-pressed={sort === 'updated'} onClick={() => updateSort('updated')}>{t(view === 'trash' ? 'Date binned' : view === 'recent' ? 'Date opened' : 'Date modified')}</button></span>
              <span className="files-col-size"><button type="button" aria-pressed={sort === 'size'} onClick={() => updateSort('size')}>{t('Size')}</button></span>
              <span className="files-col-spacer" />
            </div>}
            {view === 'trash' && <div className="files-trash-banner" role="status">
              <span>{t(trashRetention ? 'Items in bin are deleted forever after 30 days. You can restore them any time before then.' : 'Items in the bin stay here until you delete them forever.')}</span>
              <ProductAction variant="quiet" disabled={!online || bulkBusy} onClick={() => openDialog({ type: 'emptyBin' })}><Trash2 size={16} aria-hidden="true" />{t('Empty bin')}</ProductAction>
            </div>}
            {renderItemList(visibleItems, currentViewTitle)}
          </>}
          {!listQuery.isPending && !listQuery.isError && items.length > 0 && listQuery.hasNextPage && <div className="files-load-more">
            <ProductAction variant="secondary" disabled={!online} busy={listQuery.isFetchingNextPage} onClick={() => listQuery.fetchNextPage()}>
              {t('Load more')}
            </ProductAction>
          </div>}
        </>}
      </section>}
    </div>

    {!blocked && detailsOpen && <Inspector drafts={drafts} detail={readable ? detailQuery.data : null} client={client} selectedId={selectedId} title={currentViewTitle}
      onLocation={showLocation} onSaved={refresh} query={detailQuery} preview={preview} tab={inspectorTab} onTab={setInspectorTab}
      onClose={() => setDetailsOpen(false)} onRename={item => openDialog({ type: 'rename', item })}
      onShare={shareAllowed ? item => openDialog({ type: 'share', item }) : undefined} onShareChat={chatAllowed ? item => openDialog({ type: 'chat', item }) : undefined}
      onTrash={item => openDialog({ type: 'trash', item })}
      onRestore={restoreItem} onDelete={item => openDialog({ type: 'delete', item })} onDownload={downloadItem} onPreview={openPreview} onOpenItem={openItem}
      onStar={toggleStar} onManageVersions={item => openDialog({ type: 'versions', item })}
      onDuplicate={item => duplicateItem(item, item.shared ? null : item.parentId || null)}
      accountId={accountId} profileName={profileName}
      t={t} locale={locale} online={online} />}

    {!blocked && viewerOpen && selectedId && detail?.kind === 'file' && <PreviewViewer
      previous={previewIndex > 0 ? previewItems[previewIndex - 1] : null} next={previewIndex >= 0 ? previewItems[previewIndex + 1] : null} onStep={openPreview}
      item={detail} preview={preview} key={selectedId + '/' + detail.revision}
      onClose={() => setViewerOpen(false)} onDownload={downloadItem}
      onShare={shareAllowed && detailQuery.data?.capabilities?.share ? item => { setViewerOpen(false); openDialog({ type: 'share', item }); } : undefined}
      onShareChat={chatAllowed ? item => { setViewerOpen(false); openDialog({ type: 'chat', item }); } : undefined}
      t={t} locale={locale} />}

    {!blocked && viewerOpen && selectedId && detail && isNativeAppKind(detail.kind) && <NativePreviewViewer
      item={detail} detail={readable ? detailQuery.data : null} key={selectedId + '/' + detail.updatedAt}
      onClose={() => setViewerOpen(false)}
      onOpen={item => { setViewerOpen(false); void openItem(item); }}
      onShare={shareAllowed && detailQuery.data?.capabilities?.share ? item => { setViewerOpen(false); openDialog({ type: 'share', item }); } : undefined}
      onShareChat={chatAllowed ? item => { setViewerOpen(false); openDialog({ type: 'chat', item }); } : undefined}
      onCopy={item => { setViewerOpen(false); void duplicateItem(item, item.shared ? null : item.parentId || null); }}
      canCopy={!detail.trashedAt && isNativeCopyKind(detail.kind) && (detailQuery.data?.capabilities?.edit || detail.shared)}
      accountId={accountId} profileName={profileName} t={t} locale={locale} />}

    {(uploads.length > 0 || downloads.length > 0) && <div className="files-float-panels">
      <UploadPanel uploads={uploads} remaining={remaining} onStop={stopQueue} onDuplicate={confirmDuplicate} onCancel={cancelUploadRow} onRetry={retryUploadRow} onDismiss={() => setUploads(rows => rows.filter(row => ['uploading', 'duplicate'].includes(row.status)))} t={t} />
      <DownloadPanel downloads={downloads} onDismiss={() => setDownloads(rows => rows.filter(row => row.status === 'preparing' || row.status === 'zipping'))}
        onRetry={retryDownload} onDownloadAgain={downloadAgain} t={t} />
    </div>}

    <Dialog open={Boolean(dialog)} onOpenChange={open => { if (!open && !dialogBusy && !bulkBusy && !chatBusy) setDialog(null); }}>
      <DialogContent className="files-dialog" lang={locale} onCloseAutoFocus={restoreReviewFocus} aria-busy={dialogBusy || bulkBusy || chatBusy || undefined} closeDisabled={dialogBusy || bulkBusy || chatBusy}>
        {dialog?.type === 'manualAddress' && <>
          <DialogHeader><DialogTitle>{t('Copy link')}</DialogTitle>
            <DialogDescription>{t('Only people who already have access can open this address.')}</DialogDescription>
          </DialogHeader>
          <ManualAddress address={dialog.manualAddress} t={t} />
          <DialogFooter><ProductAction variant="secondary" onClick={() => setDialog(null)}>{t('Done')}</ProductAction></DialogFooter>
        </>}
        {dialog?.type === 'directory' && <FileFolderDialog {...directory} onClose={() => setDialog(null)} />}
        {naming && <>
          <DialogHeader>
            <DialogTitle>{dialog.type === 'folder' ? t('New folder') : t('Rename')}</DialogTitle>
            <DialogDescription>{dialog.type === 'folder' ? t('Add a file or folder') : dialog.item?.name}</DialogDescription>
          </DialogHeader>
          <form className="files-dialog-form" onSubmit={dialog.type === 'folder' ? submitFolder : submitRename}>
            <label htmlFor={dialog.type === 'folder' ? 'files-folder-name' : 'files-rename-name'}>{dialog.type === 'folder' ? t('Folder name') : t('Name')}</label>
            <input ref={nameInput} id={dialog.type === 'folder' ? 'files-folder-name' : 'files-rename-name'} autoFocus className="v-field" value={dialogValue} disabled={dialogBusy}
              aria-invalid={Boolean(nameProblem || (!dialogValue.trim() && dialogError))} aria-describedby={nameProblem || dialogError ? 'files-name-problem' : undefined}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing && !dialogValue.trim()) {
                  event.preventDefault();
                  setDialogError(t('Enter a name.'));
                }
              }}
              onChange={event => { setDialogValue(event.target.value); setDialogError(''); }} required />
            {(nameProblem || dialogError) && <p id="files-name-problem" className="files-dialog-error" role="alert">{nameProblem || dialogError}</p>}
            <DialogFooter className="files-dialog-actions">
              <ProductAction variant="quiet" disabled={dialogBusy} onClick={() => setDialog(null)}>{t('Cancel')}</ProductAction>
              <ProductAction variant="primary" type="submit" disabled={Boolean(nameProblem) || !dialogValue.trim()} busy={dialogBusy}>
                {dialog.type === 'folder' ? dialogBusy ? t('Creating…') : t('Create') : dialogBusy ? t('Saving…') : t('Save')}
              </ProductAction>
            </DialogFooter>
          </form>
        </>}
        {(['move', 'copy', 'shortcut'].includes(dialog?.type)) && <>
          {moveFolders.isPending && <div className="files-dialog-loading" role="status"><Loader2 size={20} className="files-spin" aria-hidden="true" />{t('Loading files…')}</div>}
          {moveFolders.isError && <div className="files-dialog-form">
            <DialogHeader><DialogTitle>{dialog.type === 'move' ? t('Move to') : dialog.type === 'copy' ? t('Copy to') : t('Add shortcut to {name}', { name: dialog.item?.name || '' })}</DialogTitle></DialogHeader>
            <p className="files-dialog-error" role="alert">{t('No folders available.')}</p>
            <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" onClick={() => setDialog(null)}>{t('Close')}</ProductAction></DialogFooter>
          </div>}
          {moveFolders.isSuccess && <FileDestinationPicker key={dialog.item?.id + dialog.type} folders={moveFolders.data || []} destination={dialog.destination} mode={dialog.type} item={dialog.item} selection={dialog.selection}
            queryRoot={queryRoot} client={client} online={online} canReviewMoves={firstPage?.canReviewMoves}
            recent={recentDestinations} onChoose={() => setDialogError('')}
            busy={dialogBusy || bulkBusy} error={dialogError}
            onSubmit={dialog.type === 'move' ? (dialog.selection?.length > 1 ? plan => runBulk('move', plan) : submitMove)
              : dialog.type === 'copy' ? (dialog.selection?.length > 1 ? (parentId, audience) => submitBulkCopy(parentId, audience) : submitCopy)
              : submitShortcut} onCancel={() => setDialog(null)} t={t} />}
        </>}
        {dialog?.type === 'date' && <>
          <DialogHeader>
            <DialogTitle>{t('Custom date range')}</DialogTitle>
            <DialogDescription>{t('Date modified')} · {t('Both dates included')}</DialogDescription>
          </DialogHeader>
          <form className="files-dialog-form" onSubmit={applyCustomDate}>
            <div className="files-date-fields">
              <label htmlFor="files-date-from">{t('From')}</label>
              <input id="files-date-from" type="date" max="9999-12-31" className="v-field" value={dateDraft.from}
                onChange={event => { setDialogError(''); setDateDraft({ ...dateDraft, from: event.target.value }); }} />
              <label htmlFor="files-date-to">{t('To')}</label>
              <input id="files-date-to" type="date" max="9999-12-31" className="v-field" value={dateDraft.to}
                aria-invalid={Boolean(dialogError)} aria-describedby={dialogError ? 'files-date-error' : undefined}
                onChange={event => { setDialogError(''); setDateDraft({ ...dateDraft, to: event.target.value }); }} />
            </div>
            {dialogError && <p className="files-dialog-error" role="alert" id="files-date-error">{dialogError}</p>}
            <p className="file-date-zone"><Clock size={15} aria-hidden="true" />{t('Device time zone')} · <bdi>{zone.replaceAll('_', ' ')}</bdi></p>
            <DialogFooter className="files-dialog-actions">
              <ProductAction variant="quiet" type="button" disabled={dialogBusy} onClick={() => setDialog(null)}>{t('Cancel')}</ProductAction>
              <ProductAction variant="primary" type="submit">{t('Apply')}</ProductAction>
            </DialogFooter>
          </form>
        </>}
        {dialog?.type === 'trash' && <>
          <DialogHeader><DialogTitle>{t('Move to bin')}</DialogTitle><DialogDescription>{dialog.item?.name}</DialogDescription></DialogHeader>
          {dialogError && <p className="files-dialog-error" role="alert">{dialogError}</p>}
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" disabled={dialogBusy} onClick={() => setDialog(null)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" className="files-danger" busy={dialogBusy} onClick={() => trashItem(dialog.item)}>{t('Move to bin')}</ProductAction>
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
            <DialogDescription>{t('This action cannot be undone.')} {t('{count} selected', { count: dialog.batch.rows.length })}</DialogDescription></DialogHeader>
          {dialogError && <p className="files-dialog-error" role="alert">{dialogError}</p>}
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" disabled={bulkBusy} onClick={() => setDialog(null)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" className="files-danger" disabled={!online} busy={bulkBusy} onClick={() => runBulk('delete')}>{t('Delete forever')}</ProductAction>
          </DialogFooter>
        </>}
        {dialog?.type === 'emptyBin' && <>
          <DialogHeader><DialogTitle>{t('Empty bin?')}</DialogTitle><DialogDescription>{t("All items in the bin will be deleted forever. This can't be undone.")}</DialogDescription></DialogHeader>
          {dialogError && <p className="files-dialog-error" role="alert">{dialogError}</p>}
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" disabled={dialogBusy} onClick={() => setDialog(null)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" className="files-danger" busy={dialogBusy} onClick={emptyBin}>{t('Empty bin')}</ProductAction>
          </DialogFooter>
        </>}
        {dialog?.type === 'versions' && <>
          <DialogHeader><DialogTitle>{t('Version history')}</DialogTitle><DialogDescription>{t('Version history for {name}', { name: dialog.item?.name || '' })}</DialogDescription></DialogHeader>
          {detailQuery.isPending && <div className="files-dialog-loading" role="status"><Loader2 size={20} className="files-spin" aria-hidden="true" />{t('Loading files…')}</div>}
          {detailQuery.isError && <p className="files-dialog-error" role="alert">{t('This item is no longer available.')}</p>}
          {readable && detailQuery.data.capabilities.history && <FileVersionHistory key={JSON.stringify([...queryRoot, dialog.item.id])}
            detail={detailQuery.data} queryRoot={queryRoot} client={client} busy={dialogBusy} setBusy={setDialogBusy}
            date={value => formatDate(value, locale, true)} bytes={value => formatBytes(value, locale)} t={t}
            refresh={refresh} onUpload={openVersionPicker} onDownload={downloadVersion} onRestore={restoreVersion} onClose={() => setDialog(null)} />}
        </>}
        {dialog?.type === 'requests' && <>
          <DialogHeader>
            <DialogTitle>{t('Review requests')}</DialogTitle>
            <DialogDescription dir="auto">{dialog.item.name}</DialogDescription>
          </DialogHeader>
          <div className="files-share">
            {!online ? <p role="status">{t('Check your connection and try again.')}</p>
              : sharesQuery.isPending ? <WorkspaceSkeleton label={t('Loading files…')} variant="compact" rows={2} />
              : sharesQuery.isError ? <div role="alert">
                <p>{sharesQuery.error?.code === 'file_unavailable' ? t('This item is no longer available.') : t('Access could not be checked. Try again before sharing.')}</p>
                <ProductAction variant="secondary" onClick={() => sharesQuery.refetch()}>{t('Try again')}</ProductAction>
              </div> : sharesQuery.data.requests?.length
                ? <FileRequests t={t} busy={dialogBusy} requests={sharesQuery.data.requests} onResolve={decideRequest} />
                : <p className="files-muted" role="status">{t('No pending requests')}</p>}
            {shareStatus && <p role="status">{shareStatus}</p>}
            {dialogError && <p className="files-dialog-error" role="alert">{dialogError}</p>}
          </div>
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="secondary" disabled={dialogBusy} onClick={() => setDialog(null)}>{t('Close')}</ProductAction>
          </DialogFooter>
        </>}
        {dialog?.type === 'share' && <>
          <DialogHeader><DialogTitle>{t('Share “{name}”', { name: dialog.item?.name || '' })}</DialogTitle>
            <DialogDescription className="sr-only">{t('Share')}</DialogDescription></DialogHeader>
          <div className="files-share">
            {!recipientPlan && <>
            {sharesQuery.isPending && <WorkspaceSkeleton label={t('Loading files…')} variant="compact" rows={3} />}
            {sharesQuery.isError && <p className="files-dialog-error" role="alert">{t('Share failed')}</p>}
            {sharesQuery.isSuccess && <FilePeople t={t} locale={locale} busy={dialogBusy || !online} shares={sharesQuery.data.shares || []}
              requests={sharesQuery.data.requests || []}
              onSource={share => openDialog({ type: 'share', item: { id: share.sourceItemId, name: share.sourceName } })}
              onRole={(share, capability) => changeAccess(() => sharesQuery.data.canExpireDirectShares
                ? client.changeShare(dialog.item.id, share, { capability })
                : client.addShare(dialog.item.id, share.recipientEmail, capability))}
              onExpiry={sharesQuery.data.canExpireDirectShares
                ? (share, expiresAt) => changeAccess(() => client.changeShare(dialog.item.id, share, { expiresAt }))
                : undefined}
              onResolve={decideRequest}
              onRemove={revokeShare} />}
            <section className="file-restricted" aria-label={t('General access')}>
              <LockKeyhole size={18} aria-hidden="true" />
              <div className="file-restricted-copy">
                <h3>{t('General access')}</h3>
                <p>{activeLinkCount > 0 ? t('Signed-in Visionary accounts with the link can open') : t('Only people with access can open with the link')}</p>
                {activeLinkCount > 0 && <small className="files-muted">{t('{number} active', { number: activeLinkCount })}</small>}
              </div>
              <div className="files-restricted-actions">
                <ProductAction type="button" variant="secondary" disabled={!online} onClick={async () => {
                  await copyItemLink(dialog.item);
                }}>{t('Copy link')}</ProductAction>
                {chatAllowed && <ProductAction type="button" variant="secondary" disabled={!online} onClick={() => openDialog({ type: 'chat', item: dialog.item })}>
                  <MessageSquare size={16} aria-hidden="true" />{t('Share in Chat')}
                </ProductAction>}
              </div>
            </section>
            {dialog.manualAddress && <ManualAddress address={dialog.manualAddress} t={t} />}
            {shareStatus && <p className="files-muted" role="status">{shareStatus}</p>}
            <section className="files-link-share" aria-labelledby="files-link-title" key={dialog.item.id}>
              <div className="files-link-head">
                <h3 id="files-link-title">{t('Link sharing')}</h3>
                {linksQuery.isSuccess && <span className="files-link-count">{t('{number} active', { number: activeLinkCount })}</span>}
              </div>
              <p className="files-muted">{t('Creating a link gives eligible signed-in users access, even if you have not added them above.')}</p>
              <p className="files-muted">{t('Only signed-in Visionary accounts can open this link.')}</p>
              {linksQuery.isError && <p className="files-dialog-error" role="alert">{t('Share failed')}</p>}
              {linksQuery.isPending && <p className="files-muted" role="status">{t('Loading files…')}</p>}
              {dialogLinks.length > 0 && <ul className="files-link-list">
                {dialogLinks.map(link => {
                  const state = linkState(link);
                  const editing = linkEdit?.id === link.id;
                  const url = linkUrls[link.id];
                  return <li key={link.id} data-state={state} data-expired={state === 'expired' || undefined}>
                    <div className="files-link-row-head">
                      <div>
                        <strong>{linkStateLabel(link, t)}</strong>
                        <span>{t(roleName(link.capability))} · {linkExpirySummary(link, locale, t)}</span>
                      </div>
                      <div className="files-link-actions">
                        {url && state !== 'revoked' && <ProductAction variant="quiet" type="button" disabled={dialogBusy} onClick={() => copyLink(url)}>
                          <Copy size={15} aria-hidden="true" />{t('Copy link')}
                        </ProductAction>}
                        {state !== 'revoked' && <ProductAction variant="quiet" type="button" disabled={dialogBusy} onClick={() => editing ? setLinkEdit(null) : beginEditLink(link)}>
                          <Pencil size={15} aria-hidden="true" />{t(editing ? 'Cancel edit' : 'Edit link')}
                        </ProductAction>}
                        {state !== 'revoked' && <ProductAction variant="quiet" type="button" disabled={dialogBusy} onClick={() => revokeLink(link)}>
                          {t(state === 'active' ? 'Revoke link' : 'Remove link')}
                        </ProductAction>}
                      </div>
                    </div>
                    {editing && <div className="files-link-editor">
                      <FileRole t={t} aria-label={t('Link access')} value={linkEdit.capability} disabled={dialogBusy}
                        onChange={event => setLinkEdit({ ...linkEdit, capability: event.target.value })} />
                      <FileLinkExpiryField id={'files-link-expiry-' + link.id} t={t} locale={locale} busy={dialogBusy}
                        value={linkEdit.expiry} onChange={value => { setLinkError(''); setLinkEdit({ ...linkEdit, expiry: value }); }} />
                      {linkError && <p className="files-dialog-error" role="alert">{linkError}</p>}
                      <ProductAction variant="primary" type="button" busy={dialogBusy} onClick={() => saveLink(link)}>{t('Save link')}</ProductAction>
                    </div>}
                  </li>;
                })}
              </ul>}
              <div className="files-link-create">
                <h4>{t('Create a link')}</h4>
                <div className="files-link-controls">
                  <FileRole t={t} aria-label={t('Link access')} value={linkCapability} disabled={dialogBusy || !linksQuery.isSuccess || linkAtLimit}
                    onChange={event => setLinkCapability(event.target.value)} />
                  <select aria-label={t('Link expiry')} className="v-field" value={linkExpiry} disabled={dialogBusy || !linksQuery.isSuccess || linkAtLimit}
                    onChange={event => { setLinkError(''); if (event.target.value === 'custom' && !linkCustomExpiry) setLinkCustomExpiry(suggestedGrantTime()); setLinkExpiry(event.target.value); }}>
                    {linkExpiryPresets.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
                  </select>
                  <ProductAction variant="secondary" type="button" busy={dialogBusy} disabled={!linksQuery.isSuccess || linkAtLimit || linkCreateInvalid} onClick={createLink}>
                    <Link2 size={16} aria-hidden="true" />{t('Create link')}
                  </ProductAction>
                </div>
                {linkExpiry === 'custom' && <div className="files-link-custom">
                  <label htmlFor="files-link-custom-expiry">{t('Custom date and time')}</label>
                  <input id="files-link-custom-expiry" type="datetime-local" className="v-field" disabled={dialogBusy} value={linkCustomExpiry}
                    {...grantTimeLimits()} onChange={event => { setLinkError(''); setLinkCustomExpiry(event.target.value); }} />
                  {linkCreateInvalid && <p className="files-dialog-error" role="alert">{t('Choose a future time within 365 days.')}</p>}
                </div>}
                {linkError && !linkEdit && <p className="files-dialog-error" role="alert">{linkError}</p>}
                {linkAtLimit && <p className="files-muted" role="status">{t('You can keep up to 5 links on an item. Revoke one first.')}</p>}
                {linkUrl && <div className="files-link-result">
                  <label htmlFor="files-link-url" className="sr-only">{t('Share link')}</label>
                  <input id="files-link-url" readOnly className="v-field" value={linkUrl} onFocus={event => event.target.select()} />
                  <ProductAction variant="primary" type="button" onClick={() => copyLink(linkUrl)}><Copy size={16} aria-hidden="true" />{t('Copy link')}</ProductAction>
                </div>}
              </div>
            </section>
            </>}
            <form className="files-dialog-form files-share-form" onSubmit={submitShare} noValidate>
              {recipientPlan ? <>
                <h3 className="file-share-plan-title" tabIndex={-1} ref={reviewHeading}>{t('Review access')}</h3>
                <p className="files-muted">{t('Everyone listed will get the same role. No email will be sent.')}</p>
                {recipientPlan.expiresAt && <p className="files-muted">
                  {t('Expires {date}', { date: grantTimeLabel(recipientPlan.expiresAt, locale) })}
                </p>}
                {dialog.item.kind === 'folder' && <p className="files-muted">{t('This includes files and folders inside.')}</p>}
                <ul className="file-share-plan" tabIndex={0} aria-label={t('People to add')}>
                  {recipientPlan.emails.map(email => <li key={email}>
                    <bdi>{email}</bdi><span>{t(roleName(recipientPlan.capability))}</span>
                  </li>)}
                </ul>
              </> : <>
                <label htmlFor="files-share-email" className="sr-only">{t('Add people, groups and calendar events')}</label>
                <div className="files-share-row">
                  <input id="files-share-email" type="text" inputMode="email" autoComplete="off" spellCheck={false} autoCapitalize="none"
                    autoFocus className="v-field" placeholder={t('Add people, groups and calendar events')} value={dialogValue} disabled={dialogBusy}
                    aria-invalid={Boolean(dialogError && recipients.error)} aria-describedby={dialogError ? 'file-recipient-error' : 'file-recipient-hint'}
                    onChange={event => { setDialogError(''); setShareStatus(''); setDialogValue(event.target.value); }}
                    onPaste={event => {
                      const text = event.clipboardData.getData('text/plain');
                      if (!/[\r\n]/.test(text)) return;
                      event.preventDefault();
                      const { selectionStart, selectionEnd } = event.currentTarget;
                      setDialogError(''); setShareStatus('');
                      setDialogValue(dialogValue.slice(0, selectionStart) + text.trim().replace(/\r?\n|\r/g, ', ') + dialogValue.slice(selectionEnd));
                    }} required />
                  <FileRole t={t} aria-label={t('Access')} value={dialogCapability} disabled={dialogBusy}
                    onChange={event => setDialogCapability(event.target.value)} />
                </div>
                <p className="files-muted" id="file-recipient-hint">{t('Separate up to 20 email addresses with commas.')}</p>
                {(sharesQuery.data?.canExpireDirectShares || recipientExpiry !== null) &&
                  <FileGrantField id="file-recipient-expiry" t={t} locale={locale} value={recipientExpiry}
                    busy={dialogBusy || !online} onChange={value => { setDialogError(''); setRecipientExpiry(value); }} />}
              </>}
              {dialogError && <p className="files-dialog-error" id="file-recipient-error" ref={recipientAlert} tabIndex={-1} role="alert">{dialogError}</p>}
              <DialogFooter className="files-dialog-actions">
                <ProductAction type="button" variant="quiet" disabled={dialogBusy} onClick={() => {
                  setDialogError('');
                  setDialog(recipientPlan ? { ...dialog, recipientPlan: null } : null);
                }}>{t(recipientPlan ? 'Back' : 'Done')}</ProductAction>
                <ProductAction variant="primary" type="submit" disabled={!dialogValue.trim() || !online} busy={dialogBusy}>
                  {t('Send')}
                </ProductAction>
              </DialogFooter>
            </form>
          </div>
        </>}
        {dialog?.type === 'chat' && <>
          <DialogHeader>
            <DialogTitle>{t('Share in Chat')}</DialogTitle>
            <DialogDescription>{t('Send this item to a conversation in Messages.')} {dialog.item?.name && <bdi>{dialog.item.name}</bdi>}</DialogDescription>
          </DialogHeader>
          <div className="files-share files-chat-share">
            <div className="files-chat-link">
              <label htmlFor="files-chat-link-input">{t('Share link')}</label>
              <div className="files-chat-link-row">
                <input id="files-chat-link-input" readOnly className="v-field" value={chatLink} onFocus={event => event.target.select()} />
                <ProductAction type="button" variant="secondary" disabled={chatBusy} onClick={() => void copyChatLink()}>
                  <Link2 size={16} aria-hidden="true" />{t('Copy link')}
                </ProductAction>
              </div>
            </div>
            {chatItem && !canAttachInChat(chatItem) && <p className="files-muted">{t('Folders and shortcuts are shared as a link without an attachment.')}</p>}
            {!online ? <p className="files-dialog-error" role="alert">{t('Check your connection and try again.')}</p>
              : conversationsQuery.isPending ? <WorkspaceSkeleton label={t('Loading files…')} variant="compact" rows={3} />
              : conversationsQuery.isError ? <div role="alert">
                <p className="files-dialog-error">{t('Conversations could not be loaded.')}</p>
                <ProductAction type="button" variant="secondary" onClick={() => conversationsQuery.refetch()}>{t('Try again')}</ProductAction>
              </div>
              : chatConversations.length === 0 ? <p className="files-muted" role="status">{t('No conversations yet. Start a chat in Messages first.')}</p>
              : <div className="files-chat-conversations">
                <h3 id="files-chat-conversations-title">{t('Choose a conversation')}</h3>
                <ul className="files-share-list files-chat-list" role="listbox" aria-labelledby="files-chat-conversations-title">
                  {chatConversations.map(conversation => {
                    const name = conversationName(conversation, accountId, conversation.kind === 'direct' ? t('Direct message') : t('Group conversation'));
                    const selected = chatConversationId === conversation.id;
                    return <li key={conversation.id}>
                      <button type="button" role="option" aria-selected={selected} className="files-chat-option" disabled={chatBusy}
                        onClick={() => { setChatConversationId(conversation.id); setChatError(''); setChatStatus(''); }}>
                        <MessageSquare size={17} aria-hidden="true" />
                        <span dir="auto">{name}</span>
                        {selected && <Check size={17} aria-hidden="true" />}
                      </button>
                    </li>;
                  })}
                </ul>
              </div>}
            {chatError && <p className="files-dialog-error" role="alert">{chatError}</p>}
            {chatStatus && <p className="files-muted" role="status">{chatStatus}</p>}
          </div>
          <DialogFooter className="files-dialog-actions">
            <ProductAction type="button" variant="quiet" disabled={chatBusy} onClick={() => setDialog(null)}>{t('Close')}</ProductAction>
            <ProductAction type="button" variant="primary" busy={chatBusy} disabled={!online || !chatAllowed || !chatConversationId || conversationsQuery.isPending} onClick={() => void sendToChat()}>{t('Send')}</ProductAction>
          </DialogFooter>
        </>}
        {dialog?.type === 'settings' && <FilesSettingsDialog cachedPreferences={cachedPreferences} t={t} locale={locale} preferences={preferences} onPreferences={updatePreferences}
          preference={preference} displaySettings={displaySettings} updateDisplaySettings={updateDisplaySettings} onClose={() => setDialog(null)} navigate={navigate} onShortcuts={() => openDialog({ type: 'shortcuts' })} />}
        {dialog?.type === 'shortcuts' && <KeyboardShortcutsDialog t={t} onClose={() => setDialog(null)} />}
      </DialogContent>
    </Dialog>
  </div>);
}


import { lazy, Suspense, useLayoutEffect, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown, ArrowUp, ArrowLeft, ArrowRight, ClipboardPaste, Scissors, FolderTree, Home, LockKeyhole, CalendarDays, Check, ChevronDown, ChevronRight, CircleAlert, ClipboardList, Clock, Copy, CornerUpRight, Download, Eye, File, FileImage,
  FileSpreadsheet, FileText, FileUp, FolderInput, FolderKanban, FolderOpen, FolderPlus, HardDrive, History, Info, Keyboard,
  LayoutGrid, Link2, List, ListTodo, Loader2, MessageSquare, MoreHorizontal, NotebookPen, Pencil, Plus, Presentation, RotateCcw,
  Search, Settings, Share2, UserRoundCheck, Shapes, SlidersHorizontal, Star, Trash2, UploadCloud, X, ZoomIn, ZoomOut,
} from 'lucide-react';
import { deviceImportCopy } from '@/lib/deviceImportCopy';
import EmptyArtwork from '@/components/ui/EmptyArtwork';
import { appAccessLost, appForKind, canReadAppWork, nativeLabels, recentAppWork } from '@/lib/recentAppWork';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useSettingsAction } from '@/hooks/useSettingsAction';
import { workspaceFilesCopy } from '@/lib/workspaceFilesCopy';
import { checkedUsage, storagePercent, storageSize } from '@/lib/fileStorage';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import { openedPeriod, suggestionReason } from '@/lib/fileRecency';
import { useFileTransferSound } from '@/hooks/useFileTransferSound';
import { readFilePreferences, cacheFilePreferences } from '@/services/continuityCache';
import { dispatchFileBatch, prepareFileBatch, restartFileBatch } from '@/lib/fileBatch';
import { FileBatchDetail, FileBatchSummary } from '@/components/dashboard/FileBatchResults';
import { fileRecipients, recipientError } from '@/lib/fileRecipients';
import { scopedFileSearch, typeOptions, parseFileSearch, searchPeople } from '@/lib/fileSearch';
import FileAdvancedSearch from '@/components/dashboard/FileAdvancedSearch';
import { grantInstant, grantTimeLabel } from '@/lib/fileGrantExpiry';
import { FileGrantField } from '@/components/dashboard/FileGrantExpiry';
import { AddPoint, CommentPoint, ImageWithPoints, useCommentPoints } from '@/components/dashboard/FileCommentPoints';
import { collectFolderArchive } from '@/lib/workspaceFilesZip';
import { officePreviewType, prepareOfficePreview } from '@/lib/officePreviewClient';
import { SearchField, StateMessage, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import ProductAction from '@/components/ui/ProductAction';
import { WorkspaceAppLogo } from '@/components/dashboard/WorkspaceAppLogos';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import FileDestinationPicker from '@/components/dashboard/FileDestinationPicker';
import FileFolderTree, { FileFolderDialog } from '@/components/dashboard/FileFolderTree';
import FileMoveSuggestion from '@/components/dashboard/FileMoveSuggestion';
import { canMoveFile, moveConsent, rememberDestination, reviewIdentity } from '@/lib/fileMoveReview';
import { canOfferFileShare, hostedFileQuery } from '@/lib/fileStorageScope';
import FileAssignments from '@/components/dashboard/FileAssignments';
import { FileHomeContinuation, FileHomeStart } from '@/components/dashboard/FileHome';
import FileVersionHistory from '@/components/dashboard/FileVersionHistory';
import FileMedia from '@/components/dashboard/FileMedia';
import { FileAccessRequest, FileInformation, FilePeople, FileRequests, FileRole, roleName } from '@/components/dashboard/FileAccess';
import { createDirectoryWriter, droppedFiles, matchingUpload, pickedFiles } from '@/lib/fileTransfers';
import '@/styles/workspace-files.css';
import '@/styles/file-storage.css';

const FilePdf = lazy(() => import('@/components/dashboard/FilePdf'));
const FileOffice = lazy(() => import('@/components/dashboard/FileOffice'));
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const fileLocations = [
  ['home', 'Home', Home], ['my', 'My files', FolderOpen], ['shared', 'Shared with me', Share2],
  ['requests', 'Access requests', UserRoundCheck],
  ['recent', 'Recent', Clock], ['starred', 'Starred', Star], ['trash', 'Trash', Trash2], ['storage', 'Storage', HardDrive],
];
const views = fileLocations.map(([key]) => key);
const sorts = ['name', 'updated', 'size', 'relevance'];
const dates = ['any', 'today', 'yesterday', '7days', '30days', '90days', 'year', 'custom'];
const owners = ['any', 'me', 'others'];
const dateOptions = [['any', 'Any time'], ['today', 'Today'], ['yesterday', 'Yesterday'], ['7days', 'Last 7 days'], ['30days', 'Last 30 days'], ['90days', 'Last 90 days'], ['year', 'This year']];
const ownerOptions = [['any', 'Owned by anyone'], ['me', 'Owned by me'], ['others', 'Owned by others']];
const sortOptions = [['name', 'Name'], ['updated', 'Last modified'], ['size', 'Size']];
const searchTypes = typeOptions.map(([id]) => id);
const quickFilters = [['folder', 'Folders'], ['document', 'Documents'], ['image', 'Images'], ['pdf', 'PDFs'], ['sheet', 'Spreadsheets']];
const folderColorOptions = [null, 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'gray'];
const colorLabels = { red: 'Red', orange: 'Orange', yellow: 'Yellow', green: 'Green', teal: 'Teal', blue: 'Blue', purple: 'Purple', pink: 'Pink', gray: 'Gray' };
const linkExpiryOptions = [['never', null], ['24', 24], ['168', 168], ['720', 720]];
const nativeRoutes = { document: '/dashboard/documents', note: '/dashboard/notes', sheet: '/dashboard/sheets', slide: '/dashboard/slides', form: '/dashboard/forms', canvas: '/dashboard/canvas', project: '/dashboard/projects', tasklist: '/dashboard/tasks' };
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
  const kind = typeLabel(item, t);
  return `${kind} · ${formatDate(item.updatedAt, locale)}`;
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
  return item.mimeType.split('/').pop()?.toUpperCase() || t('File');
}
function triggerDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = fileName; document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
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

function FilterMenu({ label, value, options, onChange, t }) {
  const current = options.find(option => option[0] === value) || options[0];
  return <DropdownMenu modal={false}>
    <DropdownMenuTrigger asChild>
      <button type="button" className="files-filter-chip" data-active={value !== options[0][0] || undefined} aria-label={`${t(current[1])}, ${label}`}>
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

function FolderColorMenu({ item, onChange, t }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef(null);
  return <DropdownMenuSub open={open} onOpenChange={setOpen}>
    <DropdownMenuSubTrigger ref={trigger} className="files-action-subtrigger"><span className="files-color-dot" data-color={item.color || 'default'} aria-hidden="true" />{t('Folder color')}</DropdownMenuSubTrigger>
    <DropdownMenuSubContent className="files-action-menu files-color-menu" onEscapeKeyDown={event => {
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    }}>
      <DropdownMenuLabel className="files-action-menu-label">{t('Folder color')}</DropdownMenuLabel>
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
  hostedFiles, detail, query, preview, tab, onTab, onClose, onRename, onShare, onTrash, onRestore, onDelete, onDownload, onPreview, onOpenItem, onStar,
  onManageVersions, onDuplicate, client, drafts, feedback, onSaved, onLocation, selectedId, t, locale, online,
}) {
  const item = !query.isError && detail?.item;
  const aside = useRef(null);
  useBrowserLayoutEffect(() => {
    const node = aside.current;
    const page = node.closest('.v-files-page');
    const covered = [...page.querySelectorAll(':scope > .files-header, :scope > .files-rail, :scope > .files-canvas')];
    const narrow = window.matchMedia('(max-width: 1099px)');
    const update = () => {
      for (const el of covered) el.inert = narrow.matches;
      if (narrow.matches && !node.contains(document.activeElement)) node.querySelector('.files-inspector-head button')?.focus({ preventScroll: true });
    };
    update();
    narrow.addEventListener('change', update);
    if (document.activeElement === document.body || document.activeElement?.closest('.files-row')) {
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
    <button type="button" className="files-inspector-backdrop" tabIndex={-1} aria-hidden="true" onClick={onClose} />
    <aside ref={aside} className="files-inspector" aria-label={item ? `${t('Details')} — ${item.name}` : t('Details')}>
      <header className="files-inspector-head">
        <div className="files-inspector-title">
          <span className="files-glyph" data-kind={item?.kind || 'file'} data-preview={item?.previewKind || 'none'} data-color={item?.color || undefined} aria-hidden="true"><Icon size={20} strokeWidth={1.75} /></span>
          <div>
            <strong dir="auto">{item?.name || (online && query.isPending ? t('Loading files…') : t('Details'))}</strong>
            {item && <span>{item.kind === 'folder' ? t('Folder') : formatBytes(item.sizeBytes, locale)}</span>}
          </div>
        </div>
        <button type="button" className="files-icon-button" aria-label={t('Close')} onClick={onClose}><X size={19} aria-hidden="true" /></button>
      </header>
      {item && <div className="files-inspector-tabs" onKeyDown={tabKey} role="tablist" aria-label={t('Details')}>
        <button type="button" role="tab" id="file-tab-details" aria-controls="file-panel-details" tabIndex={tab === 'details' ? 0 : -1} aria-selected={tab === 'details'} className="files-inspector-tab" onClick={() => onTab('details')}>{t('Details')}</button>
        <button type="button" role="tab" id="file-tab-activity" aria-controls="file-panel-activity" tabIndex={tab === 'activity' ? 0 : -1} aria-selected={tab === 'activity'} className="files-inspector-tab" onClick={() => onTab('activity')}>{t('Activity')}</button>
      </div>}
      {item && <div hidden role="tabpanel" id={tab === 'details' ? 'file-panel-activity' : 'file-panel-details'} />}
      {!online && <div className="files-inspector-state" role="status">
        <CircleAlert size={22} aria-hidden="true" />
        <p>{t('Reconnect to load your files.')}</p>
        {feedback.has(selectedId) && <p>{t('Reopen Preview when you reconnect to continue your comment.')}</p>}
        {drafts.has(selectedId) && <p>{t('Your unsaved description is kept in this tab while File is open.')}</p>}
      </div>}
      {online && query.isError && <div className="files-inspector-state" role="alert">
        <CircleAlert size={22} aria-hidden="true" /><p>{t('This item is no longer available.')}</p>
        {query.error?.code === 'file_unavailable' && online && <FileAccessRequest key={selectedId} id={selectedId} client={client} t={t} online={online} />}
        <ProductAction variant="quiet" onClick={() => query.refetch()}>{t('Try again')}</ProductAction>
      </div>}
      {online && query.isPending && <div className="files-inspector-state" role="status"><p>{t('Loading files…')}</p></div>}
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
          <div className="files-inspector-actions">
            {item.kind === 'folder' && <ProductAction variant="primary" onClick={() => onOpenItem(item)}>{t('Open folder')}</ProductAction>}
            {item.kind === 'file' && <ProductAction variant="primary" onClick={() => onDownload(item)}><Download size={16} aria-hidden="true" />{t('Download')}</ProductAction>}
            {!['file', 'folder', 'shortcut'].includes(item.kind) && <ProductAction variant="primary" onClick={() => onOpenItem(item)}>{t('Open')}</ProductAction>}
            {item.kind === 'shortcut' && <ProductAction variant="primary" onClick={() => onOpenItem(item)}>{t('Open')}</ProductAction>}
            {item.kind === 'file' && <ProductAction className="files-preview-open" variant="secondary" disabled={!online || preview.loading || Boolean(preview.error) || !preview.kind} onClick={() => onPreview(item)}><Eye size={16} aria-hidden="true" />{t('Preview')}</ProductAction>}
            {detail.capabilities.share && <ProductAction onClick={() => onShare(item)}><Share2 size={16} aria-hidden="true" />{t('Share')}</ProductAction>}
            {detail.capabilities.edit && <ProductAction variant="quiet" onClick={() => onRename(item)}><Pencil size={16} aria-hidden="true" />{t('Rename')}</ProductAction>}
            {detail.capabilities.duplicate && <ProductAction variant="quiet" onClick={() => onDuplicate(item)}><Copy size={16} aria-hidden="true" />{t('Make a copy')}</ProductAction>}
            {!item.trashedAt && <ProductAction variant="quiet" onClick={() => onStar(item)}><Star size={16} fill={item.starred ? 'currentColor' : 'none'} aria-hidden="true" />{t(item.starred ? 'Remove star' : 'Star')}</ProductAction>}
            {detail.capabilities.trash && <ProductAction variant="quiet" onClick={() => onTrash(item)}><Trash2 size={16} aria-hidden="true" />{t('Move to trash')}</ProductAction>}
            {detail.capabilities.restore && <ProductAction variant="quiet" onClick={() => onRestore(item)}><RotateCcw size={16} aria-hidden="true" />{t('Restore')}</ProductAction>}
            {detail.capabilities.deleteForever && <ProductAction variant="quiet" onClick={() => onDelete(item)}><Trash2 size={16} aria-hidden="true" />{t('Delete forever')}</ProductAction>}
          </div>
          <FileInformation client={client} drafts={drafts} detail={detail} key={item.id} onSaved={onSaved} onLocation={onLocation} t={t} locale={locale} online={online} />
          {hostedFiles && <FileAssignments item={item} client={client} t={t} online={online} />}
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

            </dl>
          </section>
          {detail.capabilities.history && item.kind === 'file' && <section className="files-versions-preview" aria-labelledby="files-versions-preview-title">
            <h3 id="files-versions-preview-title"><History size={16} aria-hidden="true" />{t('Version history')}</h3>
            <p className="files-muted">{versions.length ? `${t('Current')}: ${t('Version {number}', { number: item.revision })}` : t('There are no versions yet.')}</p>
            <ProductAction variant="secondary" onClick={() => onManageVersions(item)}><History size={16} aria-hidden="true" />{t('Manage versions')}</ProductAction>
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

function PreviewViewer({
  item, detail, preview, commentsQuery, feedback, commentBusy, onComment, onResolve, onClose, onDownload, onShare,
  t, locale, accountId, online, previous, next, onStep,
}) {
  const [zoom, setZoom] = useState(1);
  const [message, setMessage] = useState(() => feedback.get(item.id) || { text: '', replyId: null });
  const { text: commentValue, replyId, anchor } = message;
  function updateMessage(text, target, point = null) {
    const next = { text, replyId: target, anchor: point };
    if (text || target || point) feedback.set(item.id, next);
    else feedback.delete(item.id);
    setMessage(next);
  }
  const setReplyId = target => updateMessage(commentValue, target);
  const setCommentValue = text => updateMessage(text, replyId, anchor);
  const [feedbackError, setFeedbackError] = useState(false);
  useEffect(() => { if (!detail?.capabilities?.comment) updateMessage('', null); }, [detail?.capabilities?.comment]);
  const composer = useRef(null);
  const closeRef = useRef(null);
  useEffect(() => { setZoom(1); closeRef.current?.focus(); }, [item?.id]);
  const comments = !commentsQuery?.isError && online ? commentsQuery?.data?.comments || [] : [];
  const canComment = Boolean(detail?.capabilities?.comment && online);
  const media = ['audio', 'video'].includes(preview.kind);
  const replyTo = comments.find(comment => comment.id === replyId);
  const readyToPin = canComment && commentsQuery.isSuccess && commentsQuery.data?.itemId === item.id
    && commentsQuery.data.anchorRevision === item.revision;
  const review = useCommentPoints({
    kind: preview.kind, revision: item.revision, comments, draft: anchor, t,
    enabled: readyToPin && !commentBusy && !replyId,
    onPlace(point) {
      updateMessage(commentValue, null, point);
      setFeedbackError(false);
      composer.current?.focus({ preventScroll: true });
      requestAnimationFrame(showComposer);
    },
  });
  const stalePoint = Boolean(anchor && anchor.revision !== item.revision);
  const blockPoint = review.placing || Boolean(anchor && (!readyToPin || stalePoint));
  function showComposer() {
    const field = composer.current;
    if (field && window.matchMedia('(max-width: 900px), (max-height: 520px)').matches) {
      field.form?.scrollIntoView({ block: 'end', behavior: 'instant' });
    }
  }
  function replyToComment(comment) {
    setReplyId(comment.id);
    composer.current?.focus({ preventScroll: true });
    requestAnimationFrame(showComposer);
  }
  const commentBody = comment => <>
    <header><strong>{comment.authorUid === accountId ? t('You') : t('Collaborator')}</strong><time dateTime={comment.createdAt}>{formatDate(comment.createdAt, locale, true)}</time></header>
    {comment.anchor && <CommentPoint review={review} anchor={comment.anchor} id={comment.id} />}
    <p dir="auto">{comment.body}</p>
  </>;
  useEffect(() => {
    const node = closeRef.current?.closest('[role="dialog"]');
    if (!node) return undefined;
    function navigatePreview(event) {
      if (event.key === 'Tab') {
        const buttons = [...node.querySelectorAll('button:enabled,textarea:enabled,select:enabled,[tabindex="0"],iframe,video,audio')].filter(el => el.getClientRects().length);
        const from = event.shiftKey ? buttons[0] : buttons.at(-1);
        if (event.target === from) {
          event.preventDefault();
          (event.shiftKey ? buttons.at(-1) : buttons[0])?.focus();
        }
      }
      if (event.target.closest('textarea,video,audio,input,select,.file-office,.file-media,[data-file-point-control]')) return;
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
        {detail?.capabilities?.share && item && <button type="button" className="files-viewer-button" aria-label={t('Share')} onClick={() => onShare(item)}><Share2 size={18} aria-hidden="true" /></button>}
      </div>
      <button ref={closeRef} type="button" className="files-viewer-button files-viewer-close" aria-label={t('Close preview')} onClick={onClose}><X size={21} aria-hidden="true" /></button>
    </header>
    <div className="files-viewer-body">
      <section className="files-viewer-stage" aria-label={t('Preview')}>
        {preview.loading && <div className="files-viewer-placeholder" role="status"><Loader2 size={26} className="files-spin" aria-hidden="true" /><span>{t('Loading files…')}</span></div>}
        {preview.error && <div className="files-viewer-placeholder"><FileText size={36} aria-hidden="true" /><strong>{preview.error}</strong><span>{t('Download to view this file.')}</span></div>}
        {!preview.loading && !preview.error && preview.kind === 'text' && <pre className="files-viewer-text" style={{ fontSize: `${Math.round(14 * zoom)}px` }} tabIndex={0}>{preview.text}</pre>}
        {media && preview.blob &&
          <FileMedia key={preview.key + item.capability} file={preview.blob} kind={preview.kind} name={item.name} locale={locale} t={t} />}
        {!preview.loading && !preview.error && preview.kind === 'image' && preview.url && <ImageWithPoints
          key={preview.key} review={review} src={preview.url} name={item?.name || ''} zoom={zoom} />}
        {!preview.loading && !preview.error && preview.kind === 'pdf' && preview.blob && <Suspense fallback={<p role="status">{t('Loading files…')}</p>}>
          <FilePdf key={preview.key} file={preview.blob} name={item.name} t={t} zoom={zoom} review={review} />
        </Suspense>}
        {preview.kind === 'office' && <Suspense fallback={<p role="status">{t('Loading files…')}</p>}>
          <FileOffice key={preview.key} document={preview.document} name={item.name} t={t} locale={locale} zoom={zoom} />
        </Suspense>}
        {!preview.loading && !preview.error && !preview.kind && <div className="files-viewer-placeholder"><FileText size={36} aria-hidden="true" /><strong>{t('Preview unavailable')}</strong><span>{t('Download to view this file.')}</span></div>}
      </section>
      {item?.kind === 'file' && <aside className="files-viewer-comments" aria-label={t('Comments')}>
        <header><h2>{t('Comments')}</h2><span>{t('Anyone with access can view comments.')}</span>
          <AddPoint review={review} />
        </header>
        <div className="files-viewer-comment-list">
          {commentsQuery?.isPending && <WorkspaceSkeleton label={t('Loading files…')} variant="compact" rows={3} />}
          {commentsQuery?.isError && <p className="files-dialog-error" role="alert">{t('Comments could not be loaded.')}</p>}
          {!commentsQuery?.isPending && !commentsQuery?.isError && comments.length === 0 && <p className="files-muted">{t(canComment ? 'No comments yet. Start the conversation.' : 'View only')}</p>}
          {comments.filter(comment => !comment.parentId).map(comment => <article key={comment.id} className="files-viewer-comment"
            id={'file-comment-' + comment.id} tabIndex={-1} data-highlight={review.selection?.id === comment.id || undefined}>
            {commentBody(comment)}
            {comments.filter(row => row.parentId === comment.id).map(reply => <div key={reply.id} className="file-reply">{commentBody(reply)}</div>)}
            <div className="file-discussion-actions">
              {comment.resolvedBy && <span>{t('Resolved')}</span>}
              {canComment && !comment.resolvedBy && <button type="button" disabled={commentBusy || Boolean(anchor) || review.placing} onClick={() => replyToComment(comment)}>{t('Reply')}</button>}
              {canComment && (detail.capabilities.edit || comment.authorUid === accountId) &&
                <button type="button" disabled={commentBusy} onClick={async () => setFeedbackError(!await onResolve(comment))}>
                  {t(comment.resolvedBy ? 'Reopen' : 'Resolve')}
                </button>}
            </div>
          </article>)}
        </div>
        {feedbackError && <p className="files-dialog-error" role="alert">{t('Your changes could not be saved. Try again.')}</p>}
        {canComment && <form className="files-viewer-comment-form" onSubmit={async event => {
          event.preventDefault();
          if (commentBusy || blockPoint || !commentValue.trim() || !online || (replyId && (!replyTo || replyTo.resolvedBy))) return;
          const saved = await onComment(replyId, commentValue, anchor);
          setFeedbackError(!saved);
          if (saved) updateMessage('', null);
        }}>
          {anchor && <CommentPoint review={review} anchor={anchor} remove={() => updateMessage(commentValue, null)} />}
          {stalePoint && <p role="alert" className="files-dialog-error">{t('The file changed. Pick a new point or remove the location.')}</p>}
          {replyId && <div className="file-reply-context">
            <span>{replyTo?.resolvedBy ? t('Resolved') : t('Reply')} · {replyTo?.body}</span>
            <button type="button" onClick={() => setReplyId(null)} aria-label={t('Cancel reply')}><X size={16} aria-hidden="true" /></button>
          </div>}
          <label htmlFor="files-viewer-comment" className="sr-only">{t('Add a comment…')}</label>
          <textarea ref={composer} onFocus={showComposer} id="files-viewer-comment" rows={3} maxLength={2000} value={commentValue} disabled={commentBusy}
            onChange={event => setCommentValue(event.target.value)} placeholder={t('Add a comment…')} />
          <div className="files-viewer-comment-actions">
            <ProductAction variant="quiet" type="button" disabled={commentBusy || (!commentValue && !anchor)} onClick={() => updateMessage('', null)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit" disabled={blockPoint || !commentValue.trim() || !online || Boolean(replyId && (!replyTo || replyTo.resolvedBy))} busy={commentBusy}>{commentBusy ? t('Posting…') : t('Comment')}</ProductAction>
          </div>
        </form>}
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
    ['Cut', 'Ctrl / ⌘ + X'], ['Copy', 'Ctrl / ⌘ + C'], ['Paste', 'Ctrl / ⌘ + V'], ['Move selected items', 'M'], ['Rename item', 'F2'], ['Move to trash', 'Delete'], ['Upload file', 'Ctrl / ⌘ + U'], ['Search files', 'Ctrl / ⌘ + F'],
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
      <DialogTitle>{t('Files settings')}</DialogTitle>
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
      <section className="files-settings-group" aria-labelledby="files-settings-preview-title">
        <h3 id="files-settings-preview-title">{t('Show preview cards')}</h3>
        <label className="files-settings-check">
          <input type="checkbox" checked={preferences.previewCards} onChange={event => updateLocal({ previewCards: event.target.checked })} />
          <span>{t('Show file previews in grid view.')}</span>
        </label>
        <label className="files-settings-check">
          <input type="checkbox" checked={preferences.foldersFirst} onChange={event => updateLocal({ foldersFirst: event.target.checked })} />
          <span>{t('Show folders first')}</span>
        </label>
        <label className="files-settings-check">
          <input type="checkbox" checked={preferences.fullPdf} onChange={event => updateLocal({ fullPdf: event.target.checked })} />
          <span>{t('Open PDFs in full preview')}</span>
        </label>
        <label className="files-settings-check">
          <input type="checkbox" checked={preferences.rememberSearches} onChange={event => updateLocal({ rememberSearches: event.target.checked })} />
          <span>{t('Keep recent searches while this tab is open')}</span>
        </label>
        <label className="files-settings-check">
          <input type="checkbox" checked={preferences.transferSounds} onChange={event => updateLocal({ transferSounds: event.target.checked })} />
          <span>{t('Play a sound when an upload or download is ready')}</span>
        </label>
      </section>
      <section className="files-settings-group" aria-labelledby="file-suggestions-title">
        <h3 id="file-suggestions-title">{t('Suggestions')}</h3>
        <label className="files-settings-check">
          <input type="checkbox" checked={preferences.suggestFiles} onChange={event => updateLocal({ suggestFiles: event.target.checked })} />
          <span>{t('Group folders and files as suggestions on File Home')}</span>
        </label>
        <label className="files-settings-check">
          <input type="checkbox" checked={preferences.suggestNames} onChange={event => updateLocal({ suggestNames: event.target.checked })} />
          <span>{t('Look up matching names as I type')}</span>
        </label>
        <p className="files-muted">{t('Turn off name suggestions to send searches only when you submit them.')}</p>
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
        <ProductAction variant="quiet" type="button" onClick={() => { onClose(); navigate('/dashboard/support'); }}><MessageSquare size={16} aria-hidden="true" />{t('Help & feedback')}</ProductAction>
      </div>
    </div>
    <DialogFooter className="files-dialog-actions">
      <ProductAction variant="primary" type="button" onClick={onClose}>{t('Done')}</ProductAction>
    </DialogFooter>
  </>;
}

const DeviceImport = lazy(() => import('@/components/dashboard/DeviceImport'));

function ImportAppWork({ appsClient, accountId, workspaceId, locale, t }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const copy = deviceImportCopy(locale);
  const client = useMemo(() => ({ ...appsClient, accountId, workspaceId }), [appsClient, accountId, workspaceId]);
  return <>
    <ProductAction variant="primary" onClick={() => setOpen(true)} aria-haspopup="dialog">
      <FileUp size={17} aria-hidden="true" />{copy.action}
    </ProductAction>
    <Dialog open={open} onOpenChange={next => { if (!busy) setOpen(next); }}>
      <DialogContent className="files-dialog" lang={locale} closeDisabled={busy}>
        <DialogHeader><DialogTitle>{copy.files}</DialogTitle><DialogDescription>{copy.destination}</DialogDescription></DialogHeader>
        {open && <Suspense fallback={<p role="status">{t('Loading files…')}</p>}>
          <DeviceImport app="files" locale={locale} client={client} queryRoot={['account', accountId, 'workspace-apps', workspaceId]} onBusyChange={setBusy} />
        </Suspense>}
        <DialogFooter className="files-dialog-actions">
          <ProductAction disabled={busy} variant="quiet" onClick={() => setOpen(false)}>{t('Close')}</ProductAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}

// Keep the disclosure independent of File's search, suggestions and URL. On
// this computer the library reader mounts only after an explicit search.
function FileAppFinder({ children, recovery, retry, retrying, ...props }) {
  const { t, ownedOnly } = props;
  const [expanded, setExpanded] = useState(false);
  const trigger = useRef(null);
  function collapse() {
    setExpanded(false);
    trigger.current?.focus();
  }
  const active = Boolean(recovery) || expanded;
  return <section className="files-app-work" aria-labelledby="files-app-work-title">
    {recovery ? <>
      {recovery.isSuccess && <div className="files-storage-note">
        <HardDrive size={19} aria-hidden="true" />
        <p>{t(recovery.data.items.some(item => !ownedOnly || !item.shared)
          ? 'Uploads and folders are unavailable. You can still open work saved in your apps.'
          : 'Uploads and folders are unavailable. You can import a text file or spreadsheet as an editable copy.')}</p>
        <ProductAction variant="quiet" onClick={() => void retry()} busy={retrying}>{t('Try again')}</ProductAction>
      </div>}
      <h2 className="files-section-title" id="files-app-work-title">{t('Find in apps')}</h2>
    </> : <div className="files-work-heading">
      {children}
      <ProductAction variant="quiet" id="files-app-work-title" aria-expanded={expanded} ref={trigger}
        aria-controls="files-app-finder" onClick={() => setExpanded(!expanded)}>
        <Search size={16} aria-hidden="true" />{t('Find in apps')}<ChevronDown size={15} aria-hidden="true" />
      </ProductAction>
    </div>}
    <div id="files-app-finder" hidden={!active}>
      {active && <AppFinderSearch {...props} recovery={recovery} collapse={recovery ? null : collapse} />}
    </div>
  </section>;
}

function AppFinderSearch({ ownedOnly, recovery, collapse, t, locale, ...props }) {
  const [filter, setFilter] = useState('');
  const [kind, setKind] = useState('');
  const input = useRef(null);
  const root = useRef(null);
  const term = filter.trim().normalize('NFKC').toLocaleLowerCase(locale);
  const autoFocus = Boolean(collapse);
  useEffect(() => { if (autoFocus) input.current?.focus(); }, [autoFocus]);
  function search(value, appKind = '') {
    setFilter(value);
    setKind(appKind);
  }
  function keyDown(event) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (filter) { search(''); input.current?.focus(); }
      else collapse?.();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const stops = [input.current, ...root.current.querySelectorAll('.files-work-list button, .files-work-apps button')];
      const index = stops.indexOf(event.target);
      const next = stops[index + (event.key === 'ArrowDown' ? 1 : -1)];
      if (index >= 0 && next) { event.preventDefault(); next.focus(); }
    }
  }
  return <div ref={root} className="files-work-search" onKeyDown={keyDown}>
    <SearchField inputRef={input} value={filter} label={t('Search by title or app')}
      clearLabel={t('Clear search')} onValueChange={search}
      inputProps={{ maxLength: 120, spellCheck: false, autoCorrect: 'off', autoCapitalize: 'none' }} />
    {!term && <div className="files-work-apps" role="group" aria-label={t('Find in apps')}>
      {Object.entries(appForKind).map(([key, app]) => <button type="button" key={key}
        onClick={() => { search(t(nativeLabels[key]), key); input.current?.focus(); }}>
        <WorkspaceAppLogo app={app} />{t(nativeLabels[key])}
      </button>)}
    </div>}
    {(term || recovery) && <AppFinderMatches {...props} ownedOnly={ownedOnly} recovery={recovery}
      t={t} locale={locale} term={term} kind={kind} />}
  </div>;
}

function AppFinderMatches({ appsClient, queryRoot, ownedOnly, recovery, onOpen, term, kind, locale, t }) {
  const [limit, setLimit] = useState(12);
  useEffect(() => { setLimit(12); }, [term, kind]);
  // Read only authorized library metadata. A title is never a remote query,
  // cache key, analytics event or persistent recent search.
  const libraries = useQuery({
    queryKey: [...queryRoot, 'find-in-apps', ownedOnly],
    queryFn: ({ signal }) => recentAppWork(appsClient, signal, { reportLimits: true }),
    enabled: !recovery, retry: false, staleTime: 0, gcTime: 0,
    refetchOnWindowFocus: 'always',
  });
  const result = recovery || libraries;
  if (result.isError) return <StateMessage tone="error" icon={CircleAlert} title={t('Files could not be loaded.')}
    detail={appAccessLost(result.error) ? t('Check that you’re in the right workspace and still have access.')
      : result.error?.status === 429 ? t('Too many requests. Wait a moment and try again.') : t('Check your connection and try again.')}>
    <ProductAction onClick={() => void result.refetch()} busy={result.isRefetching}>{t('Try again')}</ProductAction>
    <ProductAction variant="quiet" to="/dashboard/support">{t('Help & feedback')}</ProductAction>
  </StateMessage>;
  if (!result.isSuccess || result.isFetching || result.isPaused) return <p role="status" className="files-muted">{t('Loading files…')}</p>;
  const items = result.data.items.filter(item => !ownedOnly || !item.shared);
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  const appName = item => t(nativeLabels[item.kind]);
  const matches = !term ? [] : items.filter(item => kind ? item.kind === kind :
    [item.name, appName(item), nativeLabels[item.kind]].some(label => label.normalize('NFKC').toLocaleLowerCase(locale).includes(term)))
    .sort((a, b) => collator.compare(appName(a), appName(b)) || collator.compare(a.name, b.name));
  const limits = new Map();
  if (term) for (const key of kind ? [kind] : Object.keys(appForKind)) {
    const count = result.data.searchLimits?.[key];
    if (!count) continue;
    if (!limits.has(count)) limits.set(count, []);
    limits.get(count).push(t(nativeLabels[key]));
  }
  return <>
    {[...limits].map(([count, labels]) => <p key={count} className="files-muted" role="status">
      {t(labels.length === 1 ? 'Search covers the latest {count} items in {apps}.'
        : 'Search covers the latest {count} items per app in {apps}.', {
        count: new Intl.NumberFormat(locale).format(count), apps: new Intl.ListFormat(locale).format(labels),
      })}
    </p>)}
    {result.data.partial && <div className="files-work-partial">
      <p className="files-muted" role="status">{t('Some apps could not be checked. Try again to refresh the list.')}</p>
      <ProductAction variant="quiet" onClick={() => void result.refetch()}>{t('Try again')}</ProductAction>
    </div>}
    {!!matches.length && <>
      <span className="sr-only" role="status">{t('Results ({count})', { count: new Intl.NumberFormat(locale).format(matches.length) })}</span>
      <div className="files-work-columns" aria-hidden="true">
        <span>{t('Name')}</span><span>{t('App')}</span><span>{t('Date modified')}</span>
      </div>
      <ul className="files-work-list" aria-label={t('Find in apps')}>
        {matches.slice(0, limit).map(item => <li key={item.id}>
          <button type="button" onClick={() => onOpen(item)}>
            <WorkspaceAppLogo app={item.app} />
            <strong dir="auto">{item.name}</strong>
            <span>{appName(item)}{item.shared && ' · ' + t('Shared with me')}</span>
            <time dateTime={item.updatedAt}>{formatDate(item.updatedAt, locale)}</time>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </li>)}
      </ul>
      {matches.length > limit && <ProductAction variant="quiet" onClick={() => setLimit(n => n + 12)}>{t('Show more')}</ProductAction>}
    </>}
    {term && !matches.length && <p role="status" className="files-muted">
      {t(limits.size || result.data.partial ? 'No matches in the items checked.' : 'No matching items.')}
    </p>}
    {!term && recovery && !items.length && !result.data.partial && <div className="files-work-empty">
      <EmptyArtwork kind="project" />
      <p>{t('Work you save in Visionary apps appears here.')}</p>
      <ProductAction variant="primary" to="/dashboard/documents">{t('Open Documents')}</ProductAction>
    </div>}
  </>;
}

export default function WorkspaceFiles() {
  const workspaceScope = useWorkspace();
  const { ctx, preference, displaySettings, updateDisplaySettings } = workspaceScope;
  const { account } = useAuth();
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
  const sort = params.get('sort') === 'relevance' && !search ? 'name' : sorts.includes(params.get('sort'))
    ? params.get('sort') : (view === 'home' || view === 'recent' || view === 'trash') ? 'updated' : 'name';
  const direction = ['asc', 'desc'].includes(params.get('direction')) ? params.get('direction') : sort === 'name' ? 'asc' : 'desc';
  const searchScope = params.get('scope') === 'name' ? 'name' : 'all';
  const date = dates.includes(params.get('date')) ? params.get('date') : 'any';
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const timeZone = date !== 'any' || params.has('from') || params.has('to') ? zone : undefined;
  const fromDate = dateInputValue(params.get('from') || '');
  const toDate = dateInputValue(params.get('to') || '');
  const owner = owners.includes(params.get('owner')) ? params.get('owner') : 'any';
  const display = params.get('display') === 'grid' ? 'grid' : 'list';
  const linkToken = params.get('link') || '';
  const [searchInput, setSearchInput] = useState(search);
  const [advancedSearch, setAdvancedSearch] = useState(null);
  const [operatorError, setOperatorError] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [searchPanelOpen, setSearchPanelOpen] = useState(false);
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
  const [openingLink, setOpeningLink] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [batchReport, setBatchReport] = useState(null);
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
  useEffect(() => {
    const surface = fileSurface.current;
    // Suppress only the compatibility mouse events generated on release of a
    // completed hold. Their default focus change dismisses an open menu.
    const finishHold = event => {
      if (heldRow.current?.contains(event.target) && event.cancelable) event.preventDefault();
      heldRow.current = null;
    };
    surface.addEventListener('touchend', finishHold, { passive: false });
    return () => surface.removeEventListener('touchend', finishHold);
  }, []);
  const [staged, setStaged] = useState(null);
  const pasting = useRef(null);
  const dragged = useRef(null);
  const range = useRef(null);
  const copyAttempt = useRef(null);
  const moveAttempt = useRef(null);
  const [recentDestinations, setRecentDestinations] = useState([]);
  const [rowMenu, setRowMenu] = useState(null);
  const escapeRow = useRef(null);
  const versionInput = useRef(null);
  const versionTarget = useRef(null);
  const [dragOver, setDragOver] = useState(false);
  const [previewData, setPreviewData] = useState({ loading: false, error: null, kind: null, url: null, text: null });
  const [viewerOpen, setViewerOpen] = useState(false);
  const [commentBusy, setCommentBusy] = useState(false);
  const [inspectorTab, setInspectorTab] = useState('details');
  const [downloads, setDownloads] = useState([]);
  const downloadsRef = useRef(new Map());
  const [dateDraft, setDateDraft] = useState({ from: '', to: '' });
  const [activeIndex, setActiveIndex] = useState(-1);
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(false);
  const rowRefs = useRef(new Map());
  const requestOrigin = useRef(null);
  const keyboardFocusRef = useRef(false);

  const currentBatch = batchReport && batchReport.accountId === accountId && batchReport.workspaceId === workspaceId
    ? batchReport : null;
  useEffect(() => {
    range.current = null;
    requestOrigin.current = null;
    moveAttempt.current = null;
    setRecentDestinations([]);
    setBatchReport(null);
    setBulkBusy(false);
    dialogTrigger.current = null;
    escapeRow.current = null;
    setRowMenu(null);
    dragged.current = null;
    setStaged(null);
    setRecentSearches([]);
    setSearchInput('');
    setOperatorError('');
    setAdvancedSearch(null);
    setSearchPanelOpen(false);
    setNotice(null);
    setDialog(null);
    setUploads([]);
    setDownloads([]);
    return () => {
      bulkRequest.current?.abort();
      bulkRequest.current = null;
      pasting.current?.abort();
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
  const feedback = useMemo(() => new Map(), [accountId, workspaceId]);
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

  const listView = view === 'storage' || ((search || advanced) && view === 'my' && !folderId && !recursive) ? 'home' : view;
  const sharedFolder = view === 'shared' && Boolean(folderId);
  const listQuery = useInfiniteQuery({
    queryKey: [...queryRoot, 'list', listView, folderId, peopleKey, params.get('q'), params.get('title'), recursive, starredOnly, type, sort, direction, searchScope, date, owner, fromDate, toDate, timeZone, preferences.foldersFirst],
    enabled: Boolean(accountId && workspaceId && online && !linkToken && !expiredSearch && view !== 'storage'),
    retry: false,
    staleTime: 0, gcTime: 0,
    refetchOnWindowFocus: query => query.state.error?.code !== 'files_unavailable',
    refetchInterval: query => query.state.error?.code === 'files_unavailable' ? false : ['shared', 'requests'].includes(listView) ? 5000 : 20000,
    initialPageParam: null,
    queryFn: ({ signal, pageParam }) => client.list({
      view: listView,
      parentId: ['my', 'home', 'shared'].includes(listView) ? folderId : null,
      q: search, title: titleTerm, people, recursive, starred: starredOnly,
      type,
      sort, direction, scope: searchScope, date, owner, timeZone, folders: preferences.foldersFirst ? 'first' : 'mixed',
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
    if (!preferences.suggestNames || !online || !searchPanelOpen || q.length < 2 || q.length > 100 || /[:@"]/u.test(q)) return undefined;
    const timer = setTimeout(() => setSuggestionText(q), 240);
    return () => clearTimeout(timer);
  }, [searchInput, searchPanelOpen, online, accountId, workspaceId, preferences.suggestNames]);
  const suggestView = view === 'my' && !folderId && !recursive ? 'home' : view;
  const matches = useQuery({
    queryKey: [...queryRoot, 'suggest', suggestView, folderId, peopleKey, params.get('title'), recursive, starredOnly, suggestionText, type, owner, date, fromDate, toDate, timeZone],
    enabled: Boolean(preferences.suggestNames && suggestionText && online && !expiredSearch && searchPanelOpen && accountId && workspaceId && listQuery.isSuccess),
    staleTime: 0, retry: false, gcTime: 0, refetchOnWindowFocus: 'always', refetchInterval: 5000,
    queryFn: ({ signal }) => client.list({ view: suggestView, parentId: folderId, q: suggestionText, title: titleTerm, people, recursive, starred: starredOnly, type, date, owner, timeZone,
      from: fromDate || null, to: toDate || null, scope: 'name', sort: 'name' }, signal),
  });
  const suggestedNames = preferences.suggestNames && matches.isSuccess && !matches.isFetching && online && suggestionText === searchInput.trim()
    ? matches.data.items.slice(0, 4) : [];
  const storageTypes = typeOptions.filter(([value]) => ['all', 'image', 'video', 'audio', 'pdf', 'text', 'archive', 'other'].includes(value));
  const storageType = storageTypes.find(([value]) => value === type)?.[0] || 'all';
  const storageDate = dateOptions.find(([value]) => value === date)?.[0] || 'any';
  const storageDirection = params.get('direction') === 'asc' ? 'asc' : 'desc';
  const storageFiltered = storageType !== 'all' || storageDate !== 'any';
  const storageQuery = useInfiniteQuery({
    queryKey: [...queryRoot, 'storage', storageType, storageDate, storageDirection, timeZone],
    enabled: Boolean(accountId && workspaceId && online && view === 'storage'),
    retry: false,
    staleTime: 0, gcTime: 0, refetchOnWindowFocus: 'always',
    initialPageParam: null,
    queryFn: ({ signal, pageParam }) => client.list({ view: 'storage', type: storageType === 'all' ? 'file' : storageType,
      date: storageDate, timeZone, sort: 'size', direction: storageDirection, after: pageParam }, signal),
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
  const commentsQuery = useQuery({
    queryKey: [...queryRoot, 'comments', selectedId],
    enabled: Boolean(accountId && workspaceId && selectedId && viewerOpen && online),
    retry: false,
    staleTime: 0,
    refetchInterval: 10000, gcTime: 0,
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

  const readable = online && detailQuery.isSuccess && !detailQuery.isError;
  const detail = readable ? detailQuery.data?.item : null;
  useEffect(() => {
    if (!online || !detailTarget) return;
    if (detailQuery.error?.code === 'file_unavailable' || (readable && !detailQuery.data?.capabilities?.edit)) drafts.delete(detailTarget);
    if (detailQuery.error?.code === 'file_unavailable' || (readable && !detailQuery.data?.capabilities?.comment)) feedback.delete(detailTarget);
  }, [online, detailTarget, detailQuery.error, detailQuery.data, readable, drafts, feedback]);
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

  const requestedShare = params.get('share') === '1';
  useEffect(() => {
    if (!requestedShare || !selectedId || detailQuery.isPending) return;
    if (detail?.id === selectedId && detailQuery.data?.capabilities?.share) openDialog({ type: 'share', item: detail });
    updateParams({ share: null }, { replace: true });
  }, [requestedShare, selectedId, detailQuery.isPending, detail, detailQuery.data, updateParams]);

  const activeQuery = view === 'storage' ? storageQuery : listQuery;
  const rateLimited = activeQuery.error?.status === 429;
  const blocked = activeQuery.error?.code === 'files_unavailable';
  const searchUnavailable = activeQuery.error?.code === 'file_search_unavailable';
  const availableApps = !advanced && canReadAppWork(activeQuery.error, { online, folderId, selectedId, linkToken, view });
  const hostedFiles = hostedFileQuery(activeQuery);
  const shareAllowed = canOfferFileShare(activeQuery);
  const onComputer = activeQuery.isSuccess && activeQuery.data?.pages[0]?.storageLocation === 'computer';
  const finderScope = [...queryRoot, ctx?.role, view];
  const nativeWork = useQuery({
    queryKey: [...finderScope, 'app-libraries-fallback'],
    queryFn: ({ signal }) => recentAppWork(appsClient, signal, { reportLimits: true }),
    enabled: Boolean(availableApps && accountId && workspaceId), retry: false, gcTime: 0,
  });
  const canBrowse = !expiredSearch && !blocked && !openingLink && !linkToken;
  const canAdd = canBrowse && online && listQuery.isSuccess && (view === 'home' || view === 'my');
  const addParentId = view === 'my' ? folderId : null;
  const selectable = !reviewing && view !== 'shared' && view !== 'storage';
  const pages = listQuery.data?.pages || [];
  const firstPage = pages[0];
  const items = listQuery.isError || !online ? [] : pages.flatMap(page => page.items || []).filter(item => view !== 'recent' || Boolean(item.openedAt));
  const storagePages = storageQuery.data?.pages || [];
  const storageItems = [...new Map(storagePages.flatMap(page => page.items.map(item => [item.id, item]))).values()];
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
    [t('Trash'), usage.breakdown.trashBytes],
  ];
  const hasTrashedBytes = usage?.breakdown?.trashBytes > 0;
  const breadcrumbs = firstPage?.breadcrumbs || [];
  const currentViewTitle = sharedFolder ? (breadcrumbs.at(-1)?.name || t('Shared with me'))
    : (view === 'my' && folderId ? (breadcrumbs.at(-1)?.name || t('My files'))
      : view === 'home' ? t('Visionary File') : view === 'my' ? t('My files') : view === 'shared' ? t('Shared with me')
      : reviewing ? t('Access requests') : view === 'recent' ? t('Recent') : view === 'starred' ? t('Starred') : view === 'storage' ? t('Storage') : t('Trash'));
  const quotaPercent = usage && storagePercent(usage.percent, locale);
  const selectedItems = selectable ? items.filter(item => selectedIds.has(item.id)) : [];
  const moveSelectionAllowed = online && !bulkBusy && !dialogBusy && view !== 'trash'
    && selectedItems.length > 0 && selectedItems.every(canMoveFile);
  const hasActiveFilters = Boolean(advanced || searchScope === 'name' || search || type !== 'all' || date !== 'any' || owner !== 'any' || fromDate || toDate);
  const canFindApps = onComputer && online && canBrowse && accountId && workspaceId && !listQuery.isPaused &&
    (view === 'home' || view === 'my') && !selectedId && !selectedIds.size && !folderId && !hasActiveFilters &&
    pages.length > 0 && pages.every(page => page.storageLocation === 'computer');
  const computerNote = onComputer && <p className="files-computer-storage">
    <HardDrive size={17} strokeWidth={1.75} aria-hidden="true" />
    <span>{t('Uploads and folders stay on this computer. App documents stay in their original apps.')}</span>
  </p>;
  const educationHome = canAdd && view === 'home' && !folderId && !hasActiveFilters && !selectedId && ['student', 'teacher'].includes(ctx?.role);
  const homeSections = preferences.suggestFiles && view === 'home' && !folderId && !hasActiveFilters && !suggestionsDismissed && items.length > 0;
  const suggestedFolders = homeSections ? items.filter(item => item.kind === 'folder' || item.kind === 'shortcut') : [];
  const suggestedFiles = homeSections ? items.filter(item => item.kind !== 'folder' && item.kind !== 'shortcut') : [];
  const orderedItems = homeSections ? [...suggestedFolders, ...suggestedFiles] : items;
  const order = new Map(orderedItems.map((item, index) => [item.id, index]));
  const previewItems = orderedItems.filter(item => item.kind === 'file' && !item.trashedAt);
  const locationSorts = view === 'trash' || view === 'recent' ? sortOptions.map(option => option[0] === 'updated' ? ['updated', view === 'trash' ? 'Date trashed' : 'Date opened'] : option) : sortOptions;
  const previewIndex = previewItems.findIndex(item => item.id === selectedId);

  useEffect(() => {
    // List and grid project the same records. Reset only when their scope or ordering changes.
    range.current = null;
    setSelectedIds(new Set());
  }, [view, folderId, search, type, sort, direction, searchScope, date, owner, fromDate, toDate, peopleKey, recursive, starredOnly, titleTerm]);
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
  function updatePreferences(next) {
    if (next.suggestFiles !== preferences.suggestFiles) setSuggestionsDismissed(false);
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
      const button = origin?.isConnected ? origin : document.querySelector('.v-files-page .file-batch-review');
      if (button) { event.preventDefault(); button.focus(); return; }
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
      if (hostedFiles) void client.opened(item.id).catch(() => undefined);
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
    updateParams({ item: item.id });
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
    if (item.kind !== 'file') { void openItem(item); return; }
    if (selectedId !== item.id) updateParams({ item: item.id });
    setViewerOpen(true);
  }
  function selectView(next, folder = null) {
    setSearchInput('');
    setOperatorError('');
    setFiltersOpen(false);
    setSearchPanelOpen(false);
    updateParams({ view: next, folder, item: null, q: null, type: 'all', date: null, owner: null, from: null, to: null, direction: null, scope: null, sort: ['home', 'recent', 'trash'].includes(next) ? 'updated' : 'name' });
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
    setAdvancedSearch(null);
    updateParams({
      ...searchChanges(fields, nextPeople), item: null,
      ...(fields.q ? { sort: 'relevance', direction: 'desc' } : sort === 'relevance' ? { sort: null, direction: null } : {}),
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
  function runSearch(value, everywhere = false) {
    const term = value.trim();
    const { filters, nextPeople, issue } = parseSearch(term);
    if (issue) {
      setOperatorError(issue);
      setSearchPanelOpen(true);
      searchWrapRef.current?.querySelector('input')?.focus();
      return;
    }
    if (everywhere) Object.assign(filters, { view: 'home', folder: null, depth: null });
    commitSearch(filters, nextPeople);
    if (term && !term.includes('@') && preferences.rememberSearches) {
      setRecentSearches(previous => [term, ...previous.filter(row => row !== term)].slice(0, 5));
    }
  }
  function openAdvancedSearch(trigger, focus) {
    const { filters, nextPeople, issue } = parseSearch(searchInput);
    if (issue) { runSearch(searchInput); return; }
    const target = filters.view || view;
    const ownerValue = filters.owner === undefined ? owner : filters.owner;
    setAdvancedSearch({
      trigger, focus, client,
      values: {
        q: filters.q || '', title: filters.title || titleTerm, type: filters.type || type, scope: searchScope,
        view: target === 'starred' ? 'home' : target, folder: filters.view ? null : folderId,
        folderName: breadcrumbs.at(-1)?.name, starred: Boolean(filters.star || starredOnly || target === 'starred'),
        recursive, owner: focus === 'owner' || nextPeople.owner ? 'person' : ownerValue || 'any', people: nextPeople,
        date: filters.date || date, from: filters.date ? filters.from || '' : fromDate, to: filters.date ? filters.to || '' : toDate,
      },
    });
    setSearchPanelOpen(false);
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
      ...(recursive ? { folder: null, view: 'home' } : {}), ...(sort === 'relevance' ? { sort: null, direction: null } : {}) });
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
  function removeFilter({ person, ...fields }) {
    const remaining = { ...people };
    if (person) delete remaining[person];
    updateParams(searchChanges(fields, remaining));
    if (fields.q !== undefined) setSearchInput('');
  }

  async function createNativeResource(app) {
    if (!canAdd || creating) return;
    setCreating(true);
    try {
      const name = `${t('Untitled')} ${t(nativeSingular[app] || nativeLabels[app])}`;
      const created = await appsClient.appCreate(app, name, null, undefined, hostedFiles ? addParentId : null);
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
    if (!item || item.trashedAt) return;
    const address = new URL('/dashboard/files', window.location.origin);
    address.searchParams.set('item', item.id);
    try {
      await navigator.clipboard.writeText(address.href);
      if (dialog?.type === 'share') setShareStatus(t('Link copied'));
      announce(t('Link copied'), 'info', item.shared || !shareAllowed ? null : { label: t('Manage access'), onClick: () => openDialog({ type: 'share', item }) });
    } catch {
      // An ordinary route contains no grant. Never create a bearer link as a fallback.
      setDialog(current => {
        if (dialog?.type === 'share') return current === dialog ? { ...current, manualAddress: address.href } : current;
        return current || { type: 'manualAddress', manualAddress: address.href };
      });
    }
  }
  async function hideItem(item, area) {
    try {
      await client.visibility(item.id, area, true);
      if (item.id === selectedId) updateParams({ item: null });
      await refresh();
      announce(t('Hidden from this list. Opening the item brings it back.'), 'info', {
        label: t('Undo'), onClick: async () => {
          try { await client.visibility(item.id, area, false); await refresh(); }
          catch (error) { announce(actionError(error, t), 'error'); }
        },
      });
    } catch (error) { announce(actionError(error, t), 'error'); }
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
  function stageItem(item, type) {
    if (!online || !item || item.trashedAt || item.shared || !['owner', 'editor'].includes(item.capability)) return;
    if (type === 'copy' && !['file', 'folder'].includes(item.kind)) return;
    setStaged({ id: item.id, type, updatedAt: item.updatedAt, client });
    announce(t(type === 'move' ? 'Ready to move. Open a folder and choose Paste.' : 'Ready to copy. Open a folder and choose Paste.'));
  }
  async function pasteItem() {
    if (!canAdd || !staged || staged.client !== client || pasting.current) return;
    const control = new AbortController();
    pasting.current = control;
    try {
      const { item } = await client.detail(staged.id, control.signal);
      if (control.signal.aborted) return;
      if (item.updatedAt !== staged.updatedAt || item.trashedAt || item.shared || !['owner', 'editor'].includes(item.capability)) {
        setStaged(null);
        announce(t('The item changed. Reopen it to review the latest version.'), 'error');
        return;
      }
      openDialog({ type: staged.type, item, destination: addParentId, paste: true });
    } catch (error) {
      if (!control.signal.aborted) {
        if (error?.status === 404 || error?.status === 403) setStaged(null);
        announce(actionError(error, t), 'error');
      }
    } finally { if (pasting.current === control) pasting.current = null; }
  }
  async function submitCopy(parentId, audience) {
    const item = dialog?.item;
    if (!item || dialogBusy) return;
    setDialogBusy(true); setDialogError('');
    try {
      const key = JSON.stringify([item.id, item.updatedAt, parentId, audience]);
      if (copyAttempt.current?.key !== key) copyAttempt.current = { key, id: crypto.randomUUID() };
      await client.duplicate(item.id, parentId, undefined, item.updatedAt, audience, copyAttempt.current.id);
      setRecentDestinations(previous => rememberDestination(previous, parentId));
      setDialog(null);
      if (dialog.paste) setStaged(null);
      await refresh();
      announce(t('Copied to Files'));
    } catch (error) {
      setDialogError(actionError(error, t));
      if (error?.code === 'audience_changed') await moveFolders.refetch();
    } finally { setDialogBusy(false); }
  }
  async function duplicateItem(item, parentId = null) {
    try {
      await client.duplicate(item.id, parentId, undefined, item.updatedAt);
      await refresh();
      announce(t('Copied to Files'));
    } catch (error) {
      if (error?.code === 'audience_changed') openDialog({ type: 'copy', item, destination: parentId });
      else announce(actionError(error, t), 'error');
    }
  }
  function toggleSelected(id) {
    range.current = null;
    setSelectedIds(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function toggleSelectAll() {
    range.current = null;
    setSelectedIds(previous => previous.size >= items.length ? new Set() : new Set(items.map(item => item.id)));
  }
  function reviewMoveSelection(selection, destination) {
    if (!online || bulkBusy || dialogBusy || !selection.length || !selection.every(canMoveFile)) return;
    openDialog({ type: 'move', item: selection[0], selection, destination });
  }
  async function runBulk(action, retry = false, movePlan) {
    if (!online || bulkRequest.current || bulkBusy) return;
    if (!retry && !selectedItems.length) return;
    if (action === 'trash' && !retry && selectedItems.some(item => item.shared || !['owner', 'editor'].includes(item.capability))) return;
    const planned = retry ? restartFileBatch(currentBatch) : action === 'move' ? movePlan : action === 'delete'
      ? dialog.batch : prepareFileBatch(action, selectedItems);
    if (!planned || !planned.rows.some(row => row.status === 'pending')) return;
    const controller = new AbortController();
    bulkRequest.current = controller;
    setBulkBusy(true);
    setNotice(null);
    const publish = result => setBatchReport({ ...result, accountId, workspaceId });
    publish(planned);
    if (action === 'move' && !retry) setDialog(null);
    try {
      const result = await dispatchFileBatch(client, planned, controller.signal, publish);
      if (!result || controller.signal.aborted) return;
      if (action === 'move' && result.rows.some(row => row.status === 'complete')) {
        setRecentDestinations(previous => rememberDestination(previous, result.parentId));
      }
      const affected = new Set(action === 'move' && !retry ? dialog.selection.map(row => row.id) : result.rows.map(row => row.id));
      if (!retry) setSelectedIds(previous => new Set([...previous].filter(id => !affected.has(id))));
      if (action === 'delete' && !retry) setDialog(null);
      await refresh(selectedId && affected.has(selectedId) && action !== 'delete' ? selectedId : null);
      if (controller.signal.aborted) return;
      if (action !== 'move' && !retry && result.rows.length === 1 && result.rows[0].status === 'complete') {
        setBatchReport(null);
        announce(t(action === 'star' ? 'Favorites updated' : action === 'trash' ? 'Items moved to trash'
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
      announce(t('Moved to trash'), 'info', {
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
    } catch { announce(t('Version could not be restored.'), 'error'); }
    finally { setDialogBusy(false); }
  }
  function openDialog(next) {
    copyAttempt.current = null;
    moveAttempt.current = null;
    setDialog(next); setDialogError(''); setDialogBusy(false);
    if (next.type === 'folder') setDialogValue('');
    else if (next.type === 'rename') setDialogValue(next.item?.name || '');
    else if (next.type === 'move' || next.type === 'shortcut') setDialogValue(next.item?.parentId || '');
    else if (next.type === 'share') setDialogValue('');
    else if (next.type === 'date') setDateDraft({ from: fromDate, to: toDate });
    if (next.type === 'share' || next.type === 'requests') {
      setDialogCapability('viewer');
      setRecipientExpiry(null);
      setShareStatus('');
      setLinkCapability('viewer');
      setLinkExpiry('24');
      setLinkUrl('');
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
      setDialog(null);
      await refresh(item.id);
      announce(t('Item renamed'), 'info', {
        label: t('Undo'), onClick: async () => {
          try { await client.rename(item.id, previousName, undefined, changed.item.updatedAt); await refresh(item.id); announce(t('Item renamed')); }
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
      if (dialog.paste) setStaged(null);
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
      setShareStatus(t('Link copied'));
      announce(t('Link copied'));
    } catch { setDialogError(t('Link could not be copied.')); }
  }
  async function resolveComment(comment) {
    if (commentBusy) return false;
    setCommentBusy(true);
    try {
      await client.resolveComment(selectedId, comment.id, !comment.resolvedBy);
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'comments', selectedId] });
      return true;
    } catch { return false; }
    finally { setCommentBusy(false); }
  }
  async function submitComment(parentId, commentValue, anchor) {
    if (!selectedId || !commentValue.trim() || commentBusy) return;
    setCommentBusy(true);
    try {
      if (anchor) await client.addAnchoredComment(selectedId, commentValue.trim(), anchor);
      else await client.addComment(selectedId, commentValue.trim(), undefined, parentId);
      feedback.delete(selectedId);
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'comments', selectedId] });
      announce(t('Comment posted'));
      return true;
    } catch (error) {
      if (error?.code === 'anchor_version_changed') {
        await refresh(selectedId);
        announce(t('The file changed. Pick a new point or remove the location.'), 'error');
      } else announce(t('Comment could not be posted.'), 'error');
      return false;
    }
    finally { setCommentBusy(false); }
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
          updateUpload(id, { status: 'duplicate', duplicate, message: t(duplicate.ambiguous ? 'Several files have this name. Choose a file and use Manage versions to update it.' : 'This name is already in this folder.') });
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
  async function enqueueFiles(selection) {
    if (!canAdd || pendingBatch.current) return;
    const controller = new AbortController();
    pendingBatch.current = controller;
    setBatchActive(true);
    const directory = createDirectoryWriter(client, addParentId);
    try {
      const entries = await selection;
      const batch = entries.length > 1 || entries.some(row => row.parents.length > 0);
      let waiting = entries.filter(entry => entry.file).length;
      setRemaining(waiting);
      for (const { file, parents } of entries) {
        if (controller.signal.aborted) break;
        if (file) setRemaining(--waiting);
        if (!file) await directory(parents, controller.signal);
        else await startUpload(file, { parents, directory, batch, last: waiting === 0 });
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
  function chooseFiles() { if (canAdd) fileInput.current?.click(); }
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
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], .file-tree, .files-search-wrap, .files-app-work')) return;
      const key = event.key;
      const lower = key.toLowerCase();
      const mod = event.ctrlKey || event.metaKey;
      if (key === '?' || (event.shiftKey && key === '/') || (mod && key === '/')) { event.preventDefault(); openDialog({ type: 'shortcuts' }); return; }
      if (mod && lower === 'u' && canAdd) { event.preventDefault(); chooseFiles(); return; }
      if (((mod && lower === 'f') || key === '/') && searchWrapRef.current) { event.preventDefault(); searchWrapRef.current?.querySelector('input')?.focus(); setSearchPanelOpen(true); return; }
      if (!event.shiftKey && !event.altKey && mod && lower === 'v' && staged?.client === client && canAdd) {
        event.preventDefault();
        void pasteItem();
        return;
      }
      if (mod && !event.shiftKey && !event.altKey && (lower === 'c' || lower === 'x') && !window.getSelection()?.toString() &&
        target instanceof Element && target.closest('.files-row-main') && selectedItems.length < 2) {
        const source = selectedItems[0] || orderedItems[activeIndex];
        if (source && !source.shared && !source.trashedAt && ['owner', 'editor'].includes(source.capability) &&
          (lower === 'x' || ['file', 'folder'].includes(source.kind))) {
          event.preventDefault();
          stageItem(source, lower === 'x' ? 'move' : 'copy');
          return;
        }
      }
      if (mod && lower === 'a' && selectable && orderedItems.length) { event.preventDefault(); setSelectedIds(new Set(orderedItems.map(item => item.id))); return; }
      if (mod && event.shiftKey && lower === 'd' && orderedItems[activeIndex]) { event.preventDefault(); updateParams({ item: orderedItems[activeIndex].id }); setInspectorTab('details'); return; }
      if (key === 'Escape' && selectedId && !rowMenu) { event.preventDefault(); updateParams({ item: null }); return; }
      if (mod || event.altKey) return;
      if (target instanceof Element && target.closest('button, a') && !target.closest('.files-row-main')) return;
      const activeItem = orderedItems[activeIndex];
      if (lower === 'm' && !event.shiftKey && moveSelectionAllowed && target instanceof Element && target.closest('.files-row-main')) {
        event.preventDefault();
        reviewMoveSelection(selectedItems);
        return;
      }
      if ((key === 'ContextMenu' || (key === 'F10' && event.shiftKey)) && activeItem) {
        event.preventDefault(); setRowMenu({ id: activeItem.id, context: true }); return;
      }
      const move = delta => {
        if (!orderedItems.length) return;
        const current = activeIndex < 0 ? (delta > 0 ? -1 : orderedItems.length) : activeIndex;
        const next = Math.min(orderedItems.length - 1, Math.max(0, current + delta));
        if (event.shiftKey && selectable && activeIndex >= 0) {
          if (!range.current || range.current.lastId !== orderedItems[activeIndex]?.id || !order.has(range.current.anchor)) {
            range.current = { anchor: orderedItems[activeIndex].id, before: new Set(selectedIds) };
          }
          const anchor = order.get(range.current.anchor);
          const set = new Set(range.current.before);
          range.current.lastId = orderedItems[next].id;
          for (let index = Math.min(anchor, next); index <= Math.max(anchor, next); index += 1) set.add(orderedItems[index].id);
          setSelectedIds(set);
        } else range.current = null;
        keyboardFocusRef.current = true;
        setActiveIndex(next);
      };
      if (lower === 'j' || key === 'ArrowDown') { event.preventDefault(); move(1); return; }
      if (lower === 'k' || key === 'ArrowUp') { event.preventDefault(); move(-1); return; }
      if (key === 'Home') { event.preventDefault(); if (orderedItems.length) { keyboardFocusRef.current = true; setActiveIndex(0); } return; }
      if (key === 'End') { event.preventDefault(); if (orderedItems.length) { keyboardFocusRef.current = true; setActiveIndex(orderedItems.length - 1); } return; }
      if (key === 'Enter' && activeItem) { event.preventDefault(); activateRow(activeItem); return; }
      if ((key === 'x' || lower === 'x' || key === ' ') && activeItem && selectable) { event.preventDefault(); toggleSelected(activeItem.id); return; }
      if (key === 'Escape') { if (selectedIds.size) { event.preventDefault(); setSelectedIds(new Set()); setActiveIndex(-1); } return; }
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
  }, [dialog, viewerOpen, orderedItems, activeIndex, selectedIds, selectedItems, selectable, moveSelectionAllowed, canAdd, canBrowse, view, staged, client, addParentId, online, selectedId, rowMenu]);

  function renderItemRow(item, index, asGrid = display === 'grid') {
    const trashed = Boolean(item.trashedAt) || view === 'trash';
    const when = trashed ? item.trashedAt || item.updatedAt : view === 'recent' ? item.openedAt : item.updatedAt;
    const subtitle = homeSections
      ? [t(suggestionReason(item)), formatDate(suggestionReason(item) === 'You opened this' ? item.openedAt : item.updatedAt, locale)].join(' · ')
      : view === 'recent' ? [typeLabel(item, t), t('Date opened'), formatDate(when, locale)].join(' · ')
        : itemSubtitle(item, locale, t);
    const canEdit = item.capability === 'owner' || item.capability === 'editor';
    const canOrganize = canEdit && !item.shared && !trashed;
    const menu = <DropdownMenu modal={false} open={rowMenu?.id === item.id} onOpenChange={value =>
      setRowMenu(previous => value ? { id: item.id } : previous?.id === item.id ? null : previous)}>
      <DropdownMenuTrigger asChild>
        <button type="button" className="files-icon-button" aria-label={`${t('More actions')} — ${item.name}`}><MoreHorizontal size={18} aria-hidden="true" /></button>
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
        {item.kind === 'file' && <DropdownMenuItem onSelect={() => openPreview(item)}><Eye size={16} aria-hidden="true" />{t('Preview')}</DropdownMenuItem>}
        {item.kind === 'file' && <DropdownMenuItem onSelect={() => void downloadItem(item)}><Download size={16} aria-hidden="true" />{t('Download')}</DropdownMenuItem>}
        {item.kind === 'folder' && <DropdownMenuItem onSelect={() => void downloadFolder(item)}><Download size={16} aria-hidden="true" />{t('Download')}</DropdownMenuItem>}
        {!trashed && <DropdownMenuItem onSelect={() => void copyItemLink(item)}><Link2 size={16} aria-hidden="true" />{t('Copy link')}</DropdownMenuItem>}
        {homeSections && <DropdownMenuItem onSelect={() => void hideItem(item, 'suggestions')}><X size={16} aria-hidden="true" />{t('Hide this suggestion')}</DropdownMenuItem>}
        {view === 'shared' && !folderId && !hasActiveFilters && item.shared && <DropdownMenuItem onSelect={() => void hideItem(item, 'shared')}><X size={16} aria-hidden="true" />{t('Hide from Shared with me')}</DropdownMenuItem>}
        {canEdit && !trashed && <DropdownMenuItem onSelect={() => openDialog({ type: 'rename', item })}><Pencil size={16} aria-hidden="true" />{t('Rename')}<span className="files-menu-shortcut" aria-hidden="true">F2</span></DropdownMenuItem>}
        {canOrganize && <DropdownMenuItem onSelect={() => stageItem(item, 'move')}><Scissors size={16} aria-hidden="true" />{t('Cut')}</DropdownMenuItem>}
        {canOrganize && ['file', 'folder'].includes(item.kind) && <DropdownMenuItem onSelect={() => stageItem(item, 'copy')}><Copy size={16} aria-hidden="true" />{t('Copy')}</DropdownMenuItem>}
        {canOrganize && !trashed && <DropdownMenuItem onSelect={() => openDialog({ type: 'move', item })}><FolderInput size={16} aria-hidden="true" />{t('Move')}</DropdownMenuItem>}
        {canOrganize && item.kind !== 'shortcut' && !trashed && <DropdownMenuItem onSelect={() => openDialog({ type: 'shortcut', item })}><CornerUpRight size={16} aria-hidden="true" />{t('Add shortcut')}</DropdownMenuItem>}
        {!trashed && <DropdownMenuItem onSelect={() => void toggleStar(item)}><Star size={16} fill={item.starred ? 'currentColor' : 'none'} aria-hidden="true" />{t(item.starred ? 'Remove star' : 'Star')}</DropdownMenuItem>}
        {canOrganize && item.kind === 'folder' && <FolderColorMenu item={item} onChange={updateColor} t={t} />}
        <DropdownMenuItem disabled={!canOrganize || !['file', 'folder'].includes(item.kind)} onSelect={() => void duplicateItem(item, item.shared ? null : item.parentId || null)}><Copy size={16} aria-hidden="true" />{t('Make a copy')}</DropdownMenuItem>
        {canOrganize && shareAllowed && <DropdownMenuItem onSelect={() => openDialog({ type: 'share', item })}><Share2 size={16} aria-hidden="true" />{t('Share')}</DropdownMenuItem>}
        {canEdit && item.kind === 'file' && !trashed && <DropdownMenuItem onSelect={() => openDialog({ type: 'versions', item })}><History size={16} aria-hidden="true" />{t('Manage versions')}</DropdownMenuItem>}
        <DropdownMenuSeparator />
        {!trashed && <DropdownMenuItem onSelect={() => { updateParams({ item: item.id }); setInspectorTab('details'); }}><Info size={16} aria-hidden="true" />{t('Details')}</DropdownMenuItem>}
        {canOrganize && <DropdownMenuItem onSelect={() => openDialog({ type: 'trash', item })}><Trash2 size={16} aria-hidden="true" />{t('Move to trash')}<span className="files-menu-shortcut" aria-hidden="true">Del</span></DropdownMenuItem>}
        {trashed && <DropdownMenuItem onSelect={() => void restoreItem(item)}><RotateCcw size={16} aria-hidden="true" />{t('Restore')}</DropdownMenuItem>}
        {trashed && <DropdownMenuItem onSelect={() => openDialog({ type: 'delete', item })}><Trash2 size={16} aria-hidden="true" />{t('Delete forever')}</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>;
    const inSelection = selectedIds.has(item.id);
    const draggable = canOrganize && online && !bulkBusy && !dialogBusy && (!inSelection || moveSelectionAllowed);
    const acceptsDrop = event => dragged.current?.client === client && !dragged.current.ids.has(item.id) &&
      item.kind === 'folder' && canOrganize && online && !bulkBusy && !dialogBusy && event.dataTransfer.types.includes('application/x-visionary-file');
    return <li key={item.id} className="files-row"
      onDragOver={event => {
        if (!acceptsDrop(event)) return;
        event.preventDefault(); event.stopPropagation();
        event.dataTransfer.dropEffect = 'move';
        event.currentTarget.dataset.drop = 'true';
      }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) delete event.currentTarget.dataset.drop; }}
      onDrop={event => {
        delete event.currentTarget.dataset.drop;
        if (!acceptsDrop(event)) return;
        event.stopPropagation(); event.preventDefault();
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
      {selectable && <label className="files-check">
        <input type="checkbox" checked={selectedIds.has(item.id)} onChange={() => toggleSelected(item.id)} aria-label={t('Select {name}', { name: item.name })} />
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
          activateRow(item);
        }}>
        {asGrid ? <FileCover item={item} client={client} enabled={preferences.previewCards} online={online} /> : <FileGlyph item={item} />}
        <span className="files-row-copy">
          <span className="files-row-name" dir="auto">{item.name}</span>
          <span className="files-row-sub">{reviewing ? <em>{t('Review requests')}</em> : subtitle}{item.shared && !homeSections && <> · <em>{t('Shared')}</em></>}</span>
        </span>
      </button>
      <time className="files-row-date" dateTime={when}>{formatDate(when, locale)}</time>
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
        {list.map(item => renderItemRow(item, order.get(item.id), useGrid))}
      </ul>
    </section>;
  }

  const startLabel = fromDate && formatDate(fromDate + 'T12:00:00', locale);
  const endLabel = toDate && formatDate(toDate + 'T12:00:00', locale);
  const rangeLabel = startLabel && endLabel
    ? fromDate === toDate ? startLabel : startLabel + ' – ' + endLabel
    : startLabel ? t('From {date}', { date: startLabel })
      : endLabel ? t('Through {date}', { date: endLabel }) : t('Custom range');
  const activeFilters = [];
  if (search) activeFilters.push({ key: 'q', label: t('Search: {query}', { query: search }), clear: { q: null } });
  if (type !== 'all') activeFilters.push({ key: 'type', label: t('Type: {value}', { value: t(typeOptions.find(option => option[0] === type)?.[1] || 'All types') }), clear: { type: null } });
  if (date !== 'any') activeFilters.push({
    key: 'date',
    label: t('Date: {value}', { value: date === 'custom'
      ? rangeLabel
      : t(dateOptions.find(option => option[0] === date)?.[1] || 'Any time') }),
    clear: { date: null, from: null, to: null },
  });
  if (owner !== 'any') activeFilters.push({ key: 'owner', label: t('Owner: {value}', { value: t(ownerOptions.find(option => option[0] === owner)?.[1] || 'Owned by anyone') }), clear: { owner: null } });
  if (titleTerm) activeFilters.push({ key: 'title', label: t('Item name') + ' · ' + titleTerm, clear: { title: null } });
  if (searchScope === 'name') activeFilters.push({ key: 'scope', label: t('Search names only'), clear: { scope: null } });
  if (starredOnly) activeFilters.push({ key: 'star', label: t('Starred'), clear: { star: null } });
  if (recursive) activeFilters.push({
    key: 'depth', label: folderId ? t('Include subfolders') : t(view === 'shared' ? 'Shared with me' : 'My files'),
    clear: folderId ? { depth: null } : { depth: null, view: 'home' },
  });
  for (const [field, value] of Object.entries(people)) {
    activeFilters.push({ key: 'person-' + field, label: t(searchPeople[field]) + ' · ' + (value === 'me' ? t('Me') : value), clear: { person: field } });
  }
  const currentDateLabel = date === 'custom' ? t('Custom range') : t(dateOptions.find(option => option[0] === date)?.[1] || 'Any time');
  const groupByOpen = view === 'recent' && sort === 'updated' && !preferences.foldersFirst;
  const recentGroups = [];
  if (groupByOpen && items.length) {
    for (const item of items) {
      const label = t(openedPeriod(item.openedAt) || 'Older');
      const last = recentGroups.at(-1);
      if (last && last.label === label) last.items.push(item); else recentGroups.push({ label, items: [item] });
    }
  }
  const shownItems = view === 'storage' ? storageItems : items;

  return (<div ref={fileSurface} className="v-page v-files-page" lang={locale} data-density={preferences.density}
    onDragEnter={event => { if (canAdd && event.dataTransfer?.types?.includes('Files')) { event.preventDefault(); setDragOver(true); } }}
    onDragOver={event => { if (canAdd && event.dataTransfer?.types?.includes('Files')) event.preventDefault(); }}
    onDragLeave={event => { if (event.currentTarget === event.target) setDragOver(false); }}
    onDrop={onDrop} data-dragging={dragOver || undefined}>
    <input ref={fileInput} type="file" hidden multiple tabIndex={-1} aria-hidden="true"
      accept=".txt,.md,.csv,.json,.pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.pptx,.zip,.mp3,.wav,.mp4,.webm" onChange={onFileInput} />
    <input ref={folderInput} type="file" webkitdirectory="" multiple hidden tabIndex={-1} aria-hidden="true" onChange={onFileInput} />
    <input ref={versionInput} type="file" hidden tabIndex={-1} aria-hidden="true"
      accept=".txt,.md,.csv,.json,.pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.pptx,.zip,.mp3,.wav,.mp4,.webm" onChange={onVersionInput} />
    {advancedSearch?.client === client && <FileAdvancedSearch client={client} seed={advancedSearch}
      queryRoot={queryRoot} t={t} locale={locale} typeOptions={typeOptions} dateOptions={dateOptions} ownerOptions={ownerOptions}
      onClose={() => setAdvancedSearch(null)} onApply={commitSearch} />}
    <header className="files-header">
      <div className="files-heading">
        {canBrowse && sharedFolder && <button type="button" className="files-back" onClick={() => updateParams({ folder: null, item: null })} aria-label={t('Back')}><ArrowLeft size={18} aria-hidden="true" /></button>}
        {canBrowse && view === 'my' && folderId && <button type="button" className="files-back" onClick={() => updateParams({ folder: breadcrumbs.length > 1 ? breadcrumbs.at(-2).id : null, item: null })} aria-label={t('Back')}><ArrowLeft size={18} aria-hidden="true" /></button>}
        <h1>{blocked ? t('Visionary File') : currentViewTitle}</h1>
        {canBrowse && <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button ref={locationTrigger} type="button" className="files-icon-button files-location-toggle" aria-label={t('All locations')} title={t('All locations')}>
              <ChevronDown size={18} aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu">
            <DropdownMenuLabel>{t('All locations')}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={view} onValueChange={selectView}>
              {fileLocations.map(([key, label]) => <DropdownMenuRadioItem key={key} value={key}>{t(label)}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => { dialogTrigger.current = locationTrigger.current; openDialog({ type: 'directory' }); }}>
              <FolderTree size={16} aria-hidden="true" />{t('Folders')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
      </div>
      <div className="files-header-actions">
        {availableApps && nativeWork.isSuccess && <ImportAppWork key={accountId + '/' + workspaceId} accountId={accountId} workspaceId={workspaceId}
          appsClient={appsClient} locale={locale} t={t} />}
        {canBrowse && view !== 'storage' && <div className="files-search-wrap" ref={searchWrapRef}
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
          <form role="search" onSubmit={submitSearch}>
            <SearchField value={searchInput} label={t('Search files and folders')} clearLabel={t('Clear search')}
              onValueChange={value => { setSearchInput(value); setOperatorError(''); setSearchPanelOpen(true); }}
              onClear={() => { setSearchPanelOpen(false); if (search) removeFilter({ q: null }); }}
              inputProps={{ maxLength: 1280, onFocus: () => setSearchPanelOpen(true),
                'aria-invalid': operatorError ? true : undefined, 'aria-controls': searchPanelOpen ? 'files-search-suggestions' : undefined,
                'aria-describedby': operatorError && searchPanelOpen ? 'files-operator-error' : undefined }}>
              <button type="button" aria-haspopup="dialog" className="files-icon-button file-advanced-button"
                aria-label={t('Advanced search')} title={t('Advanced search')} onClick={event => openAdvancedSearch(event.currentTarget)}>
                <SlidersHorizontal size={17} aria-hidden="true" />
              </button>
            </SearchField>
          </form>
          {searchPanelOpen && <section id="files-search-suggestions" className="files-search-panel" aria-label={t('Search suggestions')}>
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
            <div className="files-suggestion-group">
              <span className="files-suggestion-label">{t('Quick filters')}</span>
              <div className="files-suggestion-chips">
                {quickFilters.map(([value, label]) => <button key={value} type="button" className="files-suggestion-chip" onMouseDown={event => event.preventDefault()}
                  onClick={() => { updateParams({ type: value }); setSearchPanelOpen(false); }}>{t(label)}</button>)}
              </div>
            </div>
            <div className="files-suggestion-group">
              <span className="files-suggestion-label">{t('Search operators')}</span>
              <div className="files-suggestion-chips">
                {['owner:', 'from:', 'to:', 'title:', 'after:', 'is:starred'].map(token =>
                  <button key={token} type="button" dir="ltr" className="files-suggestion-chip" onMouseDown={event => event.preventDefault()}
                    onClick={() => {
                      setOperatorError('');
                      setSearchInput(value => (value.trim() ? value.trim() + ' ' : '') + token);
                      searchWrapRef.current?.querySelector('input')?.focus();
                    }}>{token}</button>)}
              </div>
              <p className="file-search-example">{t('Try type:pdf owner:me or is:starred')}</p>
            </div>
            <label className="file-search-scope">
              <input type="checkbox" checked={searchScope === 'name'} onChange={event => updateParams({ scope: event.target.checked ? 'name' : null })} />
              {t('Search names only')}
            </label>
            {folderId && <button type="button" className="files-suggestion" onClick={() => {
              runSearch(searchInput, true);
            }}>{t('Search everywhere')}</button>}
            {recentSearches.length > 0 && <div className="files-suggestion-group">
              <span className="files-suggestion-label">{t('Recent searches')}</span>
              <button type="button" className="files-suggestion" onClick={() => setRecentSearches([])}>{t('Clear recent searches')}</button>
              {recentSearches.map(term => <button key={term} type="button" className="files-suggestion" onMouseDown={event => event.preventDefault()} onClick={() => runSearch(term)}>
                <Clock size={15} aria-hidden="true" /><span>{term}</span>
              </button>)}
            </div>}
          </section>}
        </div>}
        {canAdd && <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button ref={newTrigger} type="button" className="files-new-button" disabled={creating} aria-busy={creating || undefined}>
              <Plus size={18} strokeWidth={2} aria-hidden="true" />{t('New')}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={6} className="files-action-menu">
            {staged?.client === client && <DropdownMenuItem onSelect={() => void pasteItem()}><ClipboardPaste size={16} aria-hidden="true" />{t('Paste')}</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => { dialogTrigger.current = newTrigger.current; openDialog({ type: 'folder' }); }}><FolderPlus size={16} aria-hidden="true" />{t('New folder')}</DropdownMenuItem>
            <DropdownMenuItem disabled={batchActive} onSelect={chooseFiles}><UploadCloud size={16} aria-hidden="true" />{t('Upload file')}</DropdownMenuItem>
            <DropdownMenuItem disabled={batchActive} onSelect={() => folderInput.current?.click()}><FolderInput size={16} aria-hidden="true" />{t('Upload folder')}</DropdownMenuItem>
            <DropdownMenuSeparator />
            {onComputer && <DropdownMenuLabel>{t('Create in the original app')}</DropdownMenuLabel>}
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
        <button type="button" className="files-icon-button files-header-settings" aria-label={t('Files settings')} onClick={() => openDialog({ type: 'settings' })}>
          <Settings size={19} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    </header>
    {canBrowse && <aside className="files-rail" aria-label={t('Files')}>
      <nav className="files-nav" aria-label={t('Files')}>
        {fileLocations.map(([key, label, Icon]) => <button key={key} type="button" className="files-nav-item"
          aria-current={view === key ? 'page' : undefined} onClick={() => selectView(key)}>
          <Icon size={18} strokeWidth={1.75} aria-hidden="true" /><span>{t(label)}</span>
        </button>)}
      </nav>
      <FileFolderTree key={JSON.stringify([accountId, workspaceId])} {...directory} />
      {view !== 'storage' && usage && !activeQuery.isError && <section className="files-storage" aria-label={t('Storage')}>
        <div className="files-storage-head"><span>{t('Storage')}</span><strong>{quotaPercent}</strong></div>
        <div className="files-storage-bar" {...storageMeter}>
          <span style={{ inlineSize: usage.percent + '%', minInlineSize: usage.usedBytes ? '2px' : 0 }} />
        </div>
        <p>{storageSummary}</p>
      </section>}
      <div className="files-sidebar-footer">
        <button type="button" className="files-nav-item" onClick={() => openDialog({ type: 'shortcuts' })}>
          <Keyboard size={18} strokeWidth={1.75} aria-hidden="true" /><span>{t('Keyboard shortcuts')}</span>
        </button>
      </div>
    </aside>}

    <div className="files-canvas">
      {canFindApps ? <FileAppFinder key={JSON.stringify(finderScope)} ownedOnly={view === 'my'} queryRoot={finderScope}
        appsClient={appsClient} onOpen={openItem} t={t} locale={locale}>{computerNote}</FileAppFinder> : computerNote}
      {canBrowse && breadcrumbs.length > 0 && (view === 'my' || view === 'shared') && <nav className="files-breadcrumbs" aria-label={t('Files')}>
        <button type="button" onClick={() => updateParams({ folder: null, item: null })}>{t(view === 'shared' ? 'Shared with me' : 'My files')}</button>
        {breadcrumbs.map((crumb, index) => <span key={crumb.id} className="files-crumb">
          <ChevronRight size={14} aria-hidden="true" />
          <button type="button" aria-current={index === breadcrumbs.length - 1 ? 'location' : undefined}
            onClick={() => { if (index < breadcrumbs.length - 1) updateParams({ folder: crumb.id, item: null }); }}>{crumb.name}</button>
        </span>)}
      </nav>}

      {canBrowse && view !== 'storage' && <>
        <div className="files-toolbar">
          <button className="files-filter-chip files-filter-toggle" type="button" aria-expanded={filtersOpen}
            aria-controls="files-toolbar-filters" onClick={() => setFiltersOpen(value => !value)}>
            <SlidersHorizontal size={16} aria-hidden="true" /><span>{t('Filters')}</span>
          </button>
          <div className="files-toolbar-filters" id="files-toolbar-filters" data-open={filtersOpen || undefined}>
            <FilterMenu label={t('Filter by type')} value={type} options={typeOptions} onChange={updateType} t={t} />
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button type="button" className="files-filter-chip" data-active={date !== 'any' || undefined} aria-label={`${currentDateLabel}, ${t('Filter by date')}`}>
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
            <FilterMenu label={t('Filter by owner')} value={people.owner ? 'person' : owner}
              options={[...ownerOptions, ['person', 'Specific person']]} t={t}
              onChange={value => value === 'person' ? openAdvancedSearch(searchWrapRef.current?.querySelector('.file-advanced-button'), 'owner') : updateOwner(value)} />
            <button type="button" className="files-filter-chip" aria-haspopup="dialog" onClick={event => openAdvancedSearch(event.currentTarget, 'location')}>
              <FolderOpen size={15} aria-hidden="true" /><span>{t('Location')}</span>
            </button>
            <FilterMenu label={t('Sort by')} value={sort} options={search ? [...locationSorts, ['relevance', 'Relevance']] : locationSorts} onChange={updateSort} t={t} />
            <button className="files-icon-button file-sort-order" type="button" aria-label={t(direction === 'asc' ? 'Sort descending' : 'Sort ascending')}
              onClick={() => updateSort(sort)}>
              {direction === 'asc' ? <ArrowUp size={17} aria-hidden="true" /> : <ArrowDown size={17} aria-hidden="true" />}
            </button>
          </div>
          <div className="files-toolbar-end">
            {selectable && items.length > 0 && <button type="button" className="files-select-all" aria-pressed={selectedItems.length >= items.length}
              onClick={toggleSelectAll}>{t(selectedItems.length >= items.length ? 'Deselect all' : listQuery.hasNextPage ? 'Select loaded items' : 'Select all')}</button>}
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
            {view !== 'trash' && selectedItems.every(canMoveFile) && <ProductAction variant="quiet" disabled={!moveSelectionAllowed}
              aria-label={t('Move selected items')} aria-keyshortcuts="M" onClick={() => reviewMoveSelection(selectedItems)}>
              <FolderInput size={16} aria-hidden="true" />{t('Move')}
            </ProductAction>}
            {view !== 'trash' && <ProductAction variant="quiet" disabled={bulkBusy} onClick={() => runBulk('star')}>
              <Star size={16} fill={selectedItems.every(item => item.starred) ? 'currentColor' : 'none'} aria-hidden="true" />
              {t(selectedItems.every(item => item.starred) ? 'Remove star' : 'Star')}
            </ProductAction>}
            {view === 'trash' && <ProductAction variant="quiet" disabled={bulkBusy} onClick={() => runBulk('restore')}>
              <RotateCcw size={16} aria-hidden="true" />{t('Restore')}
            </ProductAction>}
            {view !== 'trash' && selectedItems.every(item => !item.shared && item.capability !== 'viewer' && item.capability !== 'commenter') && <ProductAction variant="quiet" disabled={bulkBusy} onClick={() => runBulk('trash')}>
              <Trash2 size={16} aria-hidden="true" />{t('Move to trash')}
            </ProductAction>}
            {view === 'trash' && <ProductAction variant="quiet" disabled={bulkBusy} onClick={event => { dialogTrigger.current = event.currentTarget; openDialog({ type: 'bulkDelete', batch: prepareFileBatch('delete', selectedItems) }); }}>
              <Trash2 size={16} aria-hidden="true" />{t('Delete forever')}
            </ProductAction>}
            <button type="button" className="files-bulk-clear" onClick={() => setSelectedIds(new Set())}>{t('Clear selection')}</button>
          </div>
        </div>}
      </>}

      {currentBatch && <FileBatchSummary batch={currentBatch} busy={bulkBusy} t={t}
        onDismiss={() => setBatchReport(null)}
        onReview={() => { dialogTrigger.current = document.querySelector('.v-files-page .file-batch-review'); openDialog({ type: 'batchDetail' }); }} />}
      {notice && <div className="files-notice" data-tone={notice.tone} role={notice.tone === 'error' ? 'alert' : 'status'}>
        {notice.tone === 'error' ? <CircleAlert size={17} aria-hidden="true" /> : <Check size={17} aria-hidden="true" />}
        <span><span>{notice.text}</span>{notice.action?.detail && <small className="file-notice-detail" dir="auto">{notice.action.detail}</small>}</span>
        {notice.action && <button type="button" className="files-notice-action" onClick={() => { const run = notice.action.onClick; setNotice(null); void run(); }}>{notice.action.label}</button>}
        <button type="button" className="files-notice-close" aria-label={t('Close')} onClick={() => setNotice(null)}><X size={15} aria-hidden="true" /></button>
      </div>}
      {!online && <div className="files-notice" role="status"><CircleAlert size={17} aria-hidden="true" /><span>{t('Reconnect to load your files.')}</span></div>}
      {canAdd && dragOver && <div className="files-drop-overlay" aria-hidden="true"><UploadCloud size={30} /><strong>{t('Drop a file here or choose one')}</strong></div>}

      {!online && activeQuery.isPending ? null : availableApps ?
        <FileAppFinder key={JSON.stringify(finderScope)} ownedOnly={view === 'my'} queryRoot={finderScope} appsClient={appsClient}
          recovery={nativeWork} onOpen={openItem} retry={activeQuery.refetch}
          retrying={activeQuery.isFetching} t={t} locale={locale} /> : expiredSearch || searchUnavailable ? <StateMessage tone="error" icon={Search}
          title={t(expiredSearch ? 'Re-enter your private search' : 'Advanced search is unavailable in this workspace.')}
          detail={t(expiredSearch ? 'For privacy, email filters stay in this tab until you reload.' : 'Your filters could not be applied. No results were shown.')}>
          <ProductAction onClick={clearFilters}>{t('Clear filters')}</ProductAction>
          {!expiredSearch && <ProductAction onClick={() => activeQuery.refetch()} busy={activeQuery.isFetching}>{t('Try again')}</ProductAction>}
        </StateMessage> : activeQuery.isError ? <StateMessage
        tone={blocked ? 'blocked' : 'error'} icon={CircleAlert}
        title={blocked ? t('Files unavailable') : activeQuery.error?.code === 'file_unavailable' ? t('This workspace is unavailable.') : t('Files could not be loaded.')}
        detail={rateLimited ? t('Too many requests. Wait a moment and try again.') : blocked ? t('File storage is not connected in this workspace yet.') : t('Check your connection and try again.')}>
        <ProductAction variant="primary" onClick={() => activeQuery.refetch()} disabled={!online} busy={activeQuery.isFetching}>{t('Try again')}</ProductAction>
        {blocked && <ProductAction variant="quiet" to="/dashboard/support">{t('Help & feedback')}</ProductAction>}
      </StateMessage> : view === 'storage' ? <section className="files-content files-storage-view" aria-busy={storageQuery.isPending || (storageQuery.isFetching && !storageQuery.isPending) || undefined}>
        {storageQuery.isPending && <div className="files-skeleton" role="status" aria-label={t('Loading files…')}>
          {Array.from({ length: 4 }).map((_, index) => <div key={index} className="files-skeleton-row"><span /><div><i /><b /></div></div>)}<span className="sr-only">{t('Loading files…')}</span>
        </div>}
        {usage && !storageQuery.isError && <>
          <section className="files-storage-hero" aria-labelledby="files-storage-usage-title">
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
              {hasTrashedBytes && t('Files in trash still use storage.')}
            </p>
            {(!onComputer || hasTrashedBytes) && <div className="files-storage-hero-actions">
              {!onComputer && <ProductAction variant="primary" onClick={() => navigate('/dashboard/subscription')}><HardDrive size={16} aria-hidden="true" />{t('Manage storage plan')}</ProductAction>}
              {hasTrashedBytes && <ProductAction variant="secondary" onClick={() => selectView('trash')}><Trash2 size={16} aria-hidden="true" />{t('Review trash')}</ProductAction>}
            </div>}
          </section>
          <section className="files-storage-files" aria-labelledby="files-largest-files-title">
            <div className="file-space-head">
              <h2 id="files-largest-files-title" className="files-section-title">{t(storageDirection === 'desc' ? 'Largest files' : 'Smallest files')}</h2>
              <div className="file-space-controls">
                <label><span className="sr-only">{t('File type')}</span>
                  <select value={storageType} onChange={e => updateParams({ type: e.target.value, item: null })}>
                    {storageTypes.map(([key, label]) => <option value={key} key={key}>{t(label)}</option>)}
                  </select>
                </label>
                <label><span className="sr-only">{t('Date modified')}</span>
                  <select value={storageDate} onChange={e => updateParams({ date: e.target.value, item: null })}>
                    {dateOptions.map(([key, label]) => <option value={key} key={key}>{t(label)}</option>)}
                  </select>
                </label>
                <label><span className="sr-only">{t('Files by size')}</span>
                  <select value={storageDirection} onChange={e => updateParams({ direction: e.target.value, item: null })}>
                    <option value="desc">{t('Largest first')}</option><option value="asc">{t('Smallest first')}</option>
                  </select>
                </label>
                {storageFiltered && <button type="button" onClick={() => updateParams({ type: null, date: null, item: null })}>{t('Clear filters')}</button>}
              </div>
            </div>
            {shownItems.length === 0 ? <StateMessage title={t(storageFiltered ? 'No matching files' : 'No stored files yet.')}
              detail={t(storageFiltered ? 'Try another file type or date.' : 'Uploaded files use workspace storage.')} icon={HardDrive} />
              : <ul className="files-list files-storage-list" aria-labelledby="files-largest-files-title">
              {shownItems.filter(item => item.kind !== 'folder' && item.kind !== 'shortcut').map(item => <li key={item.id} className="files-row" data-kind={item.kind} data-color={item.color || undefined}>
                <button type="button" className="files-row-main" onClick={() => { updateParams({ item: item.id }); setInspectorTab('details'); }}>
                  <FileGlyph item={item} />
                  <span className="files-row-copy"><span className="files-row-name" dir="auto">{item.name}</span><span className="files-row-sub">{itemSubtitle(item, locale, t)}</span></span>
                </button>
                <time className="files-row-date" dateTime={item.updatedAt}>{formatDate(item.updatedAt, locale)}</time>
                <span className="files-row-size">{formatBytes(item.retainedBytes ?? item.sizeBytes, locale)}</span>
                <span className="files-row-actions"><button type="button" className="files-icon-button" aria-label={`${t('Move to trash')} ${item.name}`} onClick={() => openDialog({ type: 'trash', item })}><Trash2 size={17} aria-hidden="true" /></button></span>
              </li>)}
            </ul>}
            {storageQuery.hasNextPage && <div className="files-load-more">
              <ProductAction variant="secondary" disabled={!online} busy={storageQuery.isFetchingNextPage} onClick={() => storageQuery.fetchNextPage()}>
                {t('Load more')}
              </ProductAction>
            </div>}
          </section>
        </>}
      </section> : <section className="files-content" aria-busy={openingLink || Boolean(linkToken) || listQuery.isPending || (listQuery.isFetching && !listQuery.isFetchingNextPage) || undefined}>
        {(linkToken || openingLink) && <WorkspaceSkeleton label={t('Opening shared link…')} />}
        {!linkToken && !openingLink && <>
          {listQuery.isPending && <div className="files-skeleton" role="status" aria-label={t('Loading files…')}>
            {Array.from({ length: 5 }).map((_, index) => <div key={index} className="files-skeleton-row"><span /><div><i /><b /></div></div>)}
            <span className="sr-only">{t('Loading files…')}</span>
          </div>}
          {educationHome && items.length === 0 && <FileHomeStart role={ctx.role} t={t} uploading={batchActive}
            onUpload={chooseFiles} onCreateFolder={() => openDialog({ type: 'folder' })} />}
          {!educationHome && !listQuery.isPending && items.length === 0 && <StateMessage className="files-empty"
            illustration={!hasActiveFilters && !folderId && ['home', 'my'].includes(view) ? 'project' : undefined}
            icon={hasActiveFilters ? Search : reviewing ? UserRoundCheck : view === 'trash' ? Trash2 : view === 'starred' ? Star : view === 'shared' ? Share2 : view === 'recent' ? Clock : FolderOpen}
            title={search ? t('No results') : hasActiveFilters ? t('No files match these filters.') : folderId ? t('This folder is empty.') : reviewing ? t('No pending requests') : view === 'shared' ? t('No shared files') : view === 'recent' ? t('No recent files') : view === 'starred' ? t('No starred items') : view === 'trash' ? t('Trash is empty') : t('No files yet')}
            detail={hasActiveFilters ? t('Try another search, or clear filters to see everything.') : reviewing ? t('When someone asks for access to your work, you can review it here.') : view === 'shared' ? t('Files shared with you will appear here.') : view === 'recent' ? t('Files and folders you open appear here.') : view === 'starred' ? t('Star items to find them quickly.') : view === 'trash' ? t('Deleted items appear here.') : t('Choose New to upload a file or create a folder.')}>
            {hasActiveFilters && <ProductAction variant="secondary" onClick={clearFilters}>{t('Clear filters')}</ProductAction>}
          </StateMessage>}
          {!listQuery.isPending && !listQuery.isError && items.length > 0 && <>
            {view === 'my' && canAdd && preferences.suggestFiles && firstPage?.canReviewMoves === true &&
              !listQuery.hasNextPage && !hasActiveFilters && !selectedId && !selectedItems.length &&
              <FileMoveSuggestion items={items} accountId={accountId} workspaceId={workspaceId} parentId={folderId}
                recent={recentDestinations} disabled={bulkBusy || dialogBusy} announce={announce} t={t}
                onReview={(item, destination, trigger) => {
                  dialogTrigger.current = trigger;
                  openDialog({ type: 'move', item, destination, suggested: true });
                }} />}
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
              {educationHome && !selectedItems.length && <FileHomeContinuation items={items} workspaceId={workspaceId}
                role={ctx.role} locale={locale} t={t} Glyph={FileGlyph} onOpen={openPreview} onLocation={showLocation} />}
              {suggestedFolders.length > 0 && renderItemList(suggestedFolders, t('Suggested folders'), { grid: true, heading: t('Suggested folders'), headingAction: <button type="button" className="files-section-action" onClick={() => { setSuggestionsDismissed(true); announce(t('Suggestion dismissed')); }}>{t('Not helpful')}</button> })}
              {suggestedFiles.length > 0 && renderItemList(suggestedFiles, t('Suggested files'), { grid: display === 'grid', heading: t('Suggested files'), headingAction: suggestedFolders.length ? null : <button type="button" className="files-section-action" onClick={() => { setSuggestionsDismissed(true); announce(t('Suggestion dismissed')); }}>{t('Not helpful')}</button> })}
            </>}
            {!homeSections && groupByOpen && recentGroups.map(group => <div key={group.label} className="files-recent-group">
              <h2 className="files-section-title">{group.label}</h2>
              <ul className="files-list" data-display={display} data-selectable={selectable || undefined} aria-label={group.label}>
                {group.items.map(item => renderItemRow(item, order.get(item.id)))}
              </ul>
            </div>)}
            {!homeSections && !groupByOpen && renderItemList(items, currentViewTitle)}
            {!homeSections && groupByOpen && items.length === 0 && renderItemList(items, currentViewTitle)}
          </>}
          {!listQuery.isPending && !listQuery.isError && items.length > 0 && listQuery.hasNextPage && <div className="files-load-more">
            <ProductAction variant="secondary" disabled={!online} busy={listQuery.isFetchingNextPage} onClick={() => listQuery.fetchNextPage()}>
              {t('Load more')}
            </ProductAction>
          </div>}
        </>}
      </section>}
    </div>

    {!blocked && selectedId && !viewerOpen && <Inspector hostedFiles={hostedFiles} feedback={feedback} drafts={drafts} detail={readable ? detailQuery.data : null} client={client} selectedId={selectedId} onLocation={showLocation} onSaved={refresh} query={detailQuery} preview={preview}
      tab={inspectorTab} onTab={setInspectorTab}
      onClose={() => updateParams({ item: null })} onRename={item => openDialog({ type: 'rename', item })}
      onShare={item => openDialog({ type: 'share', item })} onTrash={item => openDialog({ type: 'trash', item })}
      onRestore={restoreItem} onDelete={item => openDialog({ type: 'delete', item })} onDownload={downloadItem} onPreview={openPreview} onOpenItem={openItem}
      onStar={toggleStar} onManageVersions={item => openDialog({ type: 'versions', item })}
      onDuplicate={item => duplicateItem(item, item.shared ? null : item.parentId || null)}
      t={t} locale={locale} online={online} />}

    {!blocked && viewerOpen && selectedId && detail?.kind === 'file' && <PreviewViewer
      previous={previewIndex > 0 ? previewItems[previewIndex - 1] : null} next={previewIndex >= 0 ? previewItems[previewIndex + 1] : null} onStep={openPreview}
      item={detail} detail={detailQuery.data} preview={preview} commentsQuery={commentsQuery}
      key={selectedId + '/' + detail.revision} feedback={feedback} commentBusy={commentBusy} onComment={submitComment} onResolve={resolveComment}
      onClose={() => setViewerOpen(false)} onDownload={downloadItem} onShare={item => { setViewerOpen(false); openDialog({ type: 'share', item }); }}
      t={t} locale={locale} accountId={accountId} online={online} />}

    <UploadPanel uploads={uploads} remaining={remaining} onStop={stopQueue} onDuplicate={confirmDuplicate} onCancel={cancelUploadRow} onRetry={retryUploadRow} onDismiss={() => setUploads(rows => rows.filter(row => ['uploading', 'duplicate'].includes(row.status)))} t={t} />
    <DownloadPanel downloads={downloads} onDismiss={() => setDownloads(rows => rows.filter(row => row.status === 'preparing' || row.status === 'zipping'))}
      onRetry={retryDownload} onDownloadAgain={downloadAgain} t={t} />

    <Dialog open={Boolean(dialog)} onOpenChange={open => { if (!open && !dialogBusy && !bulkBusy) setDialog(null); }}>
      <DialogContent className="files-dialog" lang={locale} onCloseAutoFocus={restoreReviewFocus} aria-busy={dialogBusy || bulkBusy || undefined} closeDisabled={dialogBusy || bulkBusy}>
        {dialog?.type === 'manualAddress' && <>
          <DialogHeader><DialogTitle>{t('Copy restricted link')}</DialogTitle>
            <DialogDescription>{t('Only people who already have access can open this address.')}</DialogDescription>
          </DialogHeader>
          <ManualAddress address={dialog.manualAddress} t={t} />
          <DialogFooter><ProductAction variant="secondary" onClick={() => setDialog(null)}>{t('Done')}</ProductAction></DialogFooter>
        </>}
        {dialog?.type === 'directory' && <FileFolderDialog {...directory} onClose={() => setDialog(null)} />}
        {naming && <>
          <DialogHeader>
            <DialogTitle>{dialog.type === 'folder' ? t('New folder') : t('Rename this item')}</DialogTitle>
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
            queryRoot={queryRoot} client={client} online={online} canReviewMoves={dialog.suggested || firstPage?.canReviewMoves}
            recent={recentDestinations} onChoose={() => setDialogError('')}
            busy={dialogBusy || bulkBusy} error={dialogError} onSubmit={dialog.selection?.length > 1 ? plan => runBulk('move', false, plan) : dialog.type === 'move' ? submitMove : dialog.type === 'copy' ? submitCopy : submitShortcut} onCancel={() => setDialog(null)} t={t} />}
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
          <DialogHeader><DialogTitle>{t('Move to trash')}</DialogTitle><DialogDescription>{dialog.item?.name}</DialogDescription></DialogHeader>
          {hostedFiles && <FileAssignments item={dialog.item} client={client} t={t} online={online} />}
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
        {dialog?.type === 'batchDetail' && currentBatch && <FileBatchDetail batch={currentBatch} online={online}
          busy={bulkBusy} t={t} onRetry={() => runBulk(currentBatch.action, true)} onClose={() => setDialog(null)} />}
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
          <DialogHeader><DialogTitle>{t('Delete forever?')}</DialogTitle><DialogDescription>{t("All items in the bin will be deleted forever. This can't be undone.")}</DialogDescription></DialogHeader>
          {dialogError && <p className="files-dialog-error" role="alert">{dialogError}</p>}
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" disabled={dialogBusy} onClick={() => setDialog(null)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" className="files-danger" busy={dialogBusy} onClick={emptyBin}>{t('Delete all')}</ProductAction>
          </DialogFooter>
        </>}
        {dialog?.type === 'versions' && <>
          <DialogHeader><DialogTitle>{t('Manage versions')}</DialogTitle><DialogDescription>{t('Manage versions for {name}', { name: dialog.item?.name || '' })}</DialogDescription></DialogHeader>
          {detailQuery.isPending && <div className="files-dialog-loading" role="status"><Loader2 size={20} className="files-spin" aria-hidden="true" />{t('Loading files…')}</div>}
          {detailQuery.isError && <p className="files-dialog-error" role="alert">{t('This item is no longer available.')}</p>}
          {readable && detailQuery.data.capabilities.history && <FileVersionHistory key={JSON.stringify([...queryRoot, dialog.item.id])}
            detail={detailQuery.data} queryRoot={queryRoot} client={client} busy={dialogBusy} setBusy={setDialogBusy}
            date={value => formatDate(value, locale, true)} bytes={value => formatBytes(value, locale)} t={t}
            refresh={refresh} onUpload={openVersionPicker} onDownload={downloadVersion} onRestore={restoreVersion} onClose={() => setDialog(null)}>
            {hostedFiles && <FileAssignments item={dialog.item} client={client} t={t} online={online} />}
          </FileVersionHistory>}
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
          <DialogHeader><DialogTitle>{t('Share')}</DialogTitle><DialogDescription>{dialog.item?.name}</DialogDescription></DialogHeader>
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
            <div className="file-restricted">
              <LockKeyhole size={18} aria-hidden="true" />
              <p>{t('Only people who already have access can open this address.')}</p>
              <ProductAction type="button" variant="secondary" onClick={async () => {
                await copyItemLink(dialog.item);
              }}>{t('Copy restricted link')}</ProductAction>
            </div>
            {dialog.manualAddress && <ManualAddress address={dialog.manualAddress} t={t} />}
            {shareStatus && <p className="files-muted" role="status">{shareStatus}</p>}
            <details className="file-link-options" key={dialog.item.id}>
              <summary>{t('Link sharing')}{linksQuery.isSuccess && ' · ' + t('{number} active', { number: linksQuery.data.links.filter(link => link.active).length })}</summary>
            <section className="files-link-share" aria-labelledby="files-link-title">
              <p id="files-link-title" className="files-muted">{t('Creating a link gives eligible signed-in users access, even if you have not added them above.')}</p>
              {linksQuery.isError && <p className="files-dialog-error" role="alert">{t('Share failed')}</p>}
              {linksQuery.data?.links?.length > 0 && <ul className="files-link-list">
                {linksQuery.data.links.map(link => <li key={link.id} data-expired={link.expired || undefined}>
                  <div>
                    <strong>{t(link.active ? 'Signed-in link' : 'Expired')}</strong>
                    <span>{t(roleName(link.capability))} · {link.expiresAt
                      ? t('Expires {date}', { date: formatDate(link.expiresAt, locale, true) }) : t('Never expires')}</span>
                  </div>
                  <ProductAction variant="quiet" disabled={dialogBusy} onClick={() => revokeLink(link)}>
                    {t(link.active ? 'Revoke link' : 'Remove link')}
                  </ProductAction>
                </li>)}
              </ul>}
              <div className="files-link-controls">
                <FileRole t={t} aria-label={t('Link access')} value={linkCapability} disabled={dialogBusy || !linksQuery.isSuccess || (linksQuery.data?.links?.length || 0) >= 5}
                  onChange={event => setLinkCapability(event.target.value)} />
                <select aria-label={t('Link expiry')} className="v-field" value={linkExpiry} disabled={dialogBusy || (linksQuery.data?.links?.length || 0) >= 5}
                  onChange={event => setLinkExpiry(event.target.value)}>
                  {linkExpiryOptions.map(([value, hours]) => <option key={value} value={value}>
                    {hours === null ? t('Never expires') : hours === 24 ? t('1 day') : t('{days} days', { days: hours / 24 })}
                  </option>)}
                </select>
                <ProductAction variant="secondary" type="button" busy={dialogBusy} disabled={!linksQuery.isSuccess || (linksQuery.data?.links?.length || 0) >= 5} onClick={createLink}>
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
            </details>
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
                <label htmlFor="files-share-email">{t('Share with a person or a list')}</label>
                <div className="files-share-row">
                  <input id="files-share-email" type="text" inputMode="email" autoComplete="off" spellCheck={false} autoCapitalize="none"
                    autoFocus className="v-field" placeholder={t('Email address')} value={dialogValue} disabled={dialogBusy}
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
                }}>{t(recipientPlan ? 'Back' : 'Close')}</ProductAction>
                <ProductAction variant="primary" type="submit" disabled={!dialogValue.trim() || !online} busy={dialogBusy}>
                  {recipientPlan ? t('Share with {count} people', { count: recipientPlan.emails.length })
                    : t(recipients.multiple ? 'Review access' : 'Share')}
                </ProductAction>
              </DialogFooter>
            </form>
          </div>
        </>}
        {dialog?.type === 'settings' && <FilesSettingsDialog cachedPreferences={cachedPreferences} t={t} locale={locale} preferences={preferences} onPreferences={updatePreferences}
          preference={preference} displaySettings={displaySettings} updateDisplaySettings={updateDisplaySettings} onClose={() => setDialog(null)} navigate={navigate} onShortcuts={() => openDialog({ type: 'shortcuts' })} />}
        {dialog?.type === 'shortcuts' && <KeyboardShortcutsDialog t={t} onClose={() => setDialog(null)} />}
      </DialogContent>
    </Dialog>
  </div>);
}

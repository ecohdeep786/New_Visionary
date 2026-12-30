import { useWorkspaceDraftScope } from '@/hooks/useWorkspaceDraftScope';
import { SearchField, StateMessage, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlignLeft, ArrowLeft, ArrowUpDown, BarChart3, CalendarDays, CheckSquare, ChevronDown, ChevronLeft, ChevronRight,
  ChevronsUpDown, Circle, CircleDot, Clock, Copy, Download, ExternalLink, Eye, FileInput, FileUp, Folder, GripVertical,
  Hash, Heading, Heart, Image as ImageIcon, Layers, Link2, Loader2, MoreVertical, Palette,
  PieChart, Plus, PlusCircle, Redo2, SlidersHorizontal, Square, Star, Table2, ThumbsUp, Trash2,
  Type, Undo2, Upload, UserPlus, Users, Video, X,
} from 'lucide-react';
import { editedFileName, flushWrites } from '@/lib/editorWrites';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import { cacheFormDraft, clearFormDraft, readFormDraft } from '@/services/continuityCache';
import ProductAction from '@/components/ui/ProductAction';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  downloadBlob, FilesPickerDialog, LibraryCreateMenu, ResourceShareDialog, formatWhen, useNativeItem,
  LibraryLayout, RowTime,
} from '@/components/dashboard/WorkspaceAppsShared';
import {
  BRANCHABLE_FORM_TYPES, DISPLAY_ITEM_TYPES, EMAIL_MODES, FORM_ACCENTS, FORM_BACKGROUNDS,
  FORM_FONT_SIZES, FORM_FONTS, FORM_GALLERY_TEMPLATES, FORM_MAX_OPTIONS, FORM_MAX_QUESTIONS, FORM_TEMPLATES,
  GOOGLE_QUESTION_TYPES, GRADED_FORM_TYPES, LEGACY_FORM_TYPES, NUMBER_OPERATORS, OPTION_IMAGE_TYPES,
  QUESTION_TYPES_WITH_OPTIONS, RATING_ICONS, RESPONSE_COPY_MODES, TEXT_OPERATORS,
  VALIDATION_TYPES, answerErrorMessage, answerIsEmpty, answerableQuestions, buildResponsePayload, buildResponseSheet,
  collectEmailModeFor, confirmationContent, convertFormQuestion, copyFormName, createFormQuestion,
  createFormTemplate, duplicateFormQuestion, ensureOptionImages, formClosedState, formProgress,
  formPublishReady, formResponseOverview, formatAnswerForQuestion, groupQuestionsBySection,
  insertFormItemAfter, invalidAnswerIds, isAnswerableType, isDisplayItem, isValidEmail,
  isResponseDestination, mergeResponseSheet, missingRequiredIds, moveFormQuestion, normalizeFileUpload, normalizeFormContent, normalizeFormTheme, normalizeValidation,
  normalizeFormSettings, orderedQuestionsForRespondent, optionsForRespondent, pieChartGradient,
  questionNumberMap, questionTypeHasOptions, questionTypeIsGrid, questionTypeSupportsBranching,
  questionTypeSupportsImages, ratingValues, removeFormQuestion, reorderFormQuestions,
  responseSheetChanged, responseSummaries, safeExternalVideoUrl, starRatingValues, summaryCountRows, themeCssVars, videoEmbedInfo,
  withOptionImage,
} from '@/lib/formFormat';
import { conversationName } from '@/lib/messageFormat';
import '@/styles/workspace-apps.css';
import '@/styles/forms-google-material3.css';

// Google Forms question order (2026 live editor). Legacy contract types "number" and "picture_choice"
// ("Picture choice") stay supported for existing forms; retired non-Google classes forms-welcome and
// forms-style-toggle and the legacy rating label "Rating scale" are intentionally not rendered as
// separate surfaces anymore (rating renders as Linear scale, star_rating as Rating).
const TYPE_ORDER = GOOGLE_QUESTION_TYPES;
const ALL_TYPE_ORDER = [...GOOGLE_QUESTION_TYPES, ...DISPLAY_ITEM_TYPES, ...LEGACY_FORM_TYPES];
const TYPE_LABELS = {
  short_text: 'Short answer', long_text: 'Paragraph', multiple_choice: 'Multiple choice', checkboxes: 'Checkboxes',
  dropdown: 'Drop-down', file_upload: 'File upload', rating: 'Linear scale', star_rating: 'Rating',
  multiple_choice_grid: 'Multiple-choice grid', checkbox_grid: 'Tick box grid', date: 'Date', time: 'Time',
  number: 'Number', picture_choice: 'Picture choice',
  title_description: 'Title and description', image: 'Image', video: 'Video', section: 'Section',
};
const TYPE_ICONS = {
  short_text: Type, long_text: AlignLeft, multiple_choice: CircleDot, checkboxes: CheckSquare, dropdown: ChevronDown,
  file_upload: FileUp, rating: SlidersHorizontal, star_rating: Star, multiple_choice_grid: Table2, checkbox_grid: Table2,
  date: CalendarDays, time: Clock, number: Hash, picture_choice: ImageIcon,
  title_description: Heading, image: ImageIcon, video: Video, section: Layers,
};
const ACCENT_NAMES = {
  '#0071e3': 'Blue', '#673ab7': 'Deep purple', '#3f51b5': 'Indigo', '#009688': 'Teal', '#4caf50': 'Green',
  '#ff9800': 'Orange', '#f44336': 'Red', '#e91e63': 'Pink', '#db4437': 'Brick red', '#4285f4': 'Cornflower blue',
  '#03a9f4': 'Light blue', '#00bcd4': 'Cyan', '#ff5722': 'Red orange', '#607d8b': 'Blue grey', '#9e9e9e': 'Grey',
  '#5746e3': 'Deep purple',
};
const RATING_ICON_LABELS = { star: 'Star', heart: 'Heart', thumbs_up: 'Thumbs up' };
const MAX_FORM_LINKS = 5;
const SCALE_ENDS = [2, 3, 4, 5, 6, 7, 8, 9, 10];
const EMAIL_MODE_LABELS = { none: 'Do not collect', verified: 'Verified', input: 'Responder input' };
const COPY_MODE_LABELS = { off: 'Off', when_requested: 'When requested', always: 'Always' };
const VALIDATION_TYPE_LABELS = { number: 'Number', text: 'Text', length: 'Length', regex: 'Regular expression' };
const OPERATOR_LABELS = {
  greater_than: 'greater than', greater_than_or_equal: 'greater than or equal to', less_than: 'less than',
  less_than_or_equal: 'less than or equal to', equal_to: 'equal to', not_equal_to: 'not equal to',
  between: 'between', not_between: 'not between', contains: 'contains', does_not_contain: 'does not contain',
  starts_with: 'starts with', ends_with: 'ends with',
};
const FILE_TYPE_LABELS = {
  any: 'Any file type', document: 'Documents', spreadsheet: 'Spreadsheets', presentation: 'Presentations',
  pdf: 'PDF', image: 'Images', video: 'Videos', audio: 'Audio',
};
const CHART_COLORS = ['#4285f4', '#673ab7', '#009688', '#ff9800', '#f44336', '#e91e63', '#3f51b5', '#4caf50'];

function typeLabel(type, t) { return t(TYPE_LABELS[type] || type); }
function FormsPlus() {
  return <span className="forms-template-plus" aria-hidden="true"><Plus size={24} strokeWidth={1.6} /></span>;
}
function fileMatchesTypes(file, allowedTypes) {
  if (!Array.isArray(allowedTypes) || !allowedTypes.length || allowedTypes.includes('any')) return true;
  const type = String(file?.type || '').toLowerCase();
  const name = String(file?.name || '').toLowerCase();
  return allowedTypes.some(kind => {
    if (kind === 'image') return type.startsWith('image/');
    if (kind === 'video') return type.startsWith('video/');
    if (kind === 'audio') return type.startsWith('audio/');
    if (kind === 'pdf') return type === 'application/pdf' || name.endsWith('.pdf');
    if (kind === 'spreadsheet') return /spreadsheet|excel|csv/.test(type) || /\.(xlsx?|csv|ods)$/.test(name);
    if (kind === 'presentation') return /presentation|powerpoint/.test(type) || /\.(pptx?|odp)$/.test(name);
    if (kind === 'document') return /word|document|text\//.test(type) || /\.(docx?|txt|rtf|odt)$/.test(name);
    return true;
  });
}
function acceptForFileTypes(allowedTypes) {
  if (!Array.isArray(allowedTypes) || allowedTypes.includes('any')) return '';
  const out = [];
  if (allowedTypes.includes('image')) out.push('image/*');
  if (allowedTypes.includes('video')) out.push('video/*');
  if (allowedTypes.includes('audio')) out.push('audio/*');
  if (allowedTypes.includes('pdf')) out.push('.pdf', 'application/pdf');
  if (allowedTypes.includes('spreadsheet')) out.push('.xlsx', '.xls', '.csv', '.ods');
  if (allowedTypes.includes('presentation')) out.push('.pptx', '.ppt', '.odp');
  if (allowedTypes.includes('document')) out.push('.docx', '.doc', '.txt', '.rtf', '.odt');
  return Array.from(new Set(out)).join(',');
}
function PopoverMenu({ label, icon: Icon, className = '', buttonClassName = 'forms-icon-btn', panelClassName = '', children }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const trigger = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const actions = () => [...(ref.current?.querySelectorAll('[role="menuitem"]:not(:disabled)') || [])]
      .filter(item => item.getClientRects().length);
    actions()[0]?.focus();
    const onDown = event => { if (!ref.current?.contains(event.target)) setOpen(false); };
    const onKey = event => {
      if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); return; }
      if (event.key === 'Tab') { setOpen(false); return; }
      if (!ref.current?.contains(event.target) || !['Home', 'End', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
      const choices = actions();
      if (!choices.length) return;
      event.preventDefault();
      const index = choices.indexOf(event.target);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1 :
        (index + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length;
      choices[next].focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return <div className={`forms-menu ${className}`.trim()} ref={ref}>
    <button ref={trigger} type="button" className={buttonClassName} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      {Icon ? <Icon size={18} aria-hidden="true" /> : null}
    </button>
    {open && <div className={`forms-menu-panel ${panelClassName}`.trim()} role="menu" aria-label={label}>{children(() => { setOpen(false); trigger.current?.focus(); })}</div>}
  </div>;
}
async function copyTextWithFallback(value) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(value); return true; } catch { /* fall through to legacy copy */ }
  }
  try {
    const field = document.createElement('textarea');
    field.value = value;
    field.setAttribute('readonly', '');
    field.style.position = 'fixed';
    field.style.opacity = '0';
    field.style.pointerEvents = 'none';
    document.body.appendChild(field);
    field.select();
    field.setSelectionRange(0, field.value.length);
    const copied = typeof document.execCommand === 'function' && document.execCommand('copy');
    field.remove();
    return Boolean(copied);
  } catch { return false; }
}

function FormFileImage({ formItemId, itemId, filesClient, client, alt, t }) {
  const [url, setUrl] = useState(''); const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true; let objectUrl = '';
    setUrl(''); setFailed(false);
    if (!itemId) return undefined;
    async function loadThroughFiles() {
      const { blob } = await filesClient.content(itemId);
      if (!alive) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }
    async function load() {
      try {
        if (formItemId && typeof client?.embeddedMedia === 'function') {
          const media = await client.embeddedMedia(formItemId, itemId);
          if (!alive) return;
          if (media?.url) { setUrl(media.url); return; }
          if (media?.blob) { objectUrl = URL.createObjectURL(media.blob); setUrl(objectUrl); return; }
        }
        await loadThroughFiles();
      } catch {
        if (!alive) return;
        try { await loadThroughFiles(); }
        catch { if (alive) setFailed(true); }
      }
    }
    void load();
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [formItemId, itemId, filesClient, client]);
  if (failed) return <span className="forms-picture-empty"><ImageIcon size={22} aria-hidden="true" /><span>{t('Image unavailable')}</span></span>;
  if (!url) return <span className="forms-picture-empty"><span>{t('Loading…')}</span></span>;
  return <img src={url} alt={alt || ''} />;
}

function FormsHome({ t, locale, client, filesClient, queryRoot, account, ctx }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [view, setView] = useState('grid');
  const [sort, setSort] = useState('az');
  const [owner, setOwner] = useState('anyone');
  const [bin, setBin] = useState(false);
  const [templatePreference, setTemplatePreference] = useState(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const gallery = useRef(null);
  const galleryTrigger = useRef(null);
  useEffect(() => {
    if (!galleryOpen) return;
    const dialog = gallery.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      galleryTrigger.current?.focus({ preventScroll: true });
    };
  }, [galleryOpen]);
  const [busyTemplate, setBusyTemplate] = useState('');
  const [createError, setCreateError] = useState('');
  const [notice, setNotice] = useState('');
  const [shareItem, setShareItem] = useState(null);
  const [busyItem, setBusyItem] = useState('');
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const listQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'forms', 'list', bin ? 'bin' : 'active'], retry: false,
    queryFn: ({ signal }) => client.appList('forms', bin ? { trash: 1 } : {}, signal),
  });
  const [openingFiles, setOpeningFiles] = useState(false);
  const pendingFiles = useRef(null);
  useEffect(() => () => pendingFiles.current?.abort(), [filesClient, bin]);
  async function organizeForms() {
    if (openingFiles) return;
    const request = new AbortController();
    pendingFiles.current = request;
    setOpeningFiles(true); setNotice('');
    try {
      await filesClient.list({ view: 'home', type: 'form' }, request.signal);
      if (!request.signal.aborted) navigate('/dashboard/files?view=home&type=form');
    } catch {
      if (!request.signal.aborted) setNotice(t('Folders are unavailable in this workspace.'));
    } finally {
      if (pendingFiles.current === request) {
        pendingFiles.current = null;
        setOpeningFiles(false);
      }
    }
  }
  const templates = FORM_TEMPLATES.map(template => ({ ...template, label: t(template.label) }));
  const galleryTemplates = FORM_GALLERY_TEMPLATES.map(template => ({ ...template, label: t(template.label) }));
  const items = useMemo(() => {
    const term = search.trim().toLowerCase();
    const me = account?.id;
    return (listQuery.data?.items || [])
      .filter(item => bin ? Boolean(item.trashedAt) : !item.trashedAt)
      .filter(item => !term || String(item.name || '').toLowerCase().includes(term))
      .filter(item => owner === 'anyone' || (item.ownerUid && item.ownerUid === me))
      .sort((a, b) => {
        if (sort === 'updated') return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
        const order = String(a.name || '').localeCompare(String(b.name || ''), locale, { sensitivity: 'base' });
        return sort === 'az' ? order : -order;
      });
  }, [listQuery.data, search, owner, sort, bin, locale, account?.id]);
  function invalidateList() { return queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'forms', 'list'] }); }

  async function createFromTemplate(template) {
    if (busyTemplate) return;
    setBusyTemplate(template.id); setCreateError('');
    const name = template.id === 'blank' ? t('Untitled form') : template.label;
    try {
      const content = createFormTemplate(template.id, name);
      const created = await client.appCreate('forms', name, content);
      queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
      void invalidateList();
      setGalleryOpen(false);
      navigate('?item=' + encodeURIComponent(created.item.id));
    } catch (cause) {
      setCreateError(cause?.message || t('Could not create form. Try again.'));
    } finally { setBusyTemplate(''); }
  }
  async function copyForm(item) {
    if (busyItem) return;
    setBusyItem(item.id); setNotice('');
    try {
      const detail = await client.detail(item.id);
      const name = copyFormName(item.name || detail.item?.name || t('Untitled form'));
      const created = await client.appCreate('forms', name, { ...detail.content, title: name, published: false, acceptingResponses: true, linkedSheetId: '' });
      queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
      await invalidateList();
      setNotice(t('Form copied.'));
    } catch (cause) { setNotice(cause?.message || t('Action could not be completed.')); }
    finally { setBusyItem(''); }
  }
  async function runItemAction(action, item) {
    if (busyItem) return;
    setBusyItem(item.id); setNotice('');
    try {
      if (action === 'rename') {
        const name = renameDraft.trim();
        if (!name || typeof client.renameItem !== 'function') return;
        await client.renameItem(item.id, name);
        queryClient.removeQueries({ queryKey: [...queryRoot, 'apps', 'item', item.id], exact: true, type: 'inactive' });
        setRenameTarget(null); setNotice(t('Form renamed.'));
      } else if (action === 'trash') {
        if (typeof client.trashItem !== 'function') return;
        await client.trashItem(item.id); setDeleteTarget(null); setNotice(t('Form moved to bin.'));
      } else if (action === 'restore') {
        if (typeof client.restoreItem !== 'function') return;
        await client.restoreItem(item.id); setNotice(t('Form restored.'));
      } else if (action === 'delete') {
        if (typeof client.deleteItemForever !== 'function') return;
        await client.deleteItemForever(item.id); setDeleteTarget(null); setNotice(t('Form deleted forever.'));
      } else if (action === 'empty') {
        if (typeof client.emptyTrash !== 'function') return;
        await client.emptyTrash('forms'); setDeleteTarget(null); setNotice(t('Bin emptied.'));
      }
      await invalidateList();
    } catch (cause) { setNotice(cause?.message || t('Action could not be completed.')); }
    finally { setBusyItem(''); }
  }
  function openRename(item) { setRenameTarget(item); setRenameDraft(item.name || ''); }
  const canLifecycle = typeof client.renameItem === 'function';
  const templatesOpen = templatePreference ?? (ctx?.role !== 'student' ||
    (!bin && !search.trim() && listQuery.isSuccess && !listQuery.data?.items?.length));
  const blank = templates.find(template => template.id === 'blank');

  return <div className="v-page v-apps-page v-forms-home" lang={locale}>
    <header className="forms-topbar forms-home-topbar">
      <h1>{t('Forms')}</h1>
      <SearchField className="forms-topbar-search" label={t('Search')} value={search}
        onValueChange={setSearch} clearLabel={t('Clear search')} />
      {!templatesOpen && blank && <LibraryCreateMenu t={t} triggerRef={galleryTrigger} busy={Boolean(busyTemplate)} blankLabel={blank.label}
        onBlank={() => void createFromTemplate(blank)} onGallery={() => setGalleryOpen(true)}
        onShowTemplates={() => setTemplatePreference(true)} />}
    </header>
    {templatesOpen && <section className="forms-home-band" aria-label={t('Start a new form')}>
      <div className="forms-home-band-inner">
        <div className="forms-home-band-head">
          <h2>{t('Start a new form')}</h2>
          <div className="forms-home-band-actions">
            <button type="button" ref={galleryTrigger} className="forms-gallery-btn" onClick={() => setGalleryOpen(true)}>
              <span>{t('Template gallery')}</span>
              <ChevronsUpDown size={16} aria-hidden="true" />
            </button>
            <PopoverMenu label={t('More actions')} icon={MoreVertical} buttonClassName="forms-icon-btn forms-home-kebab" panelClassName="forms-menu-panel-end">
              {close => <>
                <button type="button" role="menuitem" onClick={() => { close(); setTemplatePreference(!templatesOpen); }}>{templatesOpen ? t('Hide all templates') : t('Show all templates')}</button>
                <button type="button" role="menuitem" onClick={() => { close(); setBin(value => !value); }}>{bin ? t('Back to forms') : t('Show bin')}</button>
              </>}
            </PopoverMenu>
          </div>
        </div>
        <div className="forms-template-strip">
          {templates.map(template => <button key={template.id} type="button" className="forms-template-card" disabled={Boolean(busyTemplate)} aria-busy={busyTemplate === template.id || undefined} onClick={() => void createFromTemplate(template)}>
            <span className={`forms-template-preview${template.id === 'blank' ? ' is-blank' : ''}`} data-template={template.id} aria-hidden="true">
              {template.id === 'blank' ? <FormsPlus /> : <>
                <span className="forms-template-band" /><span className="forms-template-line" /><span className="forms-template-line is-short" /><span className="forms-template-line" /><span className="forms-template-line is-short" />
              </>}
            </span>
            <span className="forms-template-label">{template.label}</span>
          </button>)}
        </div>
      </div>
    </section>}
    {createError && !galleryOpen && <p className="forms-home-error" role="alert">{createError}</p>}
    <section className="forms-home-recent" aria-label={t('Recent forms')}>
      <div className="forms-home-recent-head">
        <h2>{t('Recent forms')}</h2>
        {(items.length > 0 || owner !== 'anyone') && <select className="forms-owner-select" aria-label={t('Owner')} value={owner} onChange={event => setOwner(event.target.value)}>
          <option value="anyone">{t('Owned by anyone')}</option>
          <option value="me">{t('Owned by me')}</option>
        </select>}
        <div className="forms-home-controls">
          {items.length > 0 && <LibraryLayout className="forms-view-toggle" layout={view} setLayout={setView}
            label={t('View')} gridLabel={t('Grid view')} listLabel={t('List view')} />}
          {items.length > 0 && <button type="button" className="forms-sort-btn" aria-label={t('Sort by name')} title={sort === 'az' ? t('Sort A to Z') : sort === 'za' ? t('Sort Z to A') : t('Last modified')} onClick={() => setSort(value => value === 'az' ? 'za' : value === 'za' ? 'updated' : 'az')}>
            <span>{sort === 'az' ? 'A–Z' : sort === 'za' ? 'Z–A' : t('Recent')}</span><ArrowUpDown size={14} aria-hidden="true" />
          </button>}
          <button type="button" className="forms-sort-btn forms-bin-btn" aria-pressed={bin} onClick={() => setBin(value => !value)}>
            <Trash2 size={15} aria-hidden="true" /><span>{bin ? t('Back to forms') : t('Bin')}</span>
          </button>
          {!bin && <button type="button" className="forms-icon-btn" aria-label={t('Organize forms in File')} title={t('Organize forms in File')} disabled={openingFiles} aria-busy={openingFiles} onClick={organizeForms}><Folder size={18} aria-hidden="true" /></button>}
        </div>
      </div>
      {bin && <div className="forms-bin-banner" role="status">
        <span>{t('Forms in the bin can be restored.')}</span>
        {items.length > 0 && typeof client.emptyTrash === 'function' && <ProductAction variant="quiet" disabled={Boolean(busyItem)} onClick={() => setDeleteTarget({ type: 'empty', item: null })}>{t('Empty bin')}</ProductAction>}
      </div>}
      {listQuery.isPending && <WorkspaceSkeleton label={t('Loading…')} />}
      {listQuery.isError && <StateMessage tone="error" title={t('Could not load items.')}>
        <ProductAction variant="secondary" onClick={() => listQuery.refetch()}>{t('Try again')}</ProductAction>
      </StateMessage>}
      {listQuery.isSuccess && items.length === 0 && <StateMessage
        illustration={search.trim() || bin ? undefined : 'forms'}
        title={search.trim() ? t('No results') : bin ? t('Bin is empty') : t('No forms yet')}
        detail={search.trim() ? t('Try a different search.') : !bin && !templatesOpen ? t('Create your first form to get started.') : undefined} />}
      {listQuery.isSuccess && items.length > 0 && <ul className={`forms-home-cards${view === 'list' ? ' is-list' : ''}`} aria-label={t('Forms')}>
        {items.map(item => <li key={item.id}>
          <article className="forms-home-card" data-bin={bin || undefined}>
            <button type="button" className="forms-home-card-open" disabled={bin} onClick={() => navigate('?item=' + encodeURIComponent(item.id))}>
              <span className="forms-home-thumb" aria-hidden="true">
                <span className="forms-thumb-band" />
                <span className="forms-thumb-title" />
                <span className="forms-thumb-line" /><span className="forms-thumb-line is-short" /><span className="forms-thumb-line" />
              </span>
              <span className="forms-home-card-copy">
                <strong dir="auto" title={item.name}>{item.name}</strong>
                <span className="forms-home-card-meta">
                  {item.shared && <Users size={13} aria-hidden="true" />}
                  <span className="forms-home-card-meta-text">
                    {bin ? t('Moved to bin {when}', { when: formatWhen(item.trashedAt || item.updatedAt, locale) }) : <RowTime value={item.updatedAt} locale={locale} describe={when => t('Edited {when}', { when })} />}
                    {item.shared ? ` · ${t('Shared')}` : ''}
                  </span>
                </span>
              </span>
            </button>
            <PopoverMenu label={t('More actions')} icon={MoreVertical} className="forms-home-card-menu" buttonClassName="forms-icon-btn forms-home-card-menu-btn" panelClassName="forms-menu-panel-end">
              {close => bin ? <>
                <button type="button" role="menuitem" disabled={busyItem === item.id || typeof client.restoreItem !== 'function'} onClick={async () => { close(); await runItemAction('restore', item); }}>{t('Restore')}</button>
                <button type="button" role="menuitem" disabled={busyItem === item.id || typeof client.deleteItemForever !== 'function'} onClick={() => { close(); setDeleteTarget({ type: 'delete', item }); }}>{t('Delete forever')}</button>
              </> : <>
                <button type="button" role="menuitem" onClick={() => { close(); navigate('?item=' + encodeURIComponent(item.id)); }}>{t('Open')}</button>
                <button type="button" role="menuitem" onClick={() => { close(); window.open('?item=' + encodeURIComponent(item.id), '_blank'); }}>{t('Open in new tab')}</button>
                {canLifecycle && <button type="button" role="menuitem" disabled={busyItem === item.id} onClick={() => { close(); openRename(item); }}>{t('Rename')}</button>}
                <button type="button" role="menuitem" disabled={busyItem === item.id} onClick={() => { close(); void copyForm(item); }}>{t('Make a copy')}</button>
                <button type="button" role="menuitem" onClick={() => { close(); setShareItem(item); }}>{t('Share')}</button>
                {typeof client.trashItem === 'function' && <button type="button" role="menuitem" disabled={busyItem === item.id} onClick={() => { close(); setDeleteTarget({ type: 'trash', item }); }}>{t('Move to bin')}</button>}
              </>}
            </PopoverMenu>
          </article>
        </li>)}
      </ul>}
    </section>
    {galleryOpen && <dialog ref={gallery} className="forms-gallery-view" aria-label={t('Template gallery')}
      onCancel={() => setGalleryOpen(false)}>
      <header className="forms-gallery-view-head">
        <button type="button" className="forms-icon-btn" aria-label={t('Back')} title={t('Back')} onClick={() => { gallery.current?.close(); setGalleryOpen(false); }}><ArrowLeft size={20} aria-hidden="true" /></button>
        <h2>{t('Template gallery')}</h2>
      </header>
      <div className="forms-gallery-view-body">
        <div className="forms-gallery-tabs" role="tablist" aria-label={t('Template gallery')}><span role="tab" aria-selected="true" className="is-active">{t('General')}</span></div>
        {createError && <p className="forms-home-error" role="alert">{createError}</p>}
        <div className="forms-gallery-grid">
          {galleryTemplates.map(template => <button key={template.id} type="button" className="forms-gallery-card" disabled={Boolean(busyTemplate)} aria-busy={busyTemplate === template.id || undefined} onClick={() => void createFromTemplate(template)}>
            <span className={`forms-template-preview${template.id === 'blank' ? ' is-blank' : ''}`} data-template={template.id} aria-hidden="true">
              {template.id === 'blank' ? <FormsPlus /> : <>
                <span className="forms-template-band" /><span className="forms-template-line" /><span className="forms-template-line is-short" /><span className="forms-template-line" /><span className="forms-template-line is-short" />
              </>}
            </span>
            <span className="forms-template-label">{template.label}</span>
          </button>)}
        </div>
      </div>
    </dialog>}
    {notice && <div className="forms-notice" role="status"><span>{notice}</span><button type="button" onClick={() => setNotice('')} aria-label={t('Close')}><X size={16} aria-hidden="true" /></button></div>}
    <Dialog open={Boolean(renameTarget)} onOpenChange={open => { if (!open) setRenameTarget(null); }}>
      <DialogContent className="files-dialog forms-rename-dialog" lang={locale}>
        <DialogHeader><DialogTitle>{t('Rename form')}</DialogTitle><DialogDescription>{t('Enter a new name for this form.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={event => { event.preventDefault(); if (renameTarget) void runItemAction('rename', renameTarget); }}>
          <label htmlFor="forms-rename-input">{t('Form name')}</label>
          <input id="forms-rename-input" autoFocus className="v-field" maxLength={180} value={renameDraft} onChange={event => setRenameDraft(event.target.value)} required />
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" type="button" onClick={() => setRenameTarget(null)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit" disabled={!renameDraft.trim() || busyItem === renameTarget?.id}>{t('Save')}</ProductAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <Dialog open={Boolean(deleteTarget)} onOpenChange={open => { if (!open) setDeleteTarget(null); }}>
      <DialogContent className="files-dialog forms-delete-dialog" lang={locale}>
        <DialogHeader>
          <DialogTitle>{deleteTarget?.type === 'delete' ? t('Delete forever?') : deleteTarget?.type === 'empty' ? t('Empty bin?') : t('Move to bin?')}</DialogTitle>
          <DialogDescription>{deleteTarget?.item?.name || t('Forms in the bin can be restored.')}</DialogDescription>
        </DialogHeader>
        <p className="apps-muted">{deleteTarget?.type === 'delete' || deleteTarget?.type === 'empty'
           ? t('This permanently deletes the selected forms and their responses. This cannot be undone.')
          : t('You can restore forms from the bin later.')}</p>
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" onClick={() => setDeleteTarget(null)}>{t('Cancel')}</ProductAction>
          <ProductAction variant={deleteTarget?.type === 'trash' ? 'primary' : 'secondary'} busy={Boolean(busyItem)} onClick={() => {
            const target = deleteTarget; if (!target) return;
            void runItemAction(target.type === 'trash' ? 'trash' : target.type === 'delete' ? 'delete' : 'empty', target.item);
          }}>{deleteTarget?.type === 'delete' ? t('Delete forever') : deleteTarget?.type === 'empty' ? t('Empty bin') : t('Move to bin')}</ProductAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <ResourceShareDialog open={Boolean(shareItem)} onOpenChange={open => { if (!open) setShareItem(null); }} item={shareItem} workspaceId={ctx?.workspaceId} accountId={account?.id} t={t} locale={locale} />
  </div>;
}

function FormRespondent({ itemId, content, preview, locale, t, client, account, filesClient, draftScope }) {
  const theme = normalizeFormTheme(content.theme);
  const settings = normalizeFormSettings(content);
  const closedState = formClosedState(content);
  const emailMode = collectEmailModeFor(content);
  const savedDraft = useMemo(() => {
    if (preview || settings.disableAutosave) return { answers: {}, otherActive: {} };
    return readFormDraft(itemId, draftScope);
  }, [itemId, draftScope, preview, settings.disableAutosave]);
  const [answers, setAnswers] = useState(savedDraft.answers || {});
  const [otherActive, setOtherActive] = useState(savedDraft.otherActive && typeof savedDraft.otherActive === 'object' ? savedDraft.otherActive : {});
  const [missingIds, setMissingIds] = useState([]);
  const [invalidIds, setInvalidIds] = useState([]);
  const [uploadErrors, setUploadErrors] = useState({});
  const [uploading, setUploading] = useState({});
  const [fillError, setFillError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [submitResult, setSubmitResult] = useState(null);
  const [previewResult, setPreviewResult] = useState(null);
  const [editingResponse, setEditingResponse] = useState(false);
  const [respondentEmail, setRespondentEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [sendCopy, setSendCopy] = useState(false);
  const [copyEmail, setCopyEmail] = useState('');
  const prefilledRef = useRef(false);
  const myResponseQuery = useQuery({
    queryKey: ['account', account?.id, 'forms', 'mine', itemId, draftScope], retry: false,
    enabled: Boolean(!preview && account?.id),
    queryFn: ({ signal }) => client.myFormResponse(itemId, signal),
  });
  const mySubmitted = myResponseQuery.data?.submitted
     ? { submitted: true, ...myResponseQuery.data.response, feedbackReleased: myResponseQuery.data.response?.feedbackReleased ?? myResponseQuery.data.feedbackReleased }
    : null;
  const persisted = submitResult?.submitted
    ? { ...mySubmitted, ...submitResult, answers: submitResult.answers || mySubmitted?.answers || answers }
    : mySubmitted;
  const recorded = preview ? previewResult : persisted;
  const showThanks = Boolean(recorded && !editingResponse && (preview || submitResult?.submitted || !settings.allowMultiple || settings.allowResponseEditing));
  const summaryQuery = useQuery({
    queryKey: ['account', account?.id, 'forms', 'respondent-summary', itemId, draftScope], retry: false,
    enabled: Boolean(showThanks && !preview && settings.showResultsSummary && typeof client.formResponses === 'function'),
    queryFn: ({ signal }) => client.formResponses(itemId, signal),
  });
  const orderedQuestions = useMemo(() => orderedQuestionsForRespondent(content), [content]);
  const respondentCache = useMemo(() => {
    const map = new Map();
    for (const question of orderedQuestions) {
      map.set(question.id, {
        options: optionsForRespondent(question),
        columns: question.shuffleOptions === true && Array.isArray(question.columns) ? optionsForRespondent({ ...question, options: question.columns }) : (question.columns || []),
      });
    }
    return map;
  }, [orderedQuestions]);
  const visibleQuestions = useMemo(() => {
    const questions = orderedQuestions; const out = []; const seen = new Set(); let index = 0;
    while (index >= 0 && index < questions.length && out.length < 150) {
      const q = questions[index]; if (!q || seen.has(q.id)) break; seen.add(q.id); out.push(q);
      const jump = q.branchTo && String(answers[q.id] ?? '') === String(q.branchWhen ?? '') ? questions.findIndex(row => row.id === q.branchTo) : -1;
      index = jump >= 0 ? jump : index + 1;
    }
    return out;
  }, [orderedQuestions, answers]);
  const pages = useMemo(() => groupQuestionsBySection(visibleQuestions), [visibleQuestions]);
  const safePageIndex = Math.min(pageIndex, Math.max(0, pages.length - 1));
  const currentPage = pages[safePageIndex] || { title: '', description: '', questions: [] };
  const numberMap = useMemo(() => questionNumberMap(visibleQuestions), [visibleQuestions]);
  const confirmation = confirmationContent(content);
  const progress = formProgress(visibleQuestions, answers);
  const themeStyle = themeCssVars(theme);

  useEffect(() => {
    if (preview || settings.disableAutosave || showThanks) return;
    if (answerIsEmpty(answers) && answerIsEmpty(otherActive)) clearFormDraft(itemId, draftScope);
    else cacheFormDraft(itemId, draftScope, { answers, otherActive });
  }, [answers, otherActive, preview, settings.disableAutosave, itemId, draftScope, showThanks]);
  useEffect(() => {
    if (prefilledRef.current || preview || !settings.allowResponseEditing || !mySubmitted?.answers) return;
    prefilledRef.current = true;
    setAnswers(mySubmitted.answers);
  }, [preview, settings.allowResponseEditing, mySubmitted]);
  useEffect(() => {
    if (pageIndex > Math.max(0, pages.length - 1)) setPageIndex(Math.max(0, pages.length - 1));
  }, [pageIndex, pages.length]);

  function clearQuestionErrors(id) {
    if (missingIds.includes(id)) setMissingIds(prev => prev.filter(row => row !== id));
    if (invalidIds.includes(id)) setInvalidIds(prev => prev.filter(row => row !== id));
    if (uploadErrors[id]) setUploadErrors(prev => { const next = { ...prev }; delete next[id]; return next; });
    if (fillError) setFillError('');
  }
  function setAnswer(id, value) {
    setAnswers(prev => ({ ...prev, [id]: value }));
    clearQuestionErrors(id);
  }
  function selectOption(id, value) {
    setOtherActive(prev => ({ ...prev, [id]: false }));
    setAnswer(id, value);
  }
  function toggleCheckbox(q, option) {
    const current = Array.isArray(answers[q.id]) ? answers[q.id] : [];
    setAnswer(q.id, current.includes(option) ? current.filter(row => row !== option) : [...current, option]);
  }
  function setOtherText(q, value) {
    const current = Array.isArray(answers[q.id]) ? answers[q.id] : [];
    const base = current.filter(entry => (q.options || []).includes(entry));
    if (value) base.push(value);
    setAnswer(q.id, base);
  }
  function toggleGridChoice(q, row, column) { setAnswer(q.id, { ...(answers[q.id] && typeof answers[q.id] === 'object' ? answers[q.id] : {}), [row]: column }); }
  function toggleGridCheckbox(q, row, column) {
    const current = answers[q.id] && typeof answers[q.id] === 'object' ? { ...answers[q.id] } : {};
    const rowValues = Array.isArray(current[row]) ? [...current[row]] : [];
    const nextRow = rowValues.includes(column) ? rowValues.filter(entry => entry !== column) : [...rowValues, column];
    current[row] = nextRow;
    if (q.limitOnePerColumn === true && nextRow.includes(column)) {
      for (const key of Object.keys(current)) {
        if (key !== row && Array.isArray(current[key])) current[key] = current[key].filter(entry => entry !== column);
      }
    }
    setAnswer(q.id, current);
  }
  function toggleGridCheckboxRow(q, row, column) { toggleGridCheckbox(q, row, column); }
  async function handleFileUpload(q, fileList) {
    const files = Array.from(fileList || []).slice();
    if (!files.length) return;
    const config = normalizeFileUpload(q.fileUpload);
    const current = Array.isArray(answers[q.id]) ? answers[q.id] : [];
    if (current.length + files.length > config.maxFiles) { setUploadErrors(prev => ({ ...prev, [q.id]: t('You can upload up to {count} files.', { count: config.maxFiles }) })); return; }
    const allowed = files.filter(file => fileMatchesTypes(file, config.allowedTypes));
    if (allowed.length !== files.length) { setUploadErrors(prev => ({ ...prev, [q.id]: t('This file type is not allowed.') })); if (!allowed.length) return; }
    setUploading(prev => ({ ...prev, [q.id]: true }));
    const added = [];
    try {
      for (const file of allowed) {
        if (file.size > config.maxSizeMb * 1024 * 1024) { setUploadErrors(prev => ({ ...prev, [q.id]: t('File is larger than {size} MB.', { size: config.maxSizeMb }) })); continue; }
        try {
          const result = await filesClient.upload(file, { parentId: null });
          if (result?.item?.id) added.push({ itemId: result.item.id, name: file.name, size: file.size, mimeType: file.type || 'application/octet-stream' });
        } catch { setUploadErrors(prev => ({ ...prev, [q.id]: t('File upload failed. Files storage may be unavailable.') })); }
      }
      if (added.length) setAnswer(q.id, [...current, ...added]);
    } finally { setUploading(prev => ({ ...prev, [q.id]: false })); }
  }
  function removeUploadedFile(q, itemId) {
    const current = Array.isArray(answers[q.id]) ? answers[q.id] : [];
    setAnswer(q.id, current.filter(file => file?.itemId !== itemId));
  }
  function clearForm() {
    setAnswers({}); setOtherActive({}); setMissingIds([]); setInvalidIds([]); setUploadErrors({}); setFillError('');
    setPageIndex(0); setEmailError(''); setSendCopy(false); setCopyEmail('');
    if (!preview && !settings.disableAutosave) clearFormDraft(itemId, draftScope);
  }
  function pageForQuestionId(id) {
    const index = pages.findIndex(page => page.sectionId === id || (page.questions || []).some(question => question.id === id));
    return index >= 0 ? index : 0;
  }
  function validateQuestions(questions) {
    const missing = missingRequiredIds(questions, answers);
    const invalid = invalidAnswerIds(questions, answers);
    setMissingIds(previous => Array.from(new Set([...previous, ...missing])));
    setInvalidIds(previous => Array.from(new Set([...previous, ...invalid])));
    const first = [...missing, ...invalid][0];
    if (first) setPageIndex(pageForQuestionId(first));
    return !missing.length && !invalid.length;
  }
  function nextPage() {
    if (!validateQuestions(currentPage.questions || [])) return;
    let target = -1;
    for (const q of currentPage.questions || []) {
      if (q.branchTo && String(answers[q.id] ?? '') === String(q.branchWhen ?? '')) { target = pageForQuestionId(q.branchTo); break; }
    }
    setPageIndex(target >= 0 ? target : Math.min(pages.length - 1, safePageIndex + 1));
  }
  function previousPage() { setPageIndex(Math.max(0, safePageIndex - 1)); }
  function submitAnother() {
    setSubmitResult(null); setPreviewResult(null); setEditingResponse(false);
    clearForm();
  }
  function editResponse() {
    const source = recorded?.answers && typeof recorded.answers === 'object' ? recorded.answers : {};
    setAnswers(source); setSubmitResult(null); setPreviewResult(null); setMissingIds([]); setInvalidIds([]); setEditingResponse(true);
  }
  async function submitForm(event) {
    event.preventDefault();
    if (busy) return;
    if (!validateQuestions(visibleQuestions)) return;
    if (emailMode === 'input' && !isValidEmail(respondentEmail)) { setEmailError(t('Enter a valid email address.')); return; }
    setEmailError('');
    const wantsCopy = settings.sendResponseCopy === 'when_requested' && sendCopy;
    if (wantsCopy && emailMode === 'none' && !isValidEmail(copyEmail)) { setEmailError(t('Enter a valid email address.')); return; }
    if (wantsCopy && emailMode === 'input' && !isValidEmail(respondentEmail)) { setEmailError(t('Enter a valid email address.')); return; }
    setFillError('');
    if (preview) { setPreviewResult({ submitted: true, preview: true }); return; }
    setBusy(true);
    try {
      const extra = {};
      if (emailMode === 'input') extra.__respondentEmail = respondentEmail.trim();
      if (wantsCopy) { extra.__sendCopy = true; if (emailMode === 'none') extra.__copyEmail = copyEmail.trim(); }
      const payload = buildResponsePayload(visibleQuestions, answers, extra);
      const result = await client.submitForm(itemId, payload);
      setSubmitResult(result);
      if (!settings.disableAutosave) clearFormDraft(itemId, draftScope);
      await myResponseQuery.refetch();
    } catch (cause) { setFillError(cause?.message || t('Response could not be submitted.')); }
    finally { setBusy(false); }
  }

  function errorForQuestion(q) {
    if (missingIds.includes(q.id)) return t('This is a required question');
    if (invalidIds.includes(q.id)) return t(answerErrorMessage(q, answers[q.id]) || 'Check the answer.');
    return '';
  }
  function renderOptionImage(q, option) {
    if (!questionTypeSupportsImages(q.type)) return null;
    const originalIndex = (q.options || []).indexOf(option);
    const imageId = originalIndex >= 0 ? ensureOptionImages(q)[originalIndex] : null;
    if (!imageId) return null;
    return <span className="forms-option-thumb"><FormFileImage itemId={imageId} filesClient={filesClient} client={client} formItemId={itemId} alt={option} t={t} /></span>;
  }
  function renderAnswerControl(q) {
    const controlId = `fill-${q.id}`;
    const labelId = `fill-title-${q.id}`;
    const cached = respondentCache.get(q.id) || {};
    const optionList = cached.options || q.options || [];
    const columnList = cached.columns || q.columns || [];
    const answer = answers[q.id];
    const describedBy = errorForQuestion(q) ? `fill-error-${q.id}` : undefined;
    if (q.type === 'short_text') return <input id={controlId} className="forms-rq-input" aria-labelledby={labelId} aria-describedby={describedBy} maxLength={500} placeholder={t('Your answer')} value={answer || ''} onChange={event => setAnswer(q.id, event.target.value)} />;
    if (q.type === 'long_text') return <textarea id={controlId} className="forms-rq-input" aria-labelledby={labelId} aria-describedby={describedBy} rows={4} maxLength={8000} placeholder={t('Your answer')} value={answer || ''} onChange={event => setAnswer(q.id, event.target.value)} />;
    if (q.type === 'number') return <input id={controlId} type="number" className="forms-rq-input" aria-labelledby={labelId} aria-describedby={describedBy} placeholder={t('Your answer')} value={answer ?? ''} onChange={event => setAnswer(q.id, event.target.value === '' ? '' : Number(event.target.value))} />;
    if (q.type === 'date') return <input id={controlId} type="date" className="forms-rq-input forms-rq-date" aria-labelledby={labelId} aria-describedby={describedBy} value={answer || ''} onChange={event => setAnswer(q.id, event.target.value)} />;
    if (q.type === 'time') return <input id={controlId} type="time" className="forms-rq-input forms-rq-date" aria-labelledby={labelId} aria-describedby={describedBy} value={answer || ''} onChange={event => setAnswer(q.id, event.target.value)} />;
    if (q.type === 'multiple_choice') {
      const otherChecked = Boolean(otherActive[q.id]) || (typeof answer === 'string' && answer !== '' && !(q.options || []).includes(answer));
      const otherValue = typeof answer === 'string' && !(q.options || []).includes(answer) && !((answer === '' && otherActive[q.id])) ? answer : '';
      return <div className="forms-rq-options" role="radiogroup" aria-labelledby={labelId}>
        {optionList.map((option, oi) => <label key={`${option}-${oi}`} className={renderOptionImage(q, option) ? 'forms-option-with-image' : undefined}>
          <input type="radio" name={q.id} value={option} checked={answer === option} onChange={() => selectOption(q.id, option)} />
          {renderOptionImage(q, option)}<span>{option}</span>
        </label>)}
        {q.allowOther && <div className="forms-other-option">
          <label><input type="radio" name={q.id} checked={otherChecked} onChange={() => { setOtherActive(prev => ({ ...prev, [q.id]: true })); if (typeof answer === 'string' && (q.options || []).includes(answer)) setAnswer(q.id, ''); }} /><span>{t('Other')}</span></label>
          <input className="forms-rq-input forms-other-input" aria-label={t('Other')} aria-describedby={describedBy} placeholder={t('Your answer')} value={otherValue} onFocus={() => { setOtherActive(prev => ({ ...prev, [q.id]: true })); if (typeof answer === 'string' && (q.options || []).includes(answer)) setAnswer(q.id, ''); }} onChange={event => { setOtherActive(prev => ({ ...prev, [q.id]: true })); setAnswer(q.id, event.target.value); }} />
        </div>}
      </div>;
    }
    if (q.type === 'dropdown') {
      const isOther = Boolean(otherActive[q.id]) || (typeof answer === 'string' && answer !== '' && !(q.options || []).includes(answer));
      return <div className="forms-rq-dropdown">
        <select id={controlId} className="forms-rq-select" aria-labelledby={labelId} aria-describedby={describedBy} value={isOther ? '__other__' : (answer || '')} onChange={event => {
          const value = event.target.value;
          if (value === '__other__') { setOtherActive(prev => ({ ...prev, [q.id]: true })); setAnswer(q.id, ''); }
          else { setOtherActive(prev => ({ ...prev, [q.id]: false })); setAnswer(q.id, value); }
        }}>
          <option value="">{t('Choose')}</option>
          {optionList.map((option, oi) => <option key={`${option}-${oi}`} value={option}>{option}</option>)}
          {q.allowOther && <option value="__other__">{t('Other')}</option>}
        </select>
        {q.allowOther && isOther && <input className="forms-rq-input forms-other-input" aria-label={t('Other')} placeholder={t('Your answer')} value={typeof answer === 'string' && !(q.options || []).includes(answer) ? answer : ''} onChange={event => setAnswer(q.id, event.target.value)} />}
      </div>;
    }
    if (q.type === 'checkboxes') {
      const selected = Array.isArray(answer) ? answer : [];
      const custom = selected.find(entry => !(q.options || []).includes(entry)) || '';
      return <div className="forms-rq-options" role="group" aria-labelledby={labelId}>
        {optionList.map((option, oi) => <label key={`${option}-${oi}`} className={renderOptionImage(q, option) ? 'forms-option-with-image' : undefined}>
          <input type="checkbox" name={q.id} checked={selected.includes(option)} onChange={() => toggleCheckbox(q, option)} />
          {renderOptionImage(q, option)}<span>{option}</span>
        </label>)}
        {q.allowOther && <div className="forms-other-option">
          <label><input type="checkbox" name={`${q.id}-other`} checked={Boolean(custom) || Boolean(otherActive[q.id])} onChange={event => { if (event.target.checked) { setOtherActive(prev => ({ ...prev, [q.id]: true })); } else { const base = selected.filter(entry => (q.options || []).includes(entry)); setAnswer(q.id, base); setOtherActive(prev => ({ ...prev, [q.id]: false })); } }} /><span>{t('Other')}</span></label>
          <input className="forms-rq-input forms-other-input" aria-label={t('Other')} placeholder={t('Your answer')} value={custom} onFocus={() => setOtherActive(prev => ({ ...prev, [q.id]: true }))} onChange={event => { const value = event.target.value; setOtherActive(prev => ({ ...prev, [q.id]: Boolean(value) || prev[q.id] })); setOtherText(q, value); }} />
        </div>}
      </div>;
    }
    if (q.type === 'picture_choice') {
      return <div className="forms-rq-options forms-picture-choice" role="radiogroup" aria-labelledby={labelId}>
        {optionList.map((option, oi) => {
          const originalIndex = (q.options || []).indexOf(option);
          const imageId = ensureOptionImages(q)[originalIndex >= 0 ? originalIndex : oi];
          return <label key={`${option}-${oi}`} className="forms-picture-card" data-selected={answer === option || undefined}>
            <input type="radio" name={q.id} value={option} checked={answer === option} onChange={() => selectOption(q.id, option)} />
            <span className="forms-picture-card-media">{imageId ? <FormFileImage itemId={imageId} filesClient={filesClient} client={client} formItemId={itemId} alt={option} t={t} /> : <ImageIcon size={26} aria-hidden="true" />}</span>
            <span className="forms-picture-card-label">{option}</span>
          </label>;
        })}
      </div>;
    }
    if (q.type === 'rating') {
      return <div className="forms-rating" role="radiogroup" aria-labelledby={labelId}>
        <div className="forms-rating-scale">{ratingValues(q).map(value => <label key={value} className="forms-rating-choice" data-selected={answer === value || undefined}>
          <input type="radio" name={q.id} value={value} checked={answer === value} onChange={() => setAnswer(q.id, value)} />
          <span>{value}</span>
        </label>)}</div>
        {(q.lowLabel || q.highLabel) && <div className="forms-rating-labels"><span>{q.lowLabel}</span><span>{q.highLabel}</span></div>}
      </div>;
    }
    if (q.type === 'star_rating') {
      const Icon = q.ratingIcon === 'heart' ? Heart : q.ratingIcon === 'thumbs_up' ? ThumbsUp : Star;
      return <div className="forms-rating forms-star-rating" role="radiogroup" aria-labelledby={labelId}>
        <div className="forms-star-scale">{starRatingValues(q).map(value => {
          const selected = typeof answer === 'number' && answer >= value;
          return <label key={value} className="forms-star-choice" data-selected={selected || undefined}>
            <input type="radio" name={q.id} value={value} checked={answer === value} aria-label={t('{value} of {max}', { value, max: starRatingValues(q).length })} onChange={() => setAnswer(q.id, value)} />
            <Icon size={28} fill={selected ? 'currentColor' : 'none'} aria-hidden="true" />
          </label>;
        })}</div>
        {(q.lowLabel || q.highLabel) && <div className="forms-rating-labels"><span>{q.lowLabel}</span><span>{q.highLabel}</span></div>}
      </div>;
    }
    if (q.type === 'multiple_choice_grid' || q.type === 'checkbox_grid') {
      const gridValue = answer && typeof answer === 'object' && !Array.isArray(answer) ? answer : {};
      return <div className="forms-grid-wrap"><table className="forms-grid">
        <thead><tr><th scope="col" /><th scope="col" className="sr-only">{t('Rows')}</th>{columnList.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
        <tbody>
          {(q.rows || []).map(row => <tr key={row}>
            <th scope="row">{row}</th>
            {columnList.map(column => {
              const rowValue = gridValue[row];
              const checked = q.type === 'multiple_choice_grid' ? rowValue === column : Array.isArray(rowValue) && rowValue.includes(column);
              return <td key={column}>
                <input type={q.type === 'multiple_choice_grid' ? 'radio' : 'checkbox'} name={`${q.id}:${row}`} aria-label={`${row}: ${column}`} checked={checked}
                  onChange={() => (q.type === 'multiple_choice_grid' ? toggleGridChoice(q, row, column) : toggleGridCheckbox(q, row, column))} />
              </td>;
            })}
          </tr>)}
        </tbody>
      </table></div>;
    }
    if (q.type === 'file_upload') {
      const config = normalizeFileUpload(q.fileUpload);
      const files = Array.isArray(answer) ? answer : [];
      return <div className="forms-upload">
        <label className="forms-upload-button">
          <input id={controlId} type="file" multiple={config.maxFiles > 1} accept={acceptForFileTypes(config.allowedTypes) || undefined} aria-labelledby={labelId} aria-describedby={describedBy} onChange={event => { const filesList = event.target.files; void handleFileUpload(q, filesList); event.target.value = ''; }} />
          <Upload size={16} aria-hidden="true" /><span>{uploading[q.id] ? t('Uploading…') : t('Add files')}</span>
        </label>
        <p className="forms-upload-hint">{t('Maximum {count} file(s), up to {size} MB each.', { count: config.maxFiles, size: config.maxSizeMb })}</p>
        {uploading[q.id] && <p className="forms-upload-status" role="status"><Loader2 size={14} className="forms-spin" aria-hidden="true" />{t('Uploading…')}</p>}
        {uploadErrors[q.id] && <p className="forms-required-error" role="alert">{uploadErrors[q.id]}</p>}
        {files.length > 0 && <ul className="forms-upload-list">{files.map(file => <li key={file.itemId}>
          <FileUp size={15} aria-hidden="true" /><span>{file.name}</span>
          <button type="button" className="forms-icon-btn" aria-label={t('Remove file')} title={t('Remove file')} onClick={() => removeUploadedFile(q, file.itemId)}><X size={15} aria-hidden="true" /></button>
        </li>)}</ul>}
      </div>;
    }
    return null;
  }
  function renderDisplayItem(q) {
    if (q.type === 'title_description') {
      return <section key={q.id} className="forms-card forms-display-card forms-title-card">
        {q.title && <h2>{q.title}</h2>}
        {q.description && <p>{q.description}</p>}
      </section>;
    }
    if (q.type === 'image') {
      const imageId = typeof q.imageItemId === 'string' ? q.imageItemId : '';
      return <section key={q.id} className="forms-card forms-display-card forms-image-card">
        {imageId ? <div className="forms-display-media"><FormFileImage itemId={imageId} filesClient={filesClient} client={client} formItemId={itemId} alt={q.title || t('Image')} t={t} /></div> : null}
        {q.title && <h2>{q.title}</h2>}
        {q.description && <p>{q.description}</p>}
      </section>;
    }
    if (q.type === 'video') {
      const info = videoEmbedInfo(q.videoUrl);
      const external = safeExternalVideoUrl(q.videoUrl);
      return <section key={q.id} className="forms-card forms-display-card forms-video-card">
        {q.title && <h2>{q.title}</h2>}
        {q.description && <p>{q.description}</p>}
        {info?.kind === 'iframe' && <div className="forms-video-frame"><iframe src={info.src} title={q.title || t('Video')} loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen /></div>}
        {info?.kind === 'video' && <video className="forms-video-player" controls src={info.src} preload="metadata">{q.title || t('Video')}</video>}
        {!info && external && <a className="forms-video-link" href={external} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} aria-hidden="true" />{q.title || t('Open video')}</a>}
        {!info && !external && q.videoUrl && <p className="forms-video-unavailable">{t('This video cannot be embedded.')}</p>}
      </section>;
    }
    return null;
  }

  if (closedState.closed && !showThanks) {
    return <div className="v-forms-respondent" lang={locale} style={themeStyle} data-form-style={theme.style}>
      <div className="forms-respondent-column"><section className="forms-card forms-closed-card"><h1>{content.title || t('Untitled form')}</h1><p>{closedState.message}</p></section></div>
    </div>;
  }
  if (showThanks) {
    const released = recorded.feedbackReleased === true && recorded.score !== null && recorded.score !== undefined;
    const feedback = recorded.feedback && typeof recorded.feedback === 'object' ? recorded.feedback : null;
    const summaryRows = summaryQuery.data?.summary || [];
    const summaryQuestions = new Map((content.questions || []).map(q => [q.id, q]));
    return <div className="v-forms-respondent" lang={locale} style={themeStyle} data-form-style={theme.style} data-background-image={theme.backgroundImageId ? 'true' : undefined}>
      {theme.backgroundImageId && <div className="forms-respondent-bg" aria-hidden="true"><FormFileImage itemId={theme.backgroundImageId} filesClient={filesClient} client={client} formItemId={itemId} alt="" t={t} /></div>}
      <div className="forms-respondent-column">
        <section className="forms-card forms-thanks-card">
          <h1>{confirmation.title || content.title || t('Untitled form')}</h1>
          <p>{confirmation.message || t('Your response has been recorded.')}</p>
          {released && <p className="forms-score-result">{t('Score: {score}', { score: recorded.score })}{recorded.maxScore !== null && recorded.maxScore !== undefined ? ` / ${recorded.maxScore}` : ''}</p>}
          {feedback && Object.keys(feedback).length > 0 && <dl className="forms-feedback-list">{Object.entries(feedback).map(([qid, value]) => {
            const question = summaryQuestions.get(qid);
            if (!question || !value) return null;
            return <div key={qid}><dt>{question.title || t('Question')}</dt><dd>{typeof value === 'string' ? value : `${value.correct ? t('Correct') : t('Incorrect')}${value.feedback ? ` — ${value.feedback}` : ''}`}</dd></div>;
          })}</dl>}
          {settings.showResultsSummary && summaryRows.length > 0 && <div className="forms-respondent-summary">
            <h2>{t('Results summary')}</h2>
            <div className="forms-summary-grid">{summaryRows.map(item => {
              const bars = summaryCountRows(item);
              return <article key={item.id} className="forms-card forms-summary-card">
                <h3>{item.title || t('Question')}</h3>
                <ul className="forms-summary-bars">{bars.rows.slice(0, 8).map(row => <li key={row.label}>
                  <div className="forms-bar-head"><span>{row.label}</span><strong>{row.count}</strong></div>
                  <div className="forms-bar-track" aria-hidden="true"><span style={{ width: `${row.width}%` }} /></div>
                </li>)}</ul>
              </article>;
            })}</div>
          </div>}
          <div className="forms-thanks-actions">
            {settings.allowResponseEditing && recorded.answers && !preview && <button type="button" className="forms-text-btn" onClick={editResponse}>{t('Edit your response')}</button>}
            {settings.allowMultiple && settings.showSubmitAnother && <button type="button" className="forms-text-btn" onClick={submitAnother}>{t('Submit another response')}</button>}
          </div>
        </section>
      </div>
    </div>;
  }

  return <div className="v-forms-respondent" lang={locale} style={themeStyle} data-form-style={theme.style}>
    {theme.backgroundImageId && <div className="forms-respondent-bg" aria-hidden="true"><FormFileImage itemId={theme.backgroundImageId} filesClient={filesClient} client={client} formItemId={itemId} alt="" t={t} /></div>}
    <form className="forms-respondent-column" onSubmit={submitForm} noValidate>
      <section className="forms-card forms-respondent-head">
        {theme.headerImageId && <div className="forms-respondent-banner"><FormFileImage itemId={theme.headerImageId} filesClient={filesClient} client={client} formItemId={itemId} alt={content.title || ''} t={t} /></div>}
        <h1>{content.title || t('Untitled form')}</h1>
        {content.description && <p>{content.description}</p>}
        {emailMode === 'input' && <div className="forms-email-field">
          <label htmlFor={`email-${itemId}`}>{t('Email')} <span className="forms-rq-required" aria-hidden="true">*</span></label>
          <input id={`email-${itemId}`} type="email" className="forms-rq-input" value={respondentEmail} onChange={event => { setRespondentEmail(event.target.value); if (emailError) setEmailError(''); }} placeholder={t('Your email address')} />
          {emailError && <p className="forms-required-error" role="alert">{emailError}</p>}
        </div>}
        {settings.showProgressBar && <div className="forms-progress-wrap">
          <div className="forms-progress" role="progressbar" aria-label={t('Form progress')} aria-valuemin={0} aria-valuemax={pages.length || 1} aria-valuenow={safePageIndex + 1}>
            <span className="forms-progress-bar" style={{ width: `${pages.length ? ((safePageIndex + 1) / pages.length) * 100 : 100}%` }} />
          </div>
          {pages.length > 1 && <span className="forms-progress-label">{t('Page {current} of {total}', { current: safePageIndex + 1, total: pages.length })}</span>}
        </div>}
      </section>
      {(currentPage.title || currentPage.description) && <section className="forms-card forms-section-header">
        {currentPage.title && <h2>{currentPage.title}</h2>}
        {currentPage.description && <p>{currentPage.description}</p>}
      </section>}
      {(currentPage.questions || []).map(q => {
        if (isDisplayItem(q.type)) return renderDisplayItem(q);
        const number = numberMap.get(q.id) || 0;
        const error = errorForQuestion(q);
        const labelId = `fill-title-${q.id}`;
        return <section key={q.id} className="forms-card forms-rqcard" data-type={q.type} data-missing={error || undefined} aria-label={t('Question {number}', { number })}>
          {q.imageItemId && <div className="forms-question-image"><FormFileImage itemId={q.imageItemId} filesClient={filesClient} client={client} formItemId={itemId} alt={q.title || ''} t={t} /></div>}
          <div className="forms-rq-title" id={labelId}>{q.title || t('Question {number}', { number })}{q.required && <span className="forms-rq-required" aria-hidden="true"> *</span>}</div>
          {q.description && <p className="forms-rq-desc">{q.description}</p>}
          {renderAnswerControl(q)}
          {error && <p className="forms-required-error" id={`fill-error-${q.id}`} role="alert">{error}</p>}
        </section>;
      })}
      {settings.sendResponseCopy === 'when_requested' && <section className="forms-card forms-email-copy-card">
        <label className="forms-check"><input type="checkbox" checked={sendCopy} onChange={event => setSendCopy(event.target.checked)} /><span>{t('Email me a copy of my responses')}</span></label>
        {sendCopy && emailMode === 'none' && <div className="forms-email-field">
          <label htmlFor={`copy-email-${itemId}`}>{t('Email')}</label>
          <input id={`copy-email-${itemId}`} type="email" className="forms-rq-input" value={copyEmail} onChange={event => setCopyEmail(event.target.value)} placeholder={t('Your email address')} />
        </div>}
      </section>}
      {fillError && <p className="forms-fill-error" role="alert">{fillError}</p>}
      <div className="forms-rq-actions">
        {pages.length > 1 && safePageIndex > 0 && <button type="button" className="forms-clear-btn" onClick={previousPage}>{t('Back')}</button>}
        {pages.length > 1 && safePageIndex < pages.length - 1
          ? <button key="forms-next" type="button" className="forms-submit-btn" onClick={nextPage}>{t('Next')}</button>
          : <button key="forms-submit" type="submit" className="forms-submit-btn" disabled={busy || !answerableQuestions(visibleQuestions).length}>{t('Submit')}</button>}
        <button type="button" className="forms-clear-btn" onClick={clearForm}>{t('Clear form')}</button>
        {settings.showProgressBar && pages.length === 1 && progress.total > 0 && <span className="forms-progress-caption">{t('{answered} of {total} answered', { answered: progress.answered, total: progress.total })}</span>}
      </div>
    </form>
  </div>;
}

export default function WorkspaceForms() {
  const { ctx } = useWorkspace(); const { account } = useAuth(); const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const [params] = useSearchParams(); const itemId = params.get('item'); const preview = params.get('preview') === '1'; const fill = params.get('fill') === '1';
  const client = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const queryRoot = useMemo(() => ['account', account?.id, 'workspace-apps', ctx?.workspaceId], [account?.id, ctx?.workspaceId]);
  const filesClient = useMemo(() => createWorkspaceFilesClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId, onlineOnly: true }), [account?.id, ctx?.workspaceId]);
  if (!itemId) return <FormsHome filesClient={filesClient} t={t} locale={locale} client={client} queryRoot={queryRoot} account={account} ctx={ctx} />;
  return <FormEditor key={JSON.stringify([...queryRoot, itemId])} itemId={itemId} preview={preview} fill={fill} ctx={ctx} account={account} locale={locale} t={t} client={client} queryRoot={queryRoot} filesClient={filesClient} />;
}

function FormEditor({ itemId, preview, fill, ctx, account, locale, t, client, queryRoot, filesClient }) {
  const draftScope = useWorkspaceDraftScope(account, ctx);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { query, queryClient } = useNativeItem(client, queryRoot, itemId);
  const [content, setContent] = useState(null); const contentRef = useRef(null);
  const [, setRevision] = useState(1); const revisionRef = useRef(1);
  const [lastSaved, setLastSaved] = useState(''); const [message, setMessage] = useState('');
  const [tab, setTab] = useState('questions'); const [responsesView, setResponsesView] = useState('summary');
  const [individualIndex, setIndividualIndex] = useState(0);
  const [chartModes, setChartModes] = useState({});
  const [scoreDrafts, setScoreDrafts] = useState({});
  const [shareOpen, setShareOpen] = useState(false); const [busy, setBusy] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false); const [addOpen, setAddOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false); const publishRef = useRef(null);
  const [selectedId, setSelectedId] = useState('');
  const [openDescriptions, setOpenDescriptions] = useState({}); const [openBranches, setOpenBranches] = useState({});
  const [openValidations, setOpenValidations] = useState({});
  const [editingConfirmation, setEditingConfirmation] = useState(false); const [confirmationDraft, setConfirmationDraft] = useState('');
  const [importOpen, setImportOpen] = useState(false); const [importFormId, setImportFormId] = useState(''); const [importPicked, setImportPicked] = useState({});
  const [dragQuestionId, setDragQuestionId] = useState(''); const [dragOverId, setDragOverId] = useState('');
  const dragQuestionRef = useRef('');
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkDialogUrl, setLinkDialogUrl] = useState('');
  const [mediaPicker, setMediaPicker] = useState(null);
  const mediaUploadTarget = useRef(null); const mediaInput = useRef(null);
  const [sheetBusy, setSheetBusy] = useState(false);
  const [sheetSyncState, setSheetSyncState] = useState('');
  const [sheetSyncBusy, setSheetSyncBusy] = useState(false);
  const sheetSyncRef = useRef(null);
  const sheetSyncFlight = useRef(false);
  const [fileBusyId, setFileBusyId] = useState('');
  const [fileError, setFileError] = useState('');
  const [chatOpen, setChatOpen] = useState(false);
  const [chatTarget, setChatTarget] = useState('');
  const [chatNote, setChatNote] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState('');
  const [confirmAction, setConfirmAction] = useState(null);
  const undoStack = useRef([]); const redoStack = useRef([]); const [, setHistoryVersion] = useState(0);
  const loaded = useRef(false); const saving = useRef(null);
  const committed = useRef('');
  const savedFile = useRef(null);
  const mounted = useRef(false);
  const pendingLink = useRef(null);
  const leaving = useRef(false);
  const blocked = useRef(false);
  const canManage = query.data?.capabilities?.manage === true;
  const editable = query.data?.capabilities?.edit === true;
  const canShare = query.data?.capabilities?.share === true;
  const sheetSyncCapable = query.data?.capabilities?.sheetSync === true;
  const canSendToChat = typeof client.conversations === 'function' && typeof client.sendMessage === 'function';
  const responsesQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'forms', 'responses', itemId],
    enabled: Boolean(query.data && canManage && !preview), retry: false,
    queryFn: ({ signal }) => client.formResponses(itemId, signal),
  });
  const sheetDetailQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'item', content?.linkedSheetId || ''],
    enabled: Boolean(tab === 'responses' && content?.linkedSheetId && canManage && !preview),
    retry: false,
    queryFn: ({ signal }) => client.detail(content.linkedSheetId, signal),
  });
  const importFormsQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'forms', 'list'], retry: false,
    enabled: Boolean(canManage && importOpen),
    queryFn: ({ signal }) => client.appList('forms', {}, signal),
  });
  const importFormQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'item', importFormId], retry: false,
    enabled: Boolean(canManage && importOpen && importFormId),
    queryFn: ({ signal }) => client.detail(importFormId, signal),
  });
  const chatConversationsQuery = useQuery({
    queryKey: [...queryRoot, 'messages', 'conversations'],
    enabled: Boolean(chatOpen && canSendToChat), retry: false,
    queryFn: ({ signal }) => client.conversations(signal),
  });
  const responseCount = responsesQuery.data?.responses?.length;
  const responseOverview = useMemo(
    () => formResponseOverview(responsesQuery.data?.responses || [], responsesQuery.data?.maxScore),
    [responsesQuery.data],
  );
  const responsesList = responsesQuery.data?.responses || [];
  const summaryRows = responsesQuery.data?.summary || [];
  const questionSummaries = useMemo(
    () => responseSummaries(content?.questions || [], responsesList, summaryRows),
    [content?.questions, responsesList, summaryRows],
  );
  const questionById = useMemo(() => new Map((content?.questions || []).map(question => [question.id, question])), [content?.questions]);
  const sheetDetailUnavailable = Boolean(sheetDetailQuery.isError && (
    !sheetDetailQuery.error?.status
    || [403, 404, 503].includes(sheetDetailQuery.error.status)
    || ['resource_missing', 'files_unavailable'].includes(sheetDetailQuery.error?.code)
  )) || Boolean(sheetDetailQuery.data?.item?.trashedAt)
    || Boolean(sheetDetailQuery.data?.item?.kind && sheetDetailQuery.data.item.kind !== 'sheet');
  const sheetUnavailable = sheetSyncState === 'unavailable' || sheetDetailUnavailable;
  const canSyncNow = Boolean(content?.linkedSheetId) && !sheetUnavailable && canManage
    && (sheetSyncCapable ? typeof client.syncFormSheet === 'function' : editable);

  useEffect(() => {
    if (!query.data || loaded.current) return;
    loaded.current = true;
    const raw = normalizeFormContent(query.data.content, query.data.item.name);
    const inferredQuiz = query.data.content?.quiz !== undefined ? Boolean(query.data.content.quiz) : (raw.questions || []).some(q => q.correct !== undefined && q.correct !== null && q.correct !== '' && q.correct.length !== 0);
    const next = { ...raw, quiz: inferredQuiz };
    contentRef.current = next; setContent(next); revisionRef.current = query.data.revision; setRevision(query.data.revision);
    savedFile.current = { name: query.data.item.name, title: next.title };
    committed.current = JSON.stringify(next); setLastSaved(committed.current); setTab(canManage && !preview && params.get('tab') === 'responses' ? 'responses' : 'questions'); setSelectedId(next.questions?.[0]?.id || '');
  }, [query.data, canManage, preview, params]);
  useEffect(() => {
    if (!loaded.current || !content || !canManage || !editable || preview) return undefined;
    if (JSON.stringify(content) === lastSaved) return undefined;
    const timer = setTimeout(() => { void saveNow(); }, 850); return () => clearTimeout(timer);
  }, [content, lastSaved, canManage, editable, preview]);
  useEffect(() => {
    if (!publishOpen) return undefined;
    const onDown = event => { if (!publishRef.current?.contains(event.target)) setPublishOpen(false); };
    const onKey = event => { if (event.key === 'Escape') setPublishOpen(false); };
    document.addEventListener('pointerdown', onDown); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [publishOpen]);
  useEffect(() => {
    const rows = importFormQuery.data?.content?.questions;
    if (!rows) return;
    setImportPicked(Object.fromEntries(rows.filter(q => isAnswerableType(q.type)).map(q => [q.id, true])));
  }, [importFormQuery.data]);
  useEffect(() => {
    if (tab !== 'responses' || !canManage || preview) return;
    void responsesQuery.refetch();
  }, [tab, canManage, preview, responsesQuery.refetch]);
  // Legacy-server fallback only: when the server does not advertise capabilities.sheetSync, rewrite the
  // linked workbook while the Responses tab is open, merging into the existing workbook so charts and
  // formatting survive. Newer servers sync authoritatively on submit/edit/delete.
  useEffect(() => {
    if (sheetSyncCapable || tab !== 'responses' || !content?.linkedSheetId || !responsesQuery.data || preview || !canManage
      || !editable || sheetBusy || sheetSyncBusy || responsesQuery.isError || !Array.isArray(responsesQuery.data.responses)) return;
    const sheetId = content.linkedSheetId;
    const changed = responseSheetChanged(sheetSyncRef.current, sheetId, responsesList, content.questions);
    sheetSyncRef.current = { sheetId, responses: responsesList };
    if (changed) void syncSheetFallback();
  }, [sheetSyncCapable, tab, content?.linkedSheetId, content?.questions, responsesQuery.data, responsesQuery.isError,
    responsesList, preview, canManage, editable, sheetBusy, sheetSyncBusy, client]);

  async function saveNow(linkChange = null) {
    if (linkChange) pendingLink.current = linkChange.linkedSheetId;
    return flushWrites(saving, dirty, commitForm);
  }
  function dirty() {
    return Boolean(contentRef.current && (pendingLink.current !== null || JSON.stringify(contentRef.current) !== committed.current));
  }
  async function commitForm() {
    if (!editable || !canManage || preview || fill || blocked.current) {
      if (blocked.current) setMessage(t('This form changed elsewhere. Reload before saving again.'));
      return false;
    }
    const link = pendingLink.current;
    const next = link === null ? contentRef.current : { ...contentRef.current, linkedSheetId: link };
    const json = JSON.stringify(next);
    const payload = {
      ...next,
      questions: (next.questions || []).map(q => (q && Object.prototype.hasOwnProperty.call(q, 'validation') ? { ...q, validation: normalizeValidation(q.validation) } : q)),
    };
    try {
      const rename = editedFileName(query.data?.capabilities, savedFile.current, payload.title);
      const result = rename
        ? await client.save(itemId, payload, revisionRef.current, undefined, savedFile.current.name)
        : await client.save(itemId, payload, revisionRef.current);
      savedFile.current = { name: result.item.name, title: payload.title };
      if (rename) void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'forms', 'list'] });
      revisionRef.current = result.revision; setRevision(result.revision);
      committed.current = json; setLastSaved(json);
      setMessage(previous => previous === t('Could not save. Your changes remain in this tab.') ? '' : previous);
      if (link !== null) {
        pendingLink.current = null;
        contentRef.current = { ...contentRef.current, linkedSheetId: link };
        setContent(contentRef.current);
      }
      queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result);
      return true;
    } catch (cause) {
      pendingLink.current = null;
      blocked.current = cause?.code === 'revision_conflict';
      setMessage(blocked.current ? t('This form changed elsewhere. Reload before saving again.')
        : t('Could not save. Your changes remain in this tab.'));
      return false;
    }
  }
  async function backToForms() {
    if (leaving.current || busy || sheetBusy) return;
    leaving.current = true;
    try {
      if (await saveNow() && mounted.current && !dirty()) navigate('/dashboard/forms');
    } finally { leaving.current = false; }
  }
  useEffect(() => {
    mounted.current = true;
    const protect = event => {
      if (saving.current || dirty()) { event.preventDefault(); event.returnValue = true; }
    };
    const saveShortcut = event => {
      if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== 's') return;
      if (!canManage || !editable || preview || fill) return;
      event.preventDefault(); void saveNow();
    };
    window.addEventListener('beforeunload', protect);
    window.addEventListener('keydown', saveShortcut);
    return () => {
      mounted.current = false;
      window.removeEventListener('beforeunload', protect);
      window.removeEventListener('keydown', saveShortcut);
    };
  }, [canManage, editable, preview, fill]);
  function applySnapshot(next) {
    next = { ...next, linkedSheetId: contentRef.current.linkedSheetId };
    contentRef.current = next; setContent(next);
    if (!blocked.current && JSON.stringify(next) !== lastSaved && canManage && editable) setMessage('');
    setHistoryVersion(value => value + 1);
  }
  function clearHistory() { undoStack.current = []; redoStack.current = []; setHistoryVersion(value => value + 1); }
  function update(patch) {
    const current = contentRef.current;
    if (!current) return;
    undoStack.current.push(JSON.stringify(current));
    if (undoStack.current.length > 50) undoStack.current.shift();
    redoStack.current = [];
    const next = { ...current, ...patch };
    contentRef.current = next; setContent(next);
    setHistoryVersion(value => value + 1);
  }
  function undo() {
    if (!editable || !undoStack.current.length) return;
    const snapshot = undoStack.current.pop();
    redoStack.current.push(JSON.stringify(contentRef.current));
    applySnapshot(JSON.parse(snapshot));
  }
  function redo() {
    if (!editable || !redoStack.current.length) return;
    const snapshot = redoStack.current.pop();
    undoStack.current.push(JSON.stringify(contentRef.current));
    applySnapshot(JSON.parse(snapshot));
  }
  function updateQuestion(id, patch) { update({ questions: (contentRef.current.questions || []).map(q => q.id === id ? { ...q, ...patch } : q) }); }
  function addItem(type) {
    const current = contentRef.current;
    if (!current) return;
    if ((current.questions || []).length >= FORM_MAX_QUESTIONS) { setMessage(t('A form can contain up to 100 items.')); return; }
    const question = createFormQuestion(type, isAnswerableType(type) ? { points: current.defaultPoints ?? 1 } : {});
    update({ questions: [...(current.questions || []), question] });
    setSelectedId(question.id); setAddOpen(false);
  }
  function addQuestion(type) { addItem(type); }
  function addItemAfter(id, type) {
    const current = contentRef.current;
    if (!current) return;
    if ((current.questions || []).length >= FORM_MAX_QUESTIONS) { setMessage(t('A form can contain up to 100 items.')); return; }
    const item = createFormQuestion(type, isAnswerableType(type) ? { points: current.defaultPoints ?? 1 } : {});
    update({ questions: insertFormItemAfter(current.questions || [], id, item) });
    setSelectedId(item.id);
  }
  function duplicateQuestion(id) {
    const list = [...(contentRef.current.questions || [])]; const index = list.findIndex(q => q.id === id); if (index < 0) return;
    if (list.length >= FORM_MAX_QUESTIONS) { setMessage(t('A form can contain up to 100 items.')); return; }
    const copy = duplicateFormQuestion(list[index]);
    list.splice(index + 1, 0, copy); update({ questions: list }); setSelectedId(copy.id);
  }
  function removeQuestion(id) {
    update({ questions: removeFormQuestion(contentRef.current.questions || [], id) });
    if (selectedId === id) setSelectedId('');
  }
  function moveQuestion(id, direction) {
    update({ questions: moveFormQuestion(contentRef.current.questions || [], id, direction) });
  }
  function startQuestionDrag(event, id) {
    if (!editable) return;
    event.dataTransfer.effectAllowed = 'move';
    try { event.dataTransfer.setData('text/plain', id); } catch { /* Some browsers restrict custom drag payloads. */ }
    dragQuestionRef.current = id; setDragQuestionId(id);
  }
  function dragOverQuestion(event, id) {
    const sourceId = dragQuestionRef.current || dragQuestionId;
    if (!editable || !sourceId || sourceId === id) return;
    event.preventDefault(); event.dataTransfer.dropEffect = 'move';
    if (dragOverId !== id) setDragOverId(id);
  }
  function dropQuestion(event, targetId) {
    event.preventDefault();
    const sourceId = event.dataTransfer.getData('text/plain') || dragQuestionRef.current || dragQuestionId;
    dragQuestionRef.current = ''; setDragQuestionId(''); setDragOverId('');
    if (!editable || !sourceId || sourceId === targetId) return;
    const list = contentRef.current.questions || [];
    const from = list.findIndex(q => q.id === sourceId); const to = list.findIndex(q => q.id === targetId);
    if (from < 0 || to < 0 || from === to) return;
    update({ questions: reorderFormQuestions(list, from, to) });
  }
  function endQuestionDrag() { dragQuestionRef.current = ''; setDragQuestionId(''); setDragOverId(''); }
  function setOption(q, index, value) {
    const options = q.options.map((option, i) => i === index ? value : option); const patch = { options };
    if (q.correct === q.options[index]) patch.correct = value;
    if (Array.isArray(q.correct)) patch.correct = q.correct.map(entry => entry === q.options[index] ? value : entry);
    if (q.branchWhen === q.options[index]) patch.branchWhen = value;
    updateQuestion(q.id, patch);
  }
  function addOption(q) {
    if ((q.options || []).length >= FORM_MAX_OPTIONS) return;
    const options = [...(q.options || []), `Option ${(q.options || []).length + 1}`]; const patch = { options };
    if (OPTION_IMAGE_TYPES.includes(q.type)) patch.optionImages = [...ensureOptionImages(q), null];
    updateQuestion(q.id, patch);
  }
  function removeOption(q, index) {
    const removed = q.options[index]; const options = q.options.filter((_, i) => i !== index); const patch = { options };
    if (OPTION_IMAGE_TYPES.includes(q.type)) patch.optionImages = ensureOptionImages(q).filter((_, i) => i !== index);
    if (q.correct === removed) patch.correct = '';
    if (Array.isArray(q.correct)) patch.correct = q.correct.filter(entry => entry !== removed);
    if (q.branchWhen === removed) patch.branchWhen = '';
    updateQuestion(q.id, patch);
  }
  function setQuestionOptionImage(questionId, index, itemIdValue) {
    update({ questions: (contentRef.current.questions || []).map(q => q.id === questionId ? { ...q, optionImages: withOptionImage(q, index, itemIdValue) } : q) });
  }
  function applyMedia(target, itemIdValue) {
    if (!target) return;
    if (target.kind === 'header') updateTheme({ headerImageId: itemIdValue });
    else if (target.kind === 'background') updateTheme({ backgroundImageId: itemIdValue });
    else if (target.kind === 'option') setQuestionOptionImage(target.questionId, target.index, itemIdValue);
    else updateQuestion(target.questionId, { imageItemId: itemIdValue });
  }
  function openMediaPicker(target) { setMediaPicker(target); }
  function chooseMediaUpload(target) { mediaUploadTarget.current = target; mediaInput.current?.click(); }
  async function onMediaFile(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    const target = mediaUploadTarget.current; mediaUploadTarget.current = null;
    if (!file || !target) return;
    if (!String(file.type || '').startsWith('image/')) { setMessage(t('Choose an image file.')); return; }
    setMessage(t('Uploading image…'));
    try {
      const result = await filesClient.upload(file, { parentId: null });
      applyMedia(target, result.item.id);
      setMessage(t('Image uploaded'));
    } catch { setMessage(t('Image could not be uploaded.')); }
  }
  function updateTheme(patch) { update({ theme: { ...normalizeFormTheme(contentRef.current.theme), ...patch } }); }
  async function openPreview() {
    if (busy || sheetBusy) return;
    const url = new URL(window.location.href);
    url.searchParams.set('item', itemId); url.searchParams.set('preview', '1'); url.searchParams.delete('fill');
    // Reserve the tab during the click, but only load the confirmed revision.
    const win = window.open('about:blank', '_blank');
    if (win) win.opener = null;
    if (!await saveNow() || !mounted.current || dirty()) { win?.close(); return; }
    if (win) { if (!win.closed) win.location.replace(url.toString()); }
    else setParams({ item: itemId, preview: '1' });
  }
  function toggleQuiz(checked) {
    const current = contentRef.current; if (!current) return;
    if (checked) { update({ quiz: true, releaseFeedback: true }); return; }
    update({
      quiz: false, releaseFeedback: false,
      questions: (current.questions || []).map(q => { const next = { ...q }; delete next.correct; delete next.points; delete next.feedback; return next; }),
    });
  }
  function toggleQuestionBranch(q, value) { updateQuestion(q.id, { branchWhen: value, branchTo: value ? (q.branchTo || '') : '' }); }
  function updateValidation(q, patch) {
    const base = q.validation && typeof q.validation === 'object' ? { ...q.validation } : { type: 'number', operator: 'greater_than', value: '', message: '' };
    const next = { ...base, ...patch };
    if (patch.type && patch.type !== q.validation?.type) {
      if (patch.type === 'regex') Object.assign(next, { operator: undefined, value: undefined, value2: undefined, pattern: '' });
      else if (patch.type === 'text') Object.assign(next, { operator: 'contains', value: '', value2: undefined, pattern: undefined });
      else if (patch.type === 'number') Object.assign(next, { operator: 'greater_than', value: '', value2: undefined, pattern: undefined });
      else Object.assign(next, { operator: 'greater_than_or_equal', value: '', value2: undefined, pattern: undefined });
    }
    if (next.operator && !['between', 'not_between'].includes(next.operator)) delete next.value2;
    updateQuestion(q.id, { validation: next });
  }
  function clearValidation(q) { updateQuestion(q.id, { validation: null }); }
  function updateFeedback(q, patch) { updateQuestion(q.id, { feedback: { correct: q.feedback?.correct || '', incorrect: q.feedback?.incorrect || '', ...patch } }); }
  function updateGridList(q, key, index, value) {
    const list = Array.isArray(q[key]) ? [...q[key]] : [];
    list[index] = value;
    updateQuestion(q.id, { [key]: list });
  }
  function addGridList(q, key) {
    const list = Array.isArray(q[key]) ? [...q[key]] : [];
    if (list.length >= 20) return;
    const prefix = key === 'rows' ? 'Row' : 'Column';
    list.push(`${prefix} ${list.length + 1}`);
    updateQuestion(q.id, { [key]: list });
  }
  function removeGridList(q, key, index) {
    const list = Array.isArray(q[key]) ? [...q[key]] : [];
    if (list.length <= 1) return;
    updateQuestion(q.id, { [key]: list.filter((_, i) => i !== index) });
  }
  function toggleFileType(q, kind) {
    const current = normalizeFileUpload(q.fileUpload);
    let allowed = [...current.allowedTypes];
    if (kind === 'any') allowed = ['any'];
    else {
      allowed = allowed.filter(type => type !== 'any');
      allowed = allowed.includes(kind) ? allowed.filter(type => type !== kind) : [...allowed, kind];
      if (!allowed.length) allowed = ['any'];
    }
    updateQuestion(q.id, { fileUpload: { ...current, allowedTypes: allowed } });
  }
  function updateFileUpload(q, patch) {
    const next = { ...normalizeFileUpload(q.fileUpload), ...patch };
    if (patch.maxSizeMb !== undefined) next.maxSizeMb = Math.min(100, Math.max(1, Math.round(Number(patch.maxSizeMb) || 1)));
    updateQuestion(q.id, { fileUpload: next });
  }
  function toggleCorrectCheckbox(q, option) {
    const current = Array.isArray(q.correct) ? q.correct : [];
    updateQuestion(q.id, { correct: current.includes(option) ? current.filter(entry => entry !== option) : [...current, option] });
  }
  async function togglePublished() {
    if (!contentRef.current || busy || sheetBusy) return;
    setBusy(true); setMessage('');
    try {
      if (editable) {
        const next = contentRef.current.published ? contentRef.current : { ...contentRef.current, acceptingResponses: true };
        if (next !== contentRef.current) { contentRef.current = next; setContent(next); }
        if (!await saveNow() || dirty()) return;
      }
      const submitted = contentRef.current;
      const result = await client.publishForm(itemId, !submitted.published);
      const next = normalizeFormContent(result.content, query.data.item.name);
      savedFile.current = { name: result.item.name, title: next.title };
      if (result.content?.quiz === undefined) next.quiz = Boolean(contentRef.current.quiz);
      committed.current = JSON.stringify(next); setLastSaved(committed.current);
      const current = contentRef.current === submitted ? next : { ...contentRef.current, published: next.published };
      contentRef.current = current; setContent(current); revisionRef.current = result.revision; setRevision(result.revision);
      clearHistory(); setPublishOpen(false);
      queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result);
      setMessage(result.content.published ? t('Form published. Shared viewers can respond.') : t('Form closed. Responses are no longer accepted.'));
    } catch (cause) { setMessage(cause?.message || t('Form could not be published.')); } finally { setBusy(false); }
  }
  async function copyFormLink() {
    if (!contentRef.current || linkBusy || !canShare) return;
    if (!contentRef.current.published) { setMessage(t('Publish this form before copying a response link.')); return; }
    setLinkBusy(true); setMessage(''); setLinkDialogUrl('');
    let url = ''; let fallback = false;
    try {
      if (typeof client.formResponderLink === 'function') {
        try {
          const nativeLink = await client.formResponderLink(itemId);
          if (nativeLink?.url) url = nativeLink.url.startsWith('http') ? nativeLink.url : window.location.origin + nativeLink.url;
        } catch (cause) {
          // Only older servers without the responder-link route fall back; real validation errors stay visible.
          const unavailable = !cause?.status || [404, 501, 503].includes(cause.status);
          if (!unavailable) throw cause;
        }
      }
      if (!url) {
        try {
          const listing = await filesClient.links(itemId);
          const active = (listing?.links || []).filter(link => link && link.active !== false && !link.expired);
          if (active.length >= MAX_FORM_LINKS) { setMessage(t('Link limit reached. Remove an old link in Share.')); setLinkBusy(false); return; }
          const result = await filesClient.createLink(itemId, 'viewer', null);
          if (result?.url) url = window.location.origin + result.url;
        } catch (cause) {
          const unavailable = !cause?.status || cause.status === 404 || cause.status === 503 || cause?.code === 'files_unavailable';
          if (!unavailable) throw cause;
        }
      }
      if (!url) {
        const direct = new URL(window.location.href);
        direct.searchParams.set('item', itemId); direct.searchParams.set('fill', '1'); direct.searchParams.delete('preview');
        url = direct.toString(); fallback = true;
      }
    } catch (cause) { setMessage(cause?.message || t('Response link could not be copied.')); setLinkBusy(false); return; }
    try {
      const copied = await copyTextWithFallback(url);
      if (copied) setMessage(fallback ? t('Workspace response link copied.') : t('Response link copied.'));
      else { setLinkDialogUrl(url); setMessage(t('Select and copy the link below.')); }
    } catch { setLinkDialogUrl(url); setMessage(t('Select and copy the link below.')); }
    finally { setLinkBusy(false); }
  }
  async function openUploadedFile(file) {
    if (!file?.itemId || fileBusyId) return;
    setFileBusyId(file.itemId); setFileError('');
    try {
      const { blob } = await filesClient.content(file.itemId);
      downloadBlob(blob, file.name || t('File'));
    } catch (cause) {
      if (cause?.status === 403 || ['forbidden', 'permission_denied'].includes(cause?.code)) setFileError(t('You do not have access to this file.'));
      else if (cause?.status === 503 || ['files_unavailable', 'computer_files_503'].includes(cause?.code)) setFileError(t('Files storage is unavailable. Try again later.'));
      else if (cause?.status === 404 || cause?.code === 'resource_missing') setFileError(t('This file is no longer available.'));
      else setFileError(cause?.message || t('File could not be opened.'));
    } finally { setFileBusyId(''); }
  }
  function openChatDialog() {
    setChatOpen(true); setChatTarget(''); setChatNote(''); setChatError('');
  }
  async function sendFormToChat() {
    if (!canSendToChat || !chatTarget || chatBusy) return;
    setChatBusy(true); setChatError('');
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('item', itemId); url.searchParams.delete('preview'); url.searchParams.delete('fill');
      const title = contentRef.current?.title || query.data?.item?.name || t('Untitled form');
      const link = url.toString();
      const body = chatNote.trim() ? `${chatNote.trim()}\n${t('{title}: {url}', { title, url: link })}` : t('{title}: {url}', { title, url: link });
      await client.sendMessage(chatTarget, { body, replyToId: null, attachmentItemId: itemId });
      setChatOpen(false);
      setMessage(t('Form sent to Chat.'));
    } catch (cause) { setChatError(cause?.message || t('Could not send to Chat.')); }
    finally { setChatBusy(false); }
  }
  async function exportCsv() {
    try { const { blob } = await client.formCsv(itemId); downloadBlob(blob, `${query.data?.item?.name || 'form'}.csv`); }
    catch (cause) { setMessage(cause?.message || t('Responses could not be exported.')); }
  }
  async function syncSheetFallback() {
    const current = contentRef.current;
    if (!current?.linkedSheetId || preview || !canManage || !editable || !Array.isArray(responsesQuery.data?.responses)
      || responsesQuery.isError || sheetSyncFlight.current) return 'error';
    sheetSyncFlight.current = true;
    sheetSyncRef.current = { sheetId: current.linkedSheetId, responses: responsesList };
    setSheetSyncBusy(true);
    try {
      const detail = await client.detail(current.linkedSheetId);
      if (current.linkedSheetId !== contentRef.current?.linkedSheetId) return 'error';
      if (!isResponseDestination(detail, current.linkedSheetId, itemId)) { setSheetSyncState('unavailable'); return 'unavailable'; }
      const generated = buildResponseSheet(current.title, current.questions || [], responsesList, { id: itemId, title: current.title });
      const workbook = mergeResponseSheet(detail.content, generated);
      const saved = await client.save(current.linkedSheetId, { ...workbook, title: detail.item?.name || workbook.title }, detail.revision);
      queryClient.setQueryData([...queryRoot, 'apps', 'item', current.linkedSheetId], saved);
      setSheetSyncState('');
      return 'ok';
    } catch (cause) {
      const unavailable = [403, 404, 503].includes(cause?.status) || ['resource_missing', 'files_unavailable'].includes(cause?.code);
      setSheetSyncState(unavailable ? 'unavailable' : 'error');
      return unavailable ? 'unavailable' : 'error';
    } finally { sheetSyncFlight.current = false; setSheetSyncBusy(false); }
  }
  async function syncSheetNow() {
    if (sheetSyncBusy || !contentRef.current?.linkedSheetId) return;
    if (sheetSyncCapable) {
      if (typeof client.syncFormSheet !== 'function') return;
      setSheetSyncBusy(true); setMessage('');
      try {
        await client.syncFormSheet(itemId);
        setSheetSyncState('');
        await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'item', contentRef.current.linkedSheetId] });
        await responsesQuery.refetch();
        setMessage(t('Spreadsheet synced.'));
      } catch (cause) {
        const unavailable = [403, 404].includes(cause?.status) || ['resource_missing', 'sheet_unavailable'].includes(cause?.code);
        if (unavailable) { setSheetSyncState('unavailable'); setMessage(t('Linked spreadsheet is unavailable')); }
        else setMessage(cause?.message || t('Could not sync spreadsheet.'));
      } finally { setSheetSyncBusy(false); }
      return;
    }
    setMessage('');
    const status = await syncSheetFallback();
    if (status === 'ok') setMessage(t('Spreadsheet synced.'));
    else if (status === 'unavailable') setMessage(t('Linked spreadsheet is unavailable'));
    else setMessage(t('Could not sync spreadsheet.'));
  }
  async function commitSheetLink(sheetId) {
    // A concurrent autosave is not a failed link. Wait for its revision and
    // preserve edits made while the server is confirming the new relationship.
    if (!await saveNow()) return false;
    const next = { ...contentRef.current, linkedSheetId: sheetId };
    const saved = await saveNow(next);
    return saved && contentRef.current.linkedSheetId === sheetId;
  }
  async function linkToSheets() {
    if (sheetBusy || !contentRef.current || !canManage || !editable || !responsesQuery.data || responsesQuery.isError) return;
    setSheetBusy(true); setMessage(''); setSheetSyncState('');
    try {
      const title = contentRef.current.title;
      const workbook = buildResponseSheet(title, contentRef.current.questions || [], responsesList, { id: itemId, title });
      const created = await client.appCreate('sheets', workbook.title, workbook);
      const sheetId = created?.item?.id;
      if (!sheetId) throw new Error(t('Could not link to Sheets.'));
      // A missing acknowledgement could mean the server already linked the
      // sheet. Never permanently delete a spreadsheet containing responses.
      if (!await commitSheetLink(sheetId)) return;
      sheetSyncRef.current = { sheetId, responses: responsesList };
      setSheetSyncState('');
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'item', itemId] });
      setMessage(t('Responses linked to Sheets.'));
    } catch (cause) { setMessage(cause?.message || t('Could not link to Sheets.')); }
    finally { setSheetBusy(false); }
  }
  async function unlinkSheet() {
    if (!contentRef.current || sheetBusy || sheetSyncBusy || !editable || !canManage) return;
    setSheetBusy(true); setMessage('');
    try {
      if (!await commitSheetLink('')) return;
      sheetSyncRef.current = null; setSheetSyncState('');
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'item', itemId] });
      setMessage(t('Spreadsheet unlinked.'));
    } finally { setSheetBusy(false); }
  }
  function sheetSyncErrorFrom(result) {
    const error = result?.sheetSync?.error;
    if (!error) return '';
    if (error === 'sheet_unavailable' || error === 'invalid_link') {
      setSheetSyncState('unavailable');
      return t('Linked spreadsheet is unavailable');
    }
    setSheetSyncState('error');
    return t('Spreadsheet could not be synced.');
  }
  async function updateResponse(response, fields, successMessage) {
    if (!response || typeof client.updateFormResponse !== 'function') return;
    try {
      const result = await client.updateFormResponse(itemId, response.id, fields);
      await responsesQuery.refetch();
      setMessage(sheetSyncErrorFrom(result) || successMessage);
    } catch (cause) { setMessage(cause?.message || t('Action could not be completed.')); }
  }
  async function deleteResponse(responseId) {
    if (typeof client.deleteFormResponse !== 'function') return;
    try {
      const result = await client.deleteFormResponse(itemId, responseId);
      await responsesQuery.refetch();
      setIndividualIndex(index => Math.max(0, index - 1));
      setMessage(sheetSyncErrorFrom(result) || t('Response deleted.'));
    } catch (cause) { setMessage(cause?.message || t('Action could not be completed.')); }
  }
  async function deleteAllResponses() {
    if (typeof client.deleteAllFormResponses !== 'function') return;
    try {
      const result = await client.deleteAllFormResponses(itemId);
      await responsesQuery.refetch();
      setIndividualIndex(0);
      setMessage(sheetSyncErrorFrom(result) || t('All responses deleted.'));
    } catch (cause) { setMessage(cause?.message || t('Action could not be completed.')); }
  }
  async function moveFormToBin() {
    if (typeof client.trashItem !== 'function' || busy || sheetBusy) return;
    setBusy(true);
    try {
      if (!await saveNow() || dirty() || !mounted.current) return;
      await client.trashItem(itemId);
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'forms', 'list'] });
      if (mounted.current) navigate('/dashboard/forms');
    } catch (cause) { setMessage(cause?.message || t('Action could not be completed.')); }
    finally { setBusy(false); }
  }
  async function makeCopyFromEditor() {
    if (!contentRef.current || busy || sheetBusy) return;
    setBusy(true);
    try {
      if (!await saveNow() || dirty() || !mounted.current) return;
      const name = copyFormName(contentRef.current.title || query.data?.item?.name);
      const copyContent = { ...contentRef.current, title: name, published: false, acceptingResponses: true, linkedSheetId: '' };
      const created = await client.appCreate('forms', name, copyContent);
      queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'forms', 'list'] });
      setMessage(t('Form copied.'));
      if (await saveNow() && mounted.current && !dirty()) setParams({ item: created.item.id });
    } catch (cause) { setMessage(cause?.message || t('Action could not be completed.')); }
    finally { setBusy(false); }
  }
  function openImport() { setImportOpen(true); setImportFormId(''); setImportPicked({}); }
  function closeImport() { setImportOpen(false); setImportFormId(''); setImportPicked({}); }
  function importSelectedQuestions() {
    const source = importFormQuery.data?.content?.questions || [];
    const current = contentRef.current.questions || [];
    const copies = source.filter(q => importPicked[q.id]).map(q => {
      const copy = duplicateFormQuestion(q);
      if (copy.type === 'picture_choice' || Array.isArray(copy.optionImages)) copy.optionImages = ensureOptionImages(copy).map(() => null);
      if (!quizMode) { delete copy.correct; delete copy.points; delete copy.feedback; }
      return copy;
    });
    if (!copies.length) return;
    if (current.length + copies.length > FORM_MAX_QUESTIONS) { setMessage(t('A form can contain up to 100 items.')); return; }
    update({ questions: [...current, ...copies] });
    closeImport();
  }
  function saveConfirmation() {
    update({ confirmationMessage: confirmationDraft.trim() ? confirmationDraft : '' });
    setEditingConfirmation(false);
  }
  function switchTab(nextTab) {
    setTab(nextTab); setPublishOpen(false); setAddOpen(false); setThemeOpen(false); setSelectedId(''); setFileError('');
  }

  if (query.isError && !content) return <div className="v-page v-apps-page v-forms-respondent-state" lang={locale} role="alert"><h1>{t('Form unavailable')}</h1><ProductAction onClick={() => setParams({})}>{t('Back to list')}</ProductAction></div>;
  if (!content) return <div className={`v-page v-apps-page${preview || fill ? ' v-forms-respondent-state' : ''}`} lang={locale}><WorkspaceSkeleton label={t('Loading…')} variant="editor" /></div>;
  const previewMode = preview && canManage;
  const fillMode = fill && !preview;
  if (previewMode || fillMode || !canManage) return <FormRespondent key={JSON.stringify([draftScope, previewMode])} draftScope={draftScope} itemId={itemId} content={content} preview={previewMode} locale={locale} t={t} client={client} account={account} filesClient={filesClient} />;

  const theme = normalizeFormTheme(content.theme);
  const publishReady = formPublishReady(content);
  const canUndo = undoStack.current.length > 0; const canRedo = redoStack.current.length > 0;
  const questions = content.questions || [];
  const quizMode = content.quiz === true;
  const settings = normalizeFormSettings(content);
  const swatches = Array.from(new Set([...FORM_ACCENTS, theme.accent]));
  const importForms = (importFormsQuery.data?.items || []).filter(item => item.id !== itemId && !item.trashedAt);
  const importRows = (importFormQuery.data?.content?.questions || []).filter(q => isAnswerableType(q.type));
  const importCount = importRows.filter(q => importPicked[q.id]).length;
  const hasResponses = responsesList.length > 0;
  const activeResponsesView = responsesView === 'summary' && !hasResponses ? 'question' : responsesView;
  const individualPos = Math.min(individualIndex, Math.max(0, responsesList.length - 1));
  const individual = responsesList[individualPos];
  const canRename = query.data.capabilities?.rename !== false && editable;
  const canTrash = query.data.capabilities?.trash === true;
  const canDeleteResponse = typeof client.deleteFormResponse === 'function';
  const canDeleteAllResponses = typeof client.deleteAllFormResponses === 'function';
  const canUpdateResponse = typeof client.updateFormResponse === 'function';
  const chatConversations = (chatConversationsQuery.data?.conversations || chatConversationsQuery.data?.items || []).filter(row => row && row.id);
  const themeStyle = themeCssVars(theme);
  const scoreDraftFor = response => Object.prototype.hasOwnProperty.call(scoreDrafts, response?.id) ? scoreDrafts[response.id] : (response?.score ?? '');

  function renderThemePanel() {
    return <><div className="forms-scrim" onClick={() => setThemeOpen(false)} aria-hidden="true" /><aside className="forms-theme-panel" role="dialog" aria-label={t('Theme')}>
      <header><h2>{t('Theme')}</h2><button type="button" className="forms-icon-btn" aria-label={t('Close')} title={t('Close')} onClick={() => setThemeOpen(false)}><X size={18} aria-hidden="true" /></button></header>
      <div className="forms-theme-body">
        <h3>{t('Text style')}</h3>
        {[['Header', 'header', 'fontHeader', 'headerSize'], ['Question', 'question', 'fontQuestion', 'questionSize'], ['Text', 'body', 'fontBody', 'bodySize']].map(([label, key, fontKey, sizeKey]) => <div key={key} className="forms-theme-font-row">
          <span className="forms-theme-label">{t(label)}</span>
          <select aria-label={t('{part} font', { part: t(label) })} value={theme[fontKey]} disabled={!editable} onChange={event => updateTheme({ [fontKey]: event.target.value })}>
            {FORM_FONTS.map(font => <option key={font} value={font}>{font}</option>)}
          </select>
          <select aria-label={t('{part} font size', { part: t(label) })} value={theme[sizeKey]} disabled={!editable} onChange={event => updateTheme({ [sizeKey]: Number(event.target.value) })}>
            {FORM_FONT_SIZES[key].map(size => <option key={size} value={size}>{size}</option>)}
          </select>
        </div>)}
        <h3>{t('Header')}</h3>
        <div className="forms-theme-medialine">
          {theme.headerImageId && <span className="forms-theme-thumb"><FormFileImage itemId={theme.headerImageId} filesClient={filesClient} client={client} formItemId={itemId} alt="" t={t} /></span>}
          <button type="button" className="forms-text-btn" disabled={!editable} onClick={() => openMediaPicker({ kind: 'header' })}><ImageIcon size={15} aria-hidden="true" />{t(theme.headerImageId ? 'Change image' : 'Choose image')}</button>
          {theme.headerImageId && <button type="button" className="forms-text-btn" disabled={!editable} onClick={() => updateTheme({ headerImageId: null })}><X size={15} aria-hidden="true" />{t('Remove image')}</button>}
        </div>
        <h3>{t('Color')}</h3>
        <span className="forms-theme-label">{t('Theme color')}</span>
        <div className="forms-swatches" role="group" aria-label={t('Theme color')}>
          {swatches.map(color => <button key={color} type="button" className="forms-swatch" style={{ background: color }} aria-label={ACCENT_NAMES[color] ? t(ACCENT_NAMES[color]) : t('Current color')} title={ACCENT_NAMES[color] ? t(ACCENT_NAMES[color]) : t('Current color')} aria-pressed={theme.accent === color} disabled={!editable} onClick={() => updateTheme({ accent: color })} />)}
        </div>
        <label className="forms-theme-custom-color"><span>{t('Add custom color')}</span><input type="color" value={theme.accent} disabled={!editable} aria-label={t('Add custom color')} onChange={event => updateTheme({ accent: event.target.value })} /></label>
        <h3>{t('Background')}</h3>
        <div className="forms-swatches" role="group" aria-label={t('Background')}>
          {FORM_BACKGROUNDS.map(background => <button key={background.color} type="button" className="forms-swatch" style={{ background: background.color }} aria-label={t(background.label)} title={t(background.label)} aria-pressed={theme.background === background.color} disabled={!editable} onClick={() => updateTheme({ background: background.color })} />)}
        </div>
        <div className="forms-theme-medialine">
          <button type="button" className="forms-text-btn" disabled={!editable} onClick={() => openMediaPicker({ kind: 'background' })}><ImageIcon size={15} aria-hidden="true" />{t(theme.backgroundImageId ? 'Change background image' : 'Choose background image')}</button>
          {theme.backgroundImageId && <button type="button" className="forms-text-btn" disabled={!editable} onClick={() => updateTheme({ backgroundImageId: null })}><X size={15} aria-hidden="true" />{t('Remove background image')}</button>}
        </div>
      </div>
    </aside></>;
  }

  function renderValidationEditor(q) {
    const validation = q.validation && typeof q.validation === 'object' ? q.validation : null;
    if (!validation && !openValidations[q.id]) return null;
    const type = validation?.type || 'number';
    const operator = validation?.operator || (type === 'text' ? 'contains' : 'greater_than');
    const numericBetween = ['between', 'not_between'].includes(operator) && (type === 'number' || type === 'length');
    const operators = type === 'text' ? TEXT_OPERATORS : NUMBER_OPERATORS;
    return <div className="forms-validation-box">
      <div className="forms-inline-row">
        <label><span>{t('Response validation')}</span>
          <select value={type} disabled={!editable} aria-label={t('Validation type')} onChange={event => updateValidation(q, { type: event.target.value })}>
            {VALIDATION_TYPES.map(value => <option key={value} value={value}>{t(VALIDATION_TYPE_LABELS[value])}</option>)}
          </select>
        </label>
        {type === 'regex'
           ? <label><span>{t('Regular expression')}</span><input value={validation?.pattern || ''} disabled={!editable} aria-label={t('Regular expression')} placeholder="^[A-Za-z]+$" maxLength={200} onChange={event => updateQuestion(q.id, { validation: { ...(validation || { type }), type: 'regex', pattern: event.target.value, message: validation?.message || '' } })} /></label>
          : <>
            <label><span>{t('Condition')}</span>
              <select value={operators.includes(operator) ? operator : operators[0]} disabled={!editable} aria-label={t('Condition')} onChange={event => updateValidation(q, { operator: event.target.value })}>
                {operators.map(value => <option key={value} value={value}>{t(OPERATOR_LABELS[value])}</option>)}
              </select>
            </label>
            <label><span>{type === 'text' ? t('Text') : type === 'length' ? t('Characters') : t('Number')}</span><input value={validation?.value || ''} disabled={!editable} aria-label={t('Value')} onChange={event => updateValidation(q, { value: event.target.value })} /></label>
            {numericBetween && <label><span>{t('And')}</span><input value={validation?.value2 || ''} disabled={!editable} aria-label={t('Maximum value')} onChange={event => updateValidation(q, { value2: event.target.value })} /></label>}
          </>}
        <label><span>{t('Custom error text')}</span><input value={validation?.message || ''} disabled={!editable} aria-label={t('Custom error text')} maxLength={300} onChange={event => updateValidation(q, { message: event.target.value })} /></label>
      </div>
      <button type="button" className="forms-text-btn" disabled={!editable} onClick={() => { clearValidation(q); setOpenValidations(prev => ({ ...prev, [q.id]: false })); }}>{t('Remove validation')}</button>
    </div>;
  }

  function renderQuestionDrag(q) {
    if (!editable) return null;
    return <span className="forms-drag-handle forms-qcard-drag" draggable onDragStart={event => startQuestionDrag(event, q.id)} onDragEnd={endQuestionDrag} title={t('Drag')} aria-hidden="true"><GripVertical size={18} /></span>;
  }

  function renderQuestionTools(q, index, extra = null) {
    if (!editable) return null;
    const canValidate = ['short_text', 'long_text', 'number'].includes(q.type);
    const hasOptions = questionTypeHasOptions(q.type) || questionTypeIsGrid(q.type);
    return <div className="forms-qcard-tools">
      <button type="button" onClick={() => duplicateQuestion(q.id)} aria-label={t('Duplicate')} title={t('Duplicate')}><Copy size={17} aria-hidden="true" /></button>
      <button type="button" onClick={() => removeQuestion(q.id)} aria-label={t('Delete')} title={t('Delete')}><Trash2 size={17} aria-hidden="true" /></button>
      {extra}
      <PopoverMenu label={t('More options')} icon={MoreVertical} buttonClassName="forms-qmenu-btn" className="forms-qmore" panelClassName="forms-menu-panel-end">
        {close => <>
          <button type="button" role="menuitem" onClick={() => { setOpenDescriptions(value => ({ ...value, [q.id]: true })); close(); }}>{t('Description')}</button>
          {canValidate && <button type="button" role="menuitem" onClick={() => { setOpenValidations(value => ({ ...value, [q.id]: true })); close(); }}>{t('Response validation')}</button>}
          {hasOptions && <button type="button" role="menuitem" onClick={() => { updateQuestion(q.id, { shuffleOptions: q.shuffleOptions !== true }); close(); }}>{t(q.shuffleOptions ? 'Unshuffle option order' : 'Shuffle option order')}</button>}
          {QUESTION_TYPES_WITH_OPTIONS.includes(q.type) && !q.allowOther && q.type !== 'picture_choice' && <button type="button" role="menuitem" onClick={() => { updateQuestion(q.id, { allowOther: true }); close(); }}>{t('Add "Other"')}</button>}
          {BRANCHABLE_FORM_TYPES.includes(q.type) && <button type="button" role="menuitem" onClick={() => { setOpenBranches(value => ({ ...value, [q.id]: true })); close(); }}>{t('Go to section based on answer')}</button>}
          <button type="button" role="menuitem" disabled={index === 0} onClick={() => { moveQuestion(q.id, -1); close(); }}>{t('Move up')}</button>
          <button type="button" role="menuitem" disabled={index === questions.length - 1} onClick={() => { moveQuestion(q.id, 1); close(); }}>{t('Move down')}</button>
          <button type="button" role="menuitem" onClick={() => { addItemAfter(q.id, 'section'); close(); }}>{t('Add section after')}</button>
        </>}
      </PopoverMenu>
    </div>;
  }

  function renderDisplayEditor(q, index) {
    const isSection = q.type === 'section';
    const itemImageId = typeof q.imageItemId === 'string' ? q.imageItemId : '';
    const typeClass = q.type === 'title_description' ? ' forms-title_description-card forms-title-card' : ` forms-${q.type}-card`;
    return <section key={q.id} className={`forms-card forms-item-card${typeClass}${isSection ? ' forms-section-card' : ''}`} data-type={q.type} data-selected={selectedId === q.id || undefined}
      data-dragging={dragQuestionId === q.id || undefined} data-drag-over={dragOverId === q.id || undefined}
      aria-label={t(TYPE_LABELS[q.type] || q.type)}
      onClick={() => setSelectedId(q.id)} onFocusCapture={() => setSelectedId(q.id)}
      onDragOver={event => dragOverQuestion(event, q.id)} onDrop={event => dropQuestion(event, q.id)}>
      {renderQuestionDrag(q)}
      <div className="forms-qcard-title-row">
        <input className={isSection ? 'forms-section-title' : 'forms-q-title'} value={q.title || ''} disabled={!editable} placeholder={isSection ? t('Section title') : t('Title')} aria-label={isSection ? t('Section title') : t('Title')} maxLength={300} onChange={event => updateQuestion(q.id, { title: event.target.value })} />
        <span className="forms-item-type-label">{t(TYPE_LABELS[q.type] || q.type)}</span>
      </div>
      <textarea className={isSection ? 'forms-section-desc' : 'forms-q-desc'} rows={isSection ? 2 : 2} value={q.description || ''} disabled={!editable} placeholder={t('Description')} aria-label={t('Description')} maxLength={isSection ? 1000 : 1000} onChange={event => updateQuestion(q.id, { description: event.target.value })} />
      {q.type === 'image' && <div className="forms-item-media">
        {itemImageId ? <div className="forms-item-image-preview"><FormFileImage itemId={itemImageId} filesClient={filesClient} client={client} formItemId={itemId} alt={q.title || ''} t={t} /></div> : <div className="forms-item-image-empty"><ImageIcon size={26} aria-hidden="true" /><span>{t('No image selected')}</span></div>}
        <div className="forms-picture-actions">
          <button type="button" className="forms-text-btn" disabled={!editable} onClick={() => openMediaPicker({ kind: 'item', questionId: q.id })}><ImageIcon size={14} aria-hidden="true" />{t(isSection ? 'Choose image' : itemImageId ? 'Change image' : 'Choose image')}</button>
          <button type="button" className="forms-text-btn" disabled={!editable} onClick={() => chooseMediaUpload({ kind: 'item', questionId: q.id })}><Upload size={14} aria-hidden="true" />{t('Upload image')}</button>
          {itemImageId && <button type="button" className="forms-text-btn" disabled={!editable} onClick={() => updateQuestion(q.id, { imageItemId: null })}><X size={14} aria-hidden="true" />{t('Remove image')}</button>}
        </div>
      </div>}
      {q.type === 'video' && <div className="forms-item-media">
        <label className="forms-video-url"><span>{t('Video link')}</span><input value={q.videoUrl || ''} disabled={!editable} placeholder="https://www.youtube.com/watch?v=..." maxLength={500} onChange={event => updateQuestion(q.id, { videoUrl: event.target.value })} /></label>
        {videoEmbedInfo(q.videoUrl)?.kind === 'iframe' && <div className="forms-video-preview"><iframe src={videoEmbedInfo(q.videoUrl).src} title={q.title || t('Video')} loading="lazy" allowFullScreen /></div>}
        {q.videoUrl && !videoEmbedInfo(q.videoUrl) && <p className="forms-upload-hint">{t('Use a YouTube or Vimeo link to embed a video, or a direct video file link.')}</p>}
      </div>}
      {editable && <div className="forms-item-card-foot">{renderQuestionTools(q, index)}</div>}
    </section>;
  }

  function renderQuestionEditor(q, index) {
    if (isDisplayItem(q.type)) return renderDisplayEditor(q, index);
    const showDescription = Boolean(openDescriptions[q.id] || q.description);
    const showBranch = questionTypeSupportsBranching(q.type) && Boolean(openBranches[q.id] || q.branchWhen || q.branchTo);
    const isQuizQuestion = quizMode && GRADED_FORM_TYPES.includes(q.type);
    const questionImageId = typeof q.imageItemId === 'string' ? q.imageItemId : '';
    const typeOptions = [...GOOGLE_QUESTION_TYPES, ...(LEGACY_FORM_TYPES.includes(q.type) ? LEGACY_FORM_TYPES : [])];
    return <section key={q.id} className="forms-card forms-qcard" data-type={q.type} data-selected={selectedId === q.id || undefined}
      data-dragging={dragQuestionId === q.id || undefined} data-drag-over={dragOverId === q.id || undefined}
      aria-label={t('Question {number}', { number: answerableQuestions(questions.slice(0, index + 1)).length })}
      onClick={() => setSelectedId(q.id)} onFocusCapture={() => setSelectedId(q.id)}
      onDragOver={event => dragOverQuestion(event, q.id)} onDrop={event => dropQuestion(event, q.id)}>
      {renderQuestionDrag(q)}
      <div className="forms-qcard-title-row">
        <input className="forms-q-title" value={q.title || ''} disabled={!editable} placeholder={t('Question')} aria-label={t('Question title')} maxLength={300} onChange={event => updateQuestion(q.id, { title: event.target.value })} />
        {editable && <button type="button" className="forms-qcard-image-btn" aria-label={t(questionImageId ? 'Change question image' : 'Add image to question')} title={t(questionImageId ? 'Change question image' : 'Add image to question')} onClick={() => openMediaPicker({ kind: 'question', questionId: q.id })}><ImageIcon size={18} aria-hidden="true" /></button>}
        {editable && <select className="forms-qtype" value={q.type} aria-label={t('Question type')} onChange={event => updateQuestion(q.id, convertFormQuestion(q, event.target.value))}>
          {ALL_TYPE_ORDER.filter(type => typeOptions.includes(type)).map(type => <option key={type} value={type}>{typeLabel(type, t)}</option>)}
        </select>}
      </div>
      {questionImageId && <div className="forms-question-image-editor">
        <FormFileImage itemId={questionImageId} filesClient={filesClient} client={client} formItemId={itemId} alt={q.title || ''} t={t} />
        {editable && <div className="forms-picture-actions">
          <button type="button" className="forms-text-btn" onClick={() => openMediaPicker({ kind: 'question', questionId: q.id })}>{t('Change image')}</button>
          <button type="button" className="forms-text-btn" onClick={() => updateQuestion(q.id, { imageItemId: null })}>{t('Remove image')}</button>
        </div>}
      </div>}
      {showDescription && <input className="forms-q-desc" value={q.description || ''} disabled={!editable} placeholder={t('Description')} aria-label={t('Question description')} maxLength={1000} onChange={event => updateQuestion(q.id, { description: event.target.value })} />}
      {QUESTION_TYPES_WITH_OPTIONS.includes(q.type) && q.type !== 'picture_choice' && <div className="forms-options">
        {(q.options || []).map((option, oi) => {
          const imageId = questionTypeSupportsImages(q.type) ? ensureOptionImages(q)[oi] : null;
          return <div key={oi} className="forms-option-row">
            <span className="forms-option-glyph" aria-hidden="true">{q.type === 'checkboxes' ? <Square size={15} /> : q.type === 'dropdown' ? <ChevronDown size={16} /> : <Circle size={15} />}</span>
            {imageId && <span className="forms-option-thumb"><FormFileImage itemId={imageId} filesClient={filesClient} client={client} formItemId={itemId} alt={option} t={t} /></span>}
            <input value={option} disabled={!editable} aria-label={t('Option {number}', { number: oi + 1 })} maxLength={200} onChange={event => setOption(q, oi, event.target.value)} />
            {editable && questionTypeSupportsImages(q.type) && <button type="button" className="forms-option-image-btn" aria-label={t(imageId ? 'Change option image' : 'Add image to option')} title={t(imageId ? 'Change option image' : 'Add image to option')} onClick={() => openMediaPicker({ kind: 'option', questionId: q.id, index: oi })}><ImageIcon size={15} aria-hidden="true" /></button>}
            {editable && (q.options || []).length > 1 && <button type="button" className="forms-option-remove" onClick={() => removeOption(q, oi)} aria-label={t('Remove option')} title={t('Remove option')}><X size={16} aria-hidden="true" /></button>}
          </div>;
        })}
        {q.allowOther && <div className="forms-option-row forms-other-option-editor">
          <span className="forms-option-glyph" aria-hidden="true"><Circle size={15} /></span>
          <input value={t('Other')} disabled readOnly aria-label={t('Other')} />
          {editable && <button type="button" className="forms-option-remove" onClick={() => updateQuestion(q.id, { allowOther: false })} aria-label={t('Remove other option')} title={t('Remove other option')}><X size={16} aria-hidden="true" /></button>}
        </div>}
        {editable && <div className="forms-option-actions">
          <button type="button" className="forms-text-btn" disabled={(q.options || []).length >= FORM_MAX_OPTIONS} onClick={() => addOption(q)}><Plus size={16} aria-hidden="true" />{t('Add option')}</button>
          {!q.allowOther && q.type !== 'picture_choice' && <><span className="forms-option-or">{t('or')}</span><button type="button" className="forms-text-btn" onClick={() => updateQuestion(q.id, { allowOther: true })}>{t('Add "Other"')}</button></>}
        </div>}
      </div>}
      {q.type === 'picture_choice' && <div className="forms-options forms-picture-options">
        {(q.options || []).map((option, oi) => {
          const imageId = ensureOptionImages(q)[oi];
          return <div key={oi} className="forms-picture-option">
            <div className="forms-picture-thumb">{imageId ? <FormFileImage itemId={imageId} filesClient={filesClient} client={client} formItemId={itemId} alt={option} t={t} /> : <ImageIcon size={20} aria-hidden="true" />}</div>
            <div className="forms-picture-fields">
              <div className="forms-option-row">
                <span className="forms-option-glyph" aria-hidden="true"><Circle size={15} /></span>
                <input value={option} disabled={!editable} aria-label={t('Option {number}', { number: oi + 1 })} maxLength={200} onChange={event => setOption(q, oi, event.target.value)} />
                {editable && (q.options || []).length > 1 && <button type="button" className="forms-option-remove" onClick={() => removeOption(q, oi)} aria-label={t('Remove option')} title={t('Remove option')}><X size={16} aria-hidden="true" /></button>}
              </div>
              <div className="forms-picture-actions">
                <button type="button" className="forms-text-btn" disabled={!editable} onClick={() => openMediaPicker({ kind: 'option', questionId: q.id, index: oi })}><ImageIcon size={14} aria-hidden="true" />{t(imageId ? 'Change picture' : 'Choose picture')}</button>
                {editable && <button type="button" className="forms-text-btn" onClick={() => chooseMediaUpload({ kind: 'option', questionId: q.id, index: oi })}><Upload size={14} aria-hidden="true" />{t('Upload picture')}</button>}
                {editable && imageId && <button type="button" className="forms-text-btn" onClick={() => setQuestionOptionImage(q.id, oi, null)}><X size={14} aria-hidden="true" />{t('Remove picture')}</button>}
              </div>
            </div>
          </div>;
        })}
        {editable && <div className="forms-option-actions">
          <button type="button" className="forms-text-btn" disabled={(q.options || []).length >= FORM_MAX_OPTIONS} onClick={() => addOption(q)}><Plus size={16} aria-hidden="true" />{t('Add option')}</button>
          {!q.allowOther && <><span className="forms-option-or">{t('or')}</span><button type="button" className="forms-text-btn" onClick={() => updateQuestion(q.id, { allowOther: true })}>{t('Add "Other"')}</button></>}
        </div>}
      </div>}
      {q.type === 'multiple_choice_grid' || q.type === 'checkbox_grid' ? <div className="forms-grid-editor">
        <div className="forms-grid-editor-col">
          <span className="forms-setting-label">{t('Rows')}</span>
          {(q.rows || []).map((row, ri) => <div key={ri} className="forms-option-row">
            <input value={row} disabled={!editable} aria-label={t('Row {number}', { number: ri + 1 })} maxLength={200} onChange={event => updateGridList(q, 'rows', ri, event.target.value)} />
            {editable && (q.rows || []).length > 1 && <button type="button" className="forms-option-remove" onClick={() => removeGridList(q, 'rows', ri)} aria-label={t('Remove row')} title={t('Remove row')}><X size={16} aria-hidden="true" /></button>}
          </div>)}
          {editable && <button type="button" className="forms-text-btn" disabled={(q.rows || []).length >= 20} onClick={() => addGridList(q, 'rows')}><Plus size={15} aria-hidden="true" />{t('Add row')}</button>}
        </div>
        <div className="forms-grid-editor-col">
          <span className="forms-setting-label">{t('Columns')}</span>
          {(q.columns || []).map((column, ci) => <div key={ci} className="forms-option-row">
            <input value={column} disabled={!editable} aria-label={t('Column {number}', { number: ci + 1 })} maxLength={200} onChange={event => updateGridList(q, 'columns', ci, event.target.value)} />
            {editable && (q.columns || []).length > 1 && <button type="button" className="forms-option-remove" onClick={() => removeGridList(q, 'columns', ci)} aria-label={t('Remove column')} title={t('Remove column')}><X size={16} aria-hidden="true" /></button>}
          </div>)}
          {editable && <button type="button" className="forms-text-btn" disabled={(q.columns || []).length >= 20} onClick={() => addGridList(q, 'columns')}><Plus size={15} aria-hidden="true" />{t('Add column')}</button>}
        </div>
        <div className="forms-grid-editor-options">
          <label className="forms-check"><input type="checkbox" checked={q.requireOnePerRow === true} disabled={!editable} onChange={event => updateQuestion(q.id, { requireOnePerRow: event.target.checked })} />{t('Require each row to have one selection')}</label>
          {q.type === 'checkbox_grid' && <label className="forms-check"><input type="checkbox" checked={q.limitOnePerColumn === true} disabled={!editable} onChange={event => updateQuestion(q.id, { limitOnePerColumn: event.target.checked })} />{t('Limit to one response per column')}</label>}
        </div>
      </div> : null}
      {q.type === 'rating' && <div className="forms-inline-row forms-rating-editor">
        <label><span>{t('Scale')}</span><span className="forms-scale-selects">
          <select value={q.scaleMin === 0 ? 0 : 1} disabled={!editable} aria-label={t('Scale start')} onChange={event => updateQuestion(q.id, convertFormQuestion({ ...q, scaleMin: Number(event.target.value), scaleMax: Math.max(Number(event.target.value) + 1, ratingValues(q).at(-1)) }, 'rating'))}>
            <option value={0}>0</option><option value={1}>1</option>
          </select>
          <span aria-hidden="true">–</span>
          <select value={ratingValues(q).at(-1)} disabled={!editable} aria-label={t('Scale end')} onChange={event => updateQuestion(q.id, convertFormQuestion({ ...q, scaleMin: q.scaleMin === 0 ? 0 : 1, scaleMax: Math.max((q.scaleMin === 0 ? 0 : 1) + 1, Number(event.target.value)) }, 'rating'))}>
            {SCALE_ENDS.map(end => <option key={end} value={end}>{end}</option>)}
          </select>
        </span></label>
        <label><span>{t('Low label (optional)')}</span><input value={q.lowLabel || ''} disabled={!editable} maxLength={60} placeholder={t('Label (optional)')} onChange={event => updateQuestion(q.id, { lowLabel: event.target.value })} /></label>
        <label><span>{t('High label (optional)')}</span><input value={q.highLabel || ''} disabled={!editable} maxLength={60} placeholder={t('Label (optional)')} onChange={event => updateQuestion(q.id, { highLabel: event.target.value })} /></label>
      </div>}
      {q.type === 'star_rating' && <div className="forms-inline-row forms-rating-editor">
        <label><span>{t('Icon')}</span>
          <select value={q.ratingIcon || 'star'} disabled={!editable} aria-label={t('Icon')} onChange={event => updateQuestion(q.id, { ratingIcon: event.target.value })}>
            {RATING_ICONS.map(icon => <option key={icon} value={icon}>{t(RATING_ICON_LABELS[icon])}</option>)}
          </select>
        </label>
        <label><span>{t('Scale')}</span>
          <select value={q.scaleMax || 5} disabled={!editable} aria-label={t('Scale end')} onChange={event => updateQuestion(q.id, { scaleMax: Number(event.target.value) })}>
            {[3, 4, 5, 6, 7, 8, 9, 10].map(end => <option key={end} value={end}>{end}</option>)}
          </select>
        </label>
        <label><span>{t('Low label (optional)')}</span><input value={q.lowLabel || ''} disabled={!editable} maxLength={60} placeholder={t('Label (optional)')} onChange={event => updateQuestion(q.id, { lowLabel: event.target.value })} /></label>
        <label><span>{t('High label (optional)')}</span><input value={q.highLabel || ''} disabled={!editable} maxLength={60} placeholder={t('Label (optional)')} onChange={event => updateQuestion(q.id, { highLabel: event.target.value })} /></label>
      </div>}
      {q.type === 'file_upload' && <div className="forms-fileupload-editor">
        <span className="forms-setting-label">{t('Allowed file types')}</span>
        <div className="forms-filetype-list" role="group" aria-label={t('Allowed file types')}>
          {Object.entries(FILE_TYPE_LABELS).map(([key, label]) => <label key={key} className="forms-check"><input type="checkbox" checked={normalizeFileUpload(q.fileUpload).allowedTypes.includes(key)} disabled={!editable} onChange={() => toggleFileType(q, key)} />{t(label)}</label>)}
        </div>
        <div className="forms-inline-row">
          <label><span>{t('Maximum number of files')}</span>
            <select value={normalizeFileUpload(q.fileUpload).maxFiles} disabled={!editable} onChange={event => updateFileUpload(q, { maxFiles: Number(event.target.value) })}>
              {[1, 3, 5, 10].map(count => <option key={count} value={count}>{count}</option>)}
            </select>
          </label>
          <label><span>{t('Maximum file size (MB)')}</span>
            <input type="number" min="1" max="100" value={normalizeFileUpload(q.fileUpload).maxSizeMb} disabled={!editable} onChange={event => updateFileUpload(q, { maxSizeMb: Number(event.target.value) })} />
          </label>
        </div>
        <p className="forms-upload-hint">{t('File uploads use workspace Files storage.')}</p>
      </div>}
      {['short_text', 'long_text', 'number'].includes(q.type) && renderValidationEditor(q)}
      {isQuizQuestion && <div className="forms-quiz-row">
        <div className="forms-inline-row">
          <label><span>{t('Answer key')}</span>
            {q.type === 'multiple_choice' || q.type === 'dropdown'
               ? <select value={q.correct || ''} disabled={!editable} onChange={event => updateQuestion(q.id, { correct: event.target.value })}><option value="">{t('Not graded')}</option>{(q.options || []).map((option, oi) => <option key={oi} value={option}>{option}</option>)}</select>
              : q.type === 'checkboxes'
                 ? <span className="forms-checkbox-key">{(q.options || []).map((option, oi) => <label key={oi} className="forms-check"><input type="checkbox" checked={(Array.isArray(q.correct) ? q.correct : []).includes(option)} disabled={!editable} onChange={() => toggleCorrectCheckbox(q, option)} /><span>{option}</span></label>)}</span>
                : <input type={q.type === 'number' ? 'number' : 'text'} value={q.correct ?? ''} disabled={!editable} onChange={event => updateQuestion(q.id, { correct: q.type === 'number' ? (event.target.value === '' ? null : Number(event.target.value)) : event.target.value })} placeholder={t('Not graded')} />}
          </label>
          <label><span>{t('Points')}</span><input type="number" min="0" max="100" value={q.points ?? 1} disabled={!editable} onChange={event => updateQuestion(q.id, { points: Math.max(0, Number(event.target.value) || 0) })} /></label>
        </div>
        <div className="forms-inline-row forms-feedback-row">
          <label><span>{t('Feedback for correct answers')}</span><input value={q.feedback?.correct || ''} disabled={!editable} maxLength={500} onChange={event => updateFeedback(q, { correct: event.target.value })} /></label>
          <label><span>{t('Feedback for incorrect answers')}</span><input value={q.feedback?.incorrect || ''} disabled={!editable} maxLength={500} onChange={event => updateFeedback(q, { incorrect: event.target.value })} /></label>
        </div>
      </div>}
      {showBranch && <div className="forms-inline-row forms-branch-row">
        <label><span>{t('If answer is')}</span><select value={q.branchWhen || ''} disabled={!editable} onChange={event => toggleQuestionBranch(q, event.target.value)}><option value="">{t('No branching')}</option>{(q.options || []).map((option, oi) => <option key={oi} value={option}>{option}</option>)}</select></label>
        <label><span>{t('Go to')}</span><select value={q.branchTo || ''} disabled={!editable || !q.branchWhen} onChange={event => updateQuestion(q.id, { branchTo: event.target.value })}>
          <option value="">{t('Next question')}</option>
          {questions.filter(other => other.id !== q.id && !['title_description', 'image', 'video'].includes(other.type)).map(other => <option key={other.id} value={other.id}>
            {other.type === 'section' ? t('Section: {title}', { title: other.title || t('Section') }) : (other.title || t('Question {number}', { number: answerableQuestions(questions.slice(0, questions.findIndex(row => row.id === other.id) + 1)).length }))}
          </option>)}
        </select></label>
      </div>}
      {editable && <div className="forms-qcard-foot">
        {renderQuestionTools(q, index, <label className="forms-required-switch">
          <span>{t('Required')}</span>
          <input type="checkbox" role="switch" checked={Boolean(q.required)} onChange={event => updateQuestion(q.id, { required: event.target.checked })} />
          <span className="forms-switch" aria-hidden="true" />
        </label>)}
      </div>}
    </section>;
  }

  function renderResponseFiles(files) {
    const list = (Array.isArray(files) ? files : []).filter(file => file && typeof file === 'object');
    if (!list.length) return null;
    return <ul className="forms-upload-list forms-response-files">{list.map((file, index) => {
      const name = file.name || t('File');
      const key = `${file.itemId || 'file'}-${index}`;
      if (!file.itemId) return <li key={key}><FileUp size={15} aria-hidden="true" /><span>{name}</span></li>;
      return <li key={key}>
        <button type="button" className="forms-file-link" disabled={fileBusyId === file.itemId} aria-label={t('Download {name}', { name })} title={t('Download {name}', { name })} onClick={() => void openUploadedFile(file)}>
          {fileBusyId === file.itemId ? <Loader2 size={15} className="forms-spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
          <span>{name}</span>
        </button>
      </li>;
    })}</ul>;
  }

  function renderSummaryCard(item) {
    const question = questionById.get(item.id);
    const bars = summaryCountRows(item);
    const canChart = bars.rows.length > 0 && ['multiple_choice', 'checkboxes', 'dropdown', 'picture_choice', 'rating', 'star_rating'].includes(item.type);
    const chartMode = chartModes[item.id] || (canChart ? 'pie' : 'bar');
    const pieRows = bars.rows.filter(row => row.count > 0);
    const textAnswers = item.textAnswers || [];
    const gridRows = item.gridRows || [];
    return <article key={item.id} className="forms-card forms-summary-card" data-type={item.type}>
      <div className="forms-summary-card-head">
        <div className="forms-summary-card-title">
          <h3>{item.title || t('Question')}</h3>
          <span className="forms-summary-meta">{t('{count} answered', { count: item.answered })}</span>
          {item.average !== null && item.average !== undefined && <span className="forms-summary-meta">{t('Average')}: {Number(item.average).toFixed(1)}</span>}
        </div>
        {canChart && <div className="forms-chart-toggle" role="group" aria-label={t('Chart type')}>
          <button type="button" aria-label={t('Bar chart')} title={t('Bar chart')} aria-pressed={chartMode === 'bar'} onClick={() => setChartModes(prev => ({ ...prev, [item.id]: 'bar' }))}><BarChart3 size={15} aria-hidden="true" /></button>
          <button type="button" aria-label={t('Pie chart')} title={t('Pie chart')} aria-pressed={chartMode === 'pie'} onClick={() => setChartModes(prev => ({ ...prev, [item.id]: 'pie' }))}><PieChart size={15} aria-hidden="true" /></button>
        </div>}
      </div>
      {canChart && chartMode === 'pie' && <div className="forms-pie-wrap">
        <div className="forms-pie" role="img" aria-label={t('Response chart')} style={{ background: pieChartGradient(bars.rows, CHART_COLORS) }} />
        <ul className="forms-pie-legend">{pieRows.map((row, index) => <li key={row.label}>
          <span className="forms-pie-swatch" style={{ background: CHART_COLORS[index % CHART_COLORS.length] }} aria-hidden="true" />
          <span className="forms-pie-label">{row.label}</span><strong>{row.count}</strong><span className="forms-pie-percent">{row.percent}%</span>
        </li>)}</ul>
      </div>}
      {bars.rows.length > 0 && (chartMode !== 'pie' || !canChart) && <ul className="forms-summary-bars">{bars.rows.map(row => <li key={row.label}>
        <div className="forms-bar-head"><span>{row.label}</span><strong>{row.count}</strong></div>
        <div className="forms-bar-track" aria-hidden="true"><span style={{ width: `${row.width}%` }} /></div>
      </li>)}</ul>}
      {gridRows.length > 0 && <div className="forms-grid-summary">{gridRows.map(row => <div key={row.label} className="forms-grid-summary-row">
        <strong>{row.label}</strong>
        <ul className="forms-summary-bars">{summaryCountRows({ type: 'multiple_choice', counts: row.counts }).rows.map(count => <li key={count.label}>
          <div className="forms-bar-head"><span>{count.label}</span><strong>{count.count}</strong></div>
          <div className="forms-bar-track" aria-hidden="true"><span style={{ width: `${count.width}%` }} /></div>
        </li>)}</ul>
      </div>)}</div>}
      {item.fileAnswers?.length > 0 && renderResponseFiles(item.fileAnswers)}
      {textAnswers.length > 0 && <ul className="forms-response-text-list">{textAnswers.slice(0, 12).map((answer, ai) => <li key={ai}>{answer}</li>)}</ul>}
      {question && item.type === 'short_text' && textAnswers.length === 0 && item.answered > 0 && <ul className="forms-response-text-list">{responsesList.slice(0, 12).map((row, ai) => {
        const text = formatAnswerForQuestion(question, row.answers?.[item.id]);
        return text ? <li key={ai}>{text}</li> : null;
      })}</ul>}
    </article>;
  }

  return <div className="v-page v-apps-page v-forms-editor" lang={locale} data-form-style={theme.style} style={themeStyle} aria-busy={busy || undefined} inert={busy ? '' : undefined}>
    <header className="forms-topbar forms-editor-topbar">
      <div className="forms-topbar-left">
        <button type="button" className="forms-icon-btn forms-editor-back" aria-label={t('Back to forms')} title={t('Back to forms')} disabled={busy || sheetBusy} onClick={backToForms}><ArrowLeft size={19} aria-hidden="true" /></button>
        <input className="forms-topbar-title" value={content.title || ''} disabled={!editable} aria-label={t('Form name')} placeholder={t('Untitled form')} maxLength={180} onChange={event => update({ title: event.target.value })} />
      </div>
      <div className="forms-topbar-right">
        <button type="button" className="forms-icon-btn forms-editor-theme" aria-label={t('Customize theme')} title={t('Customize theme')} aria-expanded={themeOpen} onClick={() => { setThemeOpen(open => !open); setAddOpen(false); setPublishOpen(false); }}><Palette size={19} aria-hidden="true" /></button>
        <button type="button" className="forms-icon-btn forms-editor-preview" aria-label={t('Preview')} title={t('Preview')} disabled={busy || sheetBusy} onClick={openPreview}><Eye size={19} aria-hidden="true" /></button>
        <button type="button" className="forms-icon-btn forms-editor-undo" aria-label={t('Undo')} title={t('Undo')} disabled={!editable || !canUndo} onClick={undo}><Undo2 size={19} aria-hidden="true" /></button>
        <button type="button" className="forms-icon-btn forms-editor-redo" aria-label={t('Redo')} title={t('Redo')} disabled={!editable || !canRedo} onClick={redo}><Redo2 size={19} aria-hidden="true" /></button>
        {canShare && <button type="button" className="forms-icon-btn forms-editor-link" aria-label={t('Copy responder link')} title={content.published ? t('Copy responder link') : t('Publish this form before copying a response link.')} disabled={!content.published || linkBusy} onClick={copyFormLink}><Link2 size={19} aria-hidden="true" /></button>}
        {query.data.capabilities?.share === true && <button type="button" className="forms-icon-btn forms-editor-share" aria-label={t('Share')} title={t('Share')} onClick={() => setShareOpen(true)}><UserPlus size={19} aria-hidden="true" /></button>}
        {content.published ? <div className="forms-publish-wrap" ref={publishRef}>
          <button type="button" className="forms-publish-pill is-published" aria-label={t('Published')} aria-haspopup="dialog" aria-expanded={publishOpen} onClick={() => { setPublishOpen(open => !open); setThemeOpen(false); setAddOpen(false); }}>
            <span>{t('Published')}</span><SlidersHorizontal size={18} aria-hidden="true" />
          </button>
          {publishOpen && <div className="forms-publish-panel" role="dialog" aria-label={t('Publishing options')}>
            <label className="forms-check"><input type="checkbox" checked={content.acceptingResponses !== false} disabled={!editable || busy} onChange={event => update({ acceptingResponses: event.target.checked })} />{t('Accepting responses')}</label>
            <p className="forms-setting-desc">{t('Responders can submit responses while this is on.')}</p>
            <p className="forms-honest-note">{t('Response links require responders to sign in with a Visionary account. Anonymous public links are not available.')}</p>
          </div>}
        </div> : <button type="button" className="forms-publish-pill" aria-label={t('Publish')} disabled={!publishReady || busy} title={!publishReady ? t('Add at least one question before publishing.') : undefined} onClick={togglePublished}>
          <span>{t('Publish')}</span><SlidersHorizontal size={18} aria-hidden="true" />
        </button>}
        <PopoverMenu label={t('More options')} icon={MoreVertical} buttonClassName="forms-icon-btn forms-editor-more" panelClassName="forms-menu-panel-end">
          {close => <>
            {canShare && <button className="forms-compact-action" type="button" role="menuitem" onClick={() => { close(); setShareOpen(true); }}>{t('Share')}</button>}
            <button className="forms-compact-action" type="button" role="menuitem" disabled={busy || sheetBusy} onClick={() => { close(); void openPreview(); }}>{t('Preview')}</button>
            <button className="forms-compact-action" type="button" role="menuitem" disabled={!editable || !canRedo} onClick={() => { close(); redo(); }}>{t('Redo')}</button>
            {canShare && <button type="button" role="menuitem" disabled={!content.published} onClick={() => { close(); void copyFormLink(); }}>{t('Copy responder link')}</button>}
            {canSendToChat && <button type="button" role="menuitem" onClick={() => { close(); openChatDialog(); }}>{t('Send to Chat')}</button>}
            <button type="button" role="menuitem" onClick={() => { close(); void makeCopyFromEditor(); }}>{t('Make a copy')}</button>
            <button type="button" role="menuitem" onClick={() => { close(); void exportCsv(); }}>{t('Download responses (.csv)')}</button>
            <button type="button" role="menuitem" onClick={() => { close(); window.print(); }}>{t('Print')}</button>
            {content.published && <button type="button" role="menuitem" disabled={busy} onClick={() => { close(); void togglePublished(); }}>{t('Unpublish form')}</button>}
            {canTrash && <button type="button" role="menuitem" disabled={busy} onClick={() => { close(); setConfirmAction({ type: 'trash' }); }}>{t('Move to bin')}</button>}
          </>}
        </PopoverMenu>
      </div>
    </header>
    <nav className="forms-tabs" role="tablist" aria-label={t('Form sections')}>
      <button type="button" role="tab" aria-selected={tab === 'questions'} data-active={tab === 'questions' || undefined} onClick={() => switchTab('questions')}>{t('Questions')}</button>
      <button type="button" role="tab" aria-selected={tab === 'responses'} data-active={tab === 'responses' || undefined} onClick={() => switchTab('responses')}>{t('Responses')}{responseCount > 0 && <span className="forms-tab-badge">{responseCount}</span>}</button>
      <button type="button" role="tab" aria-selected={tab === 'settings'} data-active={tab === 'settings' || undefined} onClick={() => switchTab('settings')}>{t('Settings')}</button>
    </nav>

    {tab === 'questions' && <div className="forms-canvas">
      <div className="forms-canvas-flex">
        <div className="forms-canvas-column">
          <section className="forms-card forms-form-head">
            {theme.headerImageId && <div className="forms-head-banner">
              <FormFileImage itemId={theme.headerImageId} filesClient={filesClient} client={client} formItemId={itemId} alt={content.title || ''} t={t} />
              {editable && <button type="button" className="forms-text-btn" onClick={() => openMediaPicker({ kind: 'header' })}>{t('Change header image')}</button>}
            </div>}
            <input className="forms-form-title" value={content.title || ''} disabled={!editable} aria-label={t('Form title')} placeholder={t('Untitled form')} maxLength={180} onChange={event => update({ title: event.target.value })} />
            <textarea className="forms-form-desc" rows={1} value={content.description || ''} disabled={!editable} aria-label={t('Form description')} placeholder={t('Form description')} maxLength={2000} onChange={event => update({ description: event.target.value })} />
          </section>
          {questions.map((q, index) => renderQuestionEditor(q, index))}
        </div>
        {editable && <aside className="forms-add-toolbar" aria-label={t('Add question')}>
          <button type="button" aria-label={t('Add question')} title={t('Add question')} aria-expanded={addOpen} data-active={addOpen || undefined} onClick={() => { setAddOpen(open => !open); setThemeOpen(false); setPublishOpen(false); }}><PlusCircle size={22} aria-hidden="true" /></button>
          <button type="button" aria-label={t('Import questions')} title={t('Import questions')} onClick={openImport}><FileInput size={22} aria-hidden="true" /></button>
          <button type="button" aria-label={t('Add title and description')} title={t('Add title and description')} onClick={() => addItem('title_description')}><Heading size={22} aria-hidden="true" /></button>
          <button type="button" aria-label={t('Add image')} title={t('Add image')} onClick={() => addItem('image')}><ImageIcon size={22} aria-hidden="true" /></button>
          <button type="button" aria-label={t('Add video')} title={t('Add video')} onClick={() => addItem('video')}><Video size={22} aria-hidden="true" /></button>
          <button type="button" aria-label={t('Add section')} title={t('Add section')} onClick={() => addItem('section')}><Layers size={22} aria-hidden="true" /></button>
        </aside>}
      </div>
    </div>}

    {tab === 'responses' && <div className="forms-responses">
      <div className="forms-responses-head">
        <div className="forms-responses-title"><h2>{responseCount != null ? t(responseCount === 1 ? '1 response' : '{count} responses', { count: responseCount }) : t('Responses')}</h2></div>
        <div className="forms-responses-actions">
          {content.linkedSheetId ? <>
            {sheetUnavailable
              ? <span className="forms-sheet-warning" role="alert">{t('Linked spreadsheet is unavailable')}</span>
              : <button type="button" className="forms-text-btn" onClick={() => window.open('/dashboard/sheets?item=' + encodeURIComponent(content.linkedSheetId) + '&sheet=sheet-1', '_blank', 'noopener,noreferrer')}><ExternalLink size={15} aria-hidden="true" />{t('View spreadsheet')}</button>}
            {canSyncNow && !sheetUnavailable && <button type="button" className="forms-text-btn" disabled={sheetSyncBusy} onClick={() => void syncSheetNow()} title={sheetSyncCapable ? t('Sync responses to the linked spreadsheet now.') : t('Sync responses with this legacy workspace connection.')}>{sheetSyncBusy ? t('Syncing…') : t('Sync now')}</button>}
            <button type="button" className="forms-text-btn" disabled={!editable || !canManage || sheetBusy || sheetSyncBusy} onClick={() => void unlinkSheet()}>{t('Unlink spreadsheet')}</button>
          </> : <button type="button" className="forms-text-btn" disabled={!canManage || !editable || sheetBusy || !responsesQuery.data || responsesQuery.isError} onClick={() => void linkToSheets()}><Table2 size={15} aria-hidden="true" />{sheetBusy ? t('Linking…') : t('Link to Sheets')}</button>}
          <PopoverMenu label={t('More options for responses')} icon={MoreVertical} panelClassName="forms-menu-panel-end">
            {close => <>
              <button type="button" role="menuitem" onClick={() => { close(); void exportCsv(); }}>{t('Download responses (.csv)')}</button>
              {canDeleteAllResponses && hasResponses && <button type="button" role="menuitem" onClick={() => { close(); setConfirmAction({ type: 'deleteAllResponses' }); }}>{t('Delete all responses')}</button>}
            </>}
          </PopoverMenu>
        </div>
      </div>
      {fileError && <p className="forms-response-file-error" role="alert">{fileError}</p>}
      <div className="forms-response-tabs" role="tablist" aria-label={t('Response views')}>
        {hasResponses && <button type="button" role="tab" aria-selected={activeResponsesView === 'summary'} data-active={activeResponsesView === 'summary' || undefined} onClick={() => setResponsesView('summary')}>{t('Summary')}</button>}
        <button type="button" role="tab" aria-selected={activeResponsesView === 'question'} data-active={activeResponsesView === 'question' || undefined} onClick={() => setResponsesView('question')}>{t('Question')}</button>
        <button type="button" role="tab" aria-selected={activeResponsesView === 'individual'} data-active={activeResponsesView === 'individual' || undefined} onClick={() => setResponsesView('individual')}>{t('Individual')}</button>
      </div>
      {responsesQuery.isPending && <WorkspaceSkeleton label={t('Loading…')} />}
      {responsesQuery.isError && <div className="forms-home-state" role="alert"><p>{responsesQuery.error?.message || t('Responses could not be loaded.')}</p></div>}
      {responsesQuery.data && !hasResponses && <div className="forms-home-state"><h3>{t('No responses yet')}</h3><p>{t('Publish and share this form to start collecting responses.')}</p></div>}
      {responsesQuery.data && hasResponses && activeResponsesView === 'summary' && <div className="forms-response-summary">
        {responseOverview.maxScore !== null && <p className="forms-response-average">{t('Average score')}: {responseOverview.averageScore !== null ? `${responseOverview.averageScore.toFixed(1)} / ${responseOverview.maxScore}` : '—'}</p>}
        <div className="forms-summary-grid">{questionSummaries.map(renderSummaryCard)}</div>
      </div>}
      {responsesQuery.data && hasResponses && activeResponsesView === 'question' && <div className="forms-question-responses">{questionSummaries.map(item => {
        const question = questionById.get(item.id);
        const answers = responsesList
          .map((row, index) => ({ index, value: formatAnswerForQuestion(question, row.answers?.[item.id]) }))
          .filter(entry => entry.value);
        const fileEntries = item.type === 'file_upload'
          ? responsesList.map((row, index) => ({ index, files: row.answers?.[item.id] })).filter(entry => Array.isArray(entry.files) && entry.files.length)
          : [];
        return <article key={item.id} className="forms-card forms-summary-card" data-type={item.type}>
          <h3>{item.title || t('Question')}</h3>
          <span className="forms-summary-meta">{t('{count} answered', { count: item.answered })}</span>
          {item.average !== null && item.average !== undefined && <span className="forms-summary-meta">{t('Average')}: {Number(item.average).toFixed(1)}</span>}
          {item.type === 'file_upload' && fileEntries.length > 0 && <ul className="forms-response-text-list forms-question-files">{fileEntries.map(entry => <li key={entry.index}>
            <span className="forms-answer-index">{t('Response {number}', { number: entry.index + 1 })}</span>{renderResponseFiles(entry.files)}
          </li>)}</ul>}
          {item.type !== 'file_upload' && answers.length > 0 && <ul className="forms-response-text-list">{answers.map(entry => <li key={entry.index}><span className="forms-answer-index">{t('Response {number}', { number: entry.index + 1 })}</span>{entry.value}</li>)}</ul>}
        </article>;
      })}</div>}
      {responsesQuery.data && hasResponses && activeResponsesView === 'individual' && individual && <div className="forms-individual">
        <div className="forms-individual-nav">
          <button type="button" className="forms-icon-btn" aria-label={t('Previous')} title={t('Previous')} disabled={individualPos <= 0} onClick={() => setIndividualIndex(Math.max(0, individualPos - 1))}><ChevronLeft size={20} aria-hidden="true" /></button>
          <select aria-label={t('Response')} value={individualPos} onChange={event => setIndividualIndex(Number(event.target.value))}>
            {responsesList.map((row, index) => <option key={row.id} value={index}>{t('Response {number}', { number: index + 1 })} — {row.respondentEmail || t('Anonymous')}</option>)}
          </select>
          <button type="button" className="forms-icon-btn" aria-label={t('Next')} title={t('Next')} disabled={individualPos >= responsesList.length - 1} onClick={() => setIndividualIndex(Math.min(responsesList.length - 1, individualPos + 1))}><ChevronRight size={20} aria-hidden="true" /></button>
          {canDeleteResponse && <button type="button" className="forms-icon-btn" aria-label={t('Delete response')} title={t('Delete response')} onClick={() => setConfirmAction({ type: 'deleteResponse', responseId: individual.id })}><Trash2 size={19} aria-hidden="true" /></button>}
        </div>
        <article className="forms-card forms-response-card">
          <header className="forms-response-card-head">
            <strong>{individual.respondentEmail || t('Anonymous')}</strong>
            <span>{formatWhen(individual.submittedAt, locale)}</span>
            {individual.score !== null && individual.score !== undefined && <span>{t('Score')}: {individual.score}</span>}
            {individual.feedbackReleased === true && <span className="forms-released-badge">{t('Grade released')}</span>}
          </header>
          {quizMode && settings.releaseFeedback !== true && <div className="forms-review-box">
            {canUpdateResponse ? <>
              <label className="forms-inline-row"><span>{t('Score')}</span><input type="number" min="0" max={responsesQuery.data?.maxScore ?? undefined} value={scoreDraftFor(individual)} onChange={event => setScoreDrafts(prev => ({ ...prev, [individual.id]: event.target.value }))} aria-label={t('Score')} /></label>
              <button type="button" className="forms-text-btn" onClick={() => void updateResponse(individual, { score: scoreDraftFor(individual) === '' ? null : Number(scoreDraftFor(individual)) }, t('Score saved.'))}>{t('Save score')}</button>
              <button type="button" className="forms-text-btn" onClick={() => void updateResponse(individual, { score: scoreDraftFor(individual) === '' ? null : Number(scoreDraftFor(individual)), feedbackReleased: true }, t('Grade released.'))}>{t('Release grade')}</button>
            </> : <p className="forms-honest-note">{t('Manual review requires the response review backend.')}</p>}
          </div>}
          <dl>{questionSummaries.map(item => {
            const question = questionById.get(item.id);
            const rawAnswer = individual.answers?.[item.id];
            const files = question?.type === 'file_upload' && Array.isArray(rawAnswer) ? rawAnswer : [];
            if (files.length > 0) return <div key={item.id}><dt>{item.title || t('Question')}</dt><dd>{renderResponseFiles(files)}</dd></div>;
            const value = formatAnswerForQuestion(question, rawAnswer);
            return value ? <div key={item.id}><dt>{item.title || t('Question')}</dt><dd>{value}</dd></div> : null;
          })}</dl>
        </article>
      </div>}
      <p className="forms-honest-note">{t('Email notifications are not sent by Visionary.')}</p>
    </div>}

    {tab === 'settings' && <div className="forms-settings-page">
      <div className="forms-settings-panel">
        <section className="forms-settings-group">
          <h2 className="forms-settings-heading">{t('Settings')}</h2>
          <div className="forms-switch-row">
            <div>
              <h3>{t('Make this a quiz')}</h3>
              <p className="forms-setting-desc">{t('Assign point values, set answers and automatically provide feedback')}</p>
            </div>
            <label className="forms-required-switch">
              <span className="sr-only">{t('Make this a quiz')}</span>
              <input type="checkbox" role="switch" checked={quizMode} disabled={!editable} onChange={event => toggleQuiz(event.target.checked)} />
              <span className="forms-switch" aria-hidden="true" />
            </label>
          </div>
          {quizMode && <>
            <div className="forms-setting-field">
              <span className="forms-setting-label">{t('Release grades')}</span>
              <label className="forms-check"><input type="radio" name="release-grades" checked={content.releaseFeedback === true} disabled={!editable} onChange={() => update({ releaseFeedback: true })} />{t('Immediately after each submission')}</label>
              <label className="forms-check"><input type="radio" name="release-grades" checked={content.releaseFeedback !== true} disabled={!editable} onChange={() => update({ releaseFeedback: false })} />{t('Later, after manual review')}</label>
            </div>
            <div className="forms-setting-field">
              <span className="forms-setting-label">{t('Respondents can see')}</span>
              <label className="forms-check"><input type="checkbox" checked={content.showMissedQuestions !== false} disabled={!editable} onChange={event => update({ showMissedQuestions: event.target.checked })} />{t('Missed questions')}</label>
              <label className="forms-check"><input type="checkbox" checked={content.showCorrectAnswers !== false} disabled={!editable} onChange={event => update({ showCorrectAnswers: event.target.checked })} />{t('Correct answers')}</label>
              <label className="forms-check"><input type="checkbox" checked={content.showPointValues !== false} disabled={!editable} onChange={event => update({ showPointValues: event.target.checked })} />{t('Point values')}</label>
            </div>
            <div className="forms-inline-row">
              <label><span>{t('Default question point value')}</span><input type="number" min="0" max="100" value={content.defaultPoints ?? 1} disabled={!editable} onChange={event => update({ defaultPoints: Math.max(0, Number(event.target.value) || 0) })} /></label>
            </div>
          </>}
        </section>
        <section className="forms-settings-group">
          <div>
            <h3>{t('Responses')}</h3>
            <p className="forms-setting-desc">{t('Manage how responses are collected and protected')}</p>
          </div>
          <div className="forms-setting-field">
            <label className="forms-setting-label" htmlFor="forms-email-mode">{t('Collect email addresses')}</label>
            <select id="forms-email-mode" className="forms-setting-select" value={settings.collectEmailMode} disabled={!editable} onChange={event => { const mode = event.target.value; update({ collectEmailMode: mode, collectEmail: mode !== 'none' }); }}>
              {EMAIL_MODES.map(mode => <option key={mode} value={mode}>{t(EMAIL_MODE_LABELS[mode])}</option>)}
            </select>
          </div>
          <div className="forms-setting-field">
            <label className="forms-setting-label" htmlFor="forms-copy-mode">{t('Send responders a copy of their responses')}</label>
            <select id="forms-copy-mode" className="forms-setting-select" value={settings.sendResponseCopy} disabled={!editable} onChange={event => update({ sendResponseCopy: event.target.value })}>
              {RESPONSE_COPY_MODES.map(mode => <option key={mode} value={mode}>{t(COPY_MODE_LABELS[mode])}</option>)}
            </select>
          </div>
          <label className="forms-check"><input type="checkbox" checked={settings.allowResponseEditing} disabled={!editable} onChange={event => update({ allowResponseEditing: event.target.checked })} />{t('Allow response editing')}</label>
          <label className="forms-check"><input type="checkbox" checked={!content.allowMultiple} disabled={!editable} onChange={event => update({ allowMultiple: !event.target.checked })} />{t('Limit to 1 response')}</label>
          <div className="forms-setting-field">
            <label className="forms-check"><input type="checkbox" checked={content.acceptingResponses !== false} disabled={!editable || !content.published} onChange={event => update({ acceptingResponses: event.target.checked })} />{t('Accepting responses')}</label>
            {!content.published && <p className="forms-setting-desc">{t('Publish this form before accepting responses.')}</p>}
          </div>
          <div className="forms-inline-row">
            <label><span>{t('Close form on')}</span><input type="datetime-local" value={typeof content.closeDate === 'string' ? content.closeDate.slice(0, 16) : ''} disabled={!editable} onChange={event => update({ closeDate: event.target.value ? new Date(event.target.value).toISOString() : '' })} /></label>
            <label><span>{t('Response limit')}</span><input type="number" min="0" value={content.responseLimit || 0} disabled={!editable} onChange={event => update({ responseLimit: Math.max(0, Math.floor(Number(event.target.value) || 0)) })} /></label>
          </div>
          <div className="forms-setting-field">
            <label className="forms-setting-label" htmlFor="forms-closed-message">{t('Custom closed message')}</label>
            <textarea id="forms-closed-message" className="forms-setting-textarea" rows={2} maxLength={2000} value={content.closedMessage || ''} disabled={!editable} placeholder={t('This form is no longer accepting responses.')} onChange={event => update({ closedMessage: event.target.value })} />
          </div>
          <p className="forms-honest-note">{t('Response notification emails are not sent by Visionary.')}</p>
        </section>
        <section className="forms-settings-group">
          <div>
            <h3>{t('Presentation')}</h3>
            <p className="forms-setting-desc">{t('Manage how the form and responses are presented')}</p>
          </div>
          <label className="forms-check"><input type="checkbox" checked={settings.showProgressBar} disabled={!editable} onChange={event => update({ showProgressBar: event.target.checked })} />{t('Show progress bar')}</label>
          <label className="forms-check"><input type="checkbox" checked={settings.shuffleQuestions} disabled={!editable} onChange={event => update({ shuffleQuestions: event.target.checked })} />{t('Shuffle question order')}</label>
          <div className="forms-setting-field">
            <span className="forms-setting-label">{t('Confirmation message')}</span>
            {editingConfirmation ? <div className="forms-confirm-edit">
              <textarea rows={3} value={confirmationDraft} disabled={!editable} maxLength={2000} aria-label={t('Confirmation message')} placeholder={t('Your response has been recorded.')} onChange={event => setConfirmationDraft(event.target.value)} />
              <div className="forms-confirm-actions">
                <ProductAction variant="primary" onClick={saveConfirmation} disabled={!editable}>{t('Save')}</ProductAction>
                <ProductAction variant="quiet" onClick={() => setEditingConfirmation(false)}>{t('Cancel')}</ProductAction>
              </div>
            </div> : <div className="forms-confirm-row">
              <span>{content.confirmationMessage || t('Your response has been recorded.')}</span>
              <button type="button" className="forms-text-btn" disabled={!editable} onClick={() => { setConfirmationDraft(content.confirmationMessage || ''); setEditingConfirmation(true); }}>{t('Edit')}</button>
            </div>}
          </div>
          <label className="forms-check"><input type="checkbox" checked={settings.showSubmitAnother} disabled={!editable} onChange={event => update({ showSubmitAnother: event.target.checked })} />{t('Show link to submit another response')}</label>
          <label className="forms-check"><input type="checkbox" checked={settings.showResultsSummary} disabled={!editable} onChange={event => update({ showResultsSummary: event.target.checked })} />{t('View results summary')}</label>
          <div className="forms-setting-field">
            <label className="forms-check"><input type="checkbox" checked={settings.disableAutosave} disabled={!editable} onChange={event => update({ disableAutosave: event.target.checked })} />{t('Disable auto-save for all respondents')}</label>
            <p className="forms-setting-desc">{t('Respondents will lose their progress if their browser is closed or refreshed')}</p>
          </div>
        </section>
      </div>
    </div>}

    {message && <div className="forms-notice" role="status"><span>{message}</span><button type="button" onClick={() => setMessage('')} aria-label={t('Close')}><X size={16} aria-hidden="true" /></button></div>}

    {themeOpen && renderThemePanel()}

    {addOpen && editable && <><div className="forms-scrim" onClick={() => setAddOpen(false)} aria-hidden="true" /><aside className="forms-add-panel" role="dialog" aria-label={t('Add question')}>
      <header><h2>{t('Add question')}</h2><button type="button" className="forms-icon-btn" aria-label={t('Close')} title={t('Close')} onClick={() => setAddOpen(false)}><X size={18} aria-hidden="true" /></button></header>
      <div className="forms-add-list">
        {TYPE_ORDER.map(type => {
          const Icon = TYPE_ICONS[type] || Type;
          return <button key={type} type="button" className="forms-add-type" onClick={() => addQuestion(type)}><span className="forms-add-type-icon" aria-hidden="true"><Icon size={20} /></span><span>{typeLabel(type, t)}</span></button>;
        })}
      </div>
    </aside></>}

    <Dialog open={importOpen} onOpenChange={open => { if (!open) closeImport(); }}>
      <DialogContent className="files-dialog forms-import-dialog" lang={locale}>
        <DialogHeader><DialogTitle>{t('Import questions')}</DialogTitle><DialogDescription>{t('Select questions to import from another form.')}</DialogDescription></DialogHeader>
        {!importFormId ? <>
          {importFormsQuery.isPending && <p className="apps-muted" role="status">{t('Loading…')}</p>}
          {importFormsQuery.isError && <p className="files-dialog-error" role="alert">{t('Could not load items.')}</p>}
          {importFormsQuery.isSuccess && importForms.length === 0 && <p className="apps-muted">{t('No other forms are available to import from.')}</p>}
          {importForms.length > 0 && <ul className="forms-import-list">{importForms.map(item => <li key={item.id}><button type="button" className="forms-import-form" onClick={() => setImportFormId(item.id)}>{item.name}</button></li>)}</ul>}
        </> : <>
          {importFormQuery.isPending && <p className="apps-muted" role="status">{t('Loading…')}</p>}
          {importFormQuery.isError && <p className="files-dialog-error" role="alert">{t('Questions could not be loaded.')}</p>}
          {importFormQuery.isSuccess && importRows.length === 0 && <p className="apps-muted">{t('This form has no questions to import.')}</p>}
          {importRows.length > 0 && <ul className="forms-import-list">{importRows.map((q, index) => <li key={q.id}><label className="forms-check"><input type="checkbox" checked={Boolean(importPicked[q.id])} onChange={event => setImportPicked(value => ({ ...value, [q.id]: event.target.checked }))} /><span>{q.title || t('Question {number}', { number: index + 1 })}</span></label></li>)}</ul>}
        </>}
        <DialogFooter className="files-dialog-actions">
          {importFormId && <ProductAction variant="quiet" onClick={() => { setImportFormId(''); setImportPicked({}); }}>{t('Back')}</ProductAction>}
          <ProductAction variant="quiet" onClick={closeImport}>{t('Close')}</ProductAction>
          {importFormId && <ProductAction variant="primary" disabled={!importCount || importFormQuery.isPending} onClick={importSelectedQuestions}>{t('Import questions')}</ProductAction>}
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={Boolean(confirmAction)} onOpenChange={open => { if (!open) setConfirmAction(null); }}>
      <DialogContent className="files-dialog forms-confirm-dialog" lang={locale}>
        <DialogHeader>
          <DialogTitle>{confirmAction?.type === 'trash' ? t('Move to bin?') : confirmAction?.type === 'deleteResponse' ? t('Delete response?') : t('Delete all responses?')}</DialogTitle>
          <DialogDescription>{confirmAction?.type === 'trash' ? t('You can restore forms from the bin later.') : t('This action cannot be undone.')}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" onClick={() => setConfirmAction(null)}>{t('Cancel')}</ProductAction>
          <ProductAction variant={confirmAction?.type === 'trash' ? 'primary' : 'secondary'} busy={busy} onClick={() => {
            const action = confirmAction; setConfirmAction(null); if (!action) return;
            if (action.type === 'trash') void moveFormToBin();
            else if (action.type === 'deleteResponse') void deleteResponse(action.responseId);
            else if (action.type === 'deleteAllResponses') void deleteAllResponses();
          }}>{confirmAction?.type === 'trash' ? t('Move to bin') : t('Delete')}</ProductAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={Boolean(linkDialogUrl)} onOpenChange={open => { if (!open) setLinkDialogUrl(''); }}>
      <DialogContent className="files-dialog forms-link-dialog" lang={locale}>
        <DialogHeader>
          <DialogTitle>{t('Copy responder link')}</DialogTitle>
          <DialogDescription>{t('Select and copy the link below.')}</DialogDescription>
        </DialogHeader>
        <input className="v-field" readOnly value={linkDialogUrl} autoFocus onFocus={event => event.target.select()} aria-label={t('Responder link')} />
        <p className="forms-honest-note">{t('Response links require responders to sign in with a Visionary account. Anonymous public links are not available.')}</p>
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="primary" type="button" onClick={() => setLinkDialogUrl('')}>{t('Close')}</ProductAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={chatOpen} onOpenChange={open => { if (!open && !chatBusy) setChatOpen(false); }}>
      <DialogContent className="files-dialog forms-chat-dialog" lang={locale} closeDisabled={chatBusy}>
        <DialogHeader>
          <DialogTitle>{t('Send to Chat')}</DialogTitle>
          <DialogDescription>{t('Share this form in a Chat conversation.')}</DialogDescription>
        </DialogHeader>
        {chatConversationsQuery.isPending && <p className="apps-muted" role="status">{t('Loading…')}</p>}
        {chatConversationsQuery.isError && <p className="files-dialog-error" role="alert">{t('Conversations could not be loaded.')}</p>}
        {chatConversationsQuery.isSuccess && chatConversations.length === 0 && <p className="apps-muted">{t('No conversations yet. Start one in Chat.')}</p>}
        {chatConversations.length > 0 && <>
          <label className="forms-chat-field"><span>{t('Conversation')}</span>
            <select className="v-field" value={chatTarget} onChange={event => setChatTarget(event.target.value)} aria-label={t('Conversation')}>
              <option value="">{t('Choose a conversation')}</option>
              {chatConversations.map(conversation => <option key={conversation.id} value={conversation.id}>{conversationName(conversation, account?.id, t('Conversation'))}</option>)}
            </select>
          </label>
          <label className="forms-chat-field"><span>{t('Message (optional)')}</span>
            <textarea className="v-field" rows={3} value={chatNote} maxLength={2000} onChange={event => setChatNote(event.target.value)} placeholder={t('Add a note')} />
          </label>
        </>}
        {chatError && <p className="files-dialog-error" role="alert">{chatError}</p>}
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" type="button" disabled={chatBusy} onClick={() => setChatOpen(false)}>{t('Cancel')}</ProductAction>
          <ProductAction variant="primary" type="button" busy={chatBusy} disabled={!chatTarget || chatConversations.length === 0} onClick={() => void sendFormToChat()}>{t('Send')}</ProductAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <input ref={mediaInput} aria-label={t('Add image')} type="file" className="sr-only" accept="image/png,image/jpeg,image/webp,image/gif" onChange={onMediaFile} aria-hidden="true" tabIndex={-1} />
    <FilesPickerDialog locale={locale} open={Boolean(mediaPicker)} onOpenChange={open => { if (!open) setMediaPicker(null); }} onPick={file => { if (mediaPicker) applyMedia(mediaPicker, file.id); }} t={t}
      workspaceId={ctx?.workspaceId} accountId={account?.id} filter={file => String(file.mimeType || '').startsWith('image/')} title={t('Choose a picture from Files')} />
    <ResourceShareDialog open={shareOpen} onOpenChange={setShareOpen} item={query.data.item} workspaceId={ctx?.workspaceId} accountId={account?.id} t={t} locale={locale} />
  </div>;
}

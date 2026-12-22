import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlignCenter, AlignLeft, AlignRight, Bold, Bookmark, CalendarDays, Check, ChevronDown, Code, Copy, Download, FileText, FileUp, Heading2, Image as ImageIcon,
  Italic, Link as LinkIcon, Mail, MessageSquare, Minus, MoreHorizontal, PanelLeft, Pencil, Play, Plus, Printer, Redo2, Search, Settings, Sigma, Star,
  Table2, Tag, Trash2, Underline, Undo2, User, X,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import ProductAction from '@/components/ui/ProductAction';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  CommentsPanel, downloadBlob, EditorHeader, FilesPickerDialog, NativeAppLibrary, ResourceShareDialog, useNativeItem, VersionHistoryPanel,
} from '@/components/dashboard/WorkspaceAppsShared';
import {
  activeDocumentTab, blockLabel, blockPlainText, cloneBlock, contentWithActiveBlocks, documentToHtml, documentToMarkdown, documentToPlainText,
  isDocumentBlank, newBlock, normalizeDocumentContent, parseImportedDocument, textRuns,
} from '@/lib/documentFormat';
import '@/styles/workspace-apps.css';

const TEXT_TYPES = ['paragraph', 'heading1', 'heading2', 'heading3'];
const CODE_LANGUAGES = [['javascript', 'JavaScript'], ['python', 'Python'], ['html', 'HTML'], ['css', 'CSS'], ['json', 'JSON'], ['sql', 'SQL'], ['text', 'Plain text']];
const esc = value => String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const safeHref = href => /^(https?:|mailto:)/i.test(String(href || '')) ? String(href) : '';
function runsToHtml(runs) {
  return (runs || []).map(run => {
    let html = esc(run.text || '').replace(/\n/g, '<br>');
    if (run.underline) html = `<u>${html}</u>`;
    if (run.italic) html = `<i>${html}</i>`;
    if (run.bold) html = `<b>${html}</b>`;
    if (safeHref(run.href)) html = `<a href="${esc(safeHref(run.href))}">${html}</a>`;
    return html;
  }).join('');
}
function serializeNode(node, marks, out) {
  if (node.nodeType === 3) { if (node.nodeValue) out.push({ text: node.nodeValue, ...marks }); return; }
  if (node.nodeType !== 1) return;
  const tag = node.tagName.toLowerCase();
  if (['script', 'style'].includes(tag)) return;
  if (tag === 'br') { out.push({ text: '\n', ...marks }); return; }
  const next = { ...marks };
  if (tag === 'b' || tag === 'strong') next.bold = true;
  if (tag === 'i' || tag === 'em') next.italic = true;
  if (tag === 'u') next.underline = true;
  if (tag === 'a') { const href = safeHref(node.getAttribute('href')); if (href) next.href = href; }
  const block = ['div', 'p'].includes(tag);
  if (block && out.length && !out[out.length - 1].text.endsWith('\n')) out.push({ text: '\n', ...marks });
  for (const child of node.childNodes) serializeNode(child, next, out);
  if (block && !out[out.length - 1]?.text.endsWith('\n')) out.push({ text: '\n', ...marks });
}
function serializeEditable(element) {
  const out = [];
  for (const child of element.childNodes) serializeNode(child, {}, out);
  const merged = [];
  for (const run of out) {
    const clean = { ...run, text: run.text };
    const last = merged[merged.length - 1];
    if (last && ['bold', 'italic', 'underline', 'href'].every(key => (last[key] || '') === (clean[key] || ''))) last.text += clean.text;
    else merged.push(clean);
  }
  return merged.length ? merged : [{ text: '' }];
}
function chipDefaults(kind, t, locale, extra = {}) {
  const today = new Intl.DateTimeFormat(locale || 'en', { dateStyle: 'medium' }).format(new Date());
  const defaults = {
    date: { label: today, detail: t('Date') },
    person: { label: t('Unassigned'), detail: t('Person') },
    file: { label: t('Choose file'), detail: t('File') },
    event: { label: t('New event'), detail: t('Calendar event') },
    task: { label: t('Follow up'), detail: t('Task') },
    status: { label: t('In progress'), detail: t('Status') },
  };
  return { id: crypto.randomUUID(), kind, ...(defaults[kind] || defaults.date), ...extra };
}
function presetBlocks(key, t, locale) {
  const make = (type, text) => newBlock(type, text);
  if (key === 'meetingNotes') return [
    make('heading2', t('Meeting notes')),
    { id: crypto.randomUUID(), type: 'chips', chips: [chipDefaults('date', t, locale), chipDefaults('event', t, locale)] },
    make('heading3', t('Attendees')), make('paragraph', t('Add attendees')),
    make('heading3', t('Agenda')), { id: crypto.randomUUID(), type: 'bullets', items: [{ text: '', done: false }, { text: '', done: false }] },
    make('heading3', t('Notes')), make('paragraph', ''),
    make('heading3', t('Action items')), { id: crypto.randomUUID(), type: 'checklist', items: [{ text: t('Add a follow-up'), done: false }] },
  ];
  if (key === 'emailDraft') return [
    make('heading2', t('Email draft')), make('paragraph', `${t('To')}: `), make('paragraph', `${t('Subject')}: `), make('paragraph', t('Write your message here.')),
  ];
  if (key === 'calendarEvent') return [
    make('heading2', t('Calendar event draft')),
    { id: crypto.randomUUID(), type: 'chips', chips: [chipDefaults('date', t, locale), chipDefaults('event', t, locale)] },
    make('heading3', t('Details')), make('paragraph', `${t('Title')}: `), make('paragraph', `${t('Location')}: `),
    make('heading3', t('Agenda')), { id: crypto.randomUUID(), type: 'bullets', items: [{ text: '', done: false }, { text: '', done: false }] },
  ];
  if (key === 'code') return [make('code')];
  if (key === 'bookmark') return [make('bookmark')];
  if (key === 'signature') return [make('signature')];
  if (key === 'taskTracker') return [
    make('heading2', t('Task tracker')),
    { id: crypto.randomUUID(), type: 'table', rows: [[t('Task'), t('Owner'), t('Status'), t('Due')], ['', '', t('Not started'), ''], ['', '', t('In progress'), '']] },
  ];
  if (key === 'decisionLog') return [
    make('heading2', t('Decision log')),
    { id: crypto.randomUUID(), type: 'table', rows: [[t('Decision'), t('Owner'), t('Date'), t('Status')], ['', '', '', '']] },
  ];
  if (key === 'reviewTracker') return [
    make('heading2', t('Review tracker')),
    { id: crypto.randomUUID(), type: 'table', rows: [[t('Item'), t('Reviewer'), t('Status'), t('Due')], ['', '', t('Not started'), '']] },
  ];
  if (key.startsWith('chip:')) return [{ id: crypto.randomUUID(), type: 'chips', chips: [chipDefaults(key.slice(5), t, locale)] }];
  return [];
}

function RichBlock({ block, initialHtml, onChange, onFocus, onBlurBlock, disabled, onAtTrigger }) {
  const ref = useRef(null);
  const lastHtml = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || lastHtml.current === initialHtml) return;
    if (el.innerHTML !== initialHtml && document.activeElement !== el) el.innerHTML = initialHtml;
    lastHtml.current = initialHtml;
  }, [initialHtml]);
  function input() {
    if (!ref.current) return;
    const runs = serializeEditable(ref.current);
    lastHtml.current = runsToHtml(runs);
    onChange(runs);
  }
  function paste(event) {
    event.preventDefault();
    const text = event.clipboardData?.getData('text/plain') || '';
    document.execCommand('insertText', false, text.slice(0, 20000));
    input();
  }
  const style = {
    textAlign: block.align || 'left',
    fontSize: block.fontSize ? `${block.fontSize}px` : undefined,
    fontWeight: block.fontWeight || undefined,
    color: block.color || undefined,
  };
  return <div
    ref={ref}
    data-block-editor={block.id}
    className="doc-rich" data-type={block.type} style={style}
    contentEditable={!disabled} suppressContentEditableWarning role="textbox" aria-multiline="true"
    aria-label={block.type === 'heading1' ? 'Document heading' : 'Document text'}
    onInput={input} onPaste={paste}
    onKeyDown={event => {
      if (disabled || event.key !== '@' || !onAtTrigger) return;
      const text = ref.current?.textContent || '';
      if (!text.trim() || /\s$/.test(text)) { event.preventDefault(); onAtTrigger(block.id); }
    }}
    onFocus={() => onFocus?.(block.id)} onBlur={() => onBlurBlock?.()} />;
}

function FileImage({ itemId, filesClient, alt, t }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true, objectUrl = '';
    setUrl(''); setFailed(false);
    if (!itemId) return undefined;
    filesClient.content(itemId).then(({ blob }) => { if (!alive) return; objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [itemId, filesClient]);
  if (!itemId) return <div className="doc-image-empty"><ImageIcon size={22} aria-hidden="true" /><span>{t('No image selected')}</span></div>;
  if (failed) return <div className="doc-image-empty"><ImageIcon size={22} aria-hidden="true" /><span>{t('Image unavailable')}</span></div>;
  if (!url) return <div className="doc-image-empty" role="status">{t('Loading image…')}</div>;
  return <img className="doc-image" src={url} alt={alt || t('Attached image')} />;
}

function PresentBlock({ block, filesClient, t }) {
  if (!block) return null;
  if (block.type === 'code') return <pre className="doc-present-code"><code>{block.code || ''}</code></pre>;
  if (block.type === 'chips') return <div className="doc-present-chips">{(block.chips || []).map(chip => <span key={chip.id || chip.label} className="doc-chip doc-chip-static" data-kind={chip.kind}><strong>{chip.label}</strong>{chip.detail && <small>{chip.detail}</small>}</span>)}</div>;
  if (block.type === 'bookmark') return <div className="doc-bookmark doc-present-bookmark"><Bookmark size={20} aria-hidden="true" /><div><strong>{block.title || block.url}</strong><span>{block.description}</span><a href={safeHref(block.url)} target="_blank" rel="noreferrer">{block.url}</a></div></div>;
  if (block.type === 'signature') return <div className="doc-signature doc-present-signature"><span className="doc-signature-script">{block.signer || t('Unsigned')}</span><span>{block.role}</span><small>{block.date}{block.note ? ' · ' + block.note : ''}</small></div>;
  if (block.type === 'table') return <div className="doc-present-table"><table className="doc-table"><tbody>{(block.rows || []).map((row, ri) => <tr key={ri}>{row.map((cell, ci) => <td key={ci}>{cell}</td>)}</tr>)}</tbody></table></div>;
  if (block.type === 'image') return <figure className="doc-present-image"><FileImage itemId={block.itemId} filesClient={filesClient} alt={block.caption || t('Attached image')} t={t} />{block.caption && <figcaption>{block.caption}</figcaption>}</figure>;
  if (block.type === 'math') return <div className="doc-present-math">{block.text || ''}</div>;
  if (block.type === 'divider' || block.type === 'pageBreak') return <hr className="doc-divider" />;
  if (Array.isArray(block.items)) {
    const Tag = block.type === 'numbers' ? 'ol' : 'ul';
    return <Tag className="doc-present-list">{(block.items || []).map((item, i) => <li key={i}>{block.type === 'checklist' ? (item.done ? '☑ ' : '☐ ') : ''}{typeof item === 'string' ? item : item.text}</li>)}</Tag>;
  }
  const level = block.type === 'heading1' ? 'h1' : block.type === 'heading2' ? 'h2' : block.type === 'heading3' ? 'h3' : 'p';
  const Tag = level;
  return <Tag className="doc-present-text" dangerouslySetInnerHTML={{ __html: runsToHtml(block.runs || [{ text: '' }]) }} />;
}

function DocumentsLibrary({ client, queryRoot, locale, t, templates, description, filesClient }) {
  const navigate = useNavigate();
  const [importOpen, setImportOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');
  async function importFile(file) {
    if (importing) return;
    setImporting(true); setImportError('');
    try {
      const { blob } = await filesClient.content(file.id);
      const text = await blob.text();
      const content = parseImportedDocument(file.name, text);
      const created = await client.appCreate('documents', (content.title || file.name.replace(/\.[^.]+$/, '') || 'Imported document').slice(0, 180), content);
      setImportOpen(false);
      navigate('?item=' + encodeURIComponent(created.item.id));
    } catch (cause) { setImportError(cause?.message || t('Import failed.')); }
    finally { setImporting(false); }
  }
  return <>
    <NativeAppLibrary app="documents" title={t('Documents')} Icon={FileText} t={t} client={client} queryRoot={queryRoot} locale={locale}
      description={description} templates={templates}
      extraActions={<ProductAction variant="secondary" onClick={() => { setImportError(''); setImportOpen(true); }} disabled={importing}>
        <FileUp size={17} aria-hidden="true" />{importing ? t('Importing…') : t('Import from Files')}
      </ProductAction>} />
    {importError && <div className="files-notice v-doc-import-notice" role="alert" style={{ margin: '0 auto 24px', maxWidth: 1080 }}>
      <span>{importError}</span><button type="button" className="files-icon-button" aria-label={t('Close')} onClick={() => setImportError('')}><X size={15} aria-hidden="true" /></button>
    </div>}
    <FilesPickerDialog importText open={importOpen} onOpenChange={open => { if (!importing) setImportOpen(open); }} onPick={file => void importFile(file)} t={t}
      workspaceId={client.workspaceId} accountId={client.accountId} title={t('Import text or Markdown from Files')}
      filter={file => ['text/plain', 'text/markdown', 'text/csv', 'application/json'].includes(file.mimeType)} />
  </>;
}

export default function WorkspaceDocuments() {
  const { ctx } = useWorkspace();
  const { account } = useAuth();
  const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const [params] = useSearchParams();
  const itemId = params.get('item');
  const client = useMemo(() => {
    const base = createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId });
    return Object.assign(base, { accountId: account?.id, workspaceId: ctx?.workspaceId });
  }, [account?.id, ctx?.workspaceId]);
  const filesClient = useMemo(() => createWorkspaceFilesClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const queryRoot = useMemo(() => ['account', account?.id, 'workspace-apps', ctx?.workspaceId], [account?.id, ctx?.workspaceId]);
  const templates = useMemo(() => [
    { id: 'report', label: t('Report'), description: t('Title, introduction, sections and conclusion'), content: name => ({ title: name, header: '', footer: '', margins: 'normal', blocks: [
      newBlock('heading1', name), newBlock('paragraph', t('Write an introduction here.')), newBlock('heading2', t('Key findings')), { id: crypto.randomUUID(), type: 'bullets', items: [{ text: '', done: false }, { text: '', done: false }] }, newBlock('heading2', t('Conclusion')), newBlock('paragraph', ''),
    ] }) },
    { id: 'lesson', label: t('Lesson plan'), description: t('Objectives, materials, activities and reflection'), content: name => ({ title: name, header: '', footer: '', margins: 'normal', blocks: [
      newBlock('heading1', name), newBlock('heading2', t('Learning objectives')), { id: crypto.randomUUID(), type: 'checklist', items: [{ text: '', done: false }, { text: '', done: false }] }, newBlock('heading2', t('Materials')), { id: crypto.randomUUID(), type: 'bullets', items: [{ text: '', done: false }, { text: '', done: false }] }, newBlock('heading2', t('Class activity')), newBlock('paragraph', ''), newBlock('heading2', t('Reflection')), newBlock('paragraph', ''),
    ] }) },
    { id: 'letter', label: t('Letter'), description: t('Simple formal letter layout'), content: name => ({ title: name, header: '', footer: '', margins: 'normal', blocks: [newBlock('paragraph', t('Dear reader,')), newBlock('paragraph', name), newBlock('paragraph', t('Sincerely,'))] }) },
    { id: 'proposal', label: t('Project proposal'), description: t('Overview, scope, timeline and budget'), content: name => ({ title: name, header: '', footer: '', margins: 'normal', blocks: [
      newBlock('heading1', name), newBlock('heading2', t('Overview')), newBlock('paragraph', ''), newBlock('heading2', t('Scope')), { id: crypto.randomUUID(), type: 'bullets', items: [{ text: '', done: false }, { text: '', done: false }] },
      newBlock('heading2', t('Timeline')), { id: crypto.randomUUID(), type: 'table', rows: [[t('Milestone'), t('Owner'), t('Due')], ['', '', '']] }, newBlock('heading2', t('Budget')), newBlock('paragraph', ''),
    ] }) },
    { id: 'meetingNotes', label: t('Meeting notes'), description: t('Attendees, agenda, notes and action items'), content: name => ({ title: name, header: '', footer: '', margins: 'normal', blocks: [newBlock('heading1', name), ...presetBlocks('meetingNotes', t, locale)] }) },
    { id: 'reviewTracker', label: t('Review tracker'), description: t('Items, reviewers, status and due dates'), content: name => ({ title: name, header: '', footer: '', margins: 'normal', blocks: [newBlock('heading1', name), ...presetBlocks('reviewTracker', t, locale)] }) },
    { id: 'newsletter', label: t('Newsletter'), description: t('Lead story, updates and closing'), content: name => ({ title: name, header: '', footer: '', margins: 'normal', blocks: [
      newBlock('heading1', name), newBlock('heading2', t('Lead story')), newBlock('paragraph', ''), newBlock('heading2', t('Updates')), { id: crypto.randomUUID(), type: 'bullets', items: [{ text: '', done: false }, { text: '', done: false }] }, newBlock('heading2', t('Closing')), newBlock('paragraph', ''),
    ] }) },
  ], [locale, t]);
  if (!itemId) return <DocumentsLibrary client={client} queryRoot={queryRoot} locale={locale} t={t} templates={templates} filesClient={filesClient} description={t('Long-form writing for reports, plans and shared work.')} />;
  return <DocumentEditor key={itemId} itemId={itemId} ctx={ctx} account={account} locale={locale} t={t} client={client} queryRoot={queryRoot} filesClient={filesClient} />;
}

function DocumentEditor({ itemId, ctx, account, locale, t, client, queryRoot, filesClient }) {
  const [, setParams] = useSearchParams();
  const { query, queryClient } = useNativeItem(client, queryRoot, itemId);
  const [content, setContent] = useState(null);
  const [, setRevision] = useState(1);
  const revisionRef = useRef(1);
  const contentRef = useRef(null);
  const [lastSavedJson, setLastSavedJson] = useState('');
  const [saveState, setSaveState] = useState('saved');
  const [saveMessage, setSaveMessage] = useState('');
  const [activeBlockId, setActiveBlockId] = useState(null);
  const [panel, setPanel] = useState(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [imagePickerBlock, setImagePickerBlock] = useState(null);
  const [chipPickerTarget, setChipPickerTarget] = useState(null);
  const [imageUploadTarget, setImageUploadTarget] = useState(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [undoStack, setUndoStack] = useState([]);
  const [redoStack, setRedoStack] = useState([]);
  const editSessionRef = useRef(null);
  const [resetToken, setResetToken] = useState(0);
  const [railOpen, setRailOpen] = useState(() => (typeof window === 'undefined' ? true : window.innerWidth > 1080));
  const [mode, setMode] = useState('editing');
  const [pageSetupOpen, setPageSetupOpen] = useState(false);
  const [pageDraft, setPageDraft] = useState({ pageless: false, orientation: 'portrait', paperSize: 'A4', margins: 'normal' });
  const [insertDialog, setInsertDialog] = useState({ open: false, anchorId: null });
  const [savedDialog, setSavedDialog] = useState({ open: false, blockId: null, name: '' });
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [presentOpen, setPresentOpen] = useState(false);
  const [presentIndex, setPresentIndex] = useState(0);
  const [titleDraft, setTitleDraft] = useState('');
  const [starred, setStarred] = useState(false);
  const loaded = useRef(false);
  const saving = useRef(false);
  const imageInput = useRef(null);

  useEffect(() => {
    const data = query.data;
    if (!data || loaded.current) return;
    loaded.current = true;
    const normalized = normalizeDocumentContent(data.content);
    contentRef.current = normalized; setContent(normalized);
    revisionRef.current = data.revision; setRevision(data.revision);
    setLastSavedJson(JSON.stringify(normalized)); setSaveState('saved');
    setTitleDraft(data.item?.name || normalized.title || '');
    setStarred(Boolean(data.item?.starred));
  }, [query.data]);

  const commentsQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'comments', itemId], enabled: Boolean(itemId), retry: false,
    queryFn: ({ signal }) => client.comments(itemId, signal),
  });
  const allComments = commentsQuery.data?.comments || [];
  const commentCounts = useMemo(() => {
    const counts = {};
    for (const comment of allComments) if (!comment.resolvedAt && comment.blockId) counts[comment.blockId] = (counts[comment.blockId] || 0) + 1;
    return counts;
  }, [allComments]);

  async function saveNow(explicitContent = null) {
    const next = explicitContent || contentRef.current;
    if (!next || saving.current) return null;
    const json = JSON.stringify(next);
    if (json === lastSavedJson) return null;
    saving.current = true; setSaveState('saving'); setSaveMessage('');
    try {
      const result = await client.save(itemId, next, revisionRef.current);
      revisionRef.current = result.revision; setRevision(result.revision);
      const savedContent = normalizeDocumentContent(result.content);
      contentRef.current = savedContent; setContent(savedContent);
      setLastSavedJson(JSON.stringify(savedContent)); setSaveState('saved');
      queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], { ...result, content: savedContent });
      return result;
    } catch (cause) {
      setSaveState('error');
      setSaveMessage(cause?.code === 'revision_conflict' ? t('This document changed elsewhere. Reload before saving again.') : t('Could not save. Your changes remain in this tab.'));
      return null;
    } finally { saving.current = false; }
  }
  useEffect(() => {
    if (!loaded.current || !content) return undefined;
    const json = JSON.stringify(content);
    if (json === lastSavedJson) return undefined;
    setSaveState('saving');
    const timer = setTimeout(() => { void saveNow(content); }, 900);
    return () => clearTimeout(timer);
  }, [content, lastSavedJson]);

  function setDocument(next, history = true) {
    if (!next) return;
    if (history && contentRef.current) { setUndoStack(stack => [...stack.slice(-29), contentRef.current]); setRedoStack([]); }
    contentRef.current = next; setContent(next);
    if (JSON.stringify(next) !== lastSavedJson) setSaveState('saving');
  }
  function beginEdit(blockId) {
    setActiveBlockId(blockId);
    if (editSessionRef.current === blockId) return;
    editSessionRef.current = blockId;
    setUndoStack(stack => {
      const current = contentRef.current;
      if (!current) return stack;
      const json = JSON.stringify(current);
      const top = stack[stack.length - 1];
      if (top && JSON.stringify(top) === json) return stack;
      return [...stack.slice(-29), current];
    });
    setRedoStack([]);
  }
  function endEdit() { editSessionRef.current = null; }
  function activeBlocks() { return activeDocumentTab(contentRef.current).blocks || []; }
  function updateActiveBlocks(nextBlocks, history = true) {
    setDocument(contentWithActiveBlocks(contentRef.current, nextBlocks), history);
  }
  function updateFields(patch, history = true) {
    setDocument({ ...contentRef.current, ...patch }, history);
  }
  function updateBlock(id, patch, history = true) {
    updateActiveBlocks(activeBlocks().map(block => block.id === id ? { ...block, ...patch } : block), history);
  }
  function changeBlockType(id, type) {
    const block = activeBlocks().find(row => row.id === id); if (!block) return;
    if (type === block.type) return;
    const text = blockPlainText(block);
    const next = { id: block.id, type, align: block.align || 'left' };
    if (['bullets', 'numbers', 'checklist'].includes(type)) {
      const items = text ? text.split('\n').map(line => ({ text: line, done: false })) : [{ text: '', done: false }];
      next.items = items;
    } else if (TEXT_TYPES.includes(type)) {
      next.runs = text ? textRuns(text) : [{ text: '' }];
    } else if (type === 'math') {
      next.text = text || 'E = mc^2';
    } else {
      next.runs = [{ text: '' }];
    }
    updateBlock(id, next); setResetToken(value => value + 1);
  }
  function insertBlocks(newBlocks, anchorId = null) {
    if (!newBlocks.length) return;
    const current = activeBlocks();
    const next = [...current];
    let index = -1;
    if (anchorId) index = next.findIndex(block => block.id === anchorId);
    else if (activeBlockId) index = next.findIndex(block => block.id === activeBlockId);
    if (anchorId && index >= 0) {
      const anchor = next[index];
      if (anchor.type === 'paragraph' && !blockPlainText(anchor).trim()) next.splice(index, 1, ...newBlocks);
      else next.splice(index + 1, 0, ...newBlocks);
    } else if (index >= 0) next.splice(index + 1, 0, ...newBlocks);
    else next.push(...newBlocks);
    updateActiveBlocks(next); setActiveBlockId(newBlocks[0].id); setResetToken(value => value + 1);
  }
  function addBlock(type, atIndex = null) {
    const block = newBlock(type, type === 'paragraph' ? '' : type === 'math' ? 'E = mc^2' : '');
    if (atIndex === null || atIndex < 0) insertBlocks([block]);
    else {
      const current = activeBlocks(); const next = [...current]; next.splice(atIndex + 1, 0, block);
      updateActiveBlocks(next); setActiveBlockId(block.id); setResetToken(value => value + 1);
    }
  }
  function removeBlock(id) {
    if (activeBlocks().length <= 1) return;
    updateActiveBlocks(activeBlocks().filter(block => block.id !== id)); setResetToken(value => value + 1);
  }
  function duplicateBlock(id) {
    const current = activeBlocks(); const index = current.findIndex(block => block.id === id);
    if (index < 0) return;
    const copy = cloneBlock(current[index]);
    const next = [...current]; next.splice(index + 1, 0, copy);
    updateActiveBlocks(next); setActiveBlockId(copy.id); setResetToken(value => value + 1);
  }
  function moveBlock(id, direction) {
    const blocks = [...activeBlocks()]; const index = blocks.findIndex(block => block.id === id);
    const target = index + direction; if (index < 0 || target < 0 || target >= blocks.length) return;
    [blocks[index], blocks[target]] = [blocks[target], blocks[index]];
    updateActiveBlocks(blocks); setResetToken(value => value + 1);
  }
  function undo() {
    if (!undoStack.length) return;
    endEdit();
    const current = contentRef.current;
    const previous = undoStack[undoStack.length - 1];
    setRedoStack(stack => [...stack, current]); setUndoStack(stack => stack.slice(0, -1));
    contentRef.current = previous; setContent(previous); setResetToken(value => value + 1);
  }
  function redo() {
    if (!redoStack.length) return;
    endEdit();
    const current = contentRef.current;
    const next = redoStack[redoStack.length - 1];
    setUndoStack(stack => [...stack, current]); setRedoStack(stack => stack.slice(0, -1));
    contentRef.current = next; setContent(next); setResetToken(value => value + 1);
  }
  function exec(command, value = null) {
    const el = document.querySelector(`[data-block-editor="${activeBlockId}"]`);
    if (!el) return;
    el.focus(); document.execCommand(command, false, value);
    const runs = serializeEditable(el); updateBlock(activeBlockId, { runs }, false);
  }
  function addLink() {
    const url = window.prompt(t('Link URL (https:// or mailto:)'), 'https://');
    if (!url) return;
    if (!/^(https?:|mailto:)/i.test(url)) { setSaveMessage(t('Only http, https and mailto links are allowed.')); return; }
    exec('createLink', url);
  }
  function replaceAll() {
    if (!findText) return;
    const bits = findText.toLowerCase(); let count = 0;
    const replaceTextInRuns = runs => (runs || []).map(run => {
      if (!run.text) return run;
      const lower = run.text.toLowerCase(); let idx = lower.indexOf(bits);
      if (idx < 0) return run;
      let text = '', from = 0;
      while (idx >= 0) { text += run.text.slice(from, idx) + replaceText; from = idx + findText.length; count++; idx = lower.indexOf(bits, from); }
      return { ...run, text: text + run.text.slice(from) };
    });
    const mapBlocks = blocks => blocks.map(block => {
      if (block.runs) return { ...block, runs: replaceTextInRuns(block.runs) };
      if (block.items) return { ...block, items: block.items.map(item => ({ ...item, text: String(item.text || '').split(findText).join(replaceText) })) };
      if (block.type === 'table') return { ...block, rows: block.rows.map(row => row.map(cell => cell.split(findText).join(replaceText))) };
      if (block.type === 'code') return { ...block, code: String(block.code || '').split(findText).join(replaceText) };
      return block;
    });
    const tabs = contentRef.current.tabs.map(tab => ({ ...tab, blocks: mapBlocks(tab.blocks || []) }));
    const active = tabs.find(tab => tab.id === contentRef.current.activeTabId) || tabs[0];
    setDocument({ ...contentRef.current, tabs, blocks: active.blocks });
    setResetToken(value => value + 1);
    setSaveMessage(t('Replaced {count} occurrences.', { count }));
  }
  function exportAs(kind) {
    const name = query.data?.item?.name || contentRef.current.title || 'document';
    if (kind === 'print') { window.print(); return; }
    if (kind === 'txt') downloadBlob(new Blob([documentToPlainText(contentRef.current)], { type: 'text/plain;charset=utf-8' }), `${name}.txt`);
    else if (kind === 'md') downloadBlob(new Blob([documentToMarkdown(contentRef.current)], { type: 'text/markdown;charset=utf-8' }), `${name}.md`);
    else if (kind === 'html') downloadBlob(new Blob([documentToHtml(contentRef.current, name)], { type: 'text/html;charset=utf-8' }), `${name}.html`);
  }
  function pickImage(file) {
    if (!imagePickerBlock) return;
    updateBlock(imagePickerBlock, { itemId: file.id, caption: blockCaption(imagePickerBlock) || file.name });
    setImagePickerBlock(null);
  }
  function pickChipFile(file) {
    if (!chipPickerTarget) return;
    const { blockId, chipIndex } = chipPickerTarget;
    const block = activeBlocks().find(row => row.id === blockId);
    if (!block) { setChipPickerTarget(null); return; }
    updateBlock(blockId, { chips: (block.chips || []).map((chip, i) => i === chipIndex ? { ...chip, label: file.name, detail: t('File'), itemId: file.id } : chip) });
    setChipPickerTarget(null);
  }
  function blockCaption(blockId) { return activeBlocks().find(block => block.id === blockId)?.caption || ''; }
  function chooseImageUpload(blockId) { setImageUploadTarget(blockId); imageInput.current?.click(); }
  async function onImageFile(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    const blockId = imageUploadTarget; setImageUploadTarget(null);
    if (!file || !blockId) return;
    if (!String(file.type || '').startsWith('image/')) { setSaveMessage(t('Choose an image file.')); return; }
    setSaveMessage(t('Uploading image…'));
    try {
      const result = await filesClient.upload(file, { parentId: null });
      updateBlock(blockId, { itemId: result.item.id, caption: blockCaption(blockId) || file.name });
      setSaveMessage(t('Image uploaded'));
    } catch { setSaveMessage(t('Image could not be uploaded.')); }
  }
  async function commitTitle() {
    const next = titleDraft.trim();
    const currentName = query.data?.item?.name || '';
    if (!next || next === currentName) { setTitleDraft(currentName); return; }
    try {
      await filesClient.rename(itemId, next);
      queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], previous => previous ? { ...previous, item: { ...previous.item, name: next } } : previous);
      if (contentRef.current) setDocument({ ...contentRef.current, title: next }, false);
      setSaveMessage(t('Document renamed'));
    } catch (cause) { setTitleDraft(currentName); setSaveMessage(cause?.message || t('Rename failed')); }
  }
  async function toggleStar() {
    try { await filesClient.star(itemId, !starred); setStarred(value => !value); await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps'] }); }
    catch { setSaveMessage(t('Star update failed')); }
  }
  async function restored(result) {
    loaded.current = false;
    const normalized = normalizeDocumentContent(result.content);
    contentRef.current = normalized; setContent(normalized);
    revisionRef.current = result.revision; setRevision(result.revision);
    setLastSavedJson(JSON.stringify(normalized)); setSaveState('saved'); setResetToken(value => value + 1);
    queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], { ...result, content: normalized });
    setUndoStack([]); setRedoStack([]); editSessionRef.current = null;
  }

  // Tabs and outline
  const tabs = content?.tabs || [];
  const activeTab = content ? activeDocumentTab(content) : { id: 'tab-1', title: 'Tab 1', blocks: [] };
  const blocks = activeTab.blocks || [];
  const outline = blocks.map((block, index) => ({ block, index })).filter(({ block }) => ['heading1', 'heading2', 'heading3'].includes(block.type) && blockLabel(block).trim());
  function switchTab(id) {
    const current = contentRef.current; const tab = current.tabs.find(row => row.id === id); if (!tab) return;
    endEdit();
    setDocument({ ...current, activeTabId: id, blocks: tab.blocks || [] }, false);
    setActiveBlockId(null); setResetToken(value => value + 1);
  }
  function addTab() {
    const current = contentRef.current;
    const tab = { id: crypto.randomUUID(), title: t('Tab {number}', { number: current.tabs.length + 1 }), icon: '', blocks: [newBlock('paragraph', '')] };
    setDocument({ ...current, tabs: [...current.tabs, tab], activeTabId: tab.id, blocks: tab.blocks });
    setActiveBlockId(tab.blocks[0].id); setResetToken(value => value + 1);
  }
  function renameTab(id, title) {
    const current = contentRef.current;
    const tabsNext = current.tabs.map(tab => tab.id === id ? { ...tab, title: title.slice(0, 80) } : tab);
    const active = tabsNext.find(tab => tab.id === current.activeTabId) || tabsNext[0];
    setDocument({ ...current, tabs: tabsNext, blocks: active.blocks }, false);
  }
  function duplicateTab(id) {
    const current = contentRef.current; const tab = current.tabs.find(row => row.id === id); if (!tab) return;
    const copy = { id: crypto.randomUUID(), title: `${tab.title} ${t('copy')}`, icon: tab.icon || '', blocks: (tab.blocks || []).map(cloneBlock) };
    const index = current.tabs.findIndex(row => row.id === id);
    const tabsNext = [...current.tabs]; tabsNext.splice(index + 1, 0, copy);
    setDocument({ ...current, tabs: tabsNext, activeTabId: copy.id, blocks: copy.blocks });
    setActiveBlockId(null); setResetToken(value => value + 1);
  }
  function deleteTab(id) {
    const current = contentRef.current; if (current.tabs.length <= 1) return;
    const index = current.tabs.findIndex(tab => tab.id === id); if (index < 0) return;
    const tabsNext = current.tabs.filter(tab => tab.id !== id);
    const active = current.activeTabId === id ? tabsNext[Math.max(0, index - 1)] : (tabsNext.find(tab => tab.id === current.activeTabId) || tabsNext[0]);
    setDocument({ ...current, tabs: tabsNext, activeTabId: active.id, blocks: active.blocks || [] });
    setActiveBlockId(null); setResetToken(value => value + 1);
  }
  function jumpToBlock(id) {
    setActiveBlockId(id);
    const el = document.querySelector(`[data-doc-block="${id}"]`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function insertPreset(key, anchorId = null) {
    const generated = key.startsWith('saved:')
      ? (contentRef.current.reusableBlocks.find(row => row.id === key.slice(6))?.blocks || []).map(cloneBlock)
      : presetBlocks(key, t, locale);
    if (!generated.length) return;
    insertBlocks(generated, anchorId);
    setInsertDialog({ open: false, anchorId: null });
  }
  function saveReusableBlock() {
    const block = activeBlocks().find(row => row.id === savedDialog.blockId);
    const name = savedDialog.name.trim();
    if (!block || !name) return;
    const saved = { id: crypto.randomUUID(), name: name.slice(0, 120), blocks: [cloneBlock(block)] };
    updateFields({ reusableBlocks: [...(contentRef.current.reusableBlocks || []), saved] });
    setSavedDialog({ open: false, blockId: null, name: '' });
    setSaveMessage(t('Block saved for reuse'));
  }
  function removeSavedBlock(id) {
    updateFields({ reusableBlocks: (contentRef.current.reusableBlocks || []).filter(row => row.id !== id) });
  }
  async function acceptSuggestion(comment) {
    if (!comment.blockId) throw Error(t('The block for this suggestion is no longer available.'));
    const current = contentRef.current; const raw = String(comment.body || '').trim();
    if (!raw) throw Error(t('Suggestion could not be applied.'));
    let targetTab = null, targetIndex = -1;
    for (const tab of current.tabs) { const idx = (tab.blocks || []).findIndex(block => block.id === comment.blockId); if (idx >= 0) { targetTab = tab; targetIndex = idx; break; } }
    if (!targetTab || targetIndex < 0) throw Error(t('The block for this suggestion is no longer available.'));
    const block = targetTab.blocks[targetIndex];
    const nextBlock = { ...block };
    if (['paragraph', 'heading1', 'heading2', 'heading3'].includes(block.type)) nextBlock.runs = textRuns(raw);
    else if (block.type === 'code') nextBlock.code = raw;
    else if (block.type === 'math') nextBlock.text = raw;
    else if (block.type === 'bookmark') nextBlock.title = raw;
    else if (['bullets', 'numbers', 'checklist'].includes(block.type)) nextBlock.items = raw.split('\n').map(line => ({ text: line, done: false }));
    else throw Error(t('This block type cannot accept a text suggestion yet.'));
    const tabsNext = current.tabs.map(tab => tab.id === targetTab.id ? { ...tab, blocks: tab.blocks.map(row => row.id === block.id ? nextBlock : row) } : tab);
    const active = tabsNext.find(tab => tab.id === current.activeTabId) || tabsNext[0];
    setDocument({ ...current, tabs: tabsNext, blocks: active.blocks });
    await client.resolveComment(comment.id, true);
    setSaveMessage(t('Suggestion applied.'));
    setResetToken(value => value + 1);
  }
  function openPageSetup() {
    const current = contentRef.current;
    setPageDraft({ pageless: current.pageless, orientation: current.orientation, paperSize: current.paperSize, margins: current.margins });
    setPageSetupOpen(true);
  }
  function applyPageSetup(event) {
    event.preventDefault();
    updateFields({ pageless: Boolean(pageDraft.pageless), orientation: pageDraft.orientation, paperSize: pageDraft.paperSize, margins: pageDraft.margins });
    setPageSetupOpen(false);
  }

  useEffect(() => {
    if (!presentOpen) return undefined;
    const onKey = event => {
      if (event.key === 'Escape') { setPresentOpen(false); return; }
      if (event.key === 'ArrowRight' || event.key === 'PageDown' || event.key === ' ') { event.preventDefault(); setPresentIndex(index => Math.min(blocks.length - 1, index + 1)); }
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') { event.preventDefault(); setPresentIndex(index => Math.max(0, index - 1)); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [presentOpen, blocks.length]);

  useEffect(() => {
    function onKey(event) {
      const target = event.target;
      const typing = target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]');
      if (event.key === 'Escape') {
        if (presentOpen) setPresentOpen(false);
        return;
      }
      if (event.key === '?' && !typing) { event.preventDefault(); setShortcutsOpen(true); return; }
      if (event.ctrlKey && event.key.toLowerCase() === 's' && !event.shiftKey) { event.preventDefault(); void saveNow(); return; }
      if (event.ctrlKey && event.altKey && event.key.toLowerCase() === 'm') { event.preventDefault(); setPanel(panel === 'comments' ? null : 'comments'); return; }
      if ((event.altKey || event.ctrlKey) && ['1', '2', '3'].includes(event.key) && activeBlockId && mode === 'editing') {
        event.preventDefault(); changeBlockType(activeBlockId, event.key === '1' ? 'heading1' : event.key === '2' ? 'heading2' : 'heading3'); return;
      }
      if (event.ctrlKey && event.shiftKey && ['7', '8', '9'].includes(event.key) && activeBlockId && mode === 'editing') {
        event.preventDefault(); changeBlockType(activeBlockId, event.key === '7' ? 'numbers' : event.key === '8' ? 'bullets' : 'checklist');
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [presentOpen, panel, activeBlockId, mode, saveNow]);

  if (query.isPending) return <div className="v-page v-apps-page apps-center-state" lang={locale} role="status">{t('Loading…')}</div>;
  if (query.isError || !content) return <div className="v-page v-apps-page apps-center-state" lang={locale} role="alert">
    <h1>{t('Document unavailable')}</h1><p>{query.error?.message || t('This item is no longer available.')}</p>
    <ProductAction onClick={() => setParams({})}>{t('Back to list')}</ProductAction>
  </div>;
  const canEdit = query.data?.capabilities?.edit !== false;
  const effectiveMode = canEdit ? mode : 'viewing';
  const editingAllowed = effectiveMode === 'editing';
  const suggesting = effectiveMode === 'suggesting';
  const activeBlock = blocks.find(block => block.id === activeBlockId) || null;
  const activeText = activeBlock && TEXT_TYPES.includes(activeBlock.type) ? activeBlock : null;
  const findCount = findText ? documentToPlainText(content).toLowerCase().split(findText.toLowerCase()).length - 1 : 0;
  const blank = isDocumentBlank(content, activeTab);

  return <div className="v-page v-apps-page v-apps-editor-page v-doc-page" lang={locale} data-mode={effectiveMode}>
    <input ref={imageInput} type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" onChange={onImageFile} aria-hidden="true" tabIndex={-1} />
    <EditorHeader item={query.data.item} t={t} onBack={() => { void saveNow(); setParams({}); }}
      onShare={() => setShareOpen(true)} onHistory={() => setPanel(panel === 'history' ? null : 'history')}
      onComments={() => setPanel(panel === 'comments' ? null : 'comments')} saveState={saveState} saveLabel={saveState === 'error' ? t('Saving failed') : undefined}
      titleEditor={canEdit && editingAllowed
        ? <input className="doc-title-input" value={titleDraft} onChange={event => setTitleDraft(event.target.value)}
          onBlur={() => void commitTitle()} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }}
          aria-label={t('Document name')} maxLength={180} />
        : undefined}>
      <ProductAction variant="quiet" onClick={() => void toggleStar()} aria-pressed={starred}><Star size={16} fill={starred ? 'currentColor' : 'none'} aria-hidden="true" />{t(starred ? 'Starred' : 'Star')}</ProductAction>
      <ProductAction variant="quiet" onClick={() => { setPresentIndex(0); setPresentOpen(true); }}><Play size={16} aria-hidden="true" />{t('Present')}</ProductAction>
    </EditorHeader>
    {saveMessage && <div className="apps-notice" data-tone={saveState === 'error' ? 'error' : 'info'} role="status"><span>{saveMessage}</span><button type="button" onClick={() => setSaveMessage('')} aria-label={t('Close')}><X size={15} aria-hidden="true" /></button></div>}
    <div className="doc-toolbar" role="toolbar" aria-label={t('Formatting')}>
      <div className="doc-toolbar-group">
        <button type="button" className="apps-tool" aria-label={t('Document tabs and outline')} aria-pressed={railOpen} onClick={() => setRailOpen(value => !value)} title={t('Document tabs and outline')}><PanelLeft size={17} aria-hidden="true" /></button>
        <button type="button" className="apps-tool" disabled={!editingAllowed || !undoStack.length} onClick={undo} aria-label={t('Undo')} title={t('Undo')}><Undo2 size={17} aria-hidden="true" /></button>
        <button type="button" className="apps-tool" disabled={!editingAllowed || !redoStack.length} onClick={redo} aria-label={t('Redo')} title={t('Redo')}><Redo2 size={17} aria-hidden="true" /></button>
        <select className="apps-tool-select" aria-label={t('Block style')} disabled={!editingAllowed || !activeBlock} value={activeBlock?.type || 'paragraph'}
          onChange={event => activeBlock && changeBlockType(activeBlock.id, event.target.value)}>
          <option value="paragraph">{t('Paragraph')}</option><option value="heading1">{t('Heading 1')}</option><option value="heading2">{t('Heading 2')}</option><option value="heading3">{t('Heading 3')}</option>
          <option value="bullets">{t('Bulleted list')}</option><option value="numbers">{t('Numbered list')}</option><option value="checklist">{t('Checklist')}</option><option value="math">{t('Formula')}</option>
        </select>
      </div>
      <div className="doc-toolbar-group">
        <button type="button" className="apps-tool" disabled={!editingAllowed || !activeText} onMouseDown={event => event.preventDefault()} onClick={() => exec('bold')} aria-label={t('Bold')}><Bold size={17} aria-hidden="true" /></button>
        <button type="button" className="apps-tool" disabled={!editingAllowed || !activeText} onMouseDown={event => event.preventDefault()} onClick={() => exec('italic')} aria-label={t('Italic')}><Italic size={17} aria-hidden="true" /></button>
        <button type="button" className="apps-tool" disabled={!editingAllowed || !activeText} onMouseDown={event => event.preventDefault()} onClick={() => exec('underline')} aria-label={t('Underline')}><Underline size={17} aria-hidden="true" /></button>
        <button type="button" className="apps-tool" disabled={!editingAllowed || !activeText} onMouseDown={event => event.preventDefault()} onClick={addLink} aria-label={t('Add link')}><LinkIcon size={17} aria-hidden="true" /></button>
        <select className="apps-tool-select" aria-label={t('Font size')} disabled={!editingAllowed || !activeText} value={activeText?.fontSize || ''} onChange={event => updateBlock(activeBlock.id, { fontSize: event.target.value ? Number(event.target.value) : undefined })}>
          <option value="">{t('Size')}</option><option value="14">14</option><option value="16">16</option><option value="18">18</option><option value="24">24</option><option value="32">32</option>
        </select>
        <select className="apps-tool-select" aria-label={t('Font weight')} disabled={!editingAllowed || !activeText} value={activeText?.fontWeight || ''} onChange={event => updateBlock(activeBlock.id, { fontWeight: event.target.value ? Number(event.target.value) : undefined })}>
          <option value="">{t('Weight')}</option><option value="400">400</option><option value="500">500</option><option value="600">600</option><option value="700">700</option>
        </select>
        <input type="color" className="apps-color" aria-label={t('Text color')} disabled={!editingAllowed || !activeText} value={activeText?.color || '#1d1d1f'} onChange={event => updateBlock(activeBlock.id, { color: event.target.value })} />
        {['left', 'center', 'right'].map(align => <button key={align} type="button" className="apps-tool" aria-pressed={(activeText?.align || 'left') === align} disabled={!editingAllowed || !activeText}
          onMouseDown={event => event.preventDefault()} onClick={() => updateBlock(activeBlock.id, { align })} aria-label={t(align === 'left' ? 'Align left' : align === 'center' ? 'Align center' : 'Align right')}>
          {align === 'left' ? <AlignLeft size={17} aria-hidden="true" /> : align === 'center' ? <AlignCenter size={17} aria-hidden="true" /> : <AlignRight size={17} aria-hidden="true" />}
        </button>)}
      </div>
      <div className="doc-toolbar-group">
        <button type="button" className="apps-tool" disabled={!editingAllowed} onClick={() => addBlock('paragraph')} aria-label={t('Add paragraph')} title={t('Add paragraph')}><Plus size={16} aria-hidden="true" /><span>{t('Text')}</span></button>
        <button type="button" className="apps-tool" disabled={!editingAllowed} onClick={() => addBlock('heading2')} aria-label={t('Add heading')} title={t('Add heading')}><Heading2 size={16} aria-hidden="true" /></button>
        <button type="button" className="apps-tool" disabled={!editingAllowed} onClick={() => addBlock('table')} aria-label={t('Add table')}><Table2 size={16} aria-hidden="true" /></button>
        <button type="button" className="apps-tool" disabled={!editingAllowed} onClick={() => { const block = newBlock('image'); insertBlocks([block]); setImagePickerBlock(block.id); }} aria-label={t('Add image')}><ImageIcon size={16} aria-hidden="true" /></button>
        <button type="button" className="apps-tool" disabled={!editingAllowed} onClick={() => addBlock('math')} aria-label={t('Add formula')}><Sigma size={16} aria-hidden="true" /></button>
        <button type="button" className="apps-tool doc-insert-trigger" disabled={!editingAllowed} onClick={() => setInsertDialog({ open: true, anchorId: null })} aria-label={t('Insert')} title={t('Insert')}><Plus size={16} aria-hidden="true" /><span>{t('Insert')}</span><ChevronDown size={13} aria-hidden="true" /></button>
      </div>
      <div className="doc-toolbar-group doc-toolbar-end">
        <button type="button" className="apps-tool" disabled={!editingAllowed} onClick={() => addBlock('divider')} aria-label={t('Add divider')}><Minus size={16} aria-hidden="true" /></button>
        <button type="button" className="apps-tool" disabled={!editingAllowed} onClick={() => addBlock('pageBreak')} aria-label={t('Add page break')}><FileText size={16} aria-hidden="true" /></button>
        <button type="button" className="apps-tool" aria-pressed={findOpen} onClick={() => setFindOpen(value => !value)} aria-label={t('Find and replace')}><Search size={16} aria-hidden="true" /></button>
        <button type="button" className="apps-tool" onClick={() => setPanel('comments')} aria-label={t('Comment')}><MessageSquare size={16} aria-hidden="true" /></button>
        <button type="button" className="apps-tool" onClick={openPageSetup} aria-label={t('Page setup')} title={t('Page setup')}><Settings size={16} aria-hidden="true" /></button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="apps-tool" aria-label={t('Export document')} title={t('Export document')}><Download size={16} aria-hidden="true" /></button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={6} className="files-action-menu">
            <DropdownMenuLabel className="files-action-menu-label">{t('Export document')}</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => exportAs('txt')}><FileText size={15} aria-hidden="true" />{t('Plain text')}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => exportAs('md')}><FileText size={15} aria-hidden="true" />{t('Markdown')}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => exportAs('html')}><Code size={15} aria-hidden="true" />{t('HTML')}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => exportAs('print')}><Printer size={15} aria-hidden="true" />{t('Print or save PDF')}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="doc-mode-button" data-mode={effectiveMode} aria-label={t('Editing mode')}>{t(effectiveMode === 'editing' ? 'Editing' : effectiveMode === 'suggesting' ? 'Suggesting' : 'Viewing')}<ChevronDown size={13} aria-hidden="true" /></button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={6} className="files-action-menu">
            <DropdownMenuLabel className="files-action-menu-label">{t('Editing mode')}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={effectiveMode} onValueChange={value => { if (!canEdit) return; setMode(value); if (value === 'suggesting') setPanel('comments'); }}>
              <DropdownMenuRadioItem value="editing" className="files-filter-item" disabled={!canEdit}>{t('Editing')}</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="suggesting" className="files-filter-item" disabled={!canEdit}>{t('Suggesting')}</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="viewing" className="files-filter-item">{t('Viewing')}</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
    {suggesting && <div className="doc-mode-banner" role="status"><MessageSquare size={16} aria-hidden="true" /><span>{t('Suggesting: select a block, then add a suggested replacement in Comments.')}</span></div>}
    {findOpen && <div className="doc-find" role="search">
      <input className="v-field" type="search" placeholder={t('Find in document')} aria-label={t('Find in document')} value={findText} onChange={event => setFindText(event.target.value)} />
      <span role="status">{findText ? t('{count} matches', { count: findCount }) : ''}</span>
      <input className="v-field" type="text" placeholder={t('Replace with')} aria-label={t('Replace with')} value={replaceText} onChange={event => setReplaceText(event.target.value)} />
      <ProductAction variant="secondary" disabled={!editingAllowed || !findText || !findCount} onClick={replaceAll}>{t('Replace all')}</ProductAction>
      <button type="button" className="apps-icon-btn" onClick={() => setFindOpen(false)} aria-label={t('Close')}><X size={17} aria-hidden="true" /></button>
    </div>}
    {editingAllowed && blank && <div className="doc-quick-start" aria-label={t('Start with a building block')}>
      <span>{t('Start with a building block')}</span>
      <div>
        <button type="button" onClick={() => insertPreset('meetingNotes', blocks[0]?.id)}><CalendarDays size={15} aria-hidden="true" />{t('Meeting notes')}</button>
        <button type="button" onClick={() => insertPreset('emailDraft', blocks[0]?.id)}><Mail size={15} aria-hidden="true" />{t('Email draft')}</button>
        <button type="button" onClick={() => insertPreset('calendarEvent', blocks[0]?.id)}><CalendarDays size={15} aria-hidden="true" />{t('Calendar event draft')}</button>
        <button type="button" onClick={() => setInsertDialog({ open: true, anchorId: blocks[0]?.id || null })}><Plus size={15} aria-hidden="true" />{t('More building blocks')}</button>
      </div>
    </div>}
    <div className={`apps-editor-layout ${panel ? 'has-panel' : ''}`}>
      <div className="doc-workspace">
        {railOpen && <aside className="doc-tabs-rail" aria-label={t('Document tabs')}>
          <div className="doc-rail-head">
            <strong>{t('Document tabs')}</strong>
            <button type="button" className="apps-icon-btn" onClick={addTab} disabled={!editingAllowed} aria-label={t('Add tab')} title={t('Add tab')}><Plus size={16} aria-hidden="true" /></button>
          </div>
          <div className="doc-tabs-list" role="tablist" aria-label={t('Document tabs')}>
            {tabs.map(tab => <div key={tab.id} className="doc-tab-row" data-active={tab.id === activeTab.id || undefined}>
              <button type="button" role="tab" aria-selected={tab.id === activeTab.id} className="doc-tab-select" onClick={() => switchTab(tab.id)}>
                <FileText size={15} aria-hidden="true" />
                <span className="sr-only">{tab.title}</span>
              </button>
              <input className="doc-tab-title" value={tab.title} disabled={!editingAllowed} aria-label={t('Tab name')} maxLength={80}
                onChange={event => renameTab(tab.id, event.target.value)} onFocus={() => { if (tab.id !== activeTab.id) switchTab(tab.id); }} />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="doc-tab-more" aria-label={t('Tab options')}><MoreHorizontal size={15} aria-hidden="true" /></button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="files-action-menu">
                  <DropdownMenuItem onSelect={() => switchTab(tab.id)}><FileText size={15} aria-hidden="true" />{t('Open tab')}</DropdownMenuItem>
                  <DropdownMenuItem disabled={!editingAllowed} onSelect={() => duplicateTab(tab.id)}><Copy size={15} aria-hidden="true" />{t('Duplicate tab')}</DropdownMenuItem>
                  <DropdownMenuItem disabled={!editingAllowed || tabs.length <= 1} onSelect={() => deleteTab(tab.id)}><Trash2 size={15} aria-hidden="true" />{t('Delete tab')}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>)}
          </div>
          <div className="doc-outline">
            <strong>{t('Outline')}</strong>
            {outline.length === 0 ? <p>{t('Headings that you add to the document will appear here.')}</p> : <nav aria-label={t('Outline')}>
              {outline.map(({ block }) => <button key={block.id} type="button" data-level={block.type} onClick={() => jumpToBlock(block.id)}>{blockLabel(block, 42)}</button>)}
            </nav>}
          </div>
        </aside>}
        <div className="doc-canvas-wrap">
          <article className="doc-paper" data-margins={content.margins || 'normal'} data-pageless={content.pageless ? 'true' : undefined}
            data-orientation={content.orientation || 'portrait'} data-paper-size={content.paperSize || 'A4'} aria-label={query.data.item.name}>
            {blocks.map((block, index) => {
              const blockCommentCount = commentCounts[block.id] || 0;
              return <div key={block.id} className="doc-block" data-type={block.type} data-active={activeBlockId === block.id || undefined}
                data-doc-block={block.id} data-has-comments={blockCommentCount > 0 || undefined}
                onClick={() => { if (suggesting) setActiveBlockId(block.id); }}>
                <div className="doc-block-main">
                  {['bullets', 'numbers', 'checklist'].includes(block.type) ? <div className="doc-list-block">
                    {block.type === 'checklist' && <span className="doc-list-kind">{t('Checklist')}</span>}
                    {(block.items || []).map((item, itemIndex) => <div key={itemIndex} className="doc-list-item">
                      {block.type === 'checklist' && <input type="checkbox" checked={Boolean(item.done)} disabled={!editingAllowed} aria-label={t('Mark item done')} onChange={event => {
                        const items = block.items.map((row, i) => i === itemIndex ? { ...row, done: event.target.checked } : row); updateBlock(block.id, { items });
                      }} />}
                      <input type="text" value={item.text || ''} disabled={!editingAllowed} aria-label={t(block.type === 'checklist' ? 'Checklist item' : 'List item')}
                        onChange={event => updateBlock(block.id, { items: block.items.map((row, i) => i === itemIndex ? { ...row, text: event.target.value } : row) }, false)}
                        onFocus={() => beginEdit(block.id)} onBlur={endEdit}
                        onKeyDown={event => {
                          if (event.key === 'Enter') { event.preventDefault(); const items = [...block.items]; items.splice(itemIndex + 1, 0, { text: '', done: false }); updateBlock(block.id, { items }); setResetToken(v => v + 1); }
                          if (event.key === 'Backspace' && !item.text && block.items.length > 1) { event.preventDefault(); updateBlock(block.id, { items: block.items.filter((_, i) => i !== itemIndex) }); setResetToken(v => v + 1); }
                        }} />
                    </div>)}
                    {editingAllowed && <button type="button" className="doc-add-item" onClick={() => { updateBlock(block.id, { items: [...(block.items || []), { text: '', done: false }] }); setResetToken(v => v + 1); }}><Plus size={14} aria-hidden="true" />{t('Add item')}</button>}
                  </div>
                  : TEXT_TYPES.includes(block.type) ? <RichBlock key={`${block.id}:${resetToken}`} block={block} initialHtml={runsToHtml(block.runs || [{ text: '' }])} disabled={!editingAllowed}
                    onFocus={beginEdit} onChange={runs => updateBlock(block.id, { runs }, false)}
                    onAtTrigger={id => setInsertDialog({ open: true, anchorId: id })}
                    onBlurBlock={endEdit} />
                  : block.type === 'code' ? <div className="doc-code-block">
                    <div className="doc-code-head">
                      <Code size={15} aria-hidden="true" /><span>{t('Code block')}</span>
                      <select className="v-field" aria-label={t('Code language')} value={block.language || 'text'} disabled={!editingAllowed} onChange={event => updateBlock(block.id, { language: event.target.value })}>
                        {CODE_LANGUAGES.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
                      </select>
                    </div>
                    <textarea value={block.code || ''} disabled={!editingAllowed} spellCheck="false" aria-label={t('Code block')} rows={Math.min(12, Math.max(3, String(block.code || '').split('\n').length))}
                      onChange={event => updateBlock(block.id, { code: event.target.value }, false)} onFocus={() => beginEdit(block.id)} onBlur={endEdit} />
                  </div>
                  : block.type === 'chips' ? <div className="doc-chips-row">
                    {(block.chips || []).map((chip, chipIndex) => {
                      const Icon = chip.kind === 'date' ? CalendarDays : chip.kind === 'person' ? User : chip.kind === 'file' ? FileText : chip.kind === 'event' ? CalendarDays : chip.kind === 'task' ? Check : Tag;
                      return <div key={chip.id || chipIndex} className="doc-chip" data-kind={chip.kind}>
                        <Icon size={15} aria-hidden="true" />
                        <div className="doc-chip-copy">
                          <input value={chip.label || ''} disabled={!editingAllowed} aria-label={t('Chip label')} maxLength={200} onFocus={() => beginEdit(block.id)} onBlur={endEdit}
                            onChange={event => updateBlock(block.id, { chips: block.chips.map((row, i) => i === chipIndex ? { ...row, label: event.target.value } : row) }, false)} />
                          <input value={chip.detail || ''} disabled={!editingAllowed} aria-label={t('Chip detail')} maxLength={300} placeholder={t('Detail')} onFocus={() => beginEdit(block.id)} onBlur={endEdit}
                            onChange={event => updateBlock(block.id, { chips: block.chips.map((row, i) => i === chipIndex ? { ...row, detail: event.target.value } : row) }, false)} />
                        </div>
                        {chip.kind === 'file' && editingAllowed && <button type="button" className="doc-chip-action" onClick={() => setChipPickerTarget({ blockId: block.id, chipIndex })} aria-label={t('Choose file')}><FileText size={14} aria-hidden="true" /></button>}
                        {editingAllowed && (block.chips || []).length > 1 && <button type="button" className="doc-chip-remove" onClick={() => updateBlock(block.id, { chips: block.chips.filter((_, i) => i !== chipIndex) })} aria-label={t('Remove chip')}><X size={14} aria-hidden="true" /></button>}
                      </div>;
                    })}
                    {editingAllowed && <DropdownMenu>
                      <DropdownMenuTrigger asChild><button type="button" className="doc-chip-add" aria-label={t('Add chip')}><Plus size={14} aria-hidden="true" />{t('Chip')}</button></DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="files-action-menu">
                        {['date', 'person', 'file', 'event', 'task', 'status'].map(kind => <DropdownMenuItem key={kind} onSelect={() => updateBlock(block.id, { chips: [...(block.chips || []), chipDefaults(kind, t, locale)] })}>{t(kind === 'date' ? 'Date' : kind === 'person' ? 'Person' : kind === 'file' ? 'File' : kind === 'event' ? 'Calendar event' : kind === 'task' ? 'Task' : 'Status')}</DropdownMenuItem>)}
                      </DropdownMenuContent>
                    </DropdownMenu>}
                  </div>
                  : block.type === 'bookmark' ? <div className="doc-bookmark-block">
                    <Bookmark size={19} aria-hidden="true" />
                    <div className="doc-bookmark-fields">
                      <input value={block.title || ''} disabled={!editingAllowed} placeholder={t('Bookmark title')} aria-label={t('Bookmark title')} maxLength={300} onFocus={() => beginEdit(block.id)} onBlur={endEdit} onChange={event => updateBlock(block.id, { title: event.target.value }, false)} />
                      <input value={block.url || ''} disabled={!editingAllowed} placeholder="https://" aria-label={t('Bookmark URL')} maxLength={2000} onFocus={() => beginEdit(block.id)} onBlur={endEdit} onChange={event => updateBlock(block.id, { url: event.target.value }, false)} />
                      <input value={block.description || ''} disabled={!editingAllowed} placeholder={t('Add a short description.')} aria-label={t('Bookmark description')} maxLength={1000} onFocus={() => beginEdit(block.id)} onBlur={endEdit} onChange={event => updateBlock(block.id, { description: event.target.value }, false)} />
                    </div>
                    {safeHref(block.url) && <a className="doc-bookmark-open" href={safeHref(block.url)} target="_blank" rel="noreferrer" aria-label={t('Open link')}><LinkIcon size={15} aria-hidden="true" /></a>}
                  </div>
                  : block.type === 'signature' ? <div className="doc-signature-block">
                    <div className="doc-signature-preview"><span className="doc-signature-script">{block.signer || t('Unsigned')}</span><span>{block.role}</span><small>{block.date}</small></div>
                    <div className="doc-signature-fields">
                      <label>{t('Signer')}<input className="v-field" value={block.signer || ''} disabled={!editingAllowed} maxLength={180} onFocus={() => beginEdit(block.id)} onBlur={endEdit} onChange={event => updateBlock(block.id, { signer: event.target.value }, false)} /></label>
                      <label>{t('Role')}<input className="v-field" value={block.role || ''} disabled={!editingAllowed} maxLength={180} onFocus={() => beginEdit(block.id)} onBlur={endEdit} onChange={event => updateBlock(block.id, { role: event.target.value }, false)} /></label>
                      <label>{t('Date')}<input className="v-field" type="date" value={block.date || ''} disabled={!editingAllowed} onFocus={() => beginEdit(block.id)} onBlur={endEdit} onChange={event => updateBlock(block.id, { date: event.target.value }, false)} /></label>
                      <label>{t('Note')}<input className="v-field" value={block.note || ''} disabled={!editingAllowed} maxLength={500} onFocus={() => beginEdit(block.id)} onBlur={endEdit} onChange={event => updateBlock(block.id, { note: event.target.value }, false)} /></label>
                    </div>
                    <p className="doc-signature-note">{t('Typed sign-off only; this is not a legally binding eSignature service.')}</p>
                  </div>
                  : block.type === 'math' ? <div className="doc-math-block">
                    <span className="doc-math-preview" aria-label={t('Formula preview')}>{block.text || 'E = mc^2'}</span>
                    <input className="v-field" value={block.text || ''} disabled={!editingAllowed} aria-label={t('Formula')} placeholder="E = mc^2" onFocus={() => beginEdit(block.id)} onBlur={endEdit} onChange={event => updateBlock(block.id, { text: event.target.value }, false)} />
                  </div>
                  : block.type === 'table' ? <div className="doc-table-wrap">
                    <table className="doc-table"><tbody>
                      {(block.rows || []).map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>
                        <input value={cell} disabled={!editingAllowed} aria-label={t('Cell {row}, {col}', { row: rowIndex + 1, col: cellIndex + 1 })} onFocus={() => beginEdit(block.id)} onBlur={endEdit}
                          onChange={event => updateBlock(block.id, { rows: block.rows.map((r, ri) => ri === rowIndex ? r.map((c, ci) => ci === cellIndex ? event.target.value : c) : r) }, false)} />
                      </td>)}</tr>)}
                    </tbody></table>
                    {editingAllowed && <div className="doc-table-actions">
                      <button type="button" onClick={() => { const rows = block.rows.map(row => [...row, '']); updateBlock(block.id, { rows }); }}><Plus size={13} aria-hidden="true" />{t('Column')}</button>
                      <button type="button" onClick={() => { const rows = [...block.rows, block.rows[0].map(() => '')]; updateBlock(block.id, { rows }); }}><Plus size={13} aria-hidden="true" />{t('Row')}</button>
                      {block.rows.length > 1 && <button type="button" onClick={() => updateBlock(block.id, { rows: block.rows.slice(0, -1) })}><Minus size={13} aria-hidden="true" />{t('Remove row')}</button>}
                    </div>}
                  </div>
                  : block.type === 'image' ? <figure className="doc-image-block">
                    <FileImage itemId={block.itemId} filesClient={filesClient} alt={block.caption || t('Attached image')} t={t} />
                    <figcaption>
                      <input className="v-field" value={block.caption || ''} disabled={!editingAllowed} placeholder={t('Image caption (optional)')} aria-label={t('Image caption')} onFocus={() => beginEdit(block.id)} onBlur={endEdit} onChange={event => updateBlock(block.id, { caption: event.target.value }, false)} />
                      {editingAllowed && <ProductAction variant="quiet" onClick={() => chooseImageUpload(block.id)}><FileUp size={15} aria-hidden="true" />{t('Upload image')}</ProductAction>}
                      {editingAllowed && <ProductAction variant="quiet" onClick={() => setImagePickerBlock(block.id)}><ImageIcon size={15} aria-hidden="true" />{t('Choose image from Files')}</ProductAction>}
                    </figcaption>
                  </figure>
                  : block.type === 'divider' ? <hr className="doc-divider" />
                  : <div className="doc-page-break"><span>{t('Page break')}</span></div>}
                </div>
                {(editingAllowed || blockCommentCount > 0) && <div className="doc-block-tools">
                  {blockCommentCount > 0 && <button type="button" className="doc-comment-badge" aria-label={t('Comments on this block ({count})', { count: blockCommentCount })}
                    onClick={event => { event.stopPropagation(); setActiveBlockId(block.id); setPanel('comments'); }}><MessageSquare size={14} aria-hidden="true" /><span>{blockCommentCount}</span></button>}
                  {editingAllowed && <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button type="button" className="doc-block-more" aria-label={t('Block actions')}><MoreHorizontal size={16} aria-hidden="true" /></button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" sideOffset={4} className="files-action-menu">
                      <DropdownMenuLabel className="files-action-menu-label">{t(block.type === 'paragraph' ? 'Paragraph' : block.type === 'code' ? 'Code block' : block.type === 'chips' ? 'Smart chips' : block.type === 'bookmark' ? 'Web bookmark' : block.type === 'signature' ? 'Sign-off' : block.type)}</DropdownMenuLabel>
                      <DropdownMenuItem onSelect={() => addBlock('paragraph', index)}><Plus size={15} aria-hidden="true" />{t('Insert block below')}</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => duplicateBlock(block.id)}><Copy size={15} aria-hidden="true" />{t('Duplicate block')}</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setSavedDialog({ open: true, blockId: block.id, name: blockLabel(block, 40) || t('Saved block') })}><Bookmark size={15} aria-hidden="true" />{t('Save as reusable block')}</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem disabled={index === 0} onSelect={() => moveBlock(block.id, -1)}>↑ {t('Move block up')}</DropdownMenuItem>
                      <DropdownMenuItem disabled={index === blocks.length - 1} onSelect={() => moveBlock(block.id, 1)}>↓ {t('Move block down')}</DropdownMenuItem>
                      <DropdownMenuItem disabled={blocks.length <= 1} onSelect={() => removeBlock(block.id)}><Trash2 size={15} aria-hidden="true" />{t('Delete block')}</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>}
                </div>}
              </div>;
            })}
            {editingAllowed && <button type="button" className="doc-add-block" onClick={() => addBlock('paragraph')}><Plus size={16} aria-hidden="true" />{t('Add block')}</button>}
            {content.pageless && <div className="doc-pageless-note">{t('Pageless')}</div>}
          </article>
        </div>
      </div>
      {panel === 'comments' && <CommentsPanel key={itemId} itemId={itemId} client={client} queryRoot={queryRoot} t={t} locale={locale}
        currentUid={account?.id} activeBlockId={activeBlockId} onClose={() => setPanel(null)} defaultKind={suggesting ? 'suggestion' : 'comment'}
        describeBlock={id => { for (const tab of content.tabs || []) { const block = (tab.blocks || []).find(row => row.id === id); if (block) return blockLabel(block, 64); } return ''; }}
        onAcceptSuggestion={editingAllowed ? acceptSuggestion : null} />}
      {panel === 'history' && <VersionHistoryPanel itemId={itemId} client={client} onRestored={restored} t={t} locale={locale} onClose={() => setPanel(null)} />}
    </div>
    <ResourceShareDialog open={shareOpen} onOpenChange={setShareOpen} item={query.data.item} workspaceId={ctx?.workspaceId} accountId={account?.id} t={t} locale={locale} />
    <FilesPickerDialog open={Boolean(imagePickerBlock)} onOpenChange={open => { if (!open) setImagePickerBlock(null); }} onPick={pickImage} t={t}
      workspaceId={ctx?.workspaceId} accountId={account?.id} filter={file => String(file.mimeType || '').startsWith('image/')} title={t('Choose an image from Files')} />
    <FilesPickerDialog open={Boolean(chipPickerTarget)} onOpenChange={open => { if (!open) setChipPickerTarget(null); }} onPick={pickChipFile} t={t}
      workspaceId={ctx?.workspaceId} accountId={account?.id} title={t('Choose file from Files')} />

    <Dialog open={pageSetupOpen} onOpenChange={setPageSetupOpen}>
      <DialogContent className="files-dialog doc-page-setup-dialog">
        <DialogHeader><DialogTitle>{t('Page setup')}</DialogTitle><DialogDescription>{t('Choose how this document is laid out on screen and in print.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={applyPageSetup}>
          <div className="doc-segmented" role="tablist" aria-label={t('Page setup')}>
            <button type="button" role="tab" aria-selected={!pageDraft.pageless} onClick={() => setPageDraft(draft => ({ ...draft, pageless: false }))}>{t('Pages')}</button>
            <button type="button" role="tab" aria-selected={pageDraft.pageless} onClick={() => setPageDraft(draft => ({ ...draft, pageless: true }))}>{t('Pageless')}</button>
          </div>
          {!pageDraft.pageless && <>
            <fieldset className="doc-fieldset"><legend>{t('Orientation')}</legend>
              <div className="doc-choice-row" role="radiogroup" aria-label={t('Orientation')}>
                {['portrait', 'landscape'].map(value => <label key={value} className="doc-choice" data-selected={pageDraft.orientation === value || undefined}>
                  <input type="radio" name="doc-orientation" value={value} checked={pageDraft.orientation === value} onChange={() => setPageDraft(draft => ({ ...draft, orientation: value }))} />
                  <span>{t(value === 'portrait' ? 'Portrait' : 'Landscape')}</span>
                </label>)}
              </div>
            </fieldset>
            <label htmlFor="doc-paper-size">{t('Paper size')}</label>
            <select id="doc-paper-size" className="v-field" value={pageDraft.paperSize} onChange={event => setPageDraft(draft => ({ ...draft, paperSize: event.target.value }))}>
              <option value="A4">{t('A4')}</option><option value="Letter">{t('Letter')}</option>
            </select>
          </>}
          <label htmlFor="doc-margins">{t('Margins')}</label>
          <select id="doc-margins" className="v-field" value={pageDraft.margins} onChange={event => setPageDraft(draft => ({ ...draft, margins: event.target.value }))}>
            <option value="narrow">{t('Narrow')}</option><option value="normal">{t('Normal')}</option><option value="wide">{t('Wide')}</option>
          </select>
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" type="button" onClick={() => setPageSetupOpen(false)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit">{t('Apply')}</ProductAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={insertDialog.open} onOpenChange={open => { if (!open) setInsertDialog({ open: false, anchorId: null }); }}>
      <DialogContent className="files-dialog doc-insert-dialog">
        <DialogHeader><DialogTitle>{t('Insert')}</DialogTitle><DialogDescription>{t('Add a building block or smart chip to your document.')}</DialogDescription></DialogHeader>
        <div className="doc-insert-groups">
          <section>
            <h3>{t('Building blocks')}</h3>
            <div className="doc-insert-grid">
              {[
                ['meetingNotes', 'Meeting notes', CalendarDays, 'Attendees, agenda, notes and action items'],
                ['emailDraft', 'Email draft', Mail, 'To, subject and message'],
                ['calendarEvent', 'Calendar event draft', CalendarDays, 'Event details and agenda'],
                ['code', 'Code block', Code, 'Monospace code with language'],
                ['taskTracker', 'Task tracker', Table2, 'Tasks, owners, status and due dates'],
                ['decisionLog', 'Decision log', Table2, 'Decisions, owners, dates and status'],
                ['reviewTracker', 'Review tracker', Table2, 'Items, reviewers, status and due dates'],
                ['bookmark', 'Web bookmark', Bookmark, 'A link card with title and description'],
                ['signature', 'Sign-off', Pencil, 'Typed sign-off block'],
              ].map(([key, label, Icon, detail]) => <button key={key} type="button" className="doc-insert-option" onClick={() => insertPreset(key, insertDialog.anchorId)}>
                <span className="doc-insert-icon" aria-hidden="true"><Icon size={18} /></span>
                <span><strong>{t(label)}</strong><small>{t(detail)}</small></span>
              </button>)}
            </div>
          </section>
          <section>
            <h3>{t('Smart chips')}</h3>
            <div className="doc-insert-chips">
              {[['date', 'Date', CalendarDays], ['person', 'Person', User], ['file', 'File', FileText], ['event', 'Calendar event', CalendarDays], ['task', 'Task', Check], ['status', 'Status', Tag]].map(([kind, label, Icon]) => <button key={kind} type="button" className="doc-insert-chip" onClick={() => insertPreset('chip:' + kind, insertDialog.anchorId)}>
                <Icon size={15} aria-hidden="true" />{t(label)}
              </button>)}
            </div>
          </section>
          {(content.reusableBlocks || []).length > 0 && <section>
            <h3>{t('Saved blocks')}</h3>
            <div className="doc-insert-saved">
              {(content.reusableBlocks || []).map(saved => <div key={saved.id} className="doc-saved-row">
                <button type="button" onClick={() => insertPreset('saved:' + saved.id, insertDialog.anchorId)}><Bookmark size={15} aria-hidden="true" /><span>{saved.name}</span></button>
                <button type="button" className="apps-icon-btn" aria-label={t('Remove saved block')} onClick={() => removeSavedBlock(saved.id)}><X size={15} aria-hidden="true" /></button>
              </div>)}
            </div>
          </section>}
        </div>
        <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setInsertDialog({ open: false, anchorId: null })}>{t('Close')}</ProductAction></DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={savedDialog.open} onOpenChange={open => { if (!open) setSavedDialog({ open: false, blockId: null, name: '' }); }}>
      <DialogContent className="files-dialog">
        <DialogHeader><DialogTitle>{t('Save as reusable block')}</DialogTitle><DialogDescription>{t('Insert this block again from Insert or by typing @.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={event => { event.preventDefault(); saveReusableBlock(); }}>
          <label htmlFor="doc-saved-name">{t('Saved block name')}</label>
          <input id="doc-saved-name" autoFocus className="v-field" maxLength={120} value={savedDialog.name} onChange={event => setSavedDialog(dialog => ({ ...dialog, name: event.target.value }))} required />
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" type="button" onClick={() => setSavedDialog({ open: false, blockId: null, name: '' })}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit" disabled={!savedDialog.name.trim()}>{t('Save block')}</ProductAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
      <DialogContent className="files-dialog doc-shortcuts-dialog">
        <DialogHeader><DialogTitle>{t('Keyboard shortcuts')}</DialogTitle><DialogDescription>{t('Use these shortcuts while editing a document.')}</DialogDescription></DialogHeader>
        <div className="files-shortcuts-scroll">
          <section className="files-shortcuts-group">
            <h3>{t('Editing')}</h3>
            <dl>
              <div><dt>{t('Save now')}</dt><dd><kbd>Ctrl / ⌘ + S</kbd></dd></div>
              <div><dt>{t('Heading 1 / 2 / 3')}</dt><dd><kbd>Alt / ⌘ + 1 / 2 / 3</kbd></dd></div>
              <div><dt>{t('Numbered list')}</dt><dd><kbd>Ctrl / ⌘ + Shift + 7</kbd></dd></div>
              <div><dt>{t('Bulleted list')}</dt><dd><kbd>Ctrl / ⌘ + Shift + 8</kbd></dd></div>
              <div><dt>{t('Checklist')}</dt><dd><kbd>Ctrl / ⌘ + Shift + 9</kbd></dd></div>
              <div><dt>{t('Comment on a block')}</dt><dd><kbd>Ctrl / ⌘ + Alt + M</kbd></dd></div>
              <div><dt>{t('Insert building block or chip')}</dt><dd><kbd>@</kbd></dd></div>
              <div><dt>{t('Keyboard shortcuts')}</dt><dd><kbd>?</kbd></dd></div>
            </dl>
          </section>
        </div>
        <DialogFooter className="files-dialog-actions"><ProductAction variant="primary" type="button" onClick={() => setShortcutsOpen(false)}>{t('Close')}</ProductAction></DialogFooter>
      </DialogContent>
    </Dialog>

    {presentOpen && <div className="doc-present" role="dialog" aria-modal="true" aria-label={t('Presenting {title}', { title: query.data.item.name })}>
      <header className="doc-present-bar">
        <strong>{query.data.item.name}</strong>
        <span>{blocks.length ? Math.min(presentIndex + 1, blocks.length) : 0} / {blocks.length}</span>
        <button type="button" className="apps-icon-btn" onClick={() => setPresentOpen(false)} aria-label={t('Exit presentation')}><X size={20} aria-hidden="true" /></button>
      </header>
      <div className="doc-present-stage">
        <div className="doc-present-card"><PresentBlock block={blocks[presentIndex]} filesClient={filesClient} t={t} /></div>
      </div>
      <footer className="doc-present-controls">
        <ProductAction variant="secondary" disabled={presentIndex <= 0} onClick={() => setPresentIndex(index => Math.max(0, index - 1))}>← {t('Back')}</ProductAction>
        <ProductAction variant="primary" disabled={presentIndex >= blocks.length - 1} onClick={() => setPresentIndex(index => Math.min(blocks.length - 1, index + 1))}>{t('Next')} →</ProductAction>
      </footer>
    </div>}
  </div>;
}

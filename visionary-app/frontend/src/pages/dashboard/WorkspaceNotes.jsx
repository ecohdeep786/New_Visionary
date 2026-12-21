import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell, Bold, ChevronDown, Download, FileText, Italic, Link2, NotebookPen, Paperclip, Pin, Plus, Search, Star, Trash2, Underline, X,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import ProductAction from '@/components/ui/ProductAction';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  CommentsPanel, downloadBlob, EditorHeader, FilesPickerDialog, ResourceShareDialog, useNativeItem, VersionHistoryPanel,
} from '@/components/dashboard/WorkspaceAppsShared';
import {
  checklistProgress, fromDateTimeLocal, noteBodyText, noteMarkdown, notePlainText, normalizeNote, noteWordCount, toDateTimeLocal,
} from '@/lib/noteFormat';
import '@/styles/workspace-apps.css';

const esc = value => String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function noteHtml(content) {
  return (content.blocks || []).flatMap(block => block.runs || [{ text: block.text || '' }]).map(run => {
    let html = esc(run.text || '').replace(/\n/g, '<br>');
    if (run.underline) html = `<u>${html}</u>`;
    if (run.italic) html = `<i>${html}</i>`;
    if (run.bold) html = `<b>${html}</b>`;
    return html;
  }).join('') || '';
}
function serializeNote(element) {
  const out = [];
  function walk(node, marks) {
    if (node.nodeType === 3) { if (node.nodeValue) out.push({ text: node.nodeValue, ...marks }); return; }
    if (node.nodeType !== 1) return;
    const tag = node.tagName.toLowerCase();
    if (['script', 'style'].includes(tag)) return;
    if (tag === 'br') { out.push({ text: '\n', ...marks }); return; }
    const next = { ...marks };
    if (tag === 'b' || tag === 'strong') next.bold = true;
    if (tag === 'i' || tag === 'em') next.italic = true;
    if (tag === 'u') next.underline = true;
    if (['div', 'p'].includes(tag) && out.length && !out[out.length - 1].text.endsWith('\n')) out.push({ text: '\n', ...marks });
    for (const child of node.childNodes) walk(child, next);
  }
  for (const child of element.childNodes) walk(child, {});
  const merged = [];
  for (const run of out) {
    const last = merged[merged.length - 1];
    if (last && ['bold', 'italic', 'underline'].every(key => Boolean(last[key]) === Boolean(run[key]))) last.text += run.text; else merged.push(run);
  }
  return merged.length ? merged : [{ text: '' }];
}
function blankNote(content, fallbackTitle = 'Untitled note') {
  return normalizeNote({
    title: fallbackTitle, blocks: [{ id: crypto.randomUUID(), type: 'paragraph', runs: [{ text: '' }], align: 'left' }],
    checklist: [], tags: [], pinned: false, notebook: 'Inbox', attachments: [], linkedNotes: [], reminderAt: null, ...(content || {}),
  }, fallbackTitle);
}
function NoteBody({ html, editable, editorRef, label, onInput, onPaste, onKeyDown }) {
  const lastHtml = useRef(null);
  useLayoutEffect(() => {
    const el = editorRef.current;
    if (!el || lastHtml.current === html) return;
    if (el.innerHTML !== html && document.activeElement !== el) el.innerHTML = html;
    lastHtml.current = html;
  }, [html, editorRef]);
  return <div ref={editorRef} className="note-body-editor" contentEditable={editable} suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={label}
    onInput={onInput} onPaste={onPaste} onKeyDown={onKeyDown} />;
}

export default function WorkspaceNotes() {
  const { ctx } = useWorkspace();
  const { account } = useAuth();
  const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const itemId = params.get('item');
  const client = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const queryRoot = useMemo(() => ['account', account?.id, 'workspace-apps', ctx?.workspaceId], [account?.id, ctx?.workspaceId]);
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [creating, setCreating] = useState(false);
  const listQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'notes', 'list'], retry: false,
    queryFn: ({ signal }) => client.appList('notes', {}, signal),
  });
  const notes = listQuery.data?.items || [];
  const filtered = [...notes].filter(note => {
    if (search.trim() && !note.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
    if (filter === 'shared') return Boolean(note.shared);
    if (filter === 'pinned') return Boolean(note.starred);
    return true;
  }).sort((a, b) => Number(Boolean(b.starred)) - Number(Boolean(a.starred)) || new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  async function createNote() {
    if (creating) return;
    setCreating(true);
    try {
      const result = await client.appCreate('notes', t('Untitled note'), blankNote({}));
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps'] });
      setParams({ item: result.item.id });
    } finally { setCreating(false); }
  }
  async function createFromDeepLink() {
    const prefillTitle = params.get('title');
    const prefillBody = params.get('body');
    if (!params.get('new') || !prefillTitle) return;
    const result = await client.appCreate('notes', prefillTitle.slice(0, 180), blankNote({
      title: prefillTitle.slice(0, 180), blocks: [{ id: crypto.randomUUID(), type: 'paragraph', runs: [{ text: (prefillBody || '').slice(0, 20000) }], align: 'left' }],
      sourceKind: params.get('sourceKind') || null, sourceId: params.get('sourceId') || null, sourceTitle: params.get('sourceTitle') || null,
    }));
    await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps'] });
    setParams({ item: result.item.id });
  }
  useEffect(() => { if (params.get('new') && params.get('title')) void createFromDeepLink(); }, [params]);

  return <div className={`v-page v-apps-page v-apps-editor-page v-notes-page ${itemId ? 'has-selection' : ''}`} lang={locale}>
    <div className="notes-layout">
      <aside className="notes-list-pane" aria-label={t('Notes')}>
        <header className="notes-pane-head">
          <div className="apps-library-title compact"><span className="apps-app-icon"><NotebookPen size={22} strokeWidth={1.75} aria-hidden="true" /></span><h1>{t('Notes')}</h1></div>
          <ProductAction variant="primary" busy={creating} onClick={createNote}><Plus size={16} aria-hidden="true" />{t('New')}</ProductAction>
        </header>
        <label className="apps-search"><Search size={16} aria-hidden="true" />
          <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={t('Search notes')} aria-label={t('Search notes')} />
        </label>
        <nav className="notes-filters" aria-label={t('Note filters')}>
          <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>{t('All notes')}</button>
          <button type="button" aria-pressed={filter === 'pinned'} onClick={() => setFilter('pinned')}>{t('Pinned')}</button>
          <button type="button" aria-pressed={filter === 'shared'} onClick={() => setFilter('shared')}>{t('Shared with me')}</button>
        </nav>
        {listQuery.isPending && <p className="apps-muted" role="status">{t('Loading…')}</p>}
        {listQuery.isError && <p className="files-dialog-error" role="alert">{t('Notes could not be loaded.')}</p>}
        {!listQuery.isPending && !filtered.length && <div className="apps-library-empty compact"><h2>{t('No notes yet')}</h2><p>{t('Create a note to capture an idea or lesson.')}</p></div>}
        <ul className="notes-list">
          {filtered.map(note => <li key={note.id}>
            <button type="button" className="notes-list-item" aria-current={itemId === note.id ? 'true' : undefined} onClick={() => setParams({ item: note.id })}>
              <strong dir="auto">{note.name}</strong>
              <span>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(note.updatedAt))}</span>
              <em>{note.shared ? t('Shared') : note.starred ? t('Pinned') : t('Note')}</em>
            </button>
          </li>)}
        </ul>
      </aside>
      <section className="notes-editor-pane" aria-label={itemId ? t('Note editor') : t('Select a note')}>
        {itemId ? <NoteEditor key={itemId} itemId={itemId} ctx={ctx} account={account} locale={locale} t={t} client={client} queryRoot={queryRoot}
          allNotes={notes} onOpenNote={id => setParams({ item: id })}
          onClose={() => setParams({})} onOpenDocument={docId => navigate('/dashboard/documents?item=' + encodeURIComponent(docId))} />
          : <div className="apps-library-empty notes-empty"><span className="apps-empty-icon"><NotebookPen size={30} strokeWidth={1.6} aria-hidden="true" /></span>
            <h2>{t('Select a note or create one')}</h2><p>{t('Notes stay private in your workspace until you share them.')}</p>
            <ProductAction variant="primary" busy={creating} onClick={createNote}><Plus size={17} aria-hidden="true" />{t('New note')}</ProductAction>
          </div>}
      </section>
    </div>
  </div>;
}

function NoteEditor({ itemId, ctx, account, locale, t, client, queryRoot, allNotes, onOpenNote, onClose, onOpenDocument }) {
  const navigate = useNavigate();
  const { query, queryClient } = useNativeItem(client, queryRoot, itemId);
  const filesClient = useMemo(() => createWorkspaceFilesClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const [content, setContent] = useState(null);
  const contentRef = useRef(null);
  const revisionRef = useRef(1);
  const [lastSaved, setLastSaved] = useState('');
  const [saveState, setSaveState] = useState('saved');
  const [message, setMessage] = useState('');
  const [resetToken, setResetToken] = useState(0);
  const [panel, setPanel] = useState(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [converting, setConverting] = useState(false);
  const [linkChoice, setLinkChoice] = useState('');
  const editorRef = useRef(null);
  const loaded = useRef(false);
  const saving = useRef(false);

  useEffect(() => {
    if (!query.data || loaded.current) return;
    loaded.current = true;
    const next = blankNote(query.data.content, query.data.item?.name || 'Untitled note');
    contentRef.current = next; setContent(next); revisionRef.current = query.data.revision;
    setLastSaved(JSON.stringify(next)); setSaveState('saved');
  }, [query.data]);
  async function saveNow(explicit = null) {
    const next = explicit || contentRef.current;
    if (!next || saving.current) return null;
    const json = JSON.stringify(next);
    if (json === lastSaved) return null;
    saving.current = true; setSaveState('saving');
    try {
      const result = await client.save(itemId, next, revisionRef.current);
      revisionRef.current = result.revision; setLastSaved(JSON.stringify(result.content)); setSaveState('saved');
      queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result);
      return result;
    } catch (cause) {
      setSaveState('error'); setMessage(cause?.code === 'revision_conflict' ? t('This note changed elsewhere. Reload before saving again.') : t('Could not save. Your changes remain in this tab.'));
      return null;
    } finally { saving.current = false; }
  }
  useEffect(() => {
    if (!loaded.current || !content) return undefined;
    const json = JSON.stringify(content);
    if (json === lastSaved) { setSaveState(state => state === 'saved' ? state : 'saved'); return undefined; }
    setSaveState('saving');
    const timer = setTimeout(() => { void saveNow(content); }, 800);
    return () => clearTimeout(timer);
  }, [content, lastSaved]);
  function update(patch) {
    const next = { ...contentRef.current, ...patch };
    contentRef.current = next; setContent(next);
    if (JSON.stringify(next) !== lastSaved) setSaveState('saving'); else setSaveState('saved');
  }
  function inputBody() {
    if (!editorRef.current) return;
    const runs = serializeNote(editorRef.current);
    update({ blocks: [{ id: contentRef.current.blocks?.[0]?.id || crypto.randomUUID(), type: 'paragraph', runs, align: 'left' }] });
  }
  function exec(command) {
    editorRef.current?.focus();
    document.execCommand(command, false);
    inputBody();
  }
  function bodyKeyDown(event) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 'b') { event.preventDefault(); exec('bold'); }
    else if (key === 'i') { event.preventDefault(); exec('italic'); }
    else if (key === 'u') { event.preventDefault(); exec('underline'); }
  }
  async function renameTitle() {
    const title = (contentRef.current.title || '').trim();
    if (!title || title === query.data?.item?.name) return;
    try {
      await filesClient.rename(itemId, title);
      queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], old => old ? { ...old, item: { ...old.item, name: title } } : old);
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'notes', 'list'] });
    } catch { setMessage(t('Rename failed')); }
  }
  async function convertToDocument() {
    if (converting) return;
    setConverting(true); setMessage('');
    try {
      const text = noteBodyText(contentRef.current);
      const checklist = (contentRef.current.checklist || []).map(item => `${item.done ? '[x]' : '[ ]'} ${item.text}`).join('\n');
      const blocks = [
        { id: crypto.randomUUID(), type: 'heading1', runs: [{ text: contentRef.current.title || 'Note' }], align: 'left' },
        ...text.split('\n').filter(Boolean).map(line => ({ id: crypto.randomUUID(), type: 'paragraph', runs: [{ text: line }], align: 'left' })),
        ...(checklist ? [{ id: crypto.randomUUID(), type: 'checklist', items: (contentRef.current.checklist || []).map(item => ({ text: item.text, done: Boolean(item.done) })) }] : []),
      ];
      const result = await client.appCreate('documents', contentRef.current.title || 'Note', { title: contentRef.current.title || 'Note', blocks, header: '', footer: '', margins: 'normal' });
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps'] });
      onOpenDocument(result.item.id);
    } catch { setMessage(t('Could not convert this note.')); } finally { setConverting(false); }
  }
  async function downloadAttachment(attachment) {
    if (!attachment?.itemId) return;
    try { const { blob } = await filesClient.content(attachment.itemId, { download: true }); downloadBlob(blob, attachment.name || 'attachment'); }
    catch { setMessage(t('Attachment is unavailable.')); }
  }
  function pickAttachment(file) {
    const current = contentRef.current;
    const attachments = current.attachments || [];
    if (attachments.length >= 20) return;
    if (!attachments.some(row => row.itemId === file.id)) {
      update({ attachments: [...attachments, { itemId: file.id, name: file.name, mimeType: file.mimeType || 'application/octet-stream' }] });
    }
    setPickerOpen(false);
  }
  function removeAttachment(fileId) { update({ attachments: (contentRef.current.attachments || []).filter(row => row.itemId !== fileId) }); }
  function addLinkedNote() {
    const target = (allNotes || []).find(note => note.id === linkChoice);
    if (!target) return;
    const linked = contentRef.current.linkedNotes || [];
    if (linked.some(link => link.id === target.id) || target.id === itemId || linked.length >= 30) return;
    update({ linkedNotes: [...linked, { id: target.id, title: target.name }] });
    setLinkChoice('');
  }
  function removeLinkedNote(id) { update({ linkedNotes: (contentRef.current.linkedNotes || []).filter(link => link.id !== id) }); }
  function exportAs(kind) {
    const name = (contentRef.current.title || query.data?.item?.name || 'note').trim() || 'note';
    if (kind === 'txt') downloadBlob(new Blob([notePlainText(contentRef.current)], { type: 'text/plain;charset=utf-8' }), `${name}.txt`);
    else downloadBlob(new Blob([noteMarkdown(contentRef.current)], { type: 'text/markdown;charset=utf-8' }), `${name}.md`);
  }
  async function openSource() {
    const sourceId = contentRef.current.sourceId;
    if (sourceId && contentRef.current.sourceKind === 'documents') navigate('/dashboard/documents?item=' + encodeURIComponent(sourceId));
  }
  async function togglePin() {
    const next = !contentRef.current.pinned;
    update({ pinned: next });
    try {
      await filesClient.star(itemId, next);
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'notes', 'list'] });
    } catch { setMessage(t('Pin could not be updated.')); }
  }
  async function restored(result) {
    const next = blankNote(result.content, query.data?.item?.name || 'Untitled note');
    loaded.current = true; contentRef.current = next; setContent(next); revisionRef.current = result.revision;
    setLastSaved(JSON.stringify(result.content)); setSaveState('saved'); setResetToken(v => v + 1); setPanel(null);
    queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result);
  }

  if (query.isPending) return <div className="apps-library-state" role="status">{t('Loading…')}</div>;
  if (query.isError || !content) return <div className="apps-library-state" role="alert"><p>{t('This note is no longer available.')}</p><ProductAction onClick={onClose}>{t('Back to list')}</ProductAction></div>;
  const editable = query.data?.capabilities?.edit !== false;
  const words = noteWordCount(content);
  const progress = checklistProgress(content);
  const linkedCandidates = (allNotes || []).filter(note => note.id !== itemId && !(content.linkedNotes || []).some(link => link.id === note.id));
  const html = noteHtml(content);
  return <>
    <EditorHeader item={{ ...query.data.item, name: content.title || query.data.item.name }} t={t} onBack={() => { void saveNow(); onClose(); }}
      onShare={() => setShareOpen(true)} onHistory={() => setPanel(panel === 'history' ? null : 'history')}
      onComments={() => setPanel(panel === 'comments' ? null : 'comments')} saveState={saveState}>
      <ProductAction variant="quiet" disabled={converting} onClick={convertToDocument}><FileText size={16} aria-hidden="true" />{t('Convert to document')}</ProductAction>
      <ProductAction variant="quiet" aria-pressed={Boolean(content.pinned)} onClick={togglePin}>
        {content.pinned ? <Star size={16} fill="currentColor" aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />}{t(content.pinned ? 'Pinned' : 'Pin')}
      </ProductAction>
    </EditorHeader>
    {message && <div className="apps-notice" data-tone={saveState === 'error' ? 'error' : 'info'} role="status"><span>{message}</span><button type="button" onClick={() => setMessage('')} aria-label={t('Close')}><X size={15} aria-hidden="true" /></button></div>}
    <div className={`apps-editor-layout ${panel ? 'has-panel' : ''}`}>
      <div className="note-editor-scroll">
        <div className="note-meta-row">
          <label className="note-meta-field"><span>{t('Notebook')}</span><input className="v-field" value={content.notebook || 'Inbox'} disabled={!editable} onChange={event => update({ notebook: event.target.value })} /></label>
          <label className="note-meta-field"><span>{t('Reminder')}</span><input type="datetime-local" className="v-field" value={toDateTimeLocal(content.reminderAt)} disabled={!editable} onChange={event => update({ reminderAt: fromDateTimeLocal(event.target.value) })} /></label>
          <label className="note-meta-field"><span>{t('Tags')}</span><input className="v-field" value={(content.tags || []).join(', ')} disabled={!editable} placeholder={t('physics, revision')} onChange={event => update({ tags: event.target.value.split(',').map(tag => tag.trim()).filter(Boolean).slice(0, 30) })} /></label>
        </div>
        {content.sourceTitle && <div className="note-source"><span>{t('Saved from {source}', { source: content.sourceTitle })}</span>{(content.sourceId && content.sourceKind === 'documents') && <button type="button" onClick={openSource}>{t('Open source')}</button>}</div>}
        <input className="note-title-input" value={content.title || ''} disabled={!editable} aria-label={t('Note title')} maxLength={180}
          onChange={event => update({ title: event.target.value })} onBlur={renameTitle} placeholder={t('Note title')} />
        <div className="note-stats" aria-live="polite">
          <span>{t('{count} words', { count: words })}</span>
          {(content.checklist || []).length > 0 && <span>{t('{done} of {total} done', progress)}</span>}
          {content.reminderAt && <span className="note-reminder-chip"><Bell size={13} aria-hidden="true" />{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(content.reminderAt))}</span>}
        </div>
        <div className="note-format-bar" role="toolbar" aria-label={t('Note formatting')}>
          <button type="button" className="apps-tool" disabled={!editable} onMouseDown={event => event.preventDefault()} onClick={() => exec('bold')} aria-label={t('Bold')}><Bold size={16} aria-hidden="true" /></button>
          <button type="button" className="apps-tool" disabled={!editable} onMouseDown={event => event.preventDefault()} onClick={() => exec('italic')} aria-label={t('Italic')}><Italic size={16} aria-hidden="true" /></button>
          <button type="button" className="apps-tool" disabled={!editable} onMouseDown={event => event.preventDefault()} onClick={() => exec('underline')} aria-label={t('Underline')}><Underline size={16} aria-hidden="true" /></button>
          <ProductAction variant="quiet" disabled={!editable} onClick={() => setPickerOpen(true)}><Paperclip size={15} aria-hidden="true" />{t('Attach file')}</ProductAction>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><button type="button" className="apps-tool" aria-label={t('Export note')} title={t('Export note')}><Download size={15} aria-hidden="true" />{t('Export note')}<ChevronDown size={13} aria-hidden="true" /></button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="files-action-menu">
              <DropdownMenuLabel className="files-action-menu-label">{t('Export note')}</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => exportAs('txt')}><FileText size={15} aria-hidden="true" />{t('Plain text')}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => exportAs('md')}><FileText size={15} aria-hidden="true" />{t('Markdown')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <NoteBody key={`${itemId}:${resetToken}`} html={html} editable={editable} editorRef={editorRef} label={t('Note body')} onInput={inputBody}
          onPaste={event => { event.preventDefault(); document.execCommand('insertText', false, event.clipboardData?.getData('text/plain') || ''); inputBody(); }} onKeyDown={bodyKeyDown} />
        {(content.attachments || []).length > 0 && <div className="note-attachments">
          {(content.attachments || []).map(attachment => <div className="note-attachment" key={attachment.itemId}>
            <Paperclip size={16} aria-hidden="true" /><span>{attachment.name}</span>
            <button type="button" onClick={() => void downloadAttachment(attachment)}><Download size={15} aria-hidden="true" />{t('Download')}</button>
            {editable && <button type="button" onClick={() => removeAttachment(attachment.itemId)} aria-label={t('Remove attachment')}><X size={15} aria-hidden="true" /></button>}
          </div>)}
        </div>}
        <section className="note-linked" aria-labelledby="note-linked-title">
          <header><h2 id="note-linked-title"><Link2 size={16} aria-hidden="true" />{t('Linked notes')}</h2></header>
          {editable && linkedCandidates.length > 0 && <div className="note-linked-form">
            <label className="sr-only" htmlFor="note-link-select">{t('Choose a note')}</label>
            <select id="note-link-select" className="v-field" value={linkChoice} onChange={event => setLinkChoice(event.target.value)}>
              <option value="">{t('Choose a note')}</option>
              {linkedCandidates.map(note => <option key={note.id} value={note.id}>{note.name}</option>)}
            </select>
            <ProductAction variant="secondary" disabled={!linkChoice} onClick={addLinkedNote}><Plus size={15} aria-hidden="true" />{t('Add link')}</ProductAction>
          </div>}
          {(content.linkedNotes || []).length === 0 ? <p className="apps-muted">{t('No linked notes yet.')}</p> : <ul className="note-linked-list">
            {(content.linkedNotes || []).map(link => <li key={link.id}>
              <button type="button" className="note-linked-open" onClick={() => onOpenNote(link.id)}><Link2 size={15} aria-hidden="true" /><span>{link.title}</span></button>
              {editable && <button type="button" className="apps-icon-btn" onClick={() => removeLinkedNote(link.id)} aria-label={t('Remove link')}><X size={15} aria-hidden="true" /></button>}
            </li>)}
          </ul>}
        </section>
        <section className="note-checklist" aria-labelledby="note-checklist-title">
          <header><h2 id="note-checklist-title">{t('Checklist')}</h2>{editable && <button type="button" className="apps-link-btn" onClick={() => update({ checklist: [...(content.checklist || []), { id: crypto.randomUUID(), text: '', done: false }] })}><Plus size={14} aria-hidden="true" />{t('Add item')}</button>}</header>
          {(content.checklist || []).length === 0 && <p className="apps-muted">{t('Add a checklist to track steps.')}</p>}
          <ul>
            {(content.checklist || []).map(item => <li key={item.id} data-done={item.done || undefined}>
              <input type="checkbox" checked={Boolean(item.done)} disabled={!editable} aria-label={t('Mark item done')} onChange={event => update({ checklist: content.checklist.map(row => row.id === item.id ? { ...row, done: event.target.checked } : row) })} />
              <input value={item.text || ''} disabled={!editable} aria-label={t('Checklist item')} placeholder={t('Checklist item')} onChange={event => update({ checklist: content.checklist.map(row => row.id === item.id ? { ...row, text: event.target.value } : row) })}
                onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); update({ checklist: [...content.checklist, { id: crypto.randomUUID(), text: '', done: false }] }); } }} />
              {editable && <button type="button" onClick={() => update({ checklist: content.checklist.filter(row => row.id !== item.id) })} aria-label={t('Remove item')}><Trash2 size={14} aria-hidden="true" /></button>}
            </li>)}
          </ul>
        </section>
      </div>
      {panel === 'comments' && <CommentsPanel itemId={itemId} client={client} queryRoot={queryRoot} t={t} locale={locale} currentUid={account?.id} activeBlockId={content.blocks?.[0]?.id} onClose={() => setPanel(null)} />}
      {panel === 'history' && <VersionHistoryPanel itemId={itemId} client={client} onRestored={restored} t={t} locale={locale} onClose={() => setPanel(null)} />}
    </div>
    <ResourceShareDialog open={shareOpen} onOpenChange={setShareOpen} item={query.data.item} workspaceId={ctx?.workspaceId} accountId={account?.id} t={t} locale={locale} />
    <FilesPickerDialog open={pickerOpen} onOpenChange={setPickerOpen} onPick={pickAttachment} t={t} workspaceId={ctx?.workspaceId} accountId={account?.id} title={t('Attach a file from Files')} />
  </>;
}

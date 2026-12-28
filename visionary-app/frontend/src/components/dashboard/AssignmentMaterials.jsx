import { useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowUpRight, ChevronDown, ChevronRight, FileText, FolderOpen, Link2, LockKeyhole, NotebookPen, Play, Upload, X } from 'lucide-react';
import { useWorkspace } from '@/hooks/useWorkspace';
import { connectActivity } from '@/lib/connectNavigation';
import ProductAction from '@/components/ui/ProductAction';
import { materialLimit, materialLink, originalFilePath, readMaterial, validMaterials, validNote } from '@/services/assignmentMaterials';
import { liveDocumentReference } from '@/services/classroomLiveDocument';
import { documentCopyText } from '@/lib/classroomDocumentCopyText';
import AssignmentFilePicker from './AssignmentFilePicker';
import AssignmentFileAccess from './AssignmentFileAccess';
import ClassroomLiveDocument from './ClassroomLiveDocument';
import './assignment-materials.css';

function Original({ item, t }) {
  const { ctx } = useWorkspace();
  const location = useLocation();
  const origin = connectActivity([{ to: '/dashboard/classes' }], location);
  const [pathname, search] = (origin?.to ?? '').split('?');
  const state = ctx && origin ? { connect: {
    scope: JSON.stringify([ctx.personId, ctx.workspaceId, ctx.role]), pathname, search,
  } } : undefined;
  return <Link to={originalFilePath(item.content)} state={state} className="v-material-row">
    <span className="v-material-icon"><LockKeyhole size={18} aria-hidden="true" /></span>
    <span className="v-material-detail">
      <strong dir="auto">{item.title}</strong><span>{t('Open original in Visionary File')}</span>
    </span>
    <ChevronRight size={18} aria-hidden="true" />
  </Link>;
}

function Item({ item, t }) {
  if (item.kind === 'file') return <Original item={item} t={t} />;
  const link = item.kind === 'link' ? materialLink(item.content) : null;
  const Icon = link ? (link.service === 'YouTube' ? Play : Link2) : FileText;
  const label = <>
    <span className="v-material-icon" data-kind={item.kind}><Icon size={20} strokeWidth={1.85} aria-hidden="true" /></span>
    <span className="v-material-detail">
      <strong dir="auto">{item.title}</strong>
      <span>{link ? <bdi>{link.site}</bdi> : t('Text document')}</span>
    </span>
  </>;
  return link ? <a className="v-material-row" href={link.href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
    {label}<span className="sr-only">{t('Opens in a new tab')}</span><ArrowUpRight size={18} aria-hidden="true" />
  </a> : <details>
    <summary className="v-material-row">{label}<ChevronDown size={18} aria-hidden="true" /></summary>
    <div className="v-material-text" dir="auto">{item.content}</div>
  </details>;
}

export function MaterialList({ items, t, assignmentId, remove, disabled = false, audience, savedItems, onStopped }) {
  if (!items?.length || !validMaterials(items)) return null;
  return <ul className="v-material-list" aria-label={t('Attachments')}>
    {items.map((item, index) => {
      const reference = liveDocumentReference(item);
      const saved = savedItems?.some(row => row.content === item.content);
      return <li key={reference || item.kind + index + item.title} data-original={item.kind === 'file' || undefined}>
        {reference ? <ClassroomLiveDocument title={item.title} reference={reference} assignmentId={assignmentId} disabled={disabled}
          saved={saved} onStopped={onStopped} onUnavailable={() => remove(index)} t={t} /> : <Item item={item} t={t} />}
        {remove && !(reference && saved) && <button type="button" disabled={disabled} aria-label={t('Remove {title}', { title: item.title })}
          className="v-remove-material" onClick={() => remove(index)}><X size={18} aria-hidden="true" /></button>}
        {audience && !disabled && item.kind === 'file' && <AssignmentFileAccess {...audience} fileId={item.content} t={t} />}
      </li>;
    })}
  </ul>;
}

export default function AssignmentMaterials({ scope, assignmentId, editor, disabled, client, classId, t }) {
  const [kind, setKind] = useState('link');
  const [content, setContent] = useState('');
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const [undo, setUndo] = useState(null);
  const [stopped, setStopped] = useState(false);
  const tr = documentCopyText(scope.locale, t);
  const [reading, setReading] = useState(false);
  const [pickerSession, setPickerSession] = useState(0);
  const modal = useRef(null), fileInput = useRef(null), task = useRef(0), heading = useId();
  const items = editor.value.materials;
  const audience = { client, scope, classId, recipients: editor.value.plan?.recipients };
  const blocked = disabled || editor.readOnly;
  const full = items.length >= materialLimit;
  const link = kind === 'link' ? materialLink(content) : null;
  const ready = link ? true : kind === 'note' && validNote(content) && !!title.trim();
  const setItems = materials => editor.setValue(current => ({ ...current, materials }));
  const removed = undo && items === undo.next;
  function open(mode) {
    setPickerSession(++task.current);
    setKind(mode); setTitle(''); setContent(''); setError(''); setReading(false); setStopped(false);
    modal.current.showModal();
    if (mode !== 'files') requestAnimationFrame(() => modal.current?.querySelector('input:not([type="file"])')?.focus());
  }
  async function importText(file) {
    if (!file || blocked) return;
    const token = ++task.current;
    setReading(true);
    const value = await readMaterial(file);
    if (task.current !== token) return;
    setReading(false);
    if (!value) { setError(t('Choose a UTF-8 text, Markdown or CSV file up to 12 KB.')); return; }
    setTitle(value.title); setContent(value.content); setError('');
  }
  function attach(item, live = false) {
    if (!modal.current?.open || blocked) return '';
    if (liveDocumentReference(item) && !live) return tr('Use Add from Documents to attach a live document.');
    if (items.some(row => row.content === item.content)) return t('Already attached.');
    if (!validMaterials([...items, item])) return t('Shorten the title or remove another attachment.');
    setItems([...items, item]); setUndo(null); modal.current.close();
    return '';
  }
  function add(event) {
    event.preventDefault();
    if (blocked || !ready || reading) return;
    setError(attach({ kind, title: title.trim() || link?.service || link?.site, content: link?.href || content }));
  }
  function remove(index) {
    const next = items.filter((_, i) => i !== index);
    setItems(next); setUndo({ previous: items, next }); setStopped(false);
  }
  function onStopped(reference) {
    editor.setValue(current => ({ ...current, materials: current.materials.filter(row => liveDocumentReference(row) !== reference) }));
    setUndo(null); setStopped(true);
  }
  return <section className="v-materials">
    <h3>{t('Attachments')}</h3>
    <MaterialList items={items} assignmentId={assignmentId} savedItems={editor.saved.value.materials} onStopped={onStopped}
      remove={remove} disabled={blocked} audience={audience} t={t} />
    {stopped && <p role="status" className="v-muted">{tr('Sharing stopped. Publish again to remove the attachment from the current assignment.')}</p>}
    <div className="v-material-sources">
      {scope?.role === 'teacher' && <ProductAction disabled={blocked || full} onClick={() => open('files')}>
        <FolderOpen size={18} aria-hidden="true" />{t('From File')}
      </ProductAction>}
      <ProductAction disabled={blocked || full} onClick={() => open('link')}><Link2 size={18} aria-hidden="true" />{t('Add link')}</ProductAction>
      <ProductAction disabled={blocked || full} onClick={() => open('note')}><NotebookPen size={18} aria-hidden="true" />{t('New document')}</ProductAction>
      <ProductAction disabled={blocked || full} onClick={() => { open('note'); fileInput.current?.click(); }}>
        <Upload size={18} aria-hidden="true" />{t('Import text file')}
      </ProductAction>
    </div>
    <p className="v-muted">{full ? t('Six attachments added. Remove one to add another.') :
      t('Choose from Visionary File, add a link or create a text document.')}</p>
    {removed && <div className="v-classroom-actions" role="status">
      <span className="v-muted">{t('Removed from this draft. Published versions are unchanged.')}</span>
      <ProductAction variant="quiet" disabled={blocked} onClick={() => { setItems(undo.previous); setUndo(null); }}>{t('Undo')}</ProductAction>
    </div>}
    <dialog ref={modal} className="v-card v-classroom-dialog v-material-sheet" aria-labelledby={heading}
      onClose={event => {
        // Native dialog close events may arrive after the next picker opens.
        if (event.currentTarget.open) return;
        ++task.current; setKind('link'); setContent(''); setError(''); setTitle('');
      }}>
      <input type="file" hidden accept=".txt,.md,.csv" ref={fileInput} onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file || blocked || full || !modal.current?.open) return;
        if (kind === 'files') {
          setKind('note');
          requestAnimationFrame(() => modal.current?.querySelector('input:not([type="file"])')?.focus());
        }
        void importText(file);
      }} />
      {kind === 'files' ? <AssignmentFilePicker key={JSON.stringify([scope.personId, scope.workspaceId, scope.role, assignmentId, pickerSession])}
        scope={scope} assignmentId={assignmentId} items={items} disabled={blocked || full} t={t} audience={audience}
        heading={heading} onAttach={attach} onImport={() => fileInput.current?.click()} onCancel={() => modal.current.close()} /> :
      <form onSubmit={add} className="v-materials">
        <h2 id={heading}>{kind === 'link' ? t('Add link') : t('New document')}</h2>
        {kind === 'link' && <label>{t('Web address')}
          <input className="v-field" type="url" autoComplete="off" placeholder="https://" required maxLength={2048}
            value={content} onChange={event => { setError(''); setContent(event.target.value); }} />
        </label>}
        {kind === 'link' && content && !link && <p className="v-muted">{t('Enter a complete HTTPS address without sign-in details.')}</p>}
        <label>{kind === 'link' ? t('Title (optional)') : t('Document title')}
          <input className="v-field" maxLength={100} required={kind === 'note'} value={title} readOnly={reading}
            onChange={event => { setTitle(event.target.value); setError(''); }} />
        </label>
        {kind === 'note' ? <>
          <label>{t('Document text')}
            <textarea className="v-field" rows={6} maxLength={12000} required value={content} readOnly={reading}
              onChange={event => { setContent(event.target.value); setError(''); }} />
          </label>
          {content && !validNote(content) && <p className="v-muted">{t('Enter up to 12 KB of plain text.')}</p>}
          <div className="v-classroom-actions">
            <ProductAction disabled={blocked || reading || !!content} onClick={() => fileInput.current?.click()}>
              <Upload size={17} aria-hidden="true" />{t('Import text file')}
            </ProductAction>
            <span className="v-muted">TXT, MD, CSV · 12 KB</span>
          </div>
          <p className="v-muted">{t('Students can read the attached copy. Your original file stays on this device.')}</p>
        </> : <>
          {link && <MaterialList items={[{ kind, title: title.trim() || link.service || link.site, content: link.href }]} t={t} />}
          <p className="v-muted">{t('Check that students can open this link. Attaching it does not change sharing permissions.')}</p>
        </>}
        {error && <p role="alert">{error}</p>}
        <div className="v-classroom-actions v-material-actions">
          <ProductAction onClick={() => modal.current.close()}>{t('Cancel')}</ProductAction>
          <ProductAction type="submit" variant="primary" disabled={blocked || full || reading || !ready}>{t('Attach')}</ProductAction>
        </div>
      </form>}
    </dialog>
  </section>;
}

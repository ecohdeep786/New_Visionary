import { useWorkspaceDraftScope } from '@/hooks/useWorkspaceDraftScope';
import { useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Popover from '@radix-ui/react-popover';
import {
  Archive, ArchiveRestore, ArrowDown, ArrowUp, Bell, BellRing, Bold, Brush, Calendar, Check, CheckSquare, ChevronRight, Copy, Download,
  Eraser, FileText, Grid3x3, Heading1, Heading2, Highlighter, History, Image as ImageIcon, Italic, LayoutGrid,
  Lightbulb, List, Menu, MoreVertical, Palette, Pencil, PenLine, Pin, Plus, Redo2, RefreshCw, RemoveFormatting, Settings, Tag, Trash2, Type,
  Underline, Undo2, UserPlus, X,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useSettingsAction } from '@/hooks/useSettingsAction';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import {
  cacheNoteFiredReminders, cacheNoteLabels, cacheNoteLayout, cacheNoteSettings, readNoteFiredReminders,
  readNoteLabels, readNoteLayout, readNoteSettings,
} from '@/services/continuityCache';
import { SearchField, StateMessage, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import ProductAction from '@/components/ui/ProductAction';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { downloadBlob, FilesPickerDialog, formatWhen, useNativeItem } from '@/components/dashboard/WorkspaceAppsShared';
import {
  DRAWING_COLORS, DRAWING_TOOLS, DRAWING_VIEWBOX, REMINDER_PRESETS, REMINDER_QUICK_PRESETS, NOTE_COLORS, NOTE_IMAGE_MAX_BYTES,
  NOTE_MAX_ATTACHMENTS, NOTE_THEMES, addChecklistItem, checklistToNote, createNoteDrawing, drawingPath, drawingToolOpacity,
  dueReminderAlerts, eraseDrawingStrokes, fromDateTimeLocal, isListNote, moveChecklistItem, normalizeDrawingStrokes,
  normalizeNote, normalizeNoteColor, normalizeNoteDrawings, normalizeNoteTheme, noteBodyText, noteCalendarHref, noteCardPreview,
  noteDisplayTitle, noteEditedLabel, noteEventLink, noteFileName, notePayload, noteIsEmpty, noteMatchesQuery, notePlainText, noteToChecklist,
  noteToDocBlocks, reminderPreset, reminderState, removeChecklistItem, reorderNoteIds, sequenceNoteOrders, sortCheckedToBottom,
  splitReminderCards, toDateTimeLocal, toggleChecklistIndent, trashRetention, validateNoteImageUpload,
} from '@/lib/noteFormat';
import '@/styles/workspace-apps.css';
import '@/styles/notes-google-material3.css';

const NOTE_IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';

function readSettings() { return readNoteSettings(); }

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
function blankNote(content = {}) {
  return normalizeNote({
    title: '', blocks: [{ id: crypto.randomUUID(), type: 'paragraph', runs: [{ text: '' }], align: 'left' }],
    checklist: [], tags: [], pinned: false, attachments: [], drawings: [], reminderAt: null,
    color: 'default', theme: 'default', archived: false, heading: 'normal', order: null, ...content,
  });
}
function readFiredReminders(scope) {
  return new Set(readNoteFiredReminders(scope));
}
function storeFiredReminders(scope, fired) {
  cacheNoteFiredReminders(scope, [...fired]);
}
function trashRetentionLabel(trashedAt, now, t) {
  const retention = trashRetention(trashedAt, now);
  if (!retention) return '';
  if (retention.expired) return t('Deletion pending');
  if (retention.daysLeft <= 1) return t('Deleted today');
  return t('Deleted in {days} days', { days: retention.daysLeft });
}
function canManageTrashedNote(note) {
  return ['owner', 'editor'].includes(note?.capability) || note?.capability === true;
}
function newListContent() {
  return blankNote({ checklist: [{ id: crypto.randomUUID(), text: '', done: false, indent: 0 }] });
}
function formatReminder(value, locale) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
function isImageFile(file) {
  return String(file?.mimeType || '').startsWith('image/');
}

function NoteBody({ html, editable, editorRef, label, placeholder, heading, onInput, onPaste, onKeyDown, onSelect, onBlur }) {
  const lastHtml = useRef(null);
  useLayoutEffect(() => {
    const el = editorRef.current;
    if (!el || lastHtml.current === html) return;
    if (el.innerHTML !== html && document.activeElement !== el) el.innerHTML = html;
    lastHtml.current = html;
  }, [html, editorRef]);
  return <div ref={editorRef} className="note-body-editor" contentEditable={editable} suppressContentEditableWarning role="textbox" aria-multiline="true"
    aria-label={label} aria-readonly={!editable} aria-placeholder={editable ? placeholder : undefined} data-heading={heading && heading !== 'normal' ? heading : undefined}
    onInput={onInput} onPaste={onPaste} onKeyDown={onKeyDown} onMouseUp={onSelect} onKeyUp={onSelect} onBlur={onBlur} />;
}

function BackgroundSwatches({ value, theme, disabled, onChangeColor, onChangeTheme, t }) {
  const activeColor = normalizeNoteColor(value);
  const activeTheme = normalizeNoteTheme(theme);
  return <div className="notes-background-picker">
    <div className="notes-color-grid" role="group" aria-label={t('Colour')}>
      {NOTE_COLORS.map(color => <button type="button" key={color.id} className="notes-color-swatch" data-color={color.id}
        aria-pressed={activeTheme === 'default' && activeColor === color.id} aria-label={t(color.label)} title={t(color.label)} disabled={disabled} onClick={() => onChangeColor(color.id)}>
        <span className="notes-color-dot" data-color={color.id} aria-hidden="true" />
        {activeTheme === 'default' && activeColor === color.id && <Check size={14} className="notes-color-check" aria-hidden="true" />}
      </button>)}
    </div>
    <div className="notes-theme-grid" role="group" aria-label={t('Background')}>
      {NOTE_THEMES.map(row => <button type="button" key={row.id} className="notes-theme-swatch" data-theme={row.id}
        aria-pressed={activeTheme === row.id} aria-label={t(row.label)} title={t(row.label)} disabled={disabled} onClick={() => onChangeTheme(row.id)}>
        <span className="notes-theme-thumb" data-theme={row.id} aria-hidden="true" />
        {activeTheme === row.id && <Check size={14} className="notes-color-check" aria-hidden="true" />}
      </button>)}
    </div>
  </div>;
}

function NoteColorMenu({ value, theme, disabled, onChange, onChangeTheme, t }) {
  const [open, setOpen] = useState(false);
  return <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger asChild>
      <button type="button" className="notes-card-icon notes-color-trigger" aria-label={t('Background options')} title={t('Background options')} disabled={disabled}
        onClick={event => event.stopPropagation()}><Palette size={18} aria-hidden="true" /></button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content className="notes-popover notes-color-popover" align="end" side="top" sideOffset={8} collisionPadding={12}>
        <BackgroundSwatches value={value} theme={theme} disabled={disabled} t={t}
          onChangeColor={color => { setOpen(false); onChange(color); }}
          onChangeTheme={nextTheme => { setOpen(false); onChangeTheme(nextTheme); }} />
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}

function DrawingPreview({ drawing, label, className = '' }) {
  if (!drawing || !Array.isArray(drawing.strokes) || !drawing.strokes.length) return null;
  return <svg className={`note-drawing-preview${className ? ' ' + className : ''}`} viewBox={`0 0 ${DRAWING_VIEWBOX.width} ${DRAWING_VIEWBOX.height}`}
    role="img" aria-label={label} preserveAspectRatio="xMidYMid meet">
    <rect className="note-drawing-paper" x="0" y="0" width={DRAWING_VIEWBOX.width} height={DRAWING_VIEWBOX.height} />
    {drawing.strokes.map(stroke => <path key={stroke.id} d={drawingPath(stroke.points)} fill="none" stroke={stroke.color} strokeWidth={stroke.size}
      strokeOpacity={drawingToolOpacity(stroke.tool)} strokeLinecap="round" strokeLinejoin="round" />)}
  </svg>;
}

function DrawingEditor({ t, initial = null, onDone, onClose }) {
  const [strokes, setStrokes] = useState(() => normalizeDrawingStrokes(initial?.strokes || []));
  const strokesRef = useRef(strokes);
  const [currentStroke, setCurrentStroke] = useState(null);
  const currentStrokeRef = useRef(null);
  const [tool, setTool] = useState('pen');
  const [color, setColor] = useState(DRAWING_COLORS[0].hex);
  const [size, setSize] = useState(6);
  const [moreColors, setMoreColors] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const undoRef = useRef([]);
  const redoRef = useRef([]);
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);
  const activePointerRef = useRef(null);
  const eraserSnapshotRef = useRef(null);
  const eraserChangedRef = useRef(false);
  const svgRef = useRef(null);
  const dialogRef = useRef(null);

  useEffect(() => { dialogRef.current?.focus?.(); }, []);

  function syncStrokes(next) { strokesRef.current = next; setStrokes(next); }
  function pushUndo(snapshot) {
    undoRef.current.push(snapshot);
    if (undoRef.current.length > 60) undoRef.current.shift();
    redoRef.current = [];
    setUndoCount(undoRef.current.length);
    setRedoCount(0);
  }
  function commit(next) {
    const previous = strokesRef.current;
    if (JSON.stringify(previous) === JSON.stringify(next)) return;
    pushUndo(previous);
    syncStrokes(next);
  }
  function pointFromEvent(event) {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return null;
    const x = Math.max(0, Math.min(DRAWING_VIEWBOX.width, ((event.clientX - rect.left) / rect.width) * DRAWING_VIEWBOX.width));
    const y = Math.max(0, Math.min(DRAWING_VIEWBOX.height, ((event.clientY - rect.top) / rect.height) * DRAWING_VIEWBOX.height));
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  }
  function startStroke(event) {
    if (event.button !== undefined && event.button !== 0) return;
    const point = pointFromEvent(event);
    if (!point) return;
    event.preventDefault();
    activePointerRef.current = event.pointerId;
    try { event.currentTarget.setPointerCapture?.(event.pointerId); } catch { /* pointer capture is best effort */ }
    if (tool === 'eraser') {
      eraserSnapshotRef.current = strokesRef.current;
      eraserChangedRef.current = false;
      const next = eraseDrawingStrokes(strokesRef.current, point[0], point[1], Math.max(24, size * 2.5)).strokes;
      if (next.length !== strokesRef.current.length) { eraserChangedRef.current = true; syncStrokes(next); }
      return;
    }
    const config = DRAWING_TOOLS.find(row => row.id === tool) || DRAWING_TOOLS[0];
    const stroke = { id: crypto.randomUUID(), tool, color, size: Math.round(size * config.widthScale * 10) / 10, points: [point] };
    currentStrokeRef.current = stroke;
    setCurrentStroke(stroke);
  }
  function moveStroke(event) {
    if (activePointerRef.current !== event.pointerId) return;
    const point = pointFromEvent(event);
    if (!point) return;
    event.preventDefault();
    if (tool === 'eraser') {
      const next = eraseDrawingStrokes(strokesRef.current, point[0], point[1], Math.max(24, size * 2.5)).strokes;
      if (next.length !== strokesRef.current.length) { eraserChangedRef.current = true; syncStrokes(next); }
      return;
    }
    const current = currentStrokeRef.current;
    if (!current) return;
    const last = current.points[current.points.length - 1];
    if (last && Math.hypot(point[0] - last[0], point[1] - last[1]) < 3) return;
    const next = { ...current, points: [...current.points, point].slice(-1500) };
    currentStrokeRef.current = next;
    setCurrentStroke(next);
  }
  function endStroke(event) {
    if (activePointerRef.current !== event.pointerId) return;
    activePointerRef.current = null;
    try { event.currentTarget.releasePointerCapture?.(event.pointerId); } catch { /* pointer capture is best effort */ }
    if (tool === 'eraser') {
      if (eraserChangedRef.current) {
        if (eraserSnapshotRef.current) pushUndo(eraserSnapshotRef.current);
        eraserChangedRef.current = false;
        eraserSnapshotRef.current = null;
      }
      return;
    }
    const current = currentStrokeRef.current;
    currentStrokeRef.current = null;
    setCurrentStroke(null);
    if (current && current.points.length) {
      pushUndo(strokesRef.current);
      syncStrokes([...strokesRef.current, current]);
    }
  }
  function undo() {
    const previous = undoRef.current.pop();
    if (!previous) return;
    redoRef.current.push(strokesRef.current);
    syncStrokes(previous);
    setUndoCount(undoRef.current.length);
    setRedoCount(redoRef.current.length);
  }
  function redo() {
    const next = redoRef.current.pop();
    if (!next) return;
    undoRef.current.push(strokesRef.current);
    syncStrokes(next);
    setUndoCount(undoRef.current.length);
    setRedoCount(redoRef.current.length);
  }
  function clearCanvas() { if (strokesRef.current.length) commit([]); }
  function handleKeyDown(event) {
    if (event.key === 'Escape') { event.preventDefault(); onClose(); return; }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo(); else undo();
    }
  }
  const palette = moreColors ? DRAWING_COLORS : DRAWING_COLORS.filter(row => row.primary);
  const gridLines = Array.from({ length: 19 }, (_, index) => (index + 1) * 50);
  const horizontalLines = Array.from({ length: 14 }, (_, index) => (index + 1) * 50);
  const overlay = <div className="notes-drawing-overlay" onKeyDown={handleKeyDown}>
    <div ref={dialogRef} tabIndex={-1} className="notes-drawing-dialog" role="dialog" aria-modal="true" aria-label={t('Drawing')}>
      <header className="notes-drawing-head">
        <button type="button" className="notes-icon-btn" aria-label={t('Close')} title={t('Close')} onClick={onClose}><X size={20} aria-hidden="true" /></button>
        <h2>{t('Drawing')}</h2>
        <div className="notes-drawing-history">
          <button type="button" className="notes-icon-btn" aria-label={t('Undo')} title={t('Undo')} disabled={!undoCount} onClick={undo}><Undo2 size={19} aria-hidden="true" /></button>
          <button type="button" className="notes-icon-btn" aria-label={t('Redo')} title={t('Redo')} disabled={!redoCount} onClick={redo}><Redo2 size={19} aria-hidden="true" /></button>
        </div>
        <ProductAction variant="primary" type="button" onClick={() => onDone(normalizeDrawingStrokes(strokesRef.current))}>{t('Done')}</ProductAction>
      </header>
      <div className="notes-drawing-toolbar" role="toolbar" aria-label={t('Drawing')}>
        {DRAWING_TOOLS.map(row => <button type="button" key={row.id} className="notes-drawing-tool" aria-label={t(row.label)} title={t(row.label)}
          aria-pressed={tool === row.id} onClick={() => setTool(row.id)}>
          {row.id === 'pen' ? <PenLine size={19} aria-hidden="true" /> : row.id === 'marker' ? <Brush size={19} aria-hidden="true" />
            : row.id === 'highlighter' ? <Highlighter size={19} aria-hidden="true" /> : <Eraser size={19} aria-hidden="true" />}
        </button>)}
        <span className="note-drawing-sep" aria-hidden="true" />
        <button type="button" className="notes-drawing-tool" aria-label={t('Grid')} title={t('Grid')} aria-pressed={showGrid} onClick={() => setShowGrid(open => !open)}><Grid3x3 size={19} aria-hidden="true" /></button>
        <button type="button" className="notes-drawing-tool" aria-label={t('Clear drawing')} title={t('Clear drawing')} disabled={!strokes.length} onClick={clearCanvas}><Trash2 size={19} aria-hidden="true" /></button>
      </div>
      <div className="notes-drawing-surface">
        <svg ref={svgRef} className="notes-drawing-canvas" viewBox={`0 0 ${DRAWING_VIEWBOX.width} ${DRAWING_VIEWBOX.height}`} preserveAspectRatio="none"
          onPointerDown={startStroke} onPointerMove={moveStroke} onPointerUp={endStroke} onPointerCancel={endStroke}>
          <rect className="note-drawing-paper" x="0" y="0" width={DRAWING_VIEWBOX.width} height={DRAWING_VIEWBOX.height} />
          {showGrid && <g className="note-drawing-grid" aria-hidden="true">
            {gridLines.map(x => <line key={'x' + x} x1={x} y1="0" x2={x} y2={DRAWING_VIEWBOX.height} />)}
            {horizontalLines.map(y => <line key={'y' + y} x1="0" y1={y} x2={DRAWING_VIEWBOX.width} y2={y} />)}
          </g>}
          {[...strokes, ...(currentStroke ? [currentStroke] : [])].map(stroke => <path key={stroke.id} d={drawingPath(stroke.points)} fill="none" stroke={stroke.color}
            strokeWidth={stroke.size} strokeOpacity={drawingToolOpacity(stroke.tool)} strokeLinecap="round" strokeLinejoin="round" />)}
        </svg>
      </div>
      <footer className="notes-drawing-footer">
        <div className="notes-drawing-palette" role="group" aria-label={t('Colour')}>
          {palette.map(row => <button type="button" key={row.id} className="notes-drawing-color" aria-label={t(row.label)} title={t(row.label)}
            aria-pressed={color === row.hex} onClick={() => setColor(row.hex)}><span style={{ backgroundColor: row.hex }} aria-hidden="true" /></button>)}
          <button type="button" className="notes-link-btn notes-drawing-more-colors" aria-expanded={moreColors} onClick={() => setMoreColors(open => !open)}>{t('More colors')}</button>
        </div>
        <label className="notes-drawing-size">
          <span>{t('Brush size')}</span>
          <input type="range" min="1" max="20" step="1" value={size} aria-label={t('Brush size')} onChange={event => setSize(Number(event.target.value))} />
        </label>
      </footer>
    </div>
  </div>;
  if (typeof document === 'undefined') return null;
  return createPortal(overlay, document.body);
}

function NoteImage({ attachment, filesClient, client, noteId, editable, onRemove, t }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setFailed(false);
    async function loadBlob() {
      if (noteId && typeof client?.embeddedMedia === 'function') {
        try {
          const result = await client.embeddedMedia(noteId, attachment.itemId);
          if (result?.blob) return result.blob;
          if (result && typeof result.arrayBuffer === 'function') return result;
        } catch { /* older servers or missing access fall back to direct file content */ }
      }
      const result = await filesClient.content(attachment.itemId);
      return result.blob;
    }
    loadBlob().then(blob => {
      if (!active) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [attachment.itemId, filesClient, client, noteId]);
  if (failed) return <div className="note-image-fallback"><ImageIcon size={16} aria-hidden="true" /><span dir="auto">{attachment.name}</span></div>;
  return <figure className="note-image">
    {url ? <img src={url} alt={attachment.name} /> : <div className="note-image-loading" aria-hidden="true" />}
    {editable && <button type="button" className="note-image-remove" onClick={onRemove} aria-label={`${t('Remove')} ${attachment.name}`} title={t('Remove')}><X size={16} aria-hidden="true" /></button>}
  </figure>;
}

function AttachmentChip({ attachment, editable, onRemove, t }) {
  return <span className="notes-chip notes-attachment-chip" title={attachment.name}>
    <FileText size={14} aria-hidden="true" />
    <span dir="auto">{attachment.name}</span>
    {editable && <button type="button" onClick={onRemove} aria-label={`${t('Remove')} ${attachment.name}`} title={t('Remove')}><X size={12} aria-hidden="true" /></button>}
  </span>;
}

function imageUploadError(t, code) {
  if (code === 'size') return t('Image is larger than {size} MB.', { size: Math.round(NOTE_IMAGE_MAX_BYTES / (1024 * 1024)) });
  if (code === 'empty') return t('Choose an image file.');
  if (code === 'type') return t('Choose a PNG, JPG or WebP image.');
  return t('File upload failed. Files storage may be unavailable.');
}

function NoteImageSourceDialog({ t, locale, open, onOpenChange, onChooseFiles, onPick, filesClient, atLimit = false }) {
  const uploadId = useId();
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  function changeOpen(next) {
    if (uploading) return;
    if (!next) { setFile(null); setError(''); }
    onOpenChange(next);
  }
  function chooseFile(event) {
    const next = event.target.files?.[0] || null;
    setFile(next);
    setError('');
    if (!next) return;
    const check = validateNoteImageUpload(next);
    if (!check.ok) setError(imageUploadError(t, check.error));
  }
  function chooseFiles() {
    if (uploading || atLimit) return;
    setError('');
    onChooseFiles();
  }
  async function upload(event) {
    event.preventDefault();
    if (uploading || atLimit) return;
    if (!file) { setError(t('Choose an image file.')); return; }
    const check = validateNoteImageUpload(file);
    if (!check.ok) { setError(imageUploadError(t, check.error)); return; }
    setUploading(true); setError('');
    try {
      const result = await filesClient.upload(file, { parentId: null });
      const itemId = result?.item?.id;
      if (!itemId) throw new Error('upload_failed');
      onPick({ id: itemId, name: result.item.name || file.name, mimeType: check.mimeType, size: check.size });
      setFile(null); setError('');
      onOpenChange(false);
    } catch (cause) {
      if (cause?.code === 'too_large') setError(imageUploadError(t, 'size'));
      else if (cause?.code === 'unsupported_type') setError(imageUploadError(t, 'type'));
      else if (cause?.code === 'empty_file') setError(imageUploadError(t, 'empty'));
      else setError(t('File upload failed. Files storage may be unavailable.'));
    } finally { setUploading(false); }
  }
  if (!open) return null;
  const maxMb = Math.round(NOTE_IMAGE_MAX_BYTES / (1024 * 1024));
  return <Dialog open onOpenChange={changeOpen}>
    <DialogContent lang={locale} className="notes-dialog note-image-dialog">
      <DialogHeader><DialogTitle>{t('Add image')}</DialogTitle><DialogDescription className="sr-only">{t('Add image')}</DialogDescription></DialogHeader>
      <div className="notes-dialog-body">
        <form className="note-image-upload" onSubmit={upload}>
          <label htmlFor={uploadId} className="note-image-upload-label">{t('Upload from computer')}</label>
          <input id={uploadId} type="file" className="note-image-upload-input" accept={NOTE_IMAGE_ACCEPT} disabled={uploading || atLimit}
            aria-label={t('Upload image')} onChange={chooseFile} />
          <p className="notes-muted" dir="auto">{file?.name || t('PNG, JPG or WebP up to {size} MB.', { size: maxMb })}</p>
          {atLimit && <p className="notes-muted" role="status">{t('You can add up to {count} images.', { count: NOTE_MAX_ATTACHMENTS })}</p>}
          {error && <p className="notes-error-text" role="alert">{error}</p>}
          <div className="note-image-source-actions">
            <ProductAction variant="primary" type="submit" busy={uploading} disabled={uploading || atLimit || !file}>
              {uploading ? t('Uploading…') : t('Upload image')}
            </ProductAction>
            <ProductAction variant="secondary" type="button" disabled={uploading || atLimit} onClick={chooseFiles}>{t('Choose from Files')}</ProductAction>
          </div>
        </form>
      </div>
      <DialogFooter className="notes-dialog-actions">
        <ProductAction variant="quiet" type="button" disabled={uploading} onClick={() => changeOpen(false)}>{t('Close')}</ProductAction>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function QuickCapture({ t, onNote, onList, onDrawing, onImage }) {
  return <div className="notes-quick-capture">
    <button type="button" className="notes-quick-open" onClick={onNote}>
      <span>{t('Take a note…')}</span>
    </button>
    <button type="button" className="notes-quick-icon" aria-label={t('New list')} title={t('New list')} onClick={onList}><CheckSquare size={24} aria-hidden="true" /></button>
    <button type="button" className="notes-quick-icon" aria-label={t('New note with drawing')} title={t('New note with drawing')} onClick={onDrawing}><PenLine size={24} aria-hidden="true" /></button>
    <button type="button" className="notes-quick-icon" aria-label={t('New note with image')} title={t('New note with image')} onClick={onImage}><ImageIcon size={24} aria-hidden="true" /></button>
  </div>;
}

function NoteCard({ card, locale, t, busy, section = 'others', moveCheckedToBottom, canReorder = false, dragging = false, dragOver = false, onOpen, onTogglePin, onSetColor, onSetTheme, onArchive, onDelete, onRestore, onDeleteForever, onDuplicate, onToggleCheck, onFilterLabel, onRemind, onCollaborator, onAddImage, onAddLabel, onAddDrawing, onToggleChecklist, onOpenEvent, onCardDragStart, onCardDragOver, onCardDrop, onCardDragEnd }) {
  const { note, detail, content, pinned, archived } = card;
  const trash = Boolean(card.trash);
  const editable = !trash && (detail ? detail.capabilities?.edit !== false : ['owner', 'editor'].includes(note.capability));
  const canTrash = !trash && (detail ? detail.capabilities?.trash === true : (!note.shared && ['owner', 'editor'].includes(note.capability)));
  const canRestore = trash && ['owner', 'editor'].includes(note.capability);
  const canDeleteForever = trash && canManageTrashedNote(note);
  const tags = trash ? [] : (content.tags || []);
  const rawChecklist = trash ? [] : (content.checklist || []);
  const checklist = moveCheckedToBottom ? sortCheckedToBottom(rawChecklist) : rawChecklist;
  const list = !trash && isListNote(content);
  const preview = trash ? { title: note.name || '', text: '' } : noteCardPreview(content);
  const title = preview.title || '';
  const now = Date.now();
  const reminder = !trash ? reminderState(content.reminderAt, now) : null;
  const reminderLabel = !trash && content.reminderAt ? formatReminder(content.reminderAt, locale) : '';
  const attachments = trash ? [] : (content.attachments || []);
  const drawings = trash ? [] : (content.drawings || []);
  const eventLink = trash ? null : noteEventLink(content);
  const trashLabel = trash ? trashRetentionLabel(card.trashedAt || note.trashedAt, now, t) : '';
  const trashExpired = trash ? Boolean(trashRetention(card.trashedAt || note.trashedAt, now)?.expired) : false;
  const theme = trash ? 'default' : normalizeNoteTheme(content.theme);
  function openCard(event) {
    if (trash) return;
    if (event.target.closest('button, a, input, select, textarea')) return;
    onOpen(note.id);
  }
  function dragStart(event) {
    if (!canReorder || !editable || busy || event.target.closest('button, a, input, select, textarea, [role="button"]')) {
      event.preventDefault();
      return;
    }
    onCardDragStart?.(card, section);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      try { event.dataTransfer.setData('text/plain', note.id); } catch { /* drag data is best effort */ }
    }
  }
  function dragOverCard(event) {
    if (!canReorder) return;
    const accepted = onCardDragOver?.(card, section) !== false;
    if (accepted) {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    }
  }
  function dropCard(event) {
    if (!canReorder) return;
    event.preventDefault();
    onCardDrop?.(card, section);
  }
  return <article className="notes-card" data-color={trash ? 'default' : normalizeNoteColor(content.color)} data-theme={theme}
    data-archived={archived || undefined} data-trash={trash || undefined} data-busy={busy || undefined} data-list={list || undefined}
    data-pinned={pinned || undefined} data-dragging={dragging || undefined} data-drag-over={dragOver || undefined}
    draggable={Boolean(canReorder && editable && !trash && !busy)}
    onDragStart={dragStart} onDragOver={dragOverCard} onDrop={dropCard} onDragEnd={() => onCardDragEnd?.()} onClick={openCard}>
    <div className="notes-card-main">
      {!trash && drawings.length > 0 && <div className="notes-card-drawings" data-drawings={drawings.length}>
        {drawings.slice(0, 4).map(drawing => <DrawingPreview key={drawing.id} drawing={drawing} label={t('Drawing')} />)}
        {drawings.length > 4 && <span className="notes-card-drawings-more">+{drawings.length - 4}</span>}
      </div>}
      {title && (trash
        ? <h3 className="notes-card-title" dir="auto">{title}</h3>
        : <button type="button" className="notes-card-title" onClick={event => { event.stopPropagation(); onOpen(note.id); }}><span dir="auto">{title}</span></button>)}
      {!list && preview.text && <p className="notes-card-text" data-heading={content.heading === 'h1' || content.heading === 'h2' ? content.heading : undefined} dir="auto">{preview.text}</p>}
      {!trash && checklist.length > 0 && <ul className="notes-card-checklist">
        {checklist.map(item => <li key={item.id} data-done={item.done || undefined} data-indent={item.indent || undefined}>
          <input type="checkbox" checked={Boolean(item.done)} disabled={!editable || busy} aria-label={item.text || t('List item')}
            onClick={event => event.stopPropagation()} onChange={event => onToggleCheck(card, item.id, event.target.checked)} />
          <span dir="auto">{item.text || '\u00a0'}</span>
        </li>)}
      </ul>}
      {(tags.length > 0 || reminderLabel || attachments.length > 0 || trashLabel || eventLink) && <div className="notes-card-chips">
        {trashLabel && <span className="notes-chip notes-trash-chip" data-expired={trashExpired || undefined}><Trash2 size={14} aria-hidden="true" />{trashLabel}</span>}
        {eventLink && <button type="button" className="notes-chip notes-event-chip" title={t('Open event')} onClick={event => { event.stopPropagation(); onOpenEvent?.(content); }}>
          <Calendar size={14} aria-hidden="true" />
          <span dir="auto">{eventLink.title || t('Linked event')}</span>
        </button>}
        {reminderLabel && <span className="notes-chip notes-reminder-chip" data-overdue={reminder?.overdue || undefined} data-reminder-status={reminder?.overdue ? 'overdue' : 'upcoming'}>
          {reminder?.overdue ? <BellRing size={14} aria-hidden="true" /> : <Bell size={14} aria-hidden="true" />}{reminderLabel}
        </span>}
        {attachments.map(file => <span key={file.itemId} className="notes-chip notes-attachment-chip" title={file.name}>
          {isImageFile(file) ? <ImageIcon size={14} aria-hidden="true" /> : <FileText size={14} aria-hidden="true" />}
          <span dir="auto">{file.name}</span>
        </span>)}
        {tags.map(tag => <button key={tag} type="button" className="notes-chip notes-label-chip" onClick={event => { event.stopPropagation(); onFilterLabel(tag); }}>
          <span dir="auto">{tag}</span>
        </button>)}
      </div>}
    </div>
    <footer className="notes-card-footer" onClick={event => event.stopPropagation()}>
      <div className="notes-card-actions">
        {trash ? <>
          {canRestore && <button type="button" className="notes-card-icon" aria-label={t('Restore')} title={t('Restore')} disabled={busy} onClick={() => onRestore(card)}><ArchiveRestore size={18} aria-hidden="true" /></button>}
          {canDeleteForever && <button type="button" className="notes-card-icon" aria-label={t('Delete forever')} title={t('Delete forever')} disabled={busy} onClick={() => onDeleteForever(card)}><Trash2 size={18} aria-hidden="true" /></button>}
        </> : <>
          <NoteColorMenu value={content.color} theme={content.theme} disabled={!editable || busy} onChange={color => onSetColor(card, color)}
            onChangeTheme={nextTheme => onSetTheme(card, nextTheme)} t={t} />
          <CardReminderMenu t={t} reminderAt={content.reminderAt} disabled={!editable || busy} onSave={iso => onRemind(card, iso)} onDelete={() => onRemind(card, null)} />
          <button type="button" className="notes-card-icon" aria-label={t('Collaborator')} title={t('Collaborator')} disabled={busy} onClick={() => onCollaborator(card)}><UserPlus size={18} aria-hidden="true" /></button>
          <button type="button" className="notes-card-icon" aria-label={t('Add image')} title={t('Add image')} disabled={!editable || busy} onClick={() => onAddImage(card)}><ImageIcon size={18} aria-hidden="true" /></button>
          <button type="button" className="notes-card-icon" aria-label={t(archived ? 'Unarchive' : 'Archive')} title={t(archived ? 'Unarchive' : 'Archive')}
            disabled={!editable || busy} onClick={() => onArchive(card)}>{archived ? <ArchiveRestore size={18} aria-hidden="true" /> : <Archive size={18} aria-hidden="true" />}</button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><button type="button" className="notes-card-icon" aria-label={t('More')} title={t('More')} disabled={busy}><MoreVertical size={18} aria-hidden="true" /></button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="files-action-menu notes-more-menu">
              <DropdownMenuItem disabled={!editable || busy} onSelect={() => onAddLabel(card)}><Tag size={16} aria-hidden="true" />{t('Add label')}</DropdownMenuItem>
              <DropdownMenuItem disabled={!editable || busy} onSelect={() => onAddDrawing(card)}><PenLine size={16} aria-hidden="true" />{t('Add drawing')}</DropdownMenuItem>
              <DropdownMenuItem disabled={!editable || busy} onSelect={() => onDuplicate(card)}><Copy size={16} aria-hidden="true" />{t('Make a copy')}</DropdownMenuItem>
              <DropdownMenuItem disabled={!editable || busy} onSelect={() => onToggleChecklist(card)}><CheckSquare size={16} aria-hidden="true" />{t(list ? 'Hide tick boxes' : 'Show tick boxes')}</DropdownMenuItem>
              {canTrash && <><DropdownMenuSeparator /><DropdownMenuItem disabled={busy} onSelect={() => onDelete(card)}><Trash2 size={16} aria-hidden="true" />{t('Delete note')}</DropdownMenuItem></>}
            </DropdownMenuContent>
          </DropdownMenu>
        </>}
      </div>
    </footer>
    {!trash && <div className="notes-card-pin-wrap" onClick={event => event.stopPropagation()}>
      <button type="button" className="notes-card-icon notes-card-pin" aria-label={t(pinned ? 'Unpin' : 'Pin')} title={t(pinned ? 'Unpin' : 'Pin')} aria-pressed={pinned || undefined}
        disabled={!editable || busy} onClick={() => onTogglePin(card)}><Pin size={18} fill={pinned ? 'currentColor' : 'none'} aria-hidden="true" /></button>
    </div>}
  </article>;
}

function CardReminderMenu({ t, reminderAt, disabled, onSave, onDelete }) {
  const [open, setOpen] = useState(false);
  return <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger asChild>
      <button type="button" className="notes-card-icon" aria-label={t('Remind me')} title={t('Remind me')} disabled={disabled}><Bell size={18} aria-hidden="true" /></button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content className="notes-popover notes-reminder-popover" align="start" side="top" sideOffset={8} collisionPadding={12}>
        <ReminderPicker t={t} reminderAt={reminderAt}
          onSave={iso => { setOpen(false); onSave(iso); }}
          onDelete={() => { setOpen(false); onDelete(); }} />
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}

function NoteCardMasonry({ cards, layout, ...handlers }) {
  const containerRef = useRef(null);
  const [columnCount, setColumnCount] = useState(1);
  useEffect(() => {
    const node = containerRef.current;
    if (!node || layout === 'list') { setColumnCount(1); return undefined; }
    const measure = () => {
      const width = node.clientWidth || 0;
      setColumnCount(Math.max(1, Math.min(12, Math.floor((width + 16) / (240 + 16)))));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [layout]);
  const columns = useMemo(() => {
    if (layout === 'list') return [cards];
    const count = Math.max(1, columnCount);
    const buckets = Array.from({ length: count }, () => []);
    cards.forEach((card, index) => { buckets[index % count].push(card); });
    return buckets.filter(bucket => bucket.length > 0);
  }, [cards, columnCount, layout]);
  return <div ref={containerRef} className="notes-card-masonry" data-layout={layout}>
    {columns.map((column, index) => <div className="notes-card-column" key={index}>
      {column.map(card => <NoteCard key={card.note.id} card={card} t={handlers.t} locale={handlers.locale} busy={handlers.busyId === card.note.id}
        section={handlers.section} canReorder={handlers.canReorder} dragging={handlers.draggingId === card.note.id} dragOver={handlers.dragOverId === card.note.id}
        moveCheckedToBottom={handlers.moveCheckedToBottom} onOpen={handlers.onOpen} onTogglePin={handlers.onTogglePin} onSetColor={handlers.onSetColor}
        onSetTheme={handlers.onSetTheme} onArchive={handlers.onArchive} onDelete={handlers.onDelete} onRestore={handlers.onRestore}
        onDeleteForever={handlers.onDeleteForever} onDuplicate={handlers.onDuplicate} onToggleCheck={handlers.onToggleCheck}
        onFilterLabel={handlers.onFilterLabel} onRemind={handlers.onRemind} onCollaborator={handlers.onCollaborator} onAddImage={handlers.onAddImage}
        onAddLabel={handlers.onAddLabel} onAddDrawing={handlers.onAddDrawing} onToggleChecklist={handlers.onToggleChecklist}
        onOpenEvent={handlers.onOpenEvent}
        onCardDragStart={handlers.onCardDragStart} onCardDragOver={handlers.onCardDragOver} onCardDrop={handlers.onCardDrop} onCardDragEnd={handlers.onCardDragEnd} />)}
    </div>)}
  </div>;
}

function ReminderPicker({ t, reminderAt, onSave, onDelete }) {
  const initial = reminderAt ? toDateTimeLocal(reminderAt).split('T') : ['', ''];
  const [mode, setMode] = useState('quick');
  const [date, setDate] = useState(initial[0] || toDateTimeLocal(new Date().toISOString()).split('T')[0]);
  const [time, setTime] = useState(initial[1] || '08:00');
  const [error, setError] = useState('');
  function quick(id) {
    const iso = reminderPreset(id, new Date());
    if (iso) onSave(iso);
  }
  function applyTimePreset(hour) {
    setTime(`${String(hour).padStart(2, '0')}:00`);
    setError('');
  }
  function save(event) {
    event.preventDefault();
    const iso = date ? fromDateTimeLocal(`${date}T${time || '08:00'}`) : null;
    if (!iso) { setError(t('Select date and time')); return; }
    onSave(iso);
  }
  if (mode === 'quick') return <div className="notes-reminder-picker notes-reminder-quick">
    <h3 className="notes-reminder-heading">{t('Remind me later')}</h3>
    <div className="notes-reminder-quick-list" role="menu">
      {REMINDER_QUICK_PRESETS.map(preset => <button key={preset.id} type="button" role="menuitem" className="notes-reminder-quick-item" onClick={() => quick(preset.id)}>{t(preset.label)}</button>)}
      <span className="notes-reminder-sep" role="separator" />
      <button type="button" role="menuitem" className="notes-reminder-quick-item" onClick={() => setMode('custom')}>{t('Select date and time')}</button>
    </div>
    {reminderAt && <button type="button" className="notes-link-btn notes-reminder-delete" onClick={onDelete}><X size={14} aria-hidden="true" />{t('Delete reminder')}</button>}
  </div>;
  return <form className="notes-reminder-picker notes-reminder-custom" onSubmit={save}>
    <h3 className="notes-reminder-heading">{t('Select date and time')}</h3>
    <div className="notes-reminder-fields">
      <input type="date" className="v-field" value={date} aria-label={t('Date')} onChange={event => { setDate(event.target.value); setError(''); }} />
      <input type="time" className="v-field" value={time} aria-label={t('Time')} onChange={event => { setTime(event.target.value); setError(''); }} />
    </div>
    <div className="notes-reminder-presets">
      {REMINDER_PRESETS.map(preset => <button key={preset.id} type="button" className="notes-preset-chip" onClick={() => applyTimePreset(preset.hour)}>{t(preset.label)}</button>)}
    </div>
    {error && <p className="notes-popover-error" role="alert">{error}</p>}
    <div className="notes-popover-actions">
      <button type="button" className="notes-link-btn" onClick={() => setMode('quick')}>{t('Back')}</button>
      {reminderAt && <button type="button" className="notes-link-btn" onClick={onDelete}><X size={14} aria-hidden="true" />{t('Delete reminder')}</button>}
      <button type="submit" className="notes-primary-btn">{t('Save')}</button>
    </div>
  </form>;
}

function LabelNoteDialog({ t, locale, labels, selected, onToggle, onCreate, onClose }) {
  const [newLabel, setNewLabel] = useState('');
  const options = useMemo(() => Array.from(new Set([...labels, ...selected])).sort((a, b) => a.localeCompare(b)), [labels, selected]);
  function create(event) {
    event.preventDefault();
    const name = newLabel.trim().slice(0, 40).trim();
    if (!name) return;
    onCreate(name);
    setNewLabel('');
  }
  return <Dialog open onOpenChange={next => { if (!next) onClose(); }}>
    <DialogContent lang={locale} className="notes-dialog notes-label-dialog">
      <DialogHeader><DialogTitle>{t('Label note')}</DialogTitle><DialogDescription className="sr-only">{t('Label note')}</DialogDescription></DialogHeader>
      <div className="notes-dialog-body">
        <div className="notes-label-options">
          {options.map(label => <label key={label} className="notes-check">
            <input type="checkbox" checked={selected.includes(label)} onChange={() => onToggle(label)} />
            <span dir="auto">{label}</span>
          </label>)}
        </div>
        <form className="notes-label-create" onSubmit={create}>
          <input className="v-field" value={newLabel} maxLength={40} onChange={event => setNewLabel(event.target.value)}
            placeholder={t('Create new label')} aria-label={t('Create new label')} />
          <ProductAction variant="secondary" type="submit" disabled={!newLabel.trim()}>{t('Create')}</ProductAction>
        </form>
      </div>
      <DialogFooter className="notes-dialog-actions">
        <ProductAction variant="primary" type="button" onClick={onClose}>{t('Done')}</ProductAction>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function EditLabelsDialog({ t, locale, labels, onRename, onDelete, onCreate, onClose }) {
  const [editing, setEditing] = useState(null);
  const [editDraft, setEditDraft] = useState('');
  const [deleting, setDeleting] = useState(null);
  const [newLabel, setNewLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(task) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const result = await task();
      if (result?.failed) setError(t('Note could not be updated.'));
    } catch { setError(t('Note could not be updated.')); }
    finally { setBusy(false); }
  }
  async function submitRename(event) {
    event.preventDefault();
    const next = editDraft.trim().slice(0, 40).trim();
    const previous = editing;
    if (!next || !previous) { setEditing(null); return; }
    if (next === previous) { setEditing(null); return; }
    await run(() => onRename(previous, next));
    setEditing(null);
  }
  async function submitCreate(event) {
    event.preventDefault();
    const name = newLabel.trim().slice(0, 40).trim();
    if (!name || labels.includes(name)) return;
    await run(() => onCreate(name));
    setNewLabel('');
  }
  return <Dialog open onOpenChange={next => { if (!next && !busy) onClose(); }}>
    <DialogContent lang={locale} className="notes-dialog notes-edit-labels-dialog">
      <DialogHeader><DialogTitle>{t('Edit labels')}</DialogTitle><DialogDescription className="sr-only">{t('Edit labels')}</DialogDescription></DialogHeader>
      <div className="notes-dialog-body">
        <form className="notes-label-create" onSubmit={submitCreate}>
          <input className="v-field" value={newLabel} maxLength={40} disabled={busy} onChange={event => setNewLabel(event.target.value)}
            placeholder={t('Create new label')} aria-label={t('Create new label')} />
          <ProductAction variant="secondary" type="submit" disabled={busy || !newLabel.trim() || labels.includes(newLabel.trim())}>{t('Create')}</ProductAction>
        </form>
        {labels.length === 0 ? <p className="notes-muted">{t('No labels yet')}</p> : <ul className="notes-label-rows">
          {labels.map(label => <li key={label} className="notes-label-row">
            {editing === label ? <form className="notes-label-rename" onSubmit={submitRename}>
              <input className="v-field" value={editDraft} maxLength={40} autoFocus disabled={busy} aria-label={t('Rename label')} onChange={event => setEditDraft(event.target.value)} />
              <button type="submit" className="notes-link-btn" disabled={busy}>{t('Done')}</button>
              <button type="button" className="notes-link-btn" disabled={busy} onClick={() => setEditing(null)}>{t('Cancel')}</button>
            </form> : deleting === label ? <div className="notes-label-confirm">
              <span dir="auto">{label}</span>
              <button type="button" className="notes-danger-btn" disabled={busy} onClick={() => void run(() => onDelete(label)).then(() => setDeleting(null))}>{t('Delete')}</button>
              <button type="button" className="notes-link-btn" disabled={busy} onClick={() => setDeleting(null)}>{t('Cancel')}</button>
            </div> : <>
              <span className="notes-label-name" dir="auto">{label}</span>
              <button type="button" className="notes-icon-btn" aria-label={t('Rename label')} title={t('Rename label')} disabled={busy}
                onClick={() => { setEditing(label); setEditDraft(label); setDeleting(null); }}><Pencil size={16} aria-hidden="true" /></button>
              <button type="button" className="notes-icon-btn" aria-label={t('Delete label')} title={t('Delete label')} disabled={busy}
                onClick={() => { setDeleting(label); setEditing(null); }}><Trash2 size={16} aria-hidden="true" /></button>
            </>}
          </li>)}
        </ul>}
        {error && <p className="notes-error-text" role="alert">{error}</p>}
      </div>
      <DialogFooter className="notes-dialog-actions">
        <ProductAction variant="primary" type="button" disabled={busy} onClick={onClose}>{t('Done')}</ProductAction>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function NotesSettingsDialog({ t, locale, settings, onChange, darkMode, darkPending, darkStatus, canToggleDark, onToggleDark, notificationsSupported, notificationPermission, onEnableNotifications, onClose }) {
  const [draft, setDraft] = useState(settings);
  return <Dialog open onOpenChange={next => { if (!next) onClose(); }}>
    <DialogContent lang={locale} className="notes-dialog notes-settings-dialog">
      <DialogHeader><DialogTitle>{t('Settings')}</DialogTitle><DialogDescription className="sr-only">{t('Settings')}</DialogDescription></DialogHeader>
      <div className="notes-dialog-body">
        <fieldset className="notes-settings-group">
          <legend>{t('Notes and lists')}</legend>
          <label className="notes-check">
            <input type="checkbox" checked={draft.addNewItemsToBottom} onChange={event => setDraft({ ...draft, addNewItemsToBottom: event.target.checked })} />
            <span>{t('Add new items to the bottom')}</span>
          </label>
          <label className="notes-check">
            <input type="checkbox" checked={draft.moveCheckedToBottom} onChange={event => setDraft({ ...draft, moveCheckedToBottom: event.target.checked })} />
            <span>{t('Move ticked items to bottom')}</span>
          </label>
        </fieldset>
        <div className="notes-settings-group">
          <label className="notes-check">
            <input type="checkbox" checked={darkMode} disabled={!canToggleDark || darkPending} onChange={event => onToggleDark(event.target.checked)} />
            <span>{t('Enable dark theme')}</span>
          </label>
          {darkPending && <p className="notes-muted" role="status">{t('Saving…')}</p>}
          {darkStatus === 'saved' && <p className="notes-muted" role="status">{t('Preferences saved')}</p>}
          {darkStatus && darkStatus !== 'saved' && !darkPending && <p className="notes-error-text" role="alert">{t('Preferences could not be saved.')}</p>}
        </div>
        <div className="notes-settings-group">
          <span className="notes-settings-label">{t('Notifications')}</span>
          <p className="notes-muted">{t('Reminders are delivered while this tab is open.')}</p>
          {!notificationsSupported ? <p className="notes-muted">{t('Browser notifications are not supported.')}</p>
            : notificationPermission === 'granted' ? <p className="notes-muted" role="status">{t('Notifications enabled')}</p>
            : notificationPermission === 'denied' ? <p className="notes-muted">{t('Notifications blocked in this browser.')}</p>
            : <ProductAction variant="secondary" type="button" onClick={() => void onEnableNotifications()}>{t('Enable notifications')}</ProductAction>}
        </div>
      </div>
      <DialogFooter className="notes-dialog-actions">
        <ProductAction variant="quiet" type="button" onClick={onClose}>{t('Cancel')}</ProductAction>
        <ProductAction variant="primary" type="button" onClick={() => { onChange(draft); onClose(); }}>{t('Save')}</ProductAction>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function VersionHistoryDialog({ t, locale, client, itemId, title, onClose }) {
  const query = useQuery({ queryKey: ['apps-revisions', itemId], enabled: Boolean(itemId), retry: false, queryFn: ({ signal }) => client.revisions(itemId, signal) });
  const versions = query.data?.versions || [];
  function download(version) {
    const normalized = normalizeNote(version.content || {}, '');
    const name = (noteDisplayTitle(normalized) || title || 'note').trim() || 'note';
    downloadBlob(new Blob([notePlainText(normalized)], { type: 'text/plain;charset=utf-8' }), `${name} (version ${version.revision}).txt`);
  }
  return <Dialog open onOpenChange={next => { if (!next) onClose(); }}>
    <DialogContent lang={locale} className="notes-dialog notes-history-dialog">
      <DialogHeader><DialogTitle>{t('Version history')}</DialogTitle><DialogDescription className="sr-only">{t('Version history')}</DialogDescription></DialogHeader>
      <div className="notes-dialog-body">
        {query.isPending && <WorkspaceSkeleton label={t('Loading…')} variant="compact" rows={3} />}
        {query.isError && <p className="notes-error-text" role="alert">{t('Version history could not be loaded.')}</p>}
        {!query.isPending && !query.isError && (versions.length === 0 ? <p className="notes-muted">{t('No versions yet.')}</p> : <ol className="notes-history-list">
          {versions.map(version => <li key={version.revision} className="notes-history-row">
            <div>
              <strong>{t('Version {number}', { number: version.revision })}</strong>
              <span>{formatWhen(version.createdAt, locale)}</span>
            </div>
            {version.current ? <span className="notes-current">{t('Current')}</span> : <button type="button" className="notes-link-btn" onClick={() => download(version)}><Download size={15} aria-hidden="true" />{t('Download')}</button>}
          </li>)}
        </ol>)}
      </div>
      <DialogFooter className="notes-dialog-actions">
        <ProductAction variant="primary" type="button" onClick={onClose}>{t('Done')}</ProductAction>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function CollaboratorDialog({ t, locale, itemId, canShare, filesClient, client, onClose }) {
  const queryClient = useQueryClient();
  const queryKey = ['notes-shares', itemId];
  const query = useQuery({ queryKey, enabled: Boolean(itemId && canShare), retry: false, queryFn: ({ signal }) => filesClient.shares(itemId, signal) });
  const shares = (query.data?.shares || []).filter(share => !share.viaLink && !share.inherited);
  const [email, setEmail] = useState('');
  const [directorySearch, setDirectorySearch] = useState('');
  const deferredDirectorySearch = useDeferredValue(directorySearch);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const directoryAvailable = typeof client?.workspaceDirectory === 'function';
  const directoryQuery = useQuery({
    queryKey: ['notes-directory', itemId, deferredDirectorySearch.trim()],
    enabled: Boolean(itemId && canShare && directoryAvailable), retry: false, staleTime: 30_000,
    queryFn: ({ signal }) => client.workspaceDirectory(deferredDirectorySearch.trim(), signal),
  });
  const directoryMembers = useMemo(() => {
    const raw = directoryQuery.data;
    const list = Array.isArray(raw) ? raw : (raw?.members || raw?.items || raw?.people || raw?.results || raw?.contacts || []);
    const existing = new Set(shares.map(share => String(share.recipientEmail || '').toLowerCase()));
    const seen = new Set();
    const members = [];
    for (const member of Array.isArray(list) ? list : []) {
      if (!member || typeof member !== 'object') continue;
      const memberEmail = String(member.email || member.recipientEmail || '').trim();
      if (!memberEmail) continue;
      const key = memberEmail.toLowerCase();
      if (existing.has(key) || seen.has(key)) continue;
      seen.add(key);
      members.push({ email: memberEmail, name: String(member.displayName || member.name || member.display_name || '').trim() });
      if (members.length >= 8) break;
    }
    return members;
  }, [directoryQuery.data, shares]);
  async function addEmail(raw) {
    const value = String(raw || '').trim();
    if (!value || busy) return;
    setBusy(true); setError(''); setStatus('');
    try {
      await filesClient.addShare(itemId, value, 'editor');
      setEmail(''); setStatus(t('Access updated')); await queryClient.invalidateQueries({ queryKey });
    } catch (cause) {
      setError(cause?.status === 403 ? t('Only the owner can add collaborators.') : (cause?.message || t('Share failed')));
    } finally { setBusy(false); }
  }
  function add(event) {
    event.preventDefault();
    void addEmail(email);
  }
  async function remove(share) {
    if (busy) return;
    setBusy(true); setError(''); setStatus('');
    try {
      await filesClient.revokeShare(itemId, share.id);
      setStatus(t('Access removed')); await queryClient.invalidateQueries({ queryKey });
    } catch (cause) { setError(cause?.message || t('Share failed')); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={next => { if (!next && !busy) onClose(); }}>
    <DialogContent lang={locale} className="notes-dialog notes-collaborator-dialog">
      <DialogHeader><DialogTitle>{t('Add collaborator')}</DialogTitle><DialogDescription className="sr-only">{t('Add collaborator')}</DialogDescription></DialogHeader>
      <div className="notes-dialog-body">
        {!canShare ? <p className="notes-muted">{t('Only the owner can add collaborators.')}</p> : <>
          {query.isPending && <WorkspaceSkeleton label={t('Loading…')} variant="compact" rows={2} />}
          {query.isError && <p className="notes-error-text" role="alert">{t('Share failed')}</p>}
          {!query.isPending && !query.isError && (shares.length === 0 ? <p className="notes-muted">{t('No one else has access yet.')}</p> : <ul className="notes-collaborator-list">
            {shares.map(share => <li key={share.id}>
              <div><strong dir="auto">{share.recipientEmail}</strong><span>{t('Can edit')}</span></div>
              <button type="button" className="notes-link-btn" disabled={busy} onClick={() => void remove(share)}>{t('Remove')}</button>
            </li>)}
          </ul>)}
          {directoryAvailable && <div className="notes-collaborator-directory">
            <label htmlFor="notes-collaborator-search">{t('Search workspace members')}</label>
            <input id="notes-collaborator-search" type="search" className="v-field" value={directorySearch} disabled={busy}
              placeholder={t('Search workspace members')} onChange={event => setDirectorySearch(event.target.value)} />
            {directoryQuery.isFetching && <p className="notes-muted" role="status">{t('Loading…')}</p>}
            {directoryQuery.isError && <p className="notes-muted" role="status">{t('Workspace member suggestions are unavailable.')}</p>}
            {!directoryQuery.isPending && !directoryQuery.isError && directoryMembers.length === 0 && <p className="notes-muted">{t('No matching people')}</p>}
            {directoryMembers.length > 0 && <ul className="notes-collaborator-suggestions">
              {directoryMembers.map(member => <li key={member.email}>
                <button type="button" disabled={busy} onClick={() => void addEmail(member.email)}>
                  <span className="notes-collaborator-suggestion-name" dir="auto">{member.name || member.email}</span>
                  {member.name && <span className="notes-collaborator-suggestion-email" dir="auto">{member.email}</span>}
                </button>
              </li>)}
            </ul>}
          </div>}
          <form className="notes-collaborator-form" onSubmit={add}>
            <label htmlFor="notes-collaborator-email">{t('Add people')}</label>
            <div className="notes-collaborator-row">
              <input id="notes-collaborator-email" type="email" className="v-field" value={email} disabled={busy} placeholder={t('Email address')}
                onChange={event => setEmail(event.target.value)} required />
              <ProductAction variant="secondary" type="submit" busy={busy} disabled={!email.trim()}>{t('Add')}</ProductAction>
            </div>
          </form>
          {status && <p className="notes-muted" role="status">{status}</p>}
          {error && <p className="notes-error-text" role="alert">{error}</p>}
        </>}
      </div>
      <DialogFooter className="notes-dialog-actions">
        <ProductAction variant="primary" type="button" disabled={busy} onClick={onClose}>{t('Done')}</ProductAction>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function NoteEditor({ itemId, draftContent = null, inline = false, startDrawing = false, locale, t, client, filesClient, queryRoot, workspaceId, accountId, labels = [], settings, onClose, onOpenItem, onChanged, onOpenDocument, onOpenEvent }) {
  const isDraft = !itemId;
  const { query, queryClient } = useNativeItem(client, queryRoot, itemId || '');
  const [content, setContent] = useState(() => (isDraft ? normalizeNote(draftContent || {}, '') : null));
  const contentRef = useRef(content);
  const activeIdRef = useRef(itemId || null);
  const revisionRef = useRef(1);
  const fileNameRef = useRef(query.data?.item?.name || '');
  const lastSavedRef = useRef('');
  const loadedRef = useRef(isDraft);
  const savingRef = useRef(false);
  const editorRef = useRef(null);
  const cardRef = useRef(null);
  const pendingFocusRef = useRef(null);
  const [capabilities, setCapabilities] = useState(null);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [message, setMessage] = useState('');
  const [dialogOpen, setDialogOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [formatOpen, setFormatOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [filesPickerOpen, setFilesPickerOpen] = useState(false);
  const [labelDialogOpen, setLabelDialogOpen] = useState(false);
  const [historyTarget, setHistoryTarget] = useState(null);
  const [collabTarget, setCollabTarget] = useState(null);
  const [snack, setSnack] = useState(null);
  const [drawingEditor, setDrawingEditor] = useState(() => (startDrawing ? { index: null, drawing: null } : null));

  useEffect(() => {
    if (isDraft || !query.data || loadedRef.current) return;
    loadedRef.current = true;
    const next = normalizeNote(query.data.content, query.data.item?.name || '');
    next.pinned = Boolean(query.data.item?.starred || next.pinned);
    contentRef.current = next;
    setContent(next);
    setCapabilities(query.data.capabilities || null);
    setUpdatedAt(query.data.updatedAt || null);
    revisionRef.current = query.data.revision;
    fileNameRef.current = query.data.item?.name || '';
    lastSavedRef.current = JSON.stringify(next);
  }, [isDraft, query.data]);

  useEffect(() => {
    if (!isDraft || lastSavedRef.current || !contentRef.current) return;
    lastSavedRef.current = JSON.stringify(contentRef.current);
    revisionRef.current = 1;
  }, [isDraft]);

  useEffect(() => {
    if (!content || !activeIdRef.current) return undefined;
    const json = JSON.stringify(content);
    if (json === lastSavedRef.current) return undefined;
    const timer = setTimeout(() => { void saveNow(content); }, 800);
    return () => clearTimeout(timer);
  }, [content]);

  useEffect(() => {
    const id = pendingFocusRef.current;
    if (!id) return;
    pendingFocusRef.current = null;
    const input = cardRef.current?.querySelector(`[data-item-id="${id}"]`);
    if (input) { input.focus(); input.setSelectionRange?.(input.value.length, input.value.length); }
  }, [content]);

  useEffect(() => {
    if (!isDraft || !dialogOpen) return undefined;
    const frame = requestAnimationFrame(() => {
      if (contentRef.current && isListNote(contentRef.current)) {
        cardRef.current?.querySelector('.note-list-input')?.focus();
      } else editorRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [isDraft, dialogOpen]);

  async function saveNow(explicit = null) {
    const next = explicit || contentRef.current;
    const id = activeIdRef.current;
    if (!next || !id || savingRef.current) return null;
    const json = JSON.stringify(next);
    if (json === lastSavedRef.current) return { id, revision: revisionRef.current };
    savingRef.current = true;
    try {
      const result = await client.save(id, notePayload(next), revisionRef.current);
      revisionRef.current = result.revision;
      lastSavedRef.current = json;
      setUpdatedAt(result.updatedAt || new Date().toISOString());
      queryClient.setQueryData([...queryRoot, 'apps', 'item', id], result);
      return { id, revision: result.revision };
    } catch (cause) {
      setMessage(cause?.code === 'revision_conflict' ? t('This note changed elsewhere. Reload before saving again.') : t('Could not save. Your changes remain in this tab.'));
      return null;
    } finally { savingRef.current = false; }
  }

  async function flushSave() {
    for (let attempt = 0; attempt < 60; attempt += 1) {
      if (savingRef.current) { await new Promise(resolve => setTimeout(resolve, 120)); continue; }
      const current = contentRef.current;
      if (!activeIdRef.current || !current) return { id: activeIdRef.current, revision: revisionRef.current };
      if (JSON.stringify(current) === lastSavedRef.current) return { id: activeIdRef.current, revision: revisionRef.current };
      const saved = await saveNow(current);
      if (saved && JSON.stringify(contentRef.current) === lastSavedRef.current) return saved;
      if (saved) continue;
      if (!savingRef.current) return null;
    }
    return null;
  }

  async function ensureSaved() {
    const current = contentRef.current;
    if (!current) return null;
    if (activeIdRef.current) return flushSave();
    if (noteIsEmpty(current) || savingRef.current) return null;
    savingRef.current = true;
    try {
      const fileName = noteFileName(current);
      const result = await client.appCreate('notes', fileName, notePayload(current));
      activeIdRef.current = result.item.id;
      revisionRef.current = result.revision;
      fileNameRef.current = result.item?.name || fileName;
      lastSavedRef.current = JSON.stringify(current);
      setCapabilities(result.capabilities || null);
      setUpdatedAt(result.updatedAt || new Date().toISOString());
      queryClient.setQueryData([...queryRoot, 'apps', 'item', result.item.id], result);
      return { id: result.item.id, revision: result.revision };
    } catch {
      setMessage(t('Note could not be created.'));
      return null;
    } finally { savingRef.current = false; }
  }

  async function openAfterSave(open) {
    if (busy) return;
    if (editable) {
      const saved = await ensureSaved();
      if (!saved || JSON.stringify(contentRef.current) !== lastSavedRef.current) return;
    }
    open();
  }

  function update(patch) {
    const next = { ...contentRef.current, ...patch };
    contentRef.current = next;
    setContent(next);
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
  async function toggleEditorPin() {
    if (busy) return;
    const next = !contentRef.current.pinned;
    update({ pinned: next });
    const id = activeIdRef.current;
    if (!id) return;
    setBusy(true);
    try {
      await filesClient.star(id, next);
      setUpdatedAt(new Date().toISOString());
    } catch { setMessage(t('Pin could not be updated.')); }
    finally { setBusy(false); }
  }

  async function renameTitle() {
    const id = activeIdRef.current;
    if (!id) return;
    const title = String(contentRef.current.title || '').trim().slice(0, 180);
    if (!title || title === fileNameRef.current) return;
    try {
      const result = await client.renameItem(id, title);
      fileNameRef.current = result.item?.name || title;
      queryClient.setQueryData([...queryRoot, 'apps', 'item', id], result);
    } catch { setMessage(t('Rename failed')); }
  }

  async function requestClose() {
    const current = contentRef.current;
    if (!activeIdRef.current) {
      if (current && !noteIsEmpty(current)) {
        const created = await ensureSaved();
        if (!created) return;
      }
      setDialogOpen(false);
      onClose();
      return;
    }
    if (current && JSON.stringify(current) !== lastSavedRef.current) {
      const saved = await flushSave();
      if (!saved) return;
    }
    setDialogOpen(false);
    onClose();
  }

  function focusFirstListItem() {
    cardRef.current?.querySelector('.note-list-input')?.focus();
  }

  function toggleTag(tag) {
    const current = contentRef.current.tags || [];
    const next = current.includes(tag) ? current.filter(row => row !== tag) : [...current, tag].slice(0, 30);
    update({ tags: next });
  }
  function createTag(name) {
    const tag = String(name || '').trim().slice(0, 40).trim();
    if (!tag) return;
    const current = contentRef.current.tags || [];
    if (!current.includes(tag) && current.length < 30) update({ tags: [...current, tag] });
  }
  function convertCheckboxes() {
    const current = contentRef.current;
    update(isListNote(current) ? checklistToNote(current) : noteToChecklist(current));
  }
  function openDrawing(index = null) {
    if (!editable) return;
    const drawing = index === null ? null : (contentRef.current.drawings || [])[index] || null;
    setDrawingEditor({ index, drawing });
  }
  function saveDrawing(strokes) {
    if (!drawingEditor) return;
    const normalized = normalizeDrawingStrokes(strokes);
    const drawings = [...(contentRef.current.drawings || [])];
    if (drawingEditor.index === null) {
      if (normalized.length) drawings.push(createNoteDrawing(normalized));
    } else if (normalized.length) {
      const existing = drawings[drawingEditor.index];
      if (existing) drawings[drawingEditor.index] = { ...existing, strokes: normalized };
    } else {
      drawings.splice(drawingEditor.index, 1);
    }
    update({ drawings: normalizeNoteDrawings(drawings) });
    setDrawingEditor(null);
  }
  function removeDrawing(index) {
    update({ drawings: (contentRef.current.drawings || []).filter((_, row) => row !== index) });
  }

  function updateChecklist(id, patch) {
    let checklist = (contentRef.current.checklist || []).map(item => item.id === id ? { ...item, ...patch } : item);
    if (patch.done !== undefined && settings.moveCheckedToBottom) checklist = sortCheckedToBottom(checklist);
    update({ checklist });
  }
  function addItem(afterId = null) {
    const created = addChecklistItem(contentRef.current.checklist || [], { toBottom: settings.addNewItemsToBottom, afterId });
    pendingFocusRef.current = created.id;
    update({ checklist: created.checklist });
  }
  function removeItem(id) {
    const items = contentRef.current.checklist || [];
    if (items.length <= 1) return;
    const index = items.findIndex(item => item.id === id);
    const previous = items[index - 1] || items[index + 1];
    const next = removeChecklistItem(items, id);
    if (previous) pendingFocusRef.current = previous.id;
    update({ checklist: next });
  }
  function listKeyDown(event, item) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      addItem(item.id);
    } else if (event.key === 'Backspace' && !item.text) {
      event.preventDefault();
      removeItem(item.id);
    }
  }

  function pickImage(file) {
    setPickerOpen(false);
    setFilesPickerOpen(false);
    if (!isImageFile(file)) { setMessage(t('Choose an image file.')); return; }
    const attachments = contentRef.current.attachments || [];
    if (attachments.length >= NOTE_MAX_ATTACHMENTS) { setMessage(t('You can add up to {count} images.', { count: NOTE_MAX_ATTACHMENTS })); return; }
    if (!attachments.some(row => row.itemId === file.id)) {
      update({ attachments: [...attachments, { itemId: file.id, name: file.name, mimeType: file.mimeType || 'application/octet-stream', size: Number.isFinite(Number(file.size)) ? Number(file.size) : 0 }] });
    }
  }
  function removeAttachment(fileId) {
    update({ attachments: (contentRef.current.attachments || []).filter(row => row.itemId !== fileId) });
  }

  async function archiveCurrent() {
    if (busy) return;
    const next = !contentRef.current.archived;
    if (!activeIdRef.current && noteIsEmpty({ ...contentRef.current, archived: false })) { setDialogOpen(false); onClose(); return; }
    update({ archived: next });
    if (!activeIdRef.current) {
      setBusy(true);
      const created = await ensureSaved();
      setBusy(false);
      if (!created) return;
      setDialogOpen(false); onClose();
      return;
    }
    setBusy(true);
    const saved = await flushSave();
    setBusy(false);
    if (!saved) return;
    setDialogOpen(false);
    onClose();
  }

  async function deleteCurrent() {
    if (busy) return;
    const id = activeIdRef.current;
    if (!id) { setDialogOpen(false); onClose(); return; }
    if (capabilities?.trash !== true) return;
    setBusy(true); setMessage('');
    try {
      const saved = await flushSave();
      if (!saved) return;
      await client.trashItem(id);
      queryClient.removeQueries({ queryKey: [...queryRoot, 'apps', 'item', id] });
      setDialogOpen(false);
      onClose();
    } catch (cause) {
      setMessage(cause?.code === 'revision_conflict' ? t('This note changed elsewhere. Reload before saving again.') : t('Note could not be updated.'));
    } finally { setBusy(false); }
  }

  async function copyToDocs() {
    if (busy) return;
    setBusy(true); setMessage(''); setSnack(null);
    try {
      const saved = await ensureSaved();
      if (!saved) return;
      const current = contentRef.current;
      const title = ((current.title || '').trim() || noteDisplayTitle(current) || t('Untitled note')).slice(0, 180);
      const blocks = noteToDocBlocks(current, { title });
      const result = await client.appCreate('documents', title, { title, blocks, header: '', footer: '', margins: 'normal' });
      queryClient.setQueryData([...queryRoot, 'apps', 'item', result.item.id], result);
      void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'documents', 'list'] });
      update({ copiedDocId: result.item.id });
      setSnack({ docId: result.item.id });
      await flushSave();
    } catch { setMessage(t('Could not convert this note.')); }
    finally { setBusy(false); }
  }

  async function duplicateNote() {
    if (busy) return;
    const current = contentRef.current;
    if (noteIsEmpty(current)) return;
    setBusy(true); setMessage('');
    try {
      if (activeIdRef.current) {
        const saved = await flushSave();
        if (!saved) return;
      } else {
        const saved = await ensureSaved();
        if (!saved) return;
      }
      const latest = contentRef.current;
      const title = t('Copy of {title}', { title: noteDisplayTitle(latest) || t('Untitled note') }).slice(0, 180) || t('Untitled note');
      const result = await client.appCreate('notes', title, { ...latest, title, archived: false, pinned: false, order: undefined });
      queryClient.setQueryData([...queryRoot, 'apps', 'item', result.item.id], result);
      await onChanged?.();
      setDialogOpen(false);
      onOpenItem(result.item.id);
    } catch { setMessage(t('Could not create item. Try again.')); }
    finally { setBusy(false); }
  }

  async function openVersionHistory() {
    if (busy || noteIsEmpty(contentRef.current)) return;
    setBusy(true); setMessage('');
    try {
      const saved = await ensureSaved();
      if (!saved) return;
      setHistoryTarget({ id: saved.id, title: noteFileName(contentRef.current) });
    } finally { setBusy(false); }
  }

  async function openCollaborators() {
    if (busy || noteIsEmpty(contentRef.current)) return;
    setBusy(true); setMessage('');
    try {
      const saved = await ensureSaved();
      if (!saved) return;
      setCollabTarget({ id: saved.id, canShare: capabilities?.share === true });
    } finally { setBusy(false); }
  }

  const editable = query.data?.capabilities ? query.data.capabilities.edit !== false : true;

  if (!content) {
    const failed = !isDraft && query.isError;
    const state = <div className="note-editor-state">
      {failed ? <>
        <p className="notes-muted">{t('This note is no longer available.')}</p>
        <ProductAction variant="secondary" onClick={() => { setDialogOpen(false); onClose(); }}>{t('Close')}</ProductAction>
      </> : <WorkspaceSkeleton label={t('Loading…')} variant="editor" />}
    </div>;
    if (inline) return <div className="note-editor-inline">{state}</div>;
    return <Dialog open={dialogOpen} onOpenChange={next => { if (!next) { setDialogOpen(false); onClose(); } }}>
      <DialogContent lang={locale} className="notes-editor-dialog">
        <DialogHeader className="sr-only"><DialogTitle>{t('Note editor')}</DialogTitle><DialogDescription>{t('Note editor')}</DialogDescription></DialogHeader>
        {state}
      </DialogContent>
    </Dialog>;
  }

  const list = isListNote(content);
  const checklist = content.checklist || [];
  const tags = content.tags || [];
  const attachments = content.attachments || [];
  const imageAttachments = attachments.filter(isImageFile);
  const fileAttachments = attachments.filter(file => !isImageFile(file));
  const reminderLabel = formatReminder(content.reminderAt, locale);
  const html = noteHtml(content);
  const eventLink = noteEventLink(content);
  const canTrash = capabilities?.trash === true;
  const showSnack = Boolean(snack);
  const editedLabel = noteEditedLabel(updatedAt, locale);
  const draftEmpty = !activeIdRef.current && noteIsEmpty(content);

  const card = <div className="note-editor-card" ref={cardRef} data-color={normalizeNoteColor(content.color)} data-theme={normalizeNoteTheme(content.theme)}>
          <button type="button" className="note-tool-icon note-editor-pin" aria-label={t(content.pinned ? 'Unpin' : 'Pin')} title={t(content.pinned ? 'Unpin' : 'Pin')}
            aria-pressed={Boolean(content.pinned)} disabled={!editable || busy} onClick={() => void toggleEditorPin()}><Pin size={20} fill={content.pinned ? 'currentColor' : 'none'} aria-hidden="true" /></button>
          <input className="note-title-input" dir="auto" value={content.title || ''} disabled={!editable} aria-label={t('Title')}
            maxLength={180} placeholder={t('Title')} onChange={event => update({ title: event.target.value })} onBlur={() => void renameTitle()}
            onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); list ? focusFirstListItem() : editorRef.current?.focus(); } }} />
          {eventLink && <div className="note-event-row">
            <button type="button" className="notes-chip notes-event-chip" title={t('Open event')} disabled={busy} onClick={() => void openAfterSave(() => onOpenEvent?.(content))}>
              <Calendar size={14} aria-hidden="true" />
              <span dir="auto">{eventLink.title || t('Linked event')}</span>
              <span className="note-event-action">{t('Open event')}</span>
            </button>
          </div>}
          {!list && <>
            {formatOpen && editable && <div className="note-format-bar" role="toolbar" aria-label={t('Formatting')}>
              <button type="button" aria-label={t('Bold')} title={t('Bold')} onMouseDown={event => event.preventDefault()} onClick={() => exec('bold')}><Bold size={17} aria-hidden="true" /></button>
              <button type="button" aria-label={t('Italic')} title={t('Italic')} onMouseDown={event => event.preventDefault()} onClick={() => exec('italic')}><Italic size={17} aria-hidden="true" /></button>
              <button type="button" aria-label={t('Underline')} title={t('Underline')} onMouseDown={event => event.preventDefault()} onClick={() => exec('underline')}><Underline size={17} aria-hidden="true" /></button>
              <span className="note-format-sep" aria-hidden="true" />
              <button type="button" aria-label={t('Heading 1')} title={t('Heading 1')} aria-pressed={content.heading === 'h1'} onMouseDown={event => event.preventDefault()} onClick={() => update({ heading: 'h1' })}><Heading1 size={17} aria-hidden="true" /></button>
              <button type="button" aria-label={t('Heading 2')} title={t('Heading 2')} aria-pressed={content.heading === 'h2'} onMouseDown={event => event.preventDefault()} onClick={() => update({ heading: 'h2' })}><Heading2 size={17} aria-hidden="true" /></button>
              <button type="button" aria-label={t('Normal text')} title={t('Normal text')} aria-pressed={!content.heading || content.heading === 'normal'} onMouseDown={event => event.preventDefault()} onClick={() => update({ heading: 'normal' })}><Type size={17} aria-hidden="true" /></button>
              <button type="button" aria-label={t('Remove formatting')} title={t('Remove formatting')} onMouseDown={event => event.preventDefault()} onClick={() => exec('removeFormat')}><RemoveFormatting size={17} aria-hidden="true" /></button>
            </div>}
            <NoteBody html={html} editable={editable} editorRef={editorRef} label={t('Note body')} placeholder={t('Take a note…')} heading={content.heading}
              onInput={inputBody}
              onPaste={event => { event.preventDefault(); document.execCommand('insertText', false, event.clipboardData?.getData('text/plain') || ''); inputBody(); }}
              onKeyDown={bodyKeyDown} />
          </>}
          {checklist.length > 0 && <>
            {editable && !settings.addNewItemsToBottom && <button type="button" className="note-list-add" onClick={() => addItem()}><Plus size={18} aria-hidden="true" /><span>{t('List item')}</span></button>}
            <ul className="note-list-items">
              {checklist.map((item, index) => <li key={item.id} data-done={item.done || undefined} data-indent={item.indent || undefined}>
                <input type="checkbox" checked={Boolean(item.done)} disabled={!editable} aria-label={t('Mark item done')}
                  onChange={event => updateChecklist(item.id, { done: event.target.checked })} />
                <input className="note-list-input" data-item-id={item.id} value={item.text || ''} disabled={!editable} maxLength={1000}
                  autoFocus={isDraft && index === 0} aria-label={t('List item')} placeholder={t('List item')}
                  onChange={event => updateChecklist(item.id, { text: event.target.value })} onKeyDown={event => listKeyDown(event, item)} />
                {editable && <div className="note-list-actions">
                  <button type="button" aria-label={item.indent ? t('Outdent item') : t('Indent item')} title={item.indent ? t('Outdent item') : t('Indent item')}
                    disabled={index === 0} onClick={() => update({ checklist: toggleChecklistIndent(contentRef.current.checklist, item.id) })}><ChevronRight size={16} className={item.indent ? 'note-indent-on' : undefined} aria-hidden="true" /></button>
                  <button type="button" aria-label={t('Move up')} title={t('Move up')} disabled={index === 0}
                    onClick={() => update({ checklist: moveChecklistItem(contentRef.current.checklist, item.id, -1) })}><ArrowUp size={16} aria-hidden="true" /></button>
                  <button type="button" aria-label={t('Move down')} title={t('Move down')} disabled={index === checklist.length - 1}
                    onClick={() => update({ checklist: moveChecklistItem(contentRef.current.checklist, item.id, 1) })}><ArrowDown size={16} aria-hidden="true" /></button>
                  <button type="button" aria-label={t('Remove item')} title={t('Remove item')}
                    onClick={() => removeItem(item.id)}><X size={16} aria-hidden="true" /></button>
                </div>}
              </li>)}
            </ul>
            {editable && settings.addNewItemsToBottom && <button type="button" className="note-list-add" onClick={() => addItem()}><Plus size={18} aria-hidden="true" /><span>{t('List item')}</span></button>}
          </>}
          {(content.drawings || []).length > 0 && <div className="note-drawings">
            {(content.drawings || []).map((drawing, index) => <figure key={drawing.id} className="note-drawing">
              <DrawingPreview drawing={drawing} label={t('Drawing')} />
              {editable && <figcaption className="note-drawing-actions">
                <button type="button" className="notes-link-btn" onClick={() => openDrawing(index)}><Pencil size={14} aria-hidden="true" />{t('Edit drawing')}</button>
                <button type="button" className="notes-link-btn" onClick={() => removeDrawing(index)}><Trash2 size={14} aria-hidden="true" />{t('Remove drawing')}</button>
              </figcaption>}
            </figure>)}
          </div>}
          {imageAttachments.length > 0 && <div className="note-images">
            {imageAttachments.map(attachment => <NoteImage key={attachment.itemId} attachment={attachment} filesClient={filesClient}
              client={client} noteId={activeIdRef.current || itemId || null} editable={editable}
              onRemove={() => removeAttachment(attachment.itemId)} t={t} />)}
          </div>}
          {fileAttachments.length > 0 && <div className="note-file-chips">
            {fileAttachments.map(attachment => <AttachmentChip key={attachment.itemId} attachment={attachment} editable={editable}
              onRemove={() => removeAttachment(attachment.itemId)} t={t} />)}
          </div>}
          {message && <p className="notes-error-text note-editor-message" role="alert">{message}<button type="button" className="notes-icon-btn" onClick={() => setMessage('')} aria-label={t('Close')}><X size={14} aria-hidden="true" /></button></p>}
          {content.copiedDocId && !showSnack && <div className="note-copied-doc" role="status">
            <FileText size={15} aria-hidden="true" />
            <span>{t('Copied to Docs')}</span>
            {(content.drawings || []).length > 0 && <span className="note-copied-doc-note">{t('Drawings are not copied.')}</span>}
            <button type="button" className="notes-link-btn" disabled={busy} onClick={() => void openAfterSave(() => onOpenDocument(content.copiedDocId))}>{t('Open Doc')}</button>
          </div>}
          {editedLabel && <div className="note-editor-meta">
            <span className="note-kind">{t(list ? 'List' : 'Note')}</span>
            <span className="note-edited">{t('Edited at {time}', { time: editedLabel })}</span>
          </div>}
          <footer className="note-toolbar">
            <button type="button" className="note-tool-icon" aria-label={t('Formatting options')} title={t('Formatting options')} aria-pressed={formatOpen} disabled={!editable}
              onClick={() => setFormatOpen(open => !open)}><Type size={20} aria-hidden="true" /></button>
            <Popover.Root open={colorOpen} onOpenChange={setColorOpen}>
              <Popover.Trigger asChild>
                <button type="button" className="note-tool-icon" aria-label={t('Background options')} title={t('Background options')} disabled={!editable}><Palette size={20} aria-hidden="true" /></button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content className="notes-popover notes-color-popover" align="start" side="top" sideOffset={8} collisionPadding={12}>
                  <BackgroundSwatches value={content.color} theme={content.theme} disabled={!editable} t={t}
                    onChangeColor={color => { update({ color: normalizeNoteColor(color), theme: 'default' }); setColorOpen(false); }}
                    onChangeTheme={theme => { update({ theme: normalizeNoteTheme(theme), color: 'default' }); setColorOpen(false); }} />
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
            <Popover.Root open={reminderOpen} onOpenChange={setReminderOpen}>
              <Popover.Trigger asChild>
                <button type="button" className={`note-tool-icon${content.reminderAt ? ' has-reminder' : ''}`} aria-label={t('Remind me')} title={t('Remind me')} disabled={!editable}>
                  <Bell size={20} aria-hidden="true" />
                  {content.reminderAt && <span className="note-tool-reminder-label">{reminderLabel}</span>}
                </button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content className="notes-popover notes-reminder-popover" align="start" side="top" sideOffset={8} collisionPadding={12}>
                  <ReminderPicker t={t} reminderAt={content.reminderAt} onSave={iso => { update({ reminderAt: iso }); setReminderOpen(false); }} onDelete={() => { update({ reminderAt: null }); setReminderOpen(false); }} />
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
            <button type="button" className="note-tool-icon" aria-label={t('Collaborator')} title={t('Collaborator')} disabled={busy || draftEmpty}
              onClick={() => void openCollaborators()}><UserPlus size={20} aria-hidden="true" /></button>
            <button type="button" className="note-tool-icon" aria-label={t('Add image')} title={t('Add image')} disabled={!editable || attachments.length >= 20}
              onClick={() => setPickerOpen(true)}><ImageIcon size={20} aria-hidden="true" /></button>
            {!draftEmpty && <button type="button" className="note-tool-icon" aria-label={t(content.archived ? 'Unarchive' : 'Archive')} title={t(content.archived ? 'Unarchive' : 'Archive')} disabled={!editable || busy}
              onClick={() => void archiveCurrent()}>{content.archived ? <ArchiveRestore size={20} aria-hidden="true" /> : <Archive size={20} aria-hidden="true" />}</button>}
            <DropdownMenu>
              <DropdownMenuTrigger asChild><button type="button" className="note-tool-icon" aria-label={t('More')} title={t('More')} disabled={busy}><MoreVertical size={20} aria-hidden="true" /></button></DropdownMenuTrigger>
              <DropdownMenuContent align="start" side="top" className="files-action-menu notes-more-menu">
                <DropdownMenuItem disabled={!editable} onSelect={() => setLabelDialogOpen(true)}><Tag size={16} aria-hidden="true" />{t(tags.length ? 'Change labels' : 'Add label')}</DropdownMenuItem>
                <DropdownMenuItem disabled={!editable || (content.drawings || []).length >= 20} onSelect={() => openDrawing(null)}><PenLine size={16} aria-hidden="true" />{t('Add drawing')}</DropdownMenuItem>
                <DropdownMenuItem disabled={busy || noteIsEmpty(content)} onSelect={() => void duplicateNote()}><Copy size={16} aria-hidden="true" />{t('Make a copy')}</DropdownMenuItem>
                <DropdownMenuItem disabled={!editable} onSelect={convertCheckboxes}><CheckSquare size={16} aria-hidden="true" />{t(list ? 'Hide tick boxes' : 'Show tick boxes')}</DropdownMenuItem>
                <DropdownMenuItem disabled={busy || noteIsEmpty(content)} onSelect={() => void copyToDocs()}><FileText size={16} aria-hidden="true" />{t('Copy to Docs')}</DropdownMenuItem>
                <DropdownMenuItem disabled={busy || noteIsEmpty(content)} onSelect={() => void openVersionHistory()}><History size={16} aria-hidden="true" />{t('Version history')}</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={busy || (Boolean(activeIdRef.current) && !canTrash)} onSelect={() => void deleteCurrent()}><Trash2 size={16} aria-hidden="true" />{t('Delete note')}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <button type="button" className="note-tool-icon" aria-label={t('Undo')} title={t('Undo')} disabled={!editable || list} onClick={() => exec('undo')}><Undo2 size={20} aria-hidden="true" /></button>
            <button type="button" className="note-tool-icon" aria-label={t('Redo')} title={t('Redo')} disabled={!editable || list} onClick={() => exec('redo')}><Redo2 size={20} aria-hidden="true" /></button>
            <button type="button" className="note-close-btn" onClick={() => void requestClose()}>{t('Close')}</button>
          </footer>
          {tags.length > 0 && <div className="note-label-chips" aria-label={t('Labels')}>
            {tags.map(tag => <span className="notes-chip notes-label-chip" key={tag}>
              <span dir="auto">{tag}</span>
              {editable && <button type="button" onClick={() => toggleTag(tag)} aria-label={`${t('Remove')} ${tag}`} title={t('Remove')}><X size={12} aria-hidden="true" /></button>}
            </span>)}
          </div>}
          {showSnack && <div className="note-snackbar" role="status">
            <span>{t('Copied to Docs')}</span>
            <button type="button" className="notes-link-btn" disabled={busy} onClick={() => void openAfterSave(() => onOpenDocument(snack.docId))}>{t('Open Doc')}</button>
            <button type="button" className="notes-icon-btn" aria-label={t('Close')} onClick={() => setSnack(null)}><X size={15} aria-hidden="true" /></button>
          </div>}
        </div>;
  const extras = <>
    {pickerOpen && <NoteImageSourceDialog t={t} locale={locale} open={pickerOpen} onOpenChange={next => { if (!next) setPickerOpen(false); }}
      onChooseFiles={() => { setPickerOpen(false); setFilesPickerOpen(true); }} onPick={pickImage} filesClient={filesClient}
      atLimit={attachments.length >= NOTE_MAX_ATTACHMENTS} />}
    {filesPickerOpen && <FilesPickerDialog locale={locale} open={filesPickerOpen} onOpenChange={next => setFilesPickerOpen(next)} onPick={pickImage} filter={isImageFile} t={t}
      workspaceId={workspaceId} accountId={accountId} title={t('Add image')} />}
    {labelDialogOpen && <LabelNoteDialog t={t} locale={locale} labels={labels} selected={tags} onToggle={toggleTag} onCreate={createTag} onClose={() => setLabelDialogOpen(false)} />}
    {historyTarget && <VersionHistoryDialog t={t} locale={locale} client={client} itemId={historyTarget.id} title={historyTarget.title} onClose={() => setHistoryTarget(null)} />}
    {collabTarget && <CollaboratorDialog t={t} locale={locale} itemId={collabTarget.id} canShare={collabTarget.canShare} filesClient={filesClient} client={client} onClose={() => setCollabTarget(null)} />}
    {drawingEditor && <DrawingEditor t={t} initial={drawingEditor.drawing} onDone={saveDrawing} onClose={() => setDrawingEditor(null)} />}
  </>;
  if (inline) return <div className="note-editor-inline">{card}{extras}</div>;
  return <>
    <Dialog open={dialogOpen} onOpenChange={next => { if (!next) void requestClose(); }}>
      <DialogContent lang={locale} className="notes-editor-dialog">
        <DialogHeader className="sr-only"><DialogTitle>{t('Note editor')}</DialogTitle><DialogDescription>{t('Note editor')}</DialogDescription></DialogHeader>
        {card}
      </DialogContent>
    </Dialog>
    {extras}
  </>;
}

export default function WorkspaceNotes() {
  const workspaceScope = useWorkspace();
  const { account } = useAuth();
  const draftScope = useWorkspaceDraftScope(account, workspaceScope.ctx);
  return <ScopedNotes key={JSON.stringify(draftScope)} draftScope={draftScope} workspaceScope={workspaceScope} account={account} />;
}

function ScopedNotes({ draftScope, workspaceScope, account }) {
  const { ctx, preference, displaySettings, updateDisplaySettings } = workspaceScope;
  const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const itemId = params.get('item');
  const client = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const filesClient = useMemo(() => createWorkspaceFilesClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId, onlineOnly: true }), [account?.id, ctx?.workspaceId]);
  const queryRoot = useMemo(() => ['account', account?.id, 'workspace-apps', ctx?.workspaceId], [account?.id, ctx?.workspaceId]);
  const listKey = useMemo(() => [...queryRoot, 'apps', 'notes', 'list'], [queryRoot]);
  const trashKey = useMemo(() => [...queryRoot, 'notes', 'trash'], [queryRoot]);
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [view, setView] = useState('notes');
  const [layout, setLayout] = useState('grid');
  const [settings, setSettings] = useState(readSettings);
  const [customLabels, setCustomLabels] = useState(() => readNoteLabels(draftScope));
  const [draft, setDraft] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [createError, setCreateError] = useState('');
  const [pageError, setPageError] = useState('');
  const [binArmed, setBinArmed] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [quickImageOpen, setQuickImageOpen] = useState(false);
  const [quickFilesOpen, setQuickFilesOpen] = useState(false);
  const [cardCollab, setCardCollab] = useState(null);
  const [cardImageTarget, setCardImageTarget] = useState(null);
  const [cardFilesOpen, setCardFilesOpen] = useState(false);
  const [cardLabelTarget, setCardLabelTarget] = useState(null);
  const [deleteForeverTarget, setDeleteForeverTarget] = useState(null);
  const [drag, setDrag] = useState(null);
  const [dragOverId, setDragOverId] = useState(null);
  const [reminderAlerts, setReminderAlerts] = useState([]);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [notificationPermission, setNotificationPermission] = useState(() => (
    typeof window !== 'undefined' && typeof window.Notification !== 'undefined' ? window.Notification.permission : 'unsupported'
  ));
  const notificationsSupported = typeof window !== 'undefined' && typeof window.Notification !== 'undefined';
  const firedRemindersRef = useRef(null);
  if (!firedRemindersRef.current) firedRemindersRef.current = readFiredReminders(draftScope);
  const [systemDark, setSystemDark] = useState(false);

  useEffect(() => {
    const stored = readNoteLayout();
    if (stored) setLayout(stored);
  }, []);
  useEffect(() => { cacheNoteLayout(layout); }, [layout]);
  useEffect(() => { cacheNoteSettings(settings); }, [settings]);
  useEffect(() => { cacheNoteLabels(draftScope, customLabels); }, [customLabels, draftScope]);
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const sync = () => setSystemDark(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  const listQuery = useQuery({
    queryKey: listKey, retry: false,
    queryFn: ({ signal }) => client.appList('notes', {}, signal),
  });
  const notes = useMemo(() => listQuery.data?.items || [], [listQuery.data]);
  const showBin = view === 'bin';
  const trashQuery = useQuery({
    queryKey: trashKey, enabled: showBin, retry: false,
    queryFn: ({ signal }) => client.appList('notes', { trash: 1 }, signal),
  });
  const trashNotes = useMemo(() => (trashQuery.data?.items || []).filter(item => item.kind === 'note' && Boolean(item.trashedAt)), [trashQuery.data]);

  const detailQueries = useQueries({
    queries: notes.map(note => ({
      queryKey: [...queryRoot, 'apps', 'item', note.id],
      queryFn: ({ signal }) => client.detail(note.id, signal),
      retry: false,
      staleTime: 30_000,
    })),
  });

  const cards = useMemo(() => notes.map((note, index) => {
    const result = detailQueries[index]?.data;
    const detail = result?.item?.id === note.id ? result : null;
    const content = normalizeNote(detail?.content, '');
    const pinned = Boolean(note.starred || content.pinned);
    return { note, detail, content, pinned, archived: content.archived === true };
  }), [notes, detailQueries]);

  const allLabels = useMemo(() => {
    const names = new Set(customLabels);
    for (const card of cards) for (const tag of card.content.tags || []) names.add(tag);
    return [...names].sort((a, b) => a.localeCompare(b, locale));
  }, [cards, customLabels, locale]);

  const searchQuery = search.trim();
  const searching = Boolean(searchQuery);
  const filterTag = view.startsWith('label:') ? view.slice('label:'.length) : null;

  const board = useMemo(() => {
    if (showBin) {
      const items = trashNotes.map(note => ({
        note, detail: null, content: normalizeNote({ title: note.name }), pinned: Boolean(note.starred), archived: false, trash: true,
        trashedAt: note.trashedAt,
      })).filter(card => !searching || noteMatchesQuery(card.content, searchQuery));
      return { pins: [], others: items, total: items.length, grouped: false, reminderGroups: { overdue: [], upcoming: [] } };
    }
    const visible = cards.filter(card => {
      if (card.archived !== (view === 'archive')) return false;
      if (view === 'reminders' && !card.content.reminderAt) return false;
      if (filterTag && !(card.content.tags || []).includes(filterTag)) return false;
      if (searching) return noteMatchesQuery(card.content, searchQuery);
      return true;
    }).sort((a, b) => {
      if (view === 'reminders') {
        return (Date.parse(a.content.reminderAt || '') || Number.MAX_SAFE_INTEGER) - (Date.parse(b.content.reminderAt || '') || Number.MAX_SAFE_INTEGER);
      }
      const pinnedDiff = Number(b.pinned) - Number(a.pinned);
      if (pinnedDiff) return pinnedDiff;
      const aOrder = Number.isFinite(a.content.order) ? a.content.order : null;
      const bOrder = Number.isFinite(b.content.order) ? b.content.order : null;
      if (aOrder !== null || bOrder !== null) {
        if (aOrder === null) return -1;
        if (bOrder === null) return 1;
        if (aOrder !== bOrder) return aOrder - bOrder;
      }
      return (Date.parse(b.note.createdAt || b.note.updatedAt) || 0) - (Date.parse(a.note.createdAt || a.note.updatedAt) || 0);
    });
    if (view === 'reminders') {
      return { pins: [], others: [], total: visible.length, grouped: false, reminderGroups: splitReminderCards(visible, nowTick) };
    }
    const grouped = view === 'notes' || Boolean(filterTag);
    return {
      pins: grouped ? visible.filter(card => card.pinned) : [],
      others: grouped ? visible.filter(card => !card.pinned) : visible,
      total: visible.length,
      grouped,
      reminderGroups: { overdue: [], upcoming: [] },
    };
  }, [cards, trashNotes, view, filterTag, searching, searchQuery, showBin, nowTick]);

  async function refreshLists() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: listKey }),
      queryClient.invalidateQueries({ queryKey: trashKey }),
    ]);
  }

  function selectView(next) {
    setView(next);
    setSearch('');
    setBinArmed(false);
    setPageError('');
  }
  function openItem(id, options = {}) {
    setDraft(null);
    setParams(options.draw ? { item: id, draw: '1' } : { item: id });
  }
  function closeEditor() {
    setDraft(null);
    setParams({});
    void refreshLists();
  }
  function openDraft(content, options = {}) {
    setParams({});
    setCreateError('');
    setPageError('');
    setDraft({ key: crypto.randomUUID(), content, startDrawing: options.startDrawing === true });
  }
  function openLinkedEvent(content) {
    const href = noteCalendarHref(content);
    if (href) navigate(href);
  }

  // Opening a Calendar link should prepare a draft, not write a note on GET.
  // Keep the occurrence independent of a reminder the writer can change later.
  useEffect(() => {
    if (params.get('new') !== '1' || (!params.get('title') && !params.get('linkedEventId'))) return;
    const sourceKind = params.get('sourceKind') || null;
    const sourceId = params.get('sourceId') || null;
    const linkedEventId = params.get('linkedEventId') || params.get('eventId') || (sourceKind === 'calendar' ? sourceId : null);
    const title = (params.get('title') || params.get('eventTitle') || t('Untitled note')).slice(0, 180);
    const eventTitle = linkedEventId ? (params.get('eventTitle') || params.get('sourceTitle') || title) : null;
    const start = params.get('startsAt') || params.get('eventStartsAt');
    const linkedEventStartsAt = start && Number.isFinite(Date.parse(start)) ? new Date(start).toISOString() : null;
    const reminderAt = params.get('reminderAt');
    const eventDate = /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') || '') ? params.get('date') : null;
    const note = blankNote({
      title,
      blocks: [{ id: crypto.randomUUID(), type: 'paragraph', runs: [{ text: (params.get('body') || '').slice(0, 20000) }], align: 'left' }],
      sourceKind, sourceId, sourceTitle: params.get('sourceTitle') || null,
      ...(linkedEventId ? { linkedEventId, eventTitle, linkedEventStartsAt } : {}),
      ...(eventDate ? { eventDate } : {}),
      ...(reminderAt ? { reminderAt } : {}),
    });
    setSearch('');
    setView('notes');
    setDraft({ key: crypto.randomUUID(), content: note });
    setParams({}, { replace: true });
  }, [params, setParams, t]);

  function handleQuickImage(file) {
    setQuickImageOpen(false);
    setQuickFilesOpen(false);
    if (!isImageFile(file)) { setCreateError(t('Choose an image file.')); return; }
    openDraft(blankNote({ attachments: [{ itemId: file.id, name: file.name, mimeType: file.mimeType || 'application/octet-stream', size: Number.isFinite(Number(file.size)) ? Number(file.size) : 0 }] }));
  }

  async function readDetail(noteId) {
    const key = [...queryRoot, 'apps', 'item', noteId];
    const cached = queryClient.getQueryData(key);
    if (cached?.item?.id === noteId && Number.isFinite(cached.revision)) return cached;
    return queryClient.fetchQuery({ queryKey: key, queryFn: ({ signal }) => client.detail(noteId, signal), retry: false });
  }
  async function saveCardContent(noteId, detail, nextContent) {
    const normalized = normalizeNote(nextContent);
    const result = await client.save(noteId, notePayload(normalized), detail.revision);
    queryClient.setQueryData([...queryRoot, 'apps', 'item', noteId], result);
    return result;
  }
  async function runCardAction(card, action) {
    if (busyId) return;
    const id = card.note.id;
    setBusyId(id);
    setPageError('');
    try { await action(); }
    catch (cause) {
      if (cause?.code === 'revision_conflict') void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'item', id] });
      setPageError(cause?.code === 'revision_conflict'
        ? t('This note changed elsewhere. Reload before saving again.')
        : t('Note could not be updated.'));
    } finally { setBusyId(null); }
  }
  function handlePin(card) {
    return runCardAction(card, async () => {
      const nextPinned = !card.pinned;
      if (card.content.pinned) {
        const detail = await readDetail(card.note.id);
        const content = normalizeNote(detail.content);
        await saveCardContent(card.note.id, detail, { ...content, pinned: false });
      }
      await filesClient.star(card.note.id, nextPinned);
      await refreshLists();
    });
  }
  function handleSetColor(card, color) {
    return runCardAction(card, async () => {
      const detail = await readDetail(card.note.id);
      const content = normalizeNote(detail.content);
      await saveCardContent(card.note.id, detail, { ...content, color: normalizeNoteColor(color), theme: 'default' });
      await refreshLists();
    });
  }
  function handleSetTheme(card, theme) {
    return runCardAction(card, async () => {
      const detail = await readDetail(card.note.id);
      const content = normalizeNote(detail.content);
      await saveCardContent(card.note.id, detail, { ...content, theme: normalizeNoteTheme(theme), color: 'default' });
      await refreshLists();
    });
  }
  function handleArchive(card) {
    return runCardAction(card, async () => {
      const detail = await readDetail(card.note.id);
      const content = normalizeNote(detail.content);
      await saveCardContent(card.note.id, detail, { ...content, archived: !card.archived });
      await refreshLists();
    });
  }
  function handleTrash(card) {
    return runCardAction(card, async () => {
      await client.trashItem(card.note.id);
      queryClient.removeQueries({ queryKey: [...queryRoot, 'apps', 'item', card.note.id] });
      await refreshLists();
      if (itemId === card.note.id) closeEditor();
    });
  }
  function handleRestore(card) {
    return runCardAction(card, async () => {
      await client.restoreItem(card.note.id);
      queryClient.removeQueries({ queryKey: [...queryRoot, 'apps', 'item', card.note.id] });
      await refreshLists();
    });
  }
  function handleDeleteForever(card) {
    setDeleteForeverTarget(card);
    return Promise.resolve();
  }
  async function confirmDeleteForever() {
    const card = deleteForeverTarget;
    if (!card || busyId) return;
    await runCardAction(card, async () => {
      await client.deleteItemForever(card.note.id);
      queryClient.removeQueries({ queryKey: [...queryRoot, 'apps', 'item', card.note.id] });
      await refreshLists();
      setDeleteForeverTarget(null);
    });
  }
  function handleDuplicate(card) {
    return runCardAction(card, async () => {
      const detail = await readDetail(card.note.id);
      const content = normalizeNote(detail.content);
      const title = t('Copy of {title}', { title: noteDisplayTitle(content) || t('Untitled note') }).slice(0, 180) || t('Untitled note');
      const result = await client.appCreate('notes', title, { ...content, title, archived: false, pinned: false, order: undefined });
      queryClient.setQueryData([...queryRoot, 'apps', 'item', result.item.id], result);
      await refreshLists();
      openItem(result.item.id);
    });
  }
  function handleToggleCheck(card, checklistId, checked) {
    return runCardAction(card, async () => {
      const detail = await readDetail(card.note.id);
      const content = normalizeNote(detail.content);
      let checklist = (content.checklist || []).map(item => item.id === checklistId ? { ...item, done: Boolean(checked) } : item);
      if (settings.moveCheckedToBottom) checklist = sortCheckedToBottom(checklist);
      await saveCardContent(card.note.id, detail, { ...content, checklist });
      await refreshLists();
    });
  }
  function handleSetReminder(card, iso) {
    return runCardAction(card, async () => {
      const detail = await readDetail(card.note.id);
      const content = normalizeNote(detail.content);
      await saveCardContent(card.note.id, detail, { ...content, reminderAt: iso || null });
      await refreshLists();
    });
  }
  function handleCardImagePick(file) {
    const target = cardImageTarget;
    setCardImageTarget(null);
    setCardFilesOpen(false);
    if (!target) return;
    if (!isImageFile(file)) { setPageError(t('Choose an image file.')); return; }
    return runCardAction(target, async () => {
      const detail = await readDetail(target.note.id);
      const content = normalizeNote(detail.content);
      const attachments = content.attachments || [];
      if (attachments.length >= NOTE_MAX_ATTACHMENTS) { setPageError(t('You can add up to {count} images.', { count: NOTE_MAX_ATTACHMENTS })); return; }
      if (attachments.some(row => row.itemId === file.id)) return;
      await saveCardContent(target.note.id, detail, { ...content, attachments: [...attachments, { itemId: file.id, name: file.name, mimeType: file.mimeType || 'application/octet-stream', size: Number.isFinite(Number(file.size)) ? Number(file.size) : 0 }] });
      await refreshLists();
    });
  }
  async function emptyBin() {
    if (busyId) return;
    setBusyId('bin');
    setPageError('');
    let failed = false;
    try {
      await client.emptyTrash('notes');
      for (const note of trashNotes) queryClient.removeQueries({ queryKey: [...queryRoot, 'apps', 'item', note.id] });
    } catch { failed = true; }
    setBinArmed(false);
    await refreshLists();
    setBusyId(null);
    if (failed) setPageError(t('Note could not be updated.'));
  }
  async function handleReorder(draggedId, targetId, section) {
    if (busyId || !draggedId || draggedId === targetId) return;
    const sourceCards = section === 'pins' ? board.pins : board.others;
    const ids = sourceCards.map(card => card.note.id);
    const nextIds = reorderNoteIds(ids, draggedId, targetId);
    if (nextIds.every((id, index) => id === ids[index])) return;
    setBusyId(draggedId);
    setPageError('');
    try {
      const orders = new Map(sequenceNoteOrders(nextIds).map(row => [row.id, row.order]));
      for (const id of nextIds) {
        const card = cards.find(row => row.note.id === id);
        if (!card) continue;
        const nextOrder = orders.get(id);
        if (card.content.order === nextOrder) continue;
        const detail = await readDetail(id);
        const content = normalizeNote(detail.content);
        await saveCardContent(id, detail, { ...content, order: nextOrder });
      }
      await refreshLists();
    } catch (cause) {
      if (cause?.code === 'revision_conflict') void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps'] });
      setPageError(t('Note could not be updated.'));
      await refreshLists();
    } finally {
      setBusyId(null);
      setDrag(null);
      setDragOverId(null);
    }
  }
  function handleCardDragStart(card, section) {
    setDrag({ id: card.note.id, section });
    setDragOverId(null);
  }
  function handleCardDragOver(card, section) {
    if (!drag || drag.section !== section || drag.id === card.note.id) return false;
    setDragOverId(current => (current === card.note.id ? current : card.note.id));
    return true;
  }
  function handleCardDrop(card, section) {
    if (!drag || drag.section !== section) {
      setDrag(null);
      setDragOverId(null);
      return;
    }
    const draggedId = drag.id;
    setDrag(null);
    setDragOverId(null);
    void handleReorder(draggedId, card.note.id, section);
  }
  function handleCardDragEnd() {
    setDrag(null);
    setDragOverId(null);
  }

  async function mutateLabels(mutate) {
    let failed = 0;
    for (const card of cards) {
      const currentTags = card.content.tags || [];
      if (!mutate(currentTags)) continue;
      try {
        const detail = await readDetail(card.note.id);
        const content = normalizeNote(detail.content);
        const tags = content.tags || [];
        const next = mutate(tags);
        if (!next) continue;
        await saveCardContent(card.note.id, detail, { ...content, tags: next });
      } catch { failed += 1; }
    }
    await refreshLists();
    return { failed };
  }
  function renameLabel(previous, next) {
    setCustomLabels(current => {
      const withoutOld = current.filter(label => label !== previous);
      return Array.from(new Set([...withoutOld, next])).slice(0, 50);
    });
    return mutateLabels(tags => {
      if (!tags.includes(previous)) return null;
      const out = [];
      for (const tag of tags) {
        const value = tag === previous ? next : tag;
        if (value && !out.includes(value)) out.push(value);
      }
      return out.slice(0, 30);
    });
  }
  function deleteLabel(label) {
    setCustomLabels(current => current.filter(row => row !== label));
    return mutateLabels(tags => tags.includes(label) ? tags.filter(tag => tag !== label) : null);
  }
  function createLabel(name) {
    setCustomLabels(current => current.includes(name) || current.length >= 50 ? current : [...current, name].sort((a, b) => a.localeCompare(b, locale)));
    return Promise.resolve({ failed: 0 });
  }
  function toggleCardLabel(tag) {
    const target = cardLabelTarget;
    if (!target) return Promise.resolve();
    const selected = target.tags || [];
    const nextTags = selected.includes(tag) ? selected.filter(row => row !== tag) : [...selected, tag].slice(0, 30);
    setCardLabelTarget({ ...target, tags: nextTags });
    return runCardAction({ note: { id: target.id } }, async () => {
      const detail = await readDetail(target.id);
      const content = normalizeNote(detail.content);
      const existing = content.tags || [];
      const tags = existing.includes(tag) ? existing.filter(row => row !== tag) : [...existing, tag].slice(0, 30);
      await saveCardContent(target.id, detail, { ...content, tags });
      await refreshLists();
    });
  }
  function handleCardToggleChecklist(card) {
    return runCardAction(card, async () => {
      const detail = await readDetail(card.note.id);
      const content = normalizeNote(detail.content);
      await saveCardContent(card.note.id, detail, isListNote(content) ? checklistToNote(content) : noteToChecklist(content));
      await refreshLists();
    });
  }

  const listPending = showBin ? trashQuery.isPending : listQuery.isPending;
  const listError = showBin ? trashQuery.isError : listQuery.isError;
  const listFetching = showBin ? trashQuery.isFetching : listQuery.isFetching;
  const retryList = () => { if (showBin) void trashQuery.refetch(); else void listQuery.refetch(); };
  const binDeletable = trashNotes.some(canManageTrashedNote);
  const canReorderNow = view === 'notes' && !searching && !filterTag && !showBin;
  const cardHandlers = {
    t, locale, busyId, moveCheckedToBottom: settings.moveCheckedToBottom, canReorder: canReorderNow,
    draggingId: drag?.id || null, dragOverId,
    onOpen: openItem, onTogglePin: handlePin, onSetColor: handleSetColor, onSetTheme: handleSetTheme,
    onArchive: handleArchive, onDelete: handleTrash, onRestore: handleRestore, onDeleteForever: handleDeleteForever, onDuplicate: handleDuplicate,
    onToggleCheck: handleToggleCheck, onFilterLabel: tag => selectView('label:' + tag), onRemind: handleSetReminder,
    onCollaborator: card => setCardCollab({ id: card.note.id, canShare: card.detail?.capabilities?.share === true }),
    onAddImage: card => setCardImageTarget(card),
    onAddLabel: card => setCardLabelTarget({ id: card.note.id, tags: card.content.tags || [] }),
    onAddDrawing: card => openItem(card.note.id, { draw: true }),
    onToggleChecklist: handleCardToggleChecklist,
    onOpenEvent: openLinkedEvent,
    onCardDragStart: handleCardDragStart, onCardDragOver: handleCardDragOver, onCardDrop: handleCardDrop, onCardDragEnd: handleCardDragEnd,
  };
  const activeTheme = displaySettings?.theme || preference?.settings?.theme || 'system';
  const darkMode = activeTheme === 'dark' || (activeTheme === 'system' && systemDark);
  const darkAction = useSettingsAction();

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!firedRemindersRef.current) firedRemindersRef.current = readFiredReminders(draftScope);
    const due = dueReminderAlerts(cards, Date.now(), firedRemindersRef.current);
    if (!due.length) return;
    let changed = false;
    for (const entry of due) {
      if (firedRemindersRef.current.has(entry.key)) continue;
      firedRemindersRef.current.add(entry.key);
      changed = true;
      const content = entry.card.content;
      const title = noteDisplayTitle(content) || t('Untitled note');
      const body = noteBodyText(content).trim().slice(0, 220) || t('Reminder due');
      setReminderAlerts(current => [
        ...current.filter(alert => alert.key !== entry.key),
        { key: entry.key, id: entry.noteId, title, body, reminderAt: entry.reminderAt },
      ].slice(-6));
      if (notificationsSupported && window.Notification.permission === 'granted') {
        try { new window.Notification(title, { body, tag: entry.key }); } catch { /* browser notification is best effort */ }
      }
    }
    if (changed) storeFiredReminders(draftScope, firedRemindersRef.current);
  }, [cards, t, notificationsSupported]);

  function dismissReminder(key) {
    setReminderAlerts(current => current.filter(alert => alert.key !== key));
  }
  async function enableNotifications() {
    if (!notificationsSupported) return;
    try {
      const permission = await window.Notification.requestPermission();
      setNotificationPermission(permission);
    } catch {
      setNotificationPermission(window.Notification.permission || 'denied');
    }
  }
  function changeSettings(next) { setSettings(next); }
  function toggleDark(next) {
    if (!updateDisplaySettings) return;
    void darkAction.run({ theme: next ? 'dark' : 'light' }, preference?.revision ?? 0, updateDisplaySettings);
  }

  const emptyTitle = searching ? t('No matching results.')
    : view === 'archive' ? t('Your archived notes appear here')
    : view === 'reminders' ? t('Notes with upcoming reminders appear here')
    : filterTag ? t('No notes with this label yet')
    : showBin ? t('No notes in Recycle Bin')
    : t('Notes that you add appear here');
  const viewTitle = filterTag ? filterTag : view === 'reminders' ? t('Reminders') : view === 'archive' ? t('Archive') : showBin ? t('Bin') : '';
  const showViewHead = Boolean(viewTitle);
  const editorProps = {
    locale, t, client, filesClient, queryRoot, workspaceId: ctx?.workspaceId, accountId: account?.id,
    labels: allLabels, settings, onClose: closeEditor, onOpenItem: openItem, onChanged: refreshLists,
    onOpenDocument: docId => navigate('/dashboard/documents?item=' + encodeURIComponent(docId)),
    onOpenEvent: openLinkedEvent,
  };

  return <div className={`v-page v-apps-page v-notes-page${itemId || draft ? ' has-selection' : ''}`} lang={locale}>
    <header className="notes-topbar">
      <button type="button" className="notes-icon-btn notes-topbar-menu" aria-label={t('Main menu')} title={t('Main menu')}
        aria-controls="notes-navigation" aria-expanded={!navCollapsed} onClick={() => setNavCollapsed(open => !open)}><Menu size={24} aria-hidden="true" /></button>
      <SearchField className="notes-search" value={search} onValueChange={setSearch} label={t('Search')} clearLabel={t('Clear search')} />
      <div className="notes-topbar-actions">
        <button type="button" className="notes-icon-btn" aria-label={t('Refresh')} title={t('Refresh')} onClick={() => void refreshLists()}><RefreshCw size={24} aria-hidden="true" /></button>
        <button type="button" className="notes-icon-btn" aria-label={t(layout === 'grid' ? 'List view' : 'Grid view')} title={t(layout === 'grid' ? 'List view' : 'Grid view')}
          onClick={() => setLayout(layout === 'grid' ? 'list' : 'grid')}>
          {layout === 'grid' ? <List size={24} aria-hidden="true" /> : <LayoutGrid size={24} aria-hidden="true" />}
        </button>
        <button type="button" className="notes-icon-btn" aria-label={t('Settings')} title={t('Settings')} onClick={() => setSettingsOpen(true)}><Settings size={24} aria-hidden="true" /></button>
      </div>
    </header>
    <div className="notes-layout" data-nav-collapsed={navCollapsed ? 'true' : undefined}>
      <aside className="notes-nav" id="notes-navigation" aria-label={t('Notes')}>
        <nav className="notes-nav-list">
          <button type="button" className="notes-nav-item" aria-current={view === 'notes' && !filterTag ? 'page' : undefined} onClick={() => selectView('notes')}>
            <Lightbulb size={24} aria-hidden="true" /><span>{t('Notes')}</span>
          </button>
          <button type="button" className="notes-nav-item" aria-current={view === 'reminders' ? 'page' : undefined} onClick={() => selectView('reminders')}>
            <Bell size={24} aria-hidden="true" /><span>{t('Reminders')}</span>
          </button>
          <button type="button" className="notes-nav-item" onClick={() => setLabelsOpen(true)}>
            <Pencil size={24} aria-hidden="true" /><span>{t('Edit labels')}</span>
          </button>
          <button type="button" className="notes-nav-item" aria-current={view === 'archive' ? 'page' : undefined} onClick={() => selectView('archive')}>
            <Archive size={24} aria-hidden="true" /><span>{t('Archive')}</span>
          </button>
          <button type="button" className="notes-nav-item" aria-current={showBin ? 'page' : undefined} onClick={() => selectView('bin')}>
            <Trash2 size={24} aria-hidden="true" /><span>{t('Bin')}</span>
          </button>
        </nav>
      </aside>
      <div className="notes-board-pane">
        {!showViewHead && <h1 className="sr-only">{t('Notes')}</h1>}
        {createError && <p className="notes-error-text" role="alert">{createError}</p>}
        {pageError && <p className="notes-error-text" role="alert">{pageError}<button type="button" className="notes-icon-btn" onClick={() => setPageError('')} aria-label={t('Close')}><X size={14} aria-hidden="true" /></button></p>}
        {showViewHead && <div className="notes-view-head">
          <h1 className="notes-view-title" dir="auto">{viewTitle}</h1>
        </div>}
        {showBin && <div className="notes-bin-banner">
          {binArmed
            ? <>
              <span>{t('Empty bin? All notes in Recycle Bin will be permanently deleted.')}</span>
              <div className="notes-bin-actions">
                <ProductAction variant="primary" busy={busyId === 'bin'} disabled={!binDeletable} onClick={() => void emptyBin()}>{t('Empty Bin')}</ProductAction>
                <ProductAction variant="quiet" onClick={() => setBinArmed(false)}>{t('Cancel')}</ProductAction>
              </div>
            </>
            : <>
              <span>{t('Notes in the Recycle Bin are deleted after 7 days.')}</span>
              <ProductAction variant="quiet" disabled={!binDeletable || Boolean(busyId)} onClick={() => setBinArmed(true)}><Trash2 size={16} aria-hidden="true" />{t('Empty bin')}</ProductAction>
            </>}
        </div>}
        {view === 'notes' && !searching && (draft
          ? <NoteEditor key={draft.key} inline draftContent={draft.content} startDrawing={draft.startDrawing === true} {...editorProps} />
          : <QuickCapture t={t} onNote={() => openDraft(blankNote())} onList={() => openDraft(newListContent())}
            onDrawing={() => openDraft(blankNote(), { startDrawing: true })} onImage={() => setQuickImageOpen(true)} />)}
        {listPending ? <WorkspaceSkeleton label={t('Loading…')} variant="compact" rows={4} />
          : listError ? <StateMessage tone="error" title={t('Notes could not be loaded.')}>
            <ProductAction busy={listFetching} onClick={retryList}>{t('Try again')}</ProductAction>
          </StateMessage>
          : board.total === 0 ? <StateMessage title={emptyTitle}
            illustration={!searching && !filterTag && view === 'notes' ? 'notes' : undefined} />
          : view === 'reminders' ? <>
            {board.reminderGroups.overdue.length > 0 && <section className="notes-section" aria-label={t('Overdue')}>
              <h2 className="notes-section-label">{t('Overdue')}</h2>
              <NoteCardMasonry cards={board.reminderGroups.overdue} layout={layout} section="reminders" {...cardHandlers} />
            </section>}
            {board.reminderGroups.upcoming.length > 0 && <section className="notes-section" aria-label={t('Upcoming')}>
              <h2 className="notes-section-label">{t('Upcoming')}</h2>
              <NoteCardMasonry cards={board.reminderGroups.upcoming} layout={layout} section="reminders" {...cardHandlers} />
            </section>}
          </> : <>
            {board.pins.length > 0 && <section className="notes-section" aria-label={t('Pinned')}>
              <h2 className="notes-section-label">{t('Pinned')}</h2>
              <NoteCardMasonry cards={board.pins} layout={layout} section="pins" {...cardHandlers} />
            </section>}
            {board.others.length > 0 && (board.pins.length > 0 && board.grouped
              ? <section className="notes-section" aria-label={t('Others')}>
                <h2 className="notes-section-label">{t('Others')}</h2>
                <NoteCardMasonry cards={board.others} layout={layout} section="others" {...cardHandlers} />
              </section>
              : <NoteCardMasonry cards={board.others} layout={layout} section={showBin ? 'trash' : 'others'} {...cardHandlers} />)}
          </>}
      </div>
    </div>
    {quickImageOpen && <NoteImageSourceDialog t={t} locale={locale} open={quickImageOpen} onOpenChange={next => { if (!next) setQuickImageOpen(false); }}
      onChooseFiles={() => { setQuickImageOpen(false); setQuickFilesOpen(true); }} onPick={handleQuickImage} filesClient={filesClient} />}
    {quickFilesOpen && <FilesPickerDialog locale={locale} open={quickFilesOpen} onOpenChange={setQuickFilesOpen} onPick={handleQuickImage} filter={isImageFile} t={t}
      workspaceId={ctx?.workspaceId} accountId={account?.id} title={t('Add image')} />}
    {settingsOpen && <NotesSettingsDialog t={t} locale={locale} settings={settings} onChange={changeSettings} darkMode={darkMode}
      darkPending={darkAction.pending} darkStatus={darkAction.status} canToggleDark={Boolean(updateDisplaySettings)}
      onToggleDark={toggleDark} notificationsSupported={notificationsSupported} notificationPermission={notificationPermission}
      onEnableNotifications={enableNotifications} onClose={() => setSettingsOpen(false)} />}
    {labelsOpen && <EditLabelsDialog t={t} locale={locale} labels={allLabels} onRename={renameLabel} onDelete={deleteLabel} onCreate={createLabel} onClose={() => setLabelsOpen(false)} />}
    {cardLabelTarget && <LabelNoteDialog t={t} locale={locale} labels={allLabels} selected={cardLabelTarget.tags}
      onToggle={tag => void toggleCardLabel(tag)} onCreate={name => { void createLabel(name); void toggleCardLabel(name); }} onClose={() => setCardLabelTarget(null)} />}
    {cardCollab && <CollaboratorDialog t={t} locale={locale} itemId={cardCollab.id} canShare={cardCollab.canShare} filesClient={filesClient} client={client} onClose={() => setCardCollab(null)} />}
    {cardImageTarget && !cardFilesOpen && <NoteImageSourceDialog t={t} locale={locale} open onOpenChange={next => { if (!next) setCardImageTarget(null); }}
      onChooseFiles={() => setCardFilesOpen(true)} onPick={handleCardImagePick} filesClient={filesClient}
      atLimit={(cardImageTarget.content?.attachments || []).length >= NOTE_MAX_ATTACHMENTS} />}
    {cardImageTarget && cardFilesOpen && <FilesPickerDialog locale={locale} open onOpenChange={next => { if (!next) { setCardFilesOpen(false); setCardImageTarget(null); } }} onPick={handleCardImagePick} filter={isImageFile} t={t}
      workspaceId={ctx?.workspaceId} accountId={account?.id} title={t('Add image')} />}
    {deleteForeverTarget && <Dialog open onOpenChange={next => { if (!next && !busyId) setDeleteForeverTarget(null); }}>
      <DialogContent lang={locale} className="notes-dialog notes-delete-dialog">
        <DialogHeader><DialogTitle>{t('Delete note forever?')}</DialogTitle><DialogDescription className="sr-only">{t('Delete note forever?')}</DialogDescription></DialogHeader>
        <div className="notes-dialog-body">
          <p className="notes-muted" dir="auto">{deleteForeverTarget.note.name || t('Untitled note')}</p>
        </div>
        <DialogFooter className="notes-dialog-actions">
          <ProductAction variant="quiet" disabled={Boolean(busyId)} onClick={() => setDeleteForeverTarget(null)}>{t('Cancel')}</ProductAction>
          <button type="button" className="notes-danger-btn" disabled={Boolean(busyId)} onClick={() => void confirmDeleteForever()}>{t('Delete')}</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>}
    {reminderAlerts.length > 0 && <div className="notes-reminder-alerts" aria-live="assertive">
      {reminderAlerts.map(alert => <div key={alert.key} className="note-snackbar notes-reminder-alert" role="alert">
        <BellRing size={18} aria-hidden="true" />
        <div className="notes-reminder-alert-text">
          <strong dir="auto">{alert.title}</strong>
          <span dir="auto">{alert.body}</span>
          <time dateTime={alert.reminderAt}>{formatReminder(alert.reminderAt, locale)}</time>
        </div>
        <button type="button" className="notes-link-btn" onClick={() => { dismissReminder(alert.key); openItem(alert.id); }}>{t('Open note')}</button>
        <button type="button" className="notes-link-btn" onClick={() => dismissReminder(alert.key)}>{t('Dismiss')}</button>
      </div>)}
    </div>}
    {itemId && <section className="notes-editor-pane" aria-label={t('Note editor')}>
      <NoteEditor key={itemId} itemId={itemId} startDrawing={params.get('draw') === '1'} {...editorProps} />
    </section>}
  </div>;
}

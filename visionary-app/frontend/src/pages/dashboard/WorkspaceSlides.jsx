import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ChevronLeft, ChevronRight, Copy, Download, Eye, EyeOff, Image as ImageIcon, MonitorPlay, Plus, Presentation, Redo2, Shapes, Trash2, Type, Undo2, Upload, X,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import ProductAction from '@/components/ui/ProductAction';
import {
  CommentsPanel, downloadBlob, EditorHeader, FilesPickerDialog, NativeAppLibrary, ResourceShareDialog, useNativeItem, VersionHistoryPanel,
} from '@/components/dashboard/WorkspaceAppsShared';
import {
  SLIDE_HEIGHT, SLIDE_WIDTH, chartTypeOptions, cloneSlideData, duplicateElementData, hasVisibleSlides, normalizeSlideDeck, parseChartElement,
  presentPosition, presentStartIndex, shapeClipPath, slideBackgroundPalette, stepPresentIndex, themeFontFamily,
} from '@/lib/slideFormat';
import '@/styles/workspace-apps.css';

const W = SLIDE_WIDTH, H = SLIDE_HEIGHT;
const THEMES = [
  { id: 'light', label: 'Light', background: '#ffffff', foreground: '#1d1d1f', accent: '#0071e3', font: 'system' },
  { id: 'dark', label: 'Dark', background: '#111113', foreground: '#f5f5f7', accent: '#64a8ff', font: 'system' },
  { id: 'warm', label: 'Warm', background: '#fbf7ef', foreground: '#3a2c20', accent: '#b45309', font: 'system' },
  { id: 'editorial', label: 'Editorial', background: '#f7f3ec', foreground: '#2b2520', accent: '#a44a2a', font: 'serif' },
  { id: 'ocean', label: 'Ocean', background: '#0a1b2a', foreground: '#e8f3ff', accent: '#4cc9f0', font: 'system' },
];
function themeFor(theme) { return THEMES.find(row => row.id === theme?.id) || (theme ? { ...THEMES[0], ...theme } : THEMES[0]); }
function newSlide(theme, title = '') {
  return { id: crypto.randomUUID(), hidden: false, background: theme?.background || '#ffffff', notes: '', elements: title ? [{ id: crypto.randomUUID(), type: 'text', x: 80, y: 90, w: 1120, h: 110, text: title, size: 44, weight: 600, color: theme?.foreground || '#1d1d1f', align: 'left' }] : [] };
}
function newTextElement(theme) { return { id: crypto.randomUUID(), type: 'text', x: 140, y: 240, w: 640, h: 120, text: 'Double-click the inspector to edit text', size: 32, weight: 500, color: theme?.foreground || '#1d1d1f', align: 'left' }; }
function newShapeElement(kind = 'rect') { return { id: crypto.randomUUID(), type: 'shape', shape: kind, x: 180, y: 260, w: 320, h: 200, fill: '#0071e3', radius: kind === 'circle' ? '50%' : kind === 'pill' ? '999px' : kind === 'line' || kind === 'triangle' || kind === 'star' ? '0' : '18px' }; }
function newChartElement() { return { id: crypto.randomUUID(), type: 'chart', chartType: 'bar', x: 160, y: 220, w: 560, h: 320, labels: 'A,B,C', values: '12,24,18', fill: '#0071e3' }; }
function newImageElement() { return { id: crypto.randomUUID(), type: 'image', itemId: null, x: 300, y: 180, w: 480, h: 320, alt: '' }; }
function blankDeck(name, theme = THEMES[0]) { return { title: name, theme: { ...theme }, slides: [newSlide(theme, name)] }; }
function shapeRadius(kind) { return kind === 'circle' ? '50%' : kind === 'pill' ? '999px' : kind === 'line' || kind === 'triangle' || kind === 'star' ? '0' : '18px'; }

function SlideFileImage({ itemId, filesClient, alt, t }) {
  const [url, setUrl] = useState(''); const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true, objectUrl = '';
    setUrl(''); setFailed(false);
    if (!itemId) return undefined;
    filesClient.content(itemId).then(({ blob }) => { if (!alive) return; objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); }).catch(() => alive && setFailed(true));
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [itemId, filesClient]);
  if (!itemId) return <div className="slide-image-empty"><ImageIcon size={28} aria-hidden="true" /><span>{t('No image selected')}</span></div>;
  if (failed) return <div className="slide-image-empty"><ImageIcon size={28} aria-hidden="true" /><span>{t('Image unavailable')}</span></div>;
  if (!url) return <div className="slide-image-empty"><span>{t('Loading…')}</span></div>;
  return <img src={url} alt={alt || ''} draggable={false} />;
}
function chartColors(fill) { return [fill || '#0071e3', '#34a853', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4']; }
function ElementView({ el, theme, filesClient, mini = false, t }) {
  if (el.type === 'text') return <div className="slide-el-text" style={{ fontSize: (el.size || 32) * (mini ? 0.25 : 1), fontWeight: el.weight || 500, color: el.color || theme.foreground, textAlign: el.align || 'left', fontStyle: el.italic ? 'italic' : 'normal', textDecoration: el.underline ? 'underline' : 'none', fontFamily: themeFontFamily(theme) }}>{el.text}</div>;
  if (el.type === 'shape') return <div className="slide-el-shape" style={{ background: el.fill || '#0071e3', borderRadius: el.radius || shapeRadius(el.shape), clipPath: shapeClipPath(el.shape), height: el.shape === 'line' ? Math.max(4, 8 * (mini ? 0.25 : 1)) : '100%' }} />;
  if (el.type === 'image') return <div className="slide-el-image"><SlideFileImage itemId={el.itemId} filesClient={filesClient} alt={el.alt} t={t} /></div>;
  if (el.type === 'chart') {
    const { labels, values } = parseChartElement(el);
    if (!values.length) return <div className="slide-chart-empty"><span>{t('Chart')}</span></div>;
    const chartType = el.chartType || 'bar';
    const width = 400, height = 240, pad = 36;
    if (chartType === 'pie') {
      const total = values.reduce((sum, value) => sum + Math.abs(value), 0) || 1;
      const cx = 130, cy = 120, radius = 86;
      let angle = -Math.PI / 2;
      const slices = values.map((value, i) => {
        const sweep = Math.abs(value) / total * Math.PI * 2;
        const start = angle, end = angle + sweep; angle = end;
        const x1 = cx + radius * Math.cos(start), y1 = cy + radius * Math.sin(start);
        const x2 = cx + radius * Math.cos(end), y2 = cy + radius * Math.sin(end);
        return { path: `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 ${sweep > Math.PI ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`, color: chartColors(el.fill)[i % 6], label: labels[i] || String(i + 1), value };
      });
      return <svg viewBox={`0 0 ${width} ${height}`} className="slide-el-chart" role="img" aria-label={t('Chart')}>
        {slices.map((slice, i) => <path key={i} d={slice.path} fill={slice.color} stroke={theme.background} strokeWidth="1.5" />)}
        {slices.slice(0, 5).map((slice, i) => <g key={i}><rect x="242" y={50 + i * 26} width="11" height="11" rx="2" fill={slice.color} /><text x="260" y={60 + i * 26} fontSize="12" fill={theme.foreground}>{slice.label.slice(0, 12)}</text></g>)}
      </svg>;
    }
    const max = Math.max(...values.map(value => Math.abs(value)), 1), min = Math.min(...values, 0), span = Math.max(max - min, 1);
    const y = value => height - pad - ((value - min) / span) * (height - pad - 22);
    if (chartType === 'line') return <svg viewBox={`0 0 ${width} ${height}`} className="slide-el-chart" role="img" aria-label={t('Chart')}>
      <line x1={pad} y1={height - pad} x2={width - 12} y2={height - pad} stroke={theme.foreground} strokeOpacity=".2" />
      <polyline fill="none" stroke={el.fill || theme.accent} strokeWidth="3" points={values.map((value, i) => `${pad + (i + 0.5) * ((width - pad - 18) / values.length)},${y(value)}`).join(' ')} />
      {values.map((value, i) => <circle key={i} cx={pad + (i + 0.5) * ((width - pad - 18) / values.length)} cy={y(value)} r="5" fill={el.fill || theme.accent} />)}
      {values.map((value, i) => <text key={i} x={pad + (i + 0.5) * ((width - pad - 18) / values.length)} y={height - 12} textAnchor="middle" fontSize="12" fill={theme.foreground}>{(labels[i] || '').slice(0, 8)}</text>)}
    </svg>;
    return <svg viewBox={`0 0 ${width} ${height}`} className="slide-el-chart" role="img" aria-label={t('Chart')}>
      {values.map((value, i) => { const bw = (width - pad - 18) / Math.max(values.length, 1), h = (Math.abs(value) / max) * 160; return <g key={i}><rect x={pad + i * bw + bw * 0.15} y={205 - h} width={bw * 0.7} height={Math.max(2, h)} rx="6" fill={chartColors(el.fill)[i % 6]} /><text x={pad + i * bw + bw / 2} y={224} textAnchor="middle" fontSize="12" fill={theme.foreground}>{(labels[i] || '').trim().slice(0, 8)}</text></g>; })}
    </svg>;
  }
  return null;
}

export default function WorkspaceSlides() {
  const { ctx } = useWorkspace(); const { account } = useAuth(); const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const [params] = useSearchParams(); const itemId = params.get('item');
  const client = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const queryRoot = useMemo(() => ['account', account?.id, 'workspace-apps', ctx?.workspaceId], [account?.id, ctx?.workspaceId]);
  if (!itemId) return <NativeAppLibrary app="slides" title={t('Slides')} Icon={Presentation} t={t} client={client} queryRoot={queryRoot} locale={locale}
    description={t('Presentations with editable slides, notes and presenting mode.')}
    templates={[
      { id: 'lesson', label: t('Lesson deck'), description: t('Title, objectives and key idea slides'), content: name => ({ ...blankDeck(name), slides: [
        newSlide(THEMES[0], name), { ...newSlide(THEMES[0]), elements: [{ ...newTextElement(THEMES[0]), text: 'Learning objectives', size: 38, weight: 600, x: 80, y: 90, w: 1000, h: 80 }, { ...newShapeElement('rect'), x: 1100, y: 560, w: 90, h: 90, fill: '#0071e3' }] },
        { ...newSlide(THEMES[0]), elements: [{ ...newTextElement(THEMES[0]), text: 'Key idea', size: 38, weight: 600, x: 80, y: 90, w: 1000, h: 80 }, { ...newChartElement(), x: 120, y: 250, w: 620, h: 340 }] },
      ] }) },
      { id: 'report', label: t('Project pitch'), description: t('Problem, approach and results slides'), content: name => ({ ...blankDeck(name, THEMES[1]), slides: [newSlide(THEMES[1], name), { ...newSlide(THEMES[1]), elements: [{ ...newTextElement(THEMES[1]), text: 'Problem & approach', size: 38, weight: 600, x: 80, y: 90, w: 1000, h: 80 }] }] }) },
      { id: 'portfolio', label: t('Portfolio'), description: t('Title, about, selected work and contact slides'), content: name => ({ ...blankDeck(name, THEMES[3]), theme: { ...THEMES[3] }, slides: [
        newSlide(THEMES[3], name),
        { ...newSlide(THEMES[3]), elements: [{ ...newTextElement(THEMES[3]), text: 'About me', size: 38, weight: 600, x: 80, y: 90, w: 1000, h: 80 }, { ...newTextElement(THEMES[3]), text: 'A short introduction to my work and the things I care about.', x: 80, y: 220, w: 1080, h: 180 }] },
        { ...newSlide(THEMES[3]), elements: [{ ...newTextElement(THEMES[3]), text: 'Selected work', size: 38, weight: 600, x: 80, y: 90, w: 1000, h: 80 }, { ...newShapeElement('pill'), x: 80, y: 250, w: 320, h: 260, fill: THEMES[3].accent }, { ...newTextElement(THEMES[3]), text: 'Project highlights and outcomes', x: 460, y: 260, w: 700, h: 220 }] },
        { ...newSlide(THEMES[3]), elements: [{ ...newTextElement(THEMES[3]), text: 'Contact', size: 38, weight: 600, x: 80, y: 90, w: 1000, h: 80 }, { ...newTextElement(THEMES[3]), text: 'Add your preferred contact details here.', x: 80, y: 230, w: 1080, h: 140 }] },
      ] }) },
    ]} />;
  return <SlideEditor key={itemId} itemId={itemId} ctx={ctx} account={account} locale={locale} t={t} client={client} queryRoot={queryRoot} />;
}

function SlideEditor({ itemId, ctx, account, locale, t, client, queryRoot }) {
  const [, setParams] = useSearchParams();
  const { query, queryClient } = useNativeItem(client, queryRoot, itemId);
  const filesClient = useMemo(() => createWorkspaceFilesClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const [deck, setDeck] = useState(null);
  const deckRef = useRef(null); const revisionRef = useRef(1);
  const [lastSaved, setLastSaved] = useState(''); const [saveState, setSaveState] = useState('saved'); const [message, setMessage] = useState('');
  const [activeSlideId, setActiveSlideId] = useState(null); const [selectedElementId, setSelectedElementId] = useState(null);
  const [panel, setPanel] = useState(null); const [shareOpen, setShareOpen] = useState(false); const [pickerOpen, setPickerOpen] = useState(false);
  const [presenting, setPresentIndex] = useState(null); const [showNotes, setShowNotes] = useState(false);
  const [undoStack, setUndoStack] = useState([]); const [redoStack, setRedoStack] = useState([]);
  const loaded = useRef(false); const saving = useRef(false); const dragRef = useRef(null);
  const stageRef = useRef(null); const imageInput = useRef(null);

  function adoptDeck(input, { resetSelection = false } = {}) {
    const next = normalizeSlideDeck(input, query.data?.item?.name || 'Presentation');
    deckRef.current = next; setDeck(next);
    const slideExists = next.slides.some(slide => slide.id === activeSlideId);
    if (!slideExists) setActiveSlideId(next.slides[0].id);
    if (resetSelection) setSelectedElementId(null);
    const activeNow = next.slides.find(slide => slide.id === (slideExists ? activeSlideId : next.slides[0].id)) || next.slides[0];
    if (selectedElementId && !activeNow?.elements?.some(el => el.id === selectedElementId)) setSelectedElementId(null);
    setSaveState(JSON.stringify(next) === lastSaved ? 'saved' : 'saving');
  }
  useEffect(() => {
    if (!query.data || loaded.current) return;
    loaded.current = true; const next = normalizeSlideDeck(query.data.content, query.data.item?.name || 'Presentation');
    deckRef.current = next; setDeck(next); revisionRef.current = query.data.revision; setLastSaved(JSON.stringify(query.data.content)); setSaveState('saved');
    setActiveSlideId(next.slides[0]?.id || null);
  }, [query.data]);
  async function saveNow(explicit = null) {
    const next = explicit || deckRef.current;
    if (!next || saving.current) return null;
    const json = JSON.stringify(next); if (json === lastSaved) return null;
    saving.current = true; setSaveState('saving');
    try {
      const result = await client.save(itemId, next, revisionRef.current);
      revisionRef.current = result.revision; setLastSaved(JSON.stringify(result.content)); setSaveState('saved');
      queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result); return result;
    } catch (cause) {
      setSaveState('error'); setMessage(cause?.code === 'revision_conflict' ? t('This deck changed elsewhere. Reload before saving again.') : t('Could not save. Your changes remain in this tab.')); return null;
    } finally { saving.current = false; }
  }
  useEffect(() => {
    if (!loaded.current || !deck) return undefined;
    const json = JSON.stringify(deck); if (json === lastSaved) { setSaveState(state => state === 'saved' ? state : 'saved'); return undefined; }
    setSaveState('saving'); const timer = setTimeout(() => { void saveNow(deck); }, 850); return () => clearTimeout(timer);
  }, [deck, lastSaved]);
  function pushSnapshot(snapshot = deckRef.current) { setUndoStack(stack => [...stack.slice(-29), snapshot]); setRedoStack([]); }
  function setDeckNext(next, history = true) {
    if (!next) return;
    if (history && deckRef.current) pushSnapshot();
    deckRef.current = next; setDeck(next);
    if (JSON.stringify(next) !== lastSaved) setSaveState('saving'); else setSaveState('saved');
  }
  function undo() {
    if (!undoStack.length) return;
    const current = deckRef.current; const previous = undoStack[undoStack.length - 1];
    setRedoStack(stack => [...stack, current]); setUndoStack(stack => stack.slice(0, -1));
    adoptDeck(previous, { resetSelection: true });
  }
  function redo() {
    if (!redoStack.length) return;
    const current = deckRef.current; const next = redoStack[redoStack.length - 1];
    setUndoStack(stack => [...stack, current]); setRedoStack(stack => stack.slice(0, -1));
    adoptDeck(next, { resetSelection: true });
  }
  const activeSlide = deck?.slides?.find(slide => slide.id === activeSlideId) || deck?.slides?.[0];
  const selectedElement = activeSlide?.elements?.find(el => el.id === selectedElementId) || null;
  function currentSlideFromRef() {
    const current = deckRef.current; if (!current) return null;
    return current.slides.find(slide => slide.id === activeSlideId) || current.slides[0];
  }
  function updateSlide(patch, history = true) {
    const current = deckRef.current; const slide = currentSlideFromRef(); if (!current || !slide) return;
    setDeckNext({ ...current, slides: current.slides.map(row => row.id === slide.id ? { ...row, ...patch } : row) }, history);
  }
  function updateElement(id, patch, history = true) {
    const current = deckRef.current; const slide = currentSlideFromRef(); if (!current || !slide) return;
    const elements = (slide.elements || []).map(el => el.id === id ? { ...el, ...patch } : el);
    setDeckNext({ ...current, slides: current.slides.map(row => row.id === slide.id ? { ...row, elements } : row) }, history);
  }
  function addSlide() {
    const current = deckRef.current; const theme = { ...themeFor(current.theme) }; const slide = newSlide(theme);
    const active = currentSlideFromRef();
    const index = Math.max(0, current.slides.findIndex(row => row.id === active?.id));
    const slides = [...current.slides]; slides.splice(index + 1, 0, slide);
    setDeckNext({ ...current, slides }); setActiveSlideId(slide.id); setSelectedElementId(null);
  }
  function duplicateSlide() {
    const current = deckRef.current; const active = currentSlideFromRef(); if (!active) return;
    const copy = cloneSlideData(active);
    const index = current.slides.findIndex(row => row.id === active.id); const slides = [...current.slides]; slides.splice(index + 1, 0, copy);
    setDeckNext({ ...current, slides }); setActiveSlideId(copy.id); setSelectedElementId(null);
  }
  function deleteSlide() {
    const current = deckRef.current; if (current.slides.length <= 1) return;
    const active = currentSlideFromRef(); if (!active) return;
    const index = current.slides.findIndex(row => row.id === active.id); const slides = current.slides.filter(row => row.id !== active.id);
    setDeckNext({ ...current, slides }); const next = slides[Math.max(0, Math.min(slides.length - 1, index - 1))]; setActiveSlideId(next.id); setSelectedElementId(null);
  }
  function moveSlideTo(index, direction) {
    const current = deckRef.current; const target = index + direction; if (target < 0 || target >= current.slides.length) return;
    const slides = [...current.slides]; [slides[index], slides[target]] = [slides[target], slides[index]];
    setDeckNext({ ...current, slides });
  }
  function toggleHidden() {
    if (!activeSlide) return;
    updateSlide({ hidden: !activeSlide.hidden });
    setMessage(activeSlide.hidden ? t('Slide is visible again.') : t('Slide hidden from the presentation.'));
  }
  function addElement(type, extra = {}) {
    const theme = themeFor(deckRef.current?.theme);
    const el = type === 'text' ? newTextElement(theme) : type === 'shape' ? newShapeElement(extra.shape) : type === 'chart' ? newChartElement() : newImageElement();
    updateSlide({ elements: [...(activeSlide.elements || []), el] }); setSelectedElementId(el.id);
  }
  function deleteElement() {
    if (!selectedElementId) return;
    updateSlide({ elements: (activeSlide.elements || []).filter(el => el.id !== selectedElementId) }); setSelectedElementId(null);
  }
  function duplicateElement() {
    if (!selectedElement) return;
    const copy = duplicateElementData(selectedElement);
    updateSlide({ elements: [...(activeSlide.elements || []), copy] }); setSelectedElementId(copy.id);
  }
  function layerElement(direction) {
    if (!selectedElement) return; const elements = [...(activeSlide.elements || [])]; const index = elements.findIndex(el => el.id === selectedElement.id), target = index + direction;
    if (target < 0 || target >= elements.length) return; [elements[index], elements[target]] = [elements[target], elements[index]]; updateSlide({ elements });
  }
  function applyTheme(themeId) {
    const current = deckRef.current; const oldTheme = themeFor(current.theme); const theme = THEMES.find(row => row.id === themeId) || THEMES[0];
    const slides = current.slides.map(slide => ({
      ...slide, background: theme.background,
      elements: (slide.elements || []).map(el => {
        if (el.type === 'text') return { ...el, color: theme.foreground };
        if ((el.type === 'shape' || el.type === 'chart') && (!el.fill || el.fill === oldTheme.accent || el.fill === '#0071e3')) return { ...el, fill: theme.accent };
        return el;
      }),
    }));
    setDeckNext({ ...current, theme: { ...theme }, slides });
  }
  function applyBackgroundToAll() {
    const current = deckRef.current; const background = activeSlide?.background || current.theme?.background || '#ffffff';
    setDeckNext({ ...current, slides: current.slides.map(slide => ({ ...slide, background })) });
    setMessage(t('Background applied to all slides.'));
  }
  function pickImage(file) {
    if (selectedElement?.type === 'image') updateElement(selectedElement.id, { itemId: file.id, alt: selectedElement.alt || file.name });
    else {
      const el = { ...newImageElement(), itemId: file.id, alt: file.name };
      updateSlide({ elements: [...(activeSlide.elements || []), el] }); setSelectedElementId(el.id);
    }
    setPickerOpen(false);
  }
  async function onImageFile(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file || selectedElement?.type !== 'image') return;
    if (!String(file.type || '').startsWith('image/')) { setMessage(t('Choose an image file.')); return; }
    setMessage(t('Uploading image…'));
    try {
      const result = await filesClient.upload(file, { parentId: null });
      updateElement(selectedElement.id, { itemId: result.item.id, alt: selectedElement.alt || file.name });
      setMessage(t('Image uploaded'));
    } catch { setMessage(t('Image could not be uploaded.')); }
  }
  function exportJson() { downloadBlob(new Blob([JSON.stringify(deckRef.current, null, 2)], { type: 'application/json' }), `${query.data?.item?.name || 'deck'}.json`); }
  function restored(result) {
    loaded.current = true; revisionRef.current = result.revision; setLastSaved(JSON.stringify(result.content)); setSaveState('saved'); setPanel(null);
    setUndoStack([]); setRedoStack([]); setPresentIndex(null); setSelectedElementId(null);
    adoptDeck(result.content, { resetSelection: true });
    queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result);
  }
  function startDrag(event, el, mode = 'move') {
    if (!editable || event.button !== 0) return;
    event.preventDefault(); event.stopPropagation(); setSelectedElementId(el.id);
    const rect = stageRef.current?.getBoundingClientRect(); if (!rect) return;
    dragRef.current = { id: el.id, mode, startX: event.clientX, startY: event.clientY, x: el.x, y: el.y, w: el.w, h: el.h, scaleX: W / rect.width, scaleY: H / rect.height, baseDeck: deckRef.current, snapshotPushed: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function moveDrag(event) {
    const drag = dragRef.current; if (!drag) return;
    const dx = (event.clientX - drag.startX) * drag.scaleX, dy = (event.clientY - drag.startY) * drag.scaleY;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    if (!drag.snapshotPushed) { pushSnapshot(drag.baseDeck); drag.snapshotPushed = true; }
    if (drag.mode === 'resize') updateElement(drag.id, { w: Math.max(40, Math.round(drag.w + dx)), h: Math.max(30, Math.round(drag.h + dy)) }, false);
    else updateElement(drag.id, { x: Math.round(drag.x + dx), y: Math.round(drag.y + dy) }, false);
  }
  function endDrag() { dragRef.current = null; }
  function startPresenting() {
    const current = deckRef.current; const activeIndex = current.slides.findIndex(slide => slide.id === activeSlideId);
    const index = presentStartIndex(current.slides, activeIndex);
    if (index === null) { setMessage(t('Show at least one slide before presenting.')); return; }
    setShowNotes(false); setPresentIndex(index);
  }
  useEffect(() => {
    if (presenting === null) return undefined;
    const onKey = event => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if (event.key === 'Escape') { setPresentIndex(null); return; }
      if (event.key.toLowerCase() === 'n' && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); setShowNotes(value => !value); return; }
      if (event.key === 'ArrowRight' || event.key === ' ' || event.key === 'PageDown') { event.preventDefault(); setPresentIndex(index => stepPresentIndex(deckRef.current.slides, index, 1)); }
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') { event.preventDefault(); setPresentIndex(index => stepPresentIndex(deckRef.current.slides, index, -1)); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [presenting]);
  useEffect(() => {
    if (!selectedElementId) return undefined;
    const onKey = event => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || document.activeElement?.isContentEditable) return;
      const step = event.shiftKey ? 1 : 10;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') { event.preventDefault(); duplicateElement(); return; }
      if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); deleteElement(); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); updateElement(selectedElementId, { x: Math.max(0, (selectedElement?.x || 0) - step) }); }
      if (event.key === 'ArrowRight') { event.preventDefault(); updateElement(selectedElementId, { x: Math.min(W - 40, (selectedElement?.x || 0) + step) }); }
      if (event.key === 'ArrowUp') { event.preventDefault(); updateElement(selectedElementId, { y: Math.max(0, (selectedElement?.y || 0) - step) }); }
      if (event.key === 'ArrowDown') { event.preventDefault(); updateElement(selectedElementId, { y: Math.min(H - 30, (selectedElement?.y || 0) + step) }); }
      if (event.key === 'Escape') setSelectedElementId(null);
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [selectedElementId, selectedElement, activeSlideId]);

  if (query.isPending) return <div className="v-page v-apps-page apps-center-state" lang={locale} role="status">{t('Loading…')}</div>;
  if (query.isError || !deck || !activeSlide) return <div className="v-page v-apps-page apps-center-state" lang={locale} role="alert"><h1>{t('Deck unavailable')}</h1><ProductAction onClick={() => setParams({})}>{t('Back to list')}</ProductAction></div>;
  const editable = query.data?.capabilities?.edit !== false;
  const theme = themeFor(deck.theme);
  const canPresent = hasVisibleSlides(deck.slides);
  const presentSlide = presenting !== null ? deck.slides[presenting] : null;
  const position = presenting !== null ? presentPosition(deck.slides, presenting) : { index: 0, total: 0 };

  return <div className="v-page v-apps-page v-apps-editor-page v-slides-page" lang={locale}>
    <input ref={imageInput} type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" aria-hidden="true" tabIndex={-1} onChange={onImageFile} />
    <EditorHeader item={query.data.item} t={t} onBack={() => { void saveNow(); setParams({}); }} onShare={() => setShareOpen(true)}
      onHistory={() => setPanel(panel === 'history' ? null : 'history')} onComments={() => setPanel(panel === 'comments' ? null : 'comments')} saveState={saveState}>
      <ProductAction variant="primary" onClick={startPresenting} disabled={!canPresent}><MonitorPlay size={16} aria-hidden="true" />{t('Present')}</ProductAction>
    </EditorHeader>
    {message && <div className="apps-notice" data-tone={saveState === 'error' ? 'error' : 'info'} role="status"><span>{message}</span><button type="button" onClick={() => setMessage('')} aria-label={t('Close')}><X size={15} aria-hidden="true" /></button></div>}
    <div className="slide-toolbar" role="toolbar" aria-label={t('Presentation tools')}>
      <button type="button" className="apps-tool" disabled={!editable || !undoStack.length} onClick={undo} aria-label={t('Undo')}><Undo2 size={16} aria-hidden="true" /></button>
      <button type="button" className="apps-tool" disabled={!editable || !redoStack.length} onClick={redo} aria-label={t('Redo')}><Redo2 size={16} aria-hidden="true" /></button>
      <button type="button" className="apps-tool" disabled={!editable} onClick={() => addElement('text')}><Type size={16} aria-hidden="true" />{t('Text')}</button>
      <button type="button" className="apps-tool" disabled={!editable} onClick={() => addElement('shape', { shape: 'rect' })}><Shapes size={16} aria-hidden="true" />{t('Shape')}</button>
      <button type="button" className="apps-tool" disabled={!editable} onClick={() => addElement('image')}><ImageIcon size={16} aria-hidden="true" />{t('Image')}</button>
      <button type="button" className="apps-tool" disabled={!editable} onClick={() => addElement('chart')}>{t('Chart')}</button>
      <button type="button" className="apps-tool" disabled={!editable} aria-pressed={Boolean(activeSlide.hidden)} onClick={toggleHidden}>{activeSlide.hidden ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}{t(activeSlide.hidden ? 'Show slide' : 'Hide slide')}</button>
      <label className="apps-tool-select-label">{t('Theme')}<select className="apps-tool-select" value={theme.id || 'light'} disabled={!editable} onChange={event => applyTheme(event.target.value)}>{THEMES.map(item => <option key={item.id} value={item.id}>{t(item.label)}</option>)}</select></label>
      <button type="button" className="apps-tool" onClick={exportJson}><Download size={16} aria-hidden="true" />{t('JSON')}</button>
      <button type="button" className="apps-tool" onClick={() => window.print()}>{t('Print / PDF')}</button>
    </div>
    <div className={`slides-layout ${panel ? 'has-panel' : ''}`}>
      <aside className="slide-rail" aria-label={t('Slides')}>
        <div className="slide-rail-actions">
          <button type="button" className="apps-icon-btn" disabled={!editable} onClick={addSlide} aria-label={t('Add slide')}><Plus size={18} aria-hidden="true" /></button>
          <button type="button" className="apps-icon-btn" disabled={!editable} onClick={duplicateSlide} aria-label={t('Duplicate slide')}><Copy size={16} aria-hidden="true" /></button>
          <button type="button" className="apps-icon-btn" disabled={!editable || deck.slides.length <= 1} onClick={deleteSlide} aria-label={t('Delete slide')}><Trash2 size={16} aria-hidden="true" /></button>
        </div>
        <ol className="slide-thumbs">
          {deck.slides.map((slide, index) => <li key={slide.id} data-hidden={slide.hidden || undefined}>
            <button type="button" className="slide-thumb" aria-current={slide.id === activeSlide.id ? 'true' : undefined} onClick={() => { setActiveSlideId(slide.id); setSelectedElementId(null); }}>
              <span>{index + 1}</span>
              <span className="slide-thumb-canvas" style={{ background: slide.background || theme.background }}>
                {(slide.elements || []).slice(0, 8).map(el => <span key={el.id} className="slide-thumb-el" data-type={el.type} style={{ left: `${(el.x / W) * 100}%`, top: `${(el.y / H) * 100}%`, width: `${(el.w / W) * 100}%`, height: `${(el.h / H) * 100}%`, background: el.type === 'shape' ? el.fill : undefined, color: el.type === 'text' ? el.color : undefined }} />)}
                {slide.hidden && <span className="slide-hidden-icon"><EyeOff size={13} aria-hidden="true" /></span>}
              </span>
              {slide.hidden && <span className="sr-only">{t('Hidden slide')}</span>}
            </button>
            <div className="slide-thumb-move">
              <button type="button" disabled={!editable || index === 0} onClick={() => moveSlideTo(index, -1)} aria-label={t('Move slide up')}><ChevronLeft size={15} aria-hidden="true" /></button>
              <button type="button" disabled={!editable || index === deck.slides.length - 1} onClick={() => moveSlideTo(index, 1)} aria-label={t('Move slide down')}><ChevronRight size={15} aria-hidden="true" /></button>
            </div>
          </li>)}
        </ol>
      </aside>
      <div className="slide-stage-wrap">
        <div ref={stageRef} className="slide-stage" style={{ background: activeSlide.background || theme.background, color: theme.foreground, fontFamily: themeFontFamily(theme) }}
          onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onClick={() => setSelectedElementId(null)}>
          {(activeSlide.elements || []).map(el => <div key={el.id} className="slide-el" data-type={el.type} data-selected={selectedElementId === el.id || undefined}
            style={{ left: `${(el.x / W) * 100}%`, top: `${(el.y / H) * 100}%`, width: `${(el.w / W) * 100}%`, height: `${(el.h / H) * 100}%` }}
            onClick={event => { event.stopPropagation(); setSelectedElementId(el.id); }} onPointerDown={event => startDrag(event, el)}>
            <ElementView el={el} theme={theme} filesClient={filesClient} t={t} />
            {selectedElementId === el.id && editable && <span className="slide-resize-handle" onPointerDown={event => startDrag(event, el, 'resize')} aria-hidden="true" />}
          </div>)}
        </div>
        <div className="slide-notes-bar">
          <label htmlFor="slide-speaker-notes">{t('Speaker notes')}</label>
          <textarea id="slide-speaker-notes" className="v-field" rows={2} maxLength={6000} disabled={!editable} value={activeSlide.notes || ''} placeholder={t('Add notes for this slide…')} onChange={event => updateSlide({ notes: event.target.value }, false)} />
        </div>
      </div>
      <aside className="apps-side-panel slide-inspector" aria-label={t('Inspector')}>
        <header><h2>{t('Inspector')}</h2></header>
        <div className="apps-side-scroll">
          {!selectedElement && <>
            <label className="apps-field">{t('Slide background')}<input type="color" value={activeSlide.background || theme.background} disabled={!editable} onChange={event => updateSlide({ background: event.target.value })} /></label>
            <div className="slide-bg-swatches" role="group" aria-label={t('Background presets')}>
              {slideBackgroundPalette.map(item => <button key={item.value} type="button" disabled={!editable} aria-label={t(item.label)} aria-pressed={String(activeSlide.background || '').toLowerCase() === item.value.toLowerCase()}
                className="slide-bg-swatch" style={{ background: item.value }} onClick={() => updateSlide({ background: item.value })} />)}
            </div>
            {editable && <ProductAction variant="secondary" onClick={applyBackgroundToAll}><Copy size={15} aria-hidden="true" />{t('Apply background to all slides')}</ProductAction>}
            <p className="apps-muted">{t('Select an object on the slide to edit its content and position.')}</p>
          </>}
          {selectedElement && <>
            {selectedElement.type === 'text' && <>
              <label className="apps-field">{t('Text')}<textarea className="v-field" rows={4} value={selectedElement.text || ''} disabled={!editable} onChange={event => updateElement(selectedElement.id, { text: event.target.value }, false)} /></label>
              <div className="apps-field-row"><label className="apps-field">{t('Size')}<input type="number" className="v-field" min="10" max="160" value={selectedElement.size || 32} disabled={!editable} onChange={event => updateElement(selectedElement.id, { size: Math.max(10, Math.min(160, Number(event.target.value) || 32)) })} /></label>
                <label className="apps-field">{t('Weight')}<select className="v-field" value={selectedElement.weight || 500} disabled={!editable} onChange={event => updateElement(selectedElement.id, { weight: Number(event.target.value) })}><option value="400">Regular</option><option value="500">Medium</option><option value="600">Semibold</option><option value="700">Bold</option></select></label></div>
              <div className="apps-field-row"><label className="apps-field">{t('Color')}<input type="color" value={selectedElement.color || theme.foreground} disabled={!editable} onChange={event => updateElement(selectedElement.id, { color: event.target.value })} /></label>
                <label className="apps-field">{t('Align')}<select className="v-field" value={selectedElement.align || 'left'} disabled={!editable} onChange={event => updateElement(selectedElement.id, { align: event.target.value })}><option value="left">{t('Left')}</option><option value="center">{t('Center')}</option><option value="right">{t('Right')}</option></select></label></div>
              <div className="slide-check-row">
                <label className="slide-check"><input type="checkbox" checked={Boolean(selectedElement.italic)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { italic: event.target.checked })} />{t('Italic')}</label>
                <label className="slide-check"><input type="checkbox" checked={Boolean(selectedElement.underline)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { underline: event.target.checked })} />{t('Underline')}</label>
              </div>
            </>}
            {selectedElement.type === 'shape' && <>
              <label className="apps-field">{t('Shape')}<select className="v-field" value={selectedElement.shape || 'rect'} disabled={!editable} onChange={event => updateElement(selectedElement.id, { shape: event.target.value, radius: shapeRadius(event.target.value) })}>
                <option value="rect">{t('Rectangle')}</option><option value="pill">{t('Rounded')}</option><option value="circle">{t('Circle')}</option><option value="line">{t('Line')}</option><option value="triangle">{t('Triangle')}</option><option value="star">{t('Star')}</option>
              </select></label>
              <label className="apps-field">{t('Fill')}<input type="color" value={selectedElement.fill || '#0071e3'} disabled={!editable} onChange={event => updateElement(selectedElement.id, { fill: event.target.value })} /></label>
            </>}
            {selectedElement.type === 'image' && <>
              <div className="slide-image-actions">
                <ProductAction variant="secondary" disabled={!editable} onClick={() => setPickerOpen(true)}><ImageIcon size={15} aria-hidden="true" />{t('Choose image from Files')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable} onClick={() => imageInput.current?.click()}><Upload size={15} aria-hidden="true" />{t('Upload image')}</ProductAction>
              </div>
              <label className="apps-field">{t('Alt text')}<input className="v-field" maxLength={300} value={selectedElement.alt || ''} disabled={!editable} placeholder={t('Describe the image for screen readers')} onChange={event => updateElement(selectedElement.id, { alt: event.target.value }, false)} /></label>
            </>}
            {selectedElement.type === 'chart' && <>
              <label className="apps-field">{t('Chart type')}<select className="v-field" value={selectedElement.chartType || 'bar'} disabled={!editable} onChange={event => updateElement(selectedElement.id, { chartType: event.target.value })}>
                {chartTypeOptions().map(type => <option key={type} value={type}>{t(type === 'bar' ? 'Bar chart' : type === 'line' ? 'Line chart' : 'Pie chart')}</option>)}
              </select></label>
              <label className="apps-field">{t('Labels')}<input className="v-field" value={selectedElement.labels || ''} disabled={!editable} onChange={event => updateElement(selectedElement.id, { labels: event.target.value }, false)} /></label>
              <label className="apps-field">{t('Values')}<input className="v-field" value={selectedElement.values || ''} disabled={!editable} onChange={event => updateElement(selectedElement.id, { values: event.target.value }, false)} /></label>
              <label className="apps-field">{t('Fill')}<input type="color" value={selectedElement.fill || theme.accent} disabled={!editable} onChange={event => updateElement(selectedElement.id, { fill: event.target.value })} /></label>
            </>}
            <div className="apps-field-row"><label className="apps-field">X<input type="number" className="v-field" value={Math.round(selectedElement.x)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { x: Number(event.target.value) })} /></label>
              <label className="apps-field">Y<input type="number" className="v-field" value={Math.round(selectedElement.y)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { y: Number(event.target.value) })} /></label></div>
            <div className="apps-field-row"><label className="apps-field">W<input type="number" className="v-field" min="20" value={Math.round(selectedElement.w)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { w: Math.max(20, Number(event.target.value)) })} /></label>
              <label className="apps-field">H<input type="number" className="v-field" min="20" value={Math.round(selectedElement.h)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { h: Math.max(20, Number(event.target.value)) })} /></label></div>
            <div className="slide-inspector-actions">
              <ProductAction variant="quiet" disabled={!editable} onClick={duplicateElement}><Copy size={15} aria-hidden="true" />{t('Duplicate')}</ProductAction>
              <ProductAction variant="quiet" disabled={!editable} onClick={() => layerElement(1)}>{t('Forward')}</ProductAction>
              <ProductAction variant="quiet" disabled={!editable} onClick={() => layerElement(-1)}>{t('Backward')}</ProductAction>
              <ProductAction variant="quiet" disabled={!editable} onClick={deleteElement}><Trash2 size={15} aria-hidden="true" />{t('Delete')}</ProductAction>
            </div>
          </>}
        </div>
      </aside>
      {panel === 'comments' && <CommentsPanel itemId={itemId} client={client} queryRoot={queryRoot} t={t} locale={locale} currentUid={account?.id} activeBlockId={activeSlide.id} describeBlock={id => { const slide = deck.slides.find(row => row.id === id); return slide ? t('Slide {number}', { number: deck.slides.indexOf(slide) + 1 }) : ''; }} onClose={() => setPanel(null)} />}
      {panel === 'history' && <VersionHistoryPanel itemId={itemId} client={client} onRestored={restored} t={t} locale={locale} onClose={() => setPanel(null)} />}
    </div>
    {presenting !== null && presentSlide && <div className="slide-present" role="dialog" aria-modal="true" aria-label={t('Presenting {title}', { title: query.data.item.name })}>
      <div className="slide-stage slide-present-stage" style={{ background: presentSlide.background || theme.background, color: theme.foreground, fontFamily: themeFontFamily(theme) }}>
        {(presentSlide.elements || []).map(el => <div key={el.id} className="slide-el" data-type={el.type} style={{ left: `${(el.x / W) * 100}%`, top: `${(el.y / H) * 100}%`, width: `${(el.w / W) * 100}%`, height: `${(el.h / H) * 100}%` }}><ElementView el={el} theme={theme} filesClient={filesClient} t={t} /></div>)}
      </div>
      {showNotes && <aside className="slide-present-notes" aria-label={t('Speaker notes')}><strong>{t('Speaker notes')}</strong><p>{presentSlide.notes || t('No speaker notes for this slide.')}</p></aside>}
      <div className="slide-present-controls">
        <button type="button" onClick={() => setPresentIndex(index => stepPresentIndex(deckRef.current.slides, index, -1))} disabled={position.index <= 1} aria-label={t('Previous slide')}><ChevronLeft size={18} aria-hidden="true" /></button>
        <span>{position.index} / {position.total}</span>
        <button type="button" onClick={() => setPresentIndex(index => stepPresentIndex(deckRef.current.slides, index, 1))} disabled={position.index >= position.total} aria-label={t('Next slide')}><ChevronRight size={18} aria-hidden="true" /></button>
        <button type="button" onClick={() => setShowNotes(value => !value)} aria-pressed={showNotes}>{t('Speaker notes')}</button>
        <button type="button" onClick={() => setPresentIndex(null)} aria-label={t('Exit presentation')}>{t('Exit')}</button>
      </div>
      <div className="slide-present-progress" aria-hidden="true"><span style={{ width: `${position.total ? (position.index / position.total) * 100 : 0}%` }} /></div>
    </div>}
    <ResourceShareDialog open={shareOpen} onOpenChange={setShareOpen} item={query.data.item} workspaceId={ctx?.workspaceId} accountId={account?.id} t={t} locale={locale} />
    <FilesPickerDialog open={pickerOpen} onOpenChange={setPickerOpen} onPick={pickImage} t={t} workspaceId={ctx?.workspaceId} accountId={account?.id}
      filter={file => String(file.mimeType || '').startsWith('image/')} title={t('Choose an image from Files')} />
  </div>;
}

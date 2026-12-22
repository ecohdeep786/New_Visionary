import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Copy, Download, Frame, Image as ImageIcon, LayoutGrid, Maximize2, Plus, Redo2, RotateCcw, Shapes, StickyNote, ThumbsUp, Trash2, Type, Undo2, Workflow, X, ZoomIn, ZoomOut,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import ProductAction from '@/components/ui/ProductAction';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  CommentsPanel, downloadBlob, EditorHeader, FilesPickerDialog, NativeAppLibrary, ResourceShareDialog, useNativeItem, VersionHistoryPanel,
} from '@/components/dashboard/WorkspaceAppsShared';
import {
  STICKY_COLORS, brainstormTemplate, createBoardNode, fitViewport, flowchartTemplate, mindMapTemplate, noteGridNodes, noteGridStart, toggleNodeVote, voteCount,
} from '@/lib/canvasFormat';
import '@/styles/workspace-apps.css';

function newCanvasNode(type, extra = {}) { return createBoardNode(type, extra); }
function CanvasImage({ itemId, filesClient, t }) {
  const [url, setUrl] = useState(''); const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true, objectUrl = '';
    setUrl(''); setFailed(false); if (!itemId) return undefined;
    filesClient.content(itemId).then(({ blob }) => { if (!alive) return; objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [itemId, filesClient]);
  if (!itemId) return <div className="canvas-image-empty"><ImageIcon size={26} aria-hidden="true" /><span>{t('Choose an image')}</span></div>;
  if (failed) return <div className="canvas-image-empty"><span>{t('Image unavailable')}</span></div>;
  if (!url) return <div className="canvas-image-empty"><span>{t('Loading…')}</span></div>;
  return <img src={url} alt="" draggable={false} />;
}
function svgEscape(value) { return String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

export default function WorkspaceCanvas() {
  const { ctx } = useWorkspace(); const { account } = useAuth(); const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const [params] = useSearchParams(); const itemId = params.get('item');
  const client = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const queryRoot = useMemo(() => ['account', account?.id, 'workspace-apps', ctx?.workspaceId], [account?.id, ctx?.workspaceId]);
  if (!itemId) return <NativeAppLibrary app="canvas" title={t('Canvas')} Icon={Shapes} t={t} client={client} queryRoot={queryRoot} locale={locale}
    description={t('A flexible visual board for diagrams, mind maps and reasoning.')}
    templates={[
      { id: 'mindmap', label: t('Mind map'), description: t('Centre idea with connected branches'), content: mindMapTemplate },
      { id: 'brainstorm', label: t('Brainstorm'), description: t('Sticky-note grid inside a frame'), content: brainstormTemplate },
      { id: 'flowchart', label: t('Flowchart'), description: t('Start, process and decision with connectors'), content: flowchartTemplate },
    ]} />;
  return <CanvasEditor key={itemId} itemId={itemId} ctx={ctx} account={account} locale={locale} t={t} client={client} queryRoot={queryRoot} />;
}

function CanvasEditor({ itemId, ctx, account, locale, t, client, queryRoot }) {
  const [, setParams] = useSearchParams();
  const { query, queryClient } = useNativeItem(client, queryRoot, itemId);
  const filesClient = useMemo(() => createWorkspaceFilesClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const [board, setBoard] = useState(null); const boardRef = useRef(null);
  const revisionRef = useRef(1); const [lastSaved, setLastSaved] = useState(''); const [saveState, setSaveState] = useState('saved'); const [message, setMessage] = useState('');
  const [viewport, setViewport] = useState({ x: 60, y: 40, zoom: 1 });
  const [selectedIds, setSelectedIds] = useState([]); const [connectFrom, setConnectFrom] = useState(null); const [connectMode, setConnectMode] = useState(false);
  const [panel, setPanel] = useState(null); const [shareOpen, setShareOpen] = useState(false); const [pickerNodeId, setPickerNodeId] = useState(null);
  const [undoStack, setUndoStack] = useState([]); const [redoStack, setRedoStack] = useState([]);
  const [editing, setEditing] = useState(null); const editCancelRef = useRef(false);
  const [gridOpen, setGridOpen] = useState(false); const [grid, setGrid] = useState({ rows: 2, cols: 3, text: '', color: 'mixed' });
  const loaded = useRef(false); const saving = useRef(false); const dragRef = useRef(null); const viewportRef = useRef(null);
  const canEdit = query.data?.capabilities?.edit !== false;

  useEffect(() => {
    if (!query.data || loaded.current) return;
    loaded.current = true; const next = query.data.content; boardRef.current = next; setBoard(next);
    setViewport(next.viewport || { x: 60, y: 40, zoom: 1 }); revisionRef.current = query.data.revision;
    setLastSaved(JSON.stringify(next)); setSaveState('saved');
  }, [query.data]);
  async function saveNow(explicit = null) {
    const next = explicit || boardRef.current; if (!next || saving.current || !canEdit) return null;
    const json = JSON.stringify(next); if (json === lastSaved) return null;
    saving.current = true; setSaveState('saving');
    try {
      const result = await client.save(itemId, next, revisionRef.current);
      revisionRef.current = result.revision; setLastSaved(JSON.stringify(result.content)); setSaveState('saved'); queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result); return result;
    } catch (cause) { setSaveState('error'); setMessage(cause?.code === 'revision_conflict' ? t('This board changed elsewhere. Reload before saving again.') : t('Could not save. Your changes remain in this tab.')); return null; }
    finally { saving.current = false; }
  }
  useEffect(() => {
    if (!loaded.current || !board || !canEdit) return undefined;
    if (JSON.stringify(board) === lastSaved) return undefined;
    setSaveState('saving'); const timer = setTimeout(() => { void saveNow(board); }, 850); return () => clearTimeout(timer);
  }, [board, lastSaved, canEdit]);
  function setBoardNext(next, history = true) {
    if (!next) return;
    if (history && boardRef.current) { setUndoStack(stack => [...stack.slice(-29), boardRef.current]); setRedoStack([]); }
    boardRef.current = next; setBoard(next); if (JSON.stringify(next) !== lastSaved) setSaveState('saving');
  }
  function updateNode(id, patch, history = true) { setBoardNext({ ...boardRef.current, nodes: boardRef.current.nodes.map(node => node.id === id ? { ...node, ...patch } : node) }, history); }
  function updateEdge(id, patch) { setBoardNext({ ...boardRef.current, edges: boardRef.current.edges.map(edge => edge.id === id ? { ...edge, ...patch } : edge) }, false); }
  function startEditing(node) {
    if (!canEdit || connectMode || node.type === 'image') return;
    editCancelRef.current = false; setEditing({ id: node.id, text: node.text || '' });
  }
  function commitEditing() {
    if (editCancelRef.current) { editCancelRef.current = false; setEditing(null); return; }
    const current = editing; setEditing(null); if (!current) return;
    const node = boardRef.current.nodes.find(row => row.id === current.id);
    if (node && String(node.text || '') !== current.text) updateNode(current.id, { text: current.text });
  }
  function addNode(type) {
    const node = newCanvasNode(type); setBoardNext({ ...boardRef.current, nodes: [...boardRef.current.nodes, node] }); setSelectedIds([node.id]); setPanel(null);
    if (type === 'image') setPickerNodeId(node.id);
  }
  function addNoteGrid() {
    if (!canEdit) return;
    const start = noteGridStart(boardRef.current.nodes);
    const nodes = noteGridNodes({ rows: grid.rows, cols: grid.cols, startX: start.x, startY: start.y, text: grid.text.trim() || t('New note'), color: grid.color === 'mixed' ? null : grid.color });
    if (!nodes.length) return;
    setBoardNext({ ...boardRef.current, nodes: [...boardRef.current.nodes, ...nodes] }); setSelectedIds(nodes.map(node => node.id)); setGridOpen(false);
  }
  function toggleVote(node) { if (!canEdit) return; updateNode(node.id, { votes: toggleNodeVote(node, account?.id).votes }); }
  function deleteEdge(id) { setBoardNext({ ...boardRef.current, edges: boardRef.current.edges.filter(edge => edge.id !== id) }); }
  function deleteSelected() {
    if (!selectedIds.length) return;
    const ids = new Set(selectedIds);
    setBoardNext({ ...boardRef.current, nodes: boardRef.current.nodes.filter(node => !ids.has(node.id)), edges: boardRef.current.edges.filter(edge => !ids.has(edge.from) && !ids.has(edge.to)) });
    setSelectedIds([]);
  }
  function duplicateSelected() {
    if (!selectedIds.length) return;
    const copies = boardRef.current.nodes.filter(node => selectedIds.includes(node.id)).map(node => { const copy = { ...node, id: crypto.randomUUID(), x: node.x + 36, y: node.y + 36 }; delete copy.votes; return copy; });
    setBoardNext({ ...boardRef.current, nodes: [...boardRef.current.nodes, ...copies] }); setSelectedIds(copies.map(node => node.id));
  }
  function groupSelected() {
    if (selectedIds.length < 2) return;
    const children = boardRef.current.nodes.filter(node => selectedIds.includes(node.id) && node.type !== 'group');
    if (children.length < 2) return;
    const minX = Math.min(...children.map(n => n.x)), minY = Math.min(...children.map(n => n.y));
    const maxX = Math.max(...children.map(n => n.x + n.w)), maxY = Math.max(...children.map(n => n.y + n.h));
    const group = { ...newCanvasNode('group'), x: minX - 24, y: minY - 24, w: maxX - minX + 48, h: maxY - minY + 48, text: t('Group') };
    const ids = new Set(children.map(n => n.id));
    setBoardNext({ ...boardRef.current, nodes: [{ ...group }, ...boardRef.current.nodes.map(node => ids.has(node.id) ? { ...node, groupId: group.id } : node)] }); setSelectedIds([group.id]);
  }
  function ungroup() {
    const group = boardRef.current.nodes.find(node => node.id === selectedIds[0] && node.type === 'group'); if (!group) return;
    setBoardNext({ ...boardRef.current, nodes: boardRef.current.nodes.filter(node => node.id !== group.id).map(node => node.groupId === group.id ? { ...node, groupId: null } : node) }); setSelectedIds([]);
  }
  function selectNode(event, node) {
    if (!canEdit) { setSelectedIds([node.id]); return; }
    if (connectMode) {
      if (!connectFrom) { setConnectFrom(node.id); setSelectedIds([node.id]); return; }
      if (connectFrom !== node.id) {
        const edge = { id: crypto.randomUUID(), from: connectFrom, to: node.id, label: '', style: 'solid' };
        setBoardNext({ ...boardRef.current, edges: [...boardRef.current.edges, edge] });
      }
      setConnectFrom(null); setConnectMode(false); setSelectedIds([node.id]); return;
    }
    if (event.shiftKey) setSelectedIds(prev => prev.includes(node.id) ? prev.filter(id => id !== node.id) : [...prev, node.id]);
    else setSelectedIds([node.id]);
  }
  function startNodeDrag(event, node) {
    if (!canEdit || connectMode || event.button !== 0 || editing) return;
    event.stopPropagation();
    if (!selectedIds.includes(node.id)) setSelectedIds(event.shiftKey ? [...selectedIds, node.id] : [node.id]);
    const ids = event.shiftKey ? [...new Set([...selectedIds, node.id])] : (selectedIds.includes(node.id) ? selectedIds : [node.id]);
    const group = node.type === 'group' ? boardRef.current.nodes.filter(row => row.groupId === node.id) : [];
    const moveIds = [...new Set([...ids, ...group.map(row => row.id)])];
    const before = boardRef.current;
    dragRef.current = { mode: 'nodes', ids: moveIds, startX: event.clientX, startY: event.clientY, scale: viewportRef.current.zoom, origins: new Map(before.nodes.filter(row => moveIds.includes(row.id)).map(row => [row.id, { x: row.x, y: row.y }])), before };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function startPan(event) {
    if (event.button !== 0) return;
    dragRef.current = { mode: 'pan', startX: event.clientX, startY: event.clientY, x: viewportRef.current.x, y: viewportRef.current.y };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function onPointerMove(event) {
    const drag = dragRef.current; if (!drag) return;
    if (drag.mode === 'pan') {
      const next = { ...viewportRef.current, x: drag.x + event.clientX - drag.startX, y: drag.y + event.clientY - drag.startY };
      viewportRef.current = next; setViewport(next); return;
    }
    const dx = (event.clientX - drag.startX) / drag.scale, dy = (event.clientY - drag.startY) / drag.scale;
    if (drag.mode === 'resize') {
      const next = { ...boardRef.current, nodes: boardRef.current.nodes.map(node => node.id === drag.id ? { ...node, w: Math.max(40, Math.round(drag.w + dx)), h: Math.max(30, Math.round(drag.h + dy)) } : node) };
      boardRef.current = next; setBoard(next); return;
    }
    const next = { ...boardRef.current, nodes: boardRef.current.nodes.map(node => { const origin = drag.origins.get(node.id); return origin ? { ...node, x: Math.round(origin.x + dx), y: Math.round(origin.y + dy) } : node; }) };
    boardRef.current = next; setBoard(next);
  }
  function onPointerUp() {
    const drag = dragRef.current; dragRef.current = null;
    if (!drag) return;
    if (drag.mode === 'nodes' || drag.mode === 'resize') { setUndoStack(stack => [...stack.slice(-29), drag.before]); setRedoStack([]); setBoardNext({ ...boardRef.current, viewport: viewportRef.current }, false); }
    else setBoardNext({ ...boardRef.current, viewport: viewportRef.current }, false);
  }
  useEffect(() => { viewportRef.current = viewport; }, [viewport]);
  function zoom(delta) {
    const nextZoom = Math.max(0.35, Math.min(2.2, Math.round((viewportRef.current.zoom + delta) * 100) / 100));
    setViewport(prev => ({ ...prev, zoom: nextZoom }));
  }
  function resetView() { const next = { x: 60, y: 40, zoom: 1 }; viewportRef.current = next; setViewport(next); }
  function fitView() {
    const rect = viewportRef.current?.getBoundingClientRect?.();
    const next = fitViewport(boardRef.current.nodes, { width: rect?.width || 1000, height: rect?.height || 620 });
    viewportRef.current = next; setViewport(next); setBoardNext({ ...boardRef.current, viewport: next }, false);
  }
  function exportJson() { downloadBlob(new Blob([JSON.stringify(boardRef.current, null, 2)], { type: 'application/json' }), `${query.data?.item?.name || 'board'}.json`); }
  function exportSvg() {
    const nodes = boardRef.current.nodes; const edges = boardRef.current.edges;
    const width = Math.max(1200, ...nodes.map(n => n.x + n.w + 80)), height = Math.max(800, ...nodes.map(n => n.y + n.h + 80));
    const centers = new Map(nodes.map(n => [n.id, { x: n.x + n.w / 2, y: n.y + n.h / 2 }]));
    const lines = edges.map(edge => { const a = centers.get(edge.from), b = centers.get(edge.to); if (!a || !b) return ''; return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#6e6e73" stroke-width="2" ${edge.style === 'dashed' ? 'stroke-dasharray="7 6" ' : ''}marker-end="url(#arrow)" />`; }).join('');
    const shapes = nodes.map(node => node.type === 'group'
      ? `<rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="18" fill="#f5f5f7" stroke="#d2d2d7" stroke-dasharray="6 4" />`
      : node.type === 'shape' ? `<rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="${node.shape === 'circle' ? Math.min(node.w, node.h) / 2 : 16}" fill="${svgEscape(node.color)}" stroke="#d2d2d7" />`
      : node.type === 'image' ? `<rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="14" fill="#f5f5f7" stroke="#d2d2d7" /><text x="${node.x + 16}" y="${node.y + 30}" font-size="14" fill="#6e6e73">Image</text>`
      : `<rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="14" fill="${node.type === 'sticky' ? svgEscape(node.color) : '#ffffff'}" stroke="#d2d2d7" />${String(node.text || '').split('\n').slice(0, 8).map((line, i) => `<text x="${node.x + 14}" y="${node.y + 28 + i * 20}" font-size="15" fill="#1d1d1f">${svgEscape(line.slice(0, 40))}</text>`).join('')}`).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L0,6 L7,3 z" fill="#6e6e73" /></marker></defs><rect width="100%" height="100%" fill="#fbfbfd" />${lines}${shapes}</svg>`;
    downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `${query.data?.item?.name || 'board'}.svg`);
  }
  function pickImage(file) { if (pickerNodeId) updateNode(pickerNodeId, { itemId: file.id }); setPickerNodeId(null); }
  async function restored(result) {
    loaded.current = false; const next = result.content; boardRef.current = next; setBoard(next); revisionRef.current = result.revision;
    setViewport(next.viewport || { x: 60, y: 40, zoom: 1 }); setLastSaved(JSON.stringify(next)); setSaveState('saved'); setPanel(null); setSelectedIds([]);
    queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result);
  }
  useEffect(() => {
    const onKey = event => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || document.activeElement?.isContentEditable) return;
      if (!selectedIds.length) return;
      const step = event.shiftKey ? 1 : 12;
      if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); deleteSelected(); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); setBoardNext({ ...boardRef.current, nodes: boardRef.current.nodes.map(node => selectedIds.includes(node.id) ? { ...node, x: node.x - step } : node) }); }
      if (event.key === 'ArrowRight') { event.preventDefault(); setBoardNext({ ...boardRef.current, nodes: boardRef.current.nodes.map(node => selectedIds.includes(node.id) ? { ...node, x: node.x + step } : node) }); }
      if (event.key === 'ArrowUp') { event.preventDefault(); setBoardNext({ ...boardRef.current, nodes: boardRef.current.nodes.map(node => selectedIds.includes(node.id) ? { ...node, y: node.y - step } : node) }); }
      if (event.key === 'ArrowDown') { event.preventDefault(); setBoardNext({ ...boardRef.current, nodes: boardRef.current.nodes.map(node => selectedIds.includes(node.id) ? { ...node, y: node.y + step } : node) }); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [selectedIds]);

  if (query.isPending) return <div className="v-page v-apps-page apps-center-state" lang={locale} role="status">{t('Loading…')}</div>;
  if (query.isError || !board) return <div className="v-page v-apps-page apps-center-state" lang={locale} role="alert"><h1>{t('Board unavailable')}</h1><ProductAction onClick={() => setParams({})}>{t('Back to list')}</ProductAction></div>;
  const selectedNodes = board.nodes.filter(node => selectedIds.includes(node.id));
  const single = selectedNodes.length === 1 ? selectedNodes[0] : null;
  const centers = new Map(board.nodes.map(node => [node.id, { x: node.x + node.w / 2, y: node.y + node.h / 2 }]));
  const singleVoted = Boolean(single && account?.id && Array.isArray(single.votes) && single.votes.includes(account.id));
  const singleVotes = voteCount(single);

  return <div className="v-page v-apps-page v-apps-editor-page v-canvas-page" lang={locale}>
    <EditorHeader item={query.data.item} t={t} onBack={() => { void saveNow(); setParams({}); }} onShare={() => setShareOpen(true)}
      onHistory={() => setPanel(panel === 'history' ? null : 'history')} onComments={() => setPanel(panel === 'comments' ? null : 'comments')} saveState={saveState} />
    {message && <div className="apps-notice" data-tone={saveState === 'error' ? 'error' : 'info'} role="status"><span>{message}</span><button type="button" onClick={() => setMessage('')} aria-label={t('Close')}><X size={15} aria-hidden="true" /></button></div>}
    <div className="canvas-toolbar" role="toolbar" aria-label={t('Canvas tools')}>
      <button type="button" className="apps-tool" disabled={!canEdit || !undoStack.length} onClick={() => { const prev = undoStack[undoStack.length - 1]; setRedoStack(s => [...s, boardRef.current]); setUndoStack(s => s.slice(0, -1)); boardRef.current = prev; setBoard(prev); setViewport(prev.viewport || { x: 60, y: 40, zoom: 1 }); }} aria-label={t('Undo')}><Undo2 size={16} aria-hidden="true" /></button>
      <button type="button" className="apps-tool" disabled={!canEdit || !redoStack.length} onClick={() => { const next = redoStack[redoStack.length - 1]; setUndoStack(s => [...s, boardRef.current]); setRedoStack(s => s.slice(0, -1)); boardRef.current = next; setBoard(next); setViewport(next.viewport || { x: 60, y: 40, zoom: 1 }); }} aria-label={t('Redo')}><Redo2 size={16} aria-hidden="true" /></button>
      <button type="button" className="apps-tool" disabled={!canEdit} onClick={() => addNode('sticky')}><StickyNote size={16} aria-hidden="true" />{t('Sticky note')}</button>
      <button type="button" className="apps-tool" disabled={!canEdit} onClick={() => addNode('shape')}><Shapes size={16} aria-hidden="true" />{t('Shape')}</button>
      <button type="button" className="apps-tool" disabled={!canEdit} onClick={() => addNode('text')}><Type size={16} aria-hidden="true" />{t('Text')}</button>
      <button type="button" className="apps-tool" disabled={!canEdit} onClick={() => addNode('image')}><ImageIcon size={16} aria-hidden="true" />{t('Image')}</button>
      <button type="button" className="apps-tool" disabled={!canEdit} onClick={() => addNode('group')}><Frame size={16} aria-hidden="true" />{t('Frame')}</button>
      <button type="button" className="apps-tool" disabled={!canEdit} onClick={() => setGridOpen(true)}><LayoutGrid size={16} aria-hidden="true" />{t('Note grid')}</button>
      <button type="button" className="apps-tool" aria-pressed={connectMode} disabled={!canEdit} onClick={() => { setConnectMode(v => !v); setConnectFrom(null); }}><Workflow size={16} aria-hidden="true" />{connectFrom ? t('Choose target') : t('Connect')}</button>
      {selectedIds.length > 1 && <button type="button" className="apps-tool" disabled={!canEdit} onClick={groupSelected}>{t('Group')}</button>}
      {single?.type === 'group' && <button type="button" className="apps-tool" disabled={!canEdit} onClick={ungroup}>{t('Ungroup')}</button>}
      <button type="button" className="apps-tool" onClick={() => zoom(0.15)} aria-label={t('Zoom in')}><ZoomIn size={16} aria-hidden="true" /></button>
      <button type="button" className="apps-tool" onClick={() => zoom(-0.15)} aria-label={t('Zoom out')}><ZoomOut size={16} aria-hidden="true" /></button>
      <button type="button" className="apps-tool" onClick={fitView}><Maximize2 size={15} aria-hidden="true" />{t('Fit')}</button>
      <button type="button" className="apps-tool" onClick={resetView}><RotateCcw size={15} aria-hidden="true" />{t('Reset view')}</button>
      <span className="canvas-zoom-readout" aria-live="polite">{Math.round(viewport.zoom * 100)}%</span>
      <button type="button" className="apps-tool" onClick={exportJson}><Download size={15} aria-hidden="true" />{t('JSON')}</button>
      <button type="button" className="apps-tool" onClick={exportSvg}><Download size={15} aria-hidden="true" />{t('SVG')}</button>
    </div>
    <div className={`canvas-layout ${panel ? 'has-panel' : ''}`}>
      <div className="canvas-viewport" ref={viewportRef} onPointerDown={event => { if (event.target === event.currentTarget || event.target.classList.contains('canvas-world')) { if (!event.shiftKey) setSelectedIds([]); startPan(event); } }} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} data-connecting={connectMode || undefined}>
        <div className="canvas-world" style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`, width: 4000, height: 3000 }}>
          <svg className="canvas-edges" width="4000" height="3000" aria-hidden="true">
            <defs><marker id="canvas-arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L0,6 L7,3 z" fill="currentColor" /></marker></defs>
            {board.edges.map(edge => { const a = centers.get(edge.from), b = centers.get(edge.to); if (!a || !b) return null; return <line key={edge.id} data-style={edge.style || 'solid'} x1={a.x} y1={a.y} x2={b.x} y2={b.y} markerEnd="url(#canvas-arrow)" />; })}
            {board.edges.map(edge => { if (!edge.label) return null; const a = centers.get(edge.from), b = centers.get(edge.to); if (!a || !b) return null; return <text key={`label-${edge.id}`} className="canvas-edge-label" x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 8} textAnchor="middle">{edge.label}</text>; })}
          </svg>
          {board.nodes.map(node => <div key={node.id} className="canvas-node" data-type={node.type} data-shape={node.shape} data-selected={selectedIds.includes(node.id) || undefined} data-source={connectFrom === node.id || undefined}
            style={{ left: node.x, top: node.y, width: node.w, height: node.h, background: node.type === 'sticky' ? node.color : node.type === 'shape' ? node.color : node.type === 'group' ? 'transparent' : undefined }}
            onPointerDown={event => startNodeDrag(event, node)} onClick={event => { event.stopPropagation(); selectNode(event, node); }} onDoubleClick={event => { event.stopPropagation(); startEditing(node); }}>
            {node.type === 'image' ? <CanvasImage itemId={node.itemId} filesClient={filesClient} t={t} /> : editing?.id === node.id
              ? <textarea className="canvas-node-editor" autoFocus value={editing.text} aria-label={t('Edit board object')} onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
                onChange={event => setEditing({ ...editing, text: event.target.value })} onBlur={commitEditing} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); editCancelRef.current = true; setEditing(null); } if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); event.currentTarget.blur(); } }} />
              : node.type === 'group' ? <div className="canvas-group"><span>{node.text}</span></div>
                : <div className="canvas-node-text" data-placeholder={node.type === 'shape' ? '' : t('Double-click to edit')}>{node.text || ''}</div>}
            {voteCount(node) > 0 && <span className="canvas-node-votes" aria-label={t('{count} votes', { count: voteCount(node) })}><ThumbsUp size={11} aria-hidden="true" />{voteCount(node)}</span>}
            {selectedNodes.length === 1 && selectedIds.includes(node.id) && canEdit && <span className="canvas-node-resize" aria-hidden="true" onPointerDown={event => { event.stopPropagation(); if (!single) return; const rect = viewportRef.current; dragRef.current = { mode: 'resize', id: node.id, startX: event.clientX, startY: event.clientY, scale: rect.zoom, w: node.w, h: node.h, before: boardRef.current }; event.currentTarget.setPointerCapture?.(event.pointerId); }} />}
            {connectFrom === node.id && <span className="canvas-connect-badge">{t('Start')}</span>}
          </div>)}
        </div>
        {connectMode && <div className="canvas-connect-hint" role="status">{connectFrom ? t('Now choose the target object.') : t('Choose the first object to connect.')}</div>}
      </div>
      <aside className="apps-side-panel canvas-inspector" aria-label={t('Board inspector')}>
        <header><h2>{t('Inspector')}</h2></header>
        <div className="apps-side-scroll">
          {!selectedNodes.length && <p className="apps-muted">{t('Select an object to edit it. Drag the background to pan; use the zoom buttons to change scale.')}</p>}
          {selectedNodes.length > 1 && <><p className="apps-muted">{t('{count} objects selected', { count: selectedNodes.length })}</p><div className="slide-inspector-actions"><ProductAction variant="secondary" disabled={!canEdit} onClick={groupSelected}>{t('Group')}</ProductAction><ProductAction variant="quiet" disabled={!canEdit} onClick={duplicateSelected}><Copy size={15} aria-hidden="true" />{t('Duplicate')}</ProductAction><ProductAction variant="quiet" disabled={!canEdit} onClick={deleteSelected}><Trash2 size={15} aria-hidden="true" />{t('Delete')}</ProductAction></div></>}
          {single && <>
            {single.type !== 'group' && single.type !== 'image' && <label className="apps-field">{t('Text')}<textarea className="v-field" rows={4} value={single.text || ''} disabled={!canEdit} onChange={event => updateNode(single.id, { text: event.target.value }, false)} /></label>}
            {single.type === 'text' && <label className="apps-field">{t('Color')}<input type="color" value={single.color || '#ffffff'} disabled={!canEdit} onChange={event => updateNode(single.id, { color: event.target.value })} /></label>}
            {single.type === 'sticky' && <div className="apps-field"><span>{t('Color')}</span><div className="canvas-colors">{STICKY_COLORS.map(color => <button key={color} type="button" aria-label={color} aria-pressed={single.color === color} style={{ background: color }} disabled={!canEdit} onClick={() => updateNode(single.id, { color })} />)}</div></div>}
            {single.type === 'shape' && <><label className="apps-field">{t('Shape')}<select className="v-field" value={single.shape || 'rect'} disabled={!canEdit} onChange={event => updateNode(single.id, { shape: event.target.value })}><option value="rect">{t('Rectangle')}</option><option value="circle">{t('Circle')}</option></select></label><label className="apps-field">{t('Color')}<input type="color" value={single.color || '#e5e7eb'} disabled={!canEdit} onChange={event => updateNode(single.id, { color: event.target.value })} /></label></>}
            {single.type === 'image' && <ProductAction variant="secondary" disabled={!canEdit} onClick={() => setPickerNodeId(single.id)}><ImageIcon size={15} aria-hidden="true" />{t('Choose image from Files')}</ProductAction>}
            <div className="apps-field-row"><label className="apps-field">X<input type="number" className="v-field" value={Math.round(single.x)} disabled={!canEdit} onChange={event => updateNode(single.id, { x: Number(event.target.value) })} /></label><label className="apps-field">Y<input type="number" className="v-field" value={Math.round(single.y)} disabled={!canEdit} onChange={event => updateNode(single.id, { y: Number(event.target.value) })} /></label></div>
            <div className="apps-field-row"><label className="apps-field">W<input type="number" className="v-field" min="40" value={Math.round(single.w)} disabled={!canEdit} onChange={event => updateNode(single.id, { w: Math.max(40, Number(event.target.value)) })} /></label><label className="apps-field">H<input type="number" className="v-field" min="30" value={Math.round(single.h)} disabled={!canEdit} onChange={event => updateNode(single.id, { h: Math.max(30, Number(event.target.value)) })} /></label></div>
            <div className="canvas-vote-row">
              <ProductAction variant={singleVoted ? 'primary' : 'secondary'} className="canvas-vote-btn" disabled={!canEdit} aria-pressed={singleVoted} onClick={() => toggleVote(single)}><ThumbsUp size={15} aria-hidden="true" />{singleVoted ? t('Voted') : t('Vote')}{singleVotes > 0 ? ` · ${singleVotes}` : ''}</ProductAction>
              {singleVotes > 0 && <span className="apps-muted">{t('{count} votes', { count: singleVotes })}</span>}
            </div>
            <div className="slide-inspector-actions"><ProductAction variant="quiet" disabled={!canEdit} onClick={duplicateSelected}><Copy size={15} aria-hidden="true" />{t('Duplicate')}</ProductAction><ProductAction variant="quiet" disabled={!canEdit} onClick={deleteSelected}><Trash2 size={15} aria-hidden="true" />{t('Delete')}</ProductAction></div>
          </>}
          <section className="canvas-connections"><h3>{t('Connectors')} ({board.edges.length})</h3>
            {board.edges.length === 0 && <p className="apps-muted">{t('Use Connect to link two objects.')}</p>}
            <ul>{board.edges.map(edge => {
              const fromLabel = board.nodes.find(n => n.id === edge.from)?.text || t('Object');
              const toLabel = board.nodes.find(n => n.id === edge.to)?.text || t('Object');
              const dashed = (edge.style || 'solid') === 'dashed';
              return <li key={edge.id} className="canvas-edge-row">
                <div className="canvas-edge-main">
                  <span className="canvas-edge-ends">{fromLabel} → {toLabel}</span>
                  <div className="canvas-edge-controls">
                    <input className="v-field" value={edge.label || ''} disabled={!canEdit} maxLength={120} placeholder={t('Label')} aria-label={t('Connector label')} onChange={event => updateEdge(edge.id, { label: event.target.value })} />
                    <button type="button" className="canvas-edge-style" disabled={!canEdit} aria-pressed={dashed} onClick={() => updateEdge(edge.id, { style: dashed ? 'solid' : 'dashed' })}>{dashed ? t('Dashed') : t('Solid')}</button>
                  </div>
                </div>
                {canEdit && <button type="button" className="canvas-edge-delete" onClick={() => deleteEdge(edge.id)} aria-label={t('Delete connector')}><Trash2 size={14} aria-hidden="true" /></button>}
              </li>;
            })}</ul>
          </section>
        </div>
      </aside>
      {panel === 'comments' && <CommentsPanel itemId={itemId} client={client} queryRoot={queryRoot} t={t} locale={locale} currentUid={account?.id} activeBlockId={single?.id || null} onClose={() => setPanel(null)} />}
      {panel === 'history' && <VersionHistoryPanel itemId={itemId} client={client} onRestored={restored} t={t} locale={locale} onClose={() => setPanel(null)} />}
    </div>
    <ResourceShareDialog open={shareOpen} onOpenChange={setShareOpen} item={query.data.item} workspaceId={ctx?.workspaceId} accountId={account?.id} t={t} locale={locale} />
    <FilesPickerDialog open={Boolean(pickerNodeId)} onOpenChange={open => { if (!open) setPickerNodeId(null); }} onPick={pickImage} t={t} workspaceId={ctx?.workspaceId} accountId={account?.id}
      filter={file => String(file.mimeType || '').startsWith('image/')} title={t('Choose an image from Files')} />
    <Dialog open={gridOpen} onOpenChange={setGridOpen}>
      <DialogContent className="files-dialog apps-picker-dialog canvas-grid-dialog">
        <DialogHeader><DialogTitle>{t('Add note grid')}</DialogTitle><DialogDescription>{t('Create a block of sticky notes in one step.')}</DialogDescription></DialogHeader>
        <div className="canvas-grid-fields">
          <label className="apps-field">{t('Rows')}<input id="canvas-grid-rows" type="number" min="1" max="8" className="v-field" value={grid.rows} onChange={event => setGrid({ ...grid, rows: Math.max(1, Math.min(8, Number(event.target.value) || 1)) })} /></label>
          <label className="apps-field">{t('Columns')}<input id="canvas-grid-cols" type="number" min="1" max="10" className="v-field" value={grid.cols} onChange={event => setGrid({ ...grid, cols: Math.max(1, Math.min(10, Number(event.target.value) || 1)) })} /></label>
          <label className="apps-field">{t('Note text')}<input id="canvas-grid-text" className="v-field" maxLength={200} value={grid.text} placeholder={t('New note')} onChange={event => setGrid({ ...grid, text: event.target.value })} /></label>
          <label className="apps-field">{t('Color')}<select id="canvas-grid-color" className="v-field" value={grid.color} onChange={event => setGrid({ ...grid, color: event.target.value })}><option value="mixed">{t('Mixed')}</option>{STICKY_COLORS.map(color => <option key={color} value={color}>{color}</option>)}</select></label>
        </div>
        <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" onClick={() => setGridOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" onClick={addNoteGrid}><Plus size={15} aria-hidden="true" />{t('Add notes')}</ProductAction></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}

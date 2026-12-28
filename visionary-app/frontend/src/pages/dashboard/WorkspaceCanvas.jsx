import { workspacePeople } from '@/lib/workspacePresence';
import { StateMessage, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlignCenter, AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd, AlignHorizontalJustifyStart, AlignLeft, AlignRight,
  AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine,
  Bold, Copy, Download, Eraser, ExternalLink, Frame, Hand, Image as ImageIcon, Italic, LayoutGrid, Link2, Maximize2, MousePointer2,
  MoveHorizontal, MoveVertical, PanelRight, Pencil, Plus, RotateCcw, Shapes, Square, StickyNote, ThumbsUp, Trash2, Type, Workflow, X, ZoomIn, ZoomOut,
} from 'lucide-react';
import { flushWrites } from '@/lib/editorWrites';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { itemShareLink, NATIVE_COPY_KINDS } from '@/lib/fileCrossApp';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import ProductAction from '@/components/ui/ProductAction';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  CommentsPanel, downloadBlob, EditorHeader, FilesPickerDialog, NativeAppLibrary, ResourceShareDialog, useNativeItem, VersionHistoryPanel,
} from '@/components/dashboard/WorkspaceAppsShared';
import {
  BOARD_PALETTE, DEFAULT_DRAWING_COLOR, DEFAULT_STROKE_WIDTH, DEFAULT_VIEWPORT, DRAWING_COLORS, GRID_SIZE, MAX_DRAWING_POINTS, MAX_STROKE_WIDTH,
  MAX_ZOOM, MIN_NODE_SIZE, MIN_OVERVIEW_ZOOM, MIN_STROKE_WIDTH, SHAPE_COLORS, STICKY_COLORS, TEXT_COLORS, TEXT_SIZES,
  alignNodes, boardBackground, boardFrames, boardToMarkdown, boardToSvg, brainstormTemplate, clipboardSnapshot, connectorPoints, contrastInk,
  createBoardNode, createDrawingNode, deleteEdges, deleteNodes, distributeNodes, drawingEraserTargetsAlong, drawingPathData, duplicateNodes, fitViewport,
  flowchartTemplate, groupNodes, initialsForName, mindMapTemplate, nodeAlign, nodeFontSize, nodeTextVars, normalizeBoard, normalizeFontSize,
  normalizeImageUrl, normalizeLinkUrl, normalizeStrokeWidth, noteGridNodes, noteGridStart, nodesInRect, pasteClipboardNodes, reorderNodes,
  resizeNodeBox, safeColor, screenToWorld, snapCoordinate, toggleNodeVote, ungroupNodes, voteCount, worldPathData, zoomViewport,
} from '@/lib/canvasFormat';
import '@/styles/workspace-apps.css';
import { EditorHistory, EditorPanelClose, EditorPanelToggle, EditorToolbar, EditorToolGroup, EditorToolPanel, EditorToolAction } from '@/components/dashboard/EditorToolPanel';
import '@/styles/canvas-google-material3.css';

function surfaceViewport(nodes, surface) {
  const width = surface?.clientWidth || 900, height = surface?.clientHeight || 600;
  return fitViewport(nodes, { width, height }, width < 560 ? 16 : 36, MIN_OVERVIEW_ZOOM);
}
function safeExportName(name, fallback = 'board') {
  return (String(name || fallback).replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim() || fallback).slice(0, 120);
}
function isFilesServiceUnavailable(error) {
  if (!error || ['file_unavailable', 'workspace_unavailable'].includes(error.code)) return false;
  return [404, 405, 501].includes(error.status) || error.code === 'online_files_required';
}
function presenceModeLabel(mode, t) {
  if (mode === 'commenting') return t('Commenting');
  if (mode === 'viewing') return t('Viewing');
  if (mode === 'suggesting') return t('Suggesting');
  return t('Editing');
}
function CanvasImage({ itemId, src, filesClient, t }) {
  const [url, setUrl] = useState(''); const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true, objectUrl = '';
    setUrl(''); setFailed(false);
    if (src || !itemId) return undefined;
    filesClient.content(itemId).then(({ blob }) => { if (!alive) return; objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [itemId, src, filesClient]);
  if (failed) return <div className="canvas-image-empty"><ImageIcon size={26} aria-hidden="true" /><span>{t('Image unavailable')}</span></div>;
  if (src) return <img src={src} alt="" draggable={false} referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
  if (!itemId) return <div className="canvas-image-empty"><ImageIcon size={26} aria-hidden="true" /><span>{t('Choose an image')}</span></div>;
  if (!url) return <div className="canvas-image-empty"><span>{t('Loading…')}</span></div>;
  return <img src={url} alt="" draggable={false} />;
}
function FrameThumb({ frame }) {
  const bounds = frame.bounds;
  return <span className="canvas-frame-thumb" aria-hidden="true">
    {frame.children.slice(0, 24).map(child => {
      const left = bounds.w ? ((Number(child.x) - bounds.x) / bounds.w) * 100 : 0;
      const top = bounds.h ? ((Number(child.y) - bounds.y) / bounds.h) * 100 : 0;
      const width = bounds.w ? (Math.max(1, Number(child.w) || 1) / bounds.w) * 100 : 20;
      const height = bounds.h ? (Math.max(1, Number(child.h) || 1) / bounds.h) * 100 : 20;
      return <i key={child.id} data-type={child.type} data-shape={child.shape} style={{
        left: `${Math.max(0, Math.min(96, left))}%`, top: `${Math.max(0, Math.min(94, top))}%`,
        width: `${Math.max(6, Math.min(100, width))}%`, height: `${Math.max(6, Math.min(100, height))}%`,
        background: child.type === 'sticky' || child.type === 'shape' || child.type === 'drawing' ? child.color : undefined,
      }} />;
    })}
  </span>;
}

export default function WorkspaceCanvas() {
  const { ctx } = useWorkspace(); const { account } = useAuth(); const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const [params] = useSearchParams(); const itemId = params.get('item');
  const client = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const queryRoot = useMemo(() => ['account', account?.id, 'workspace-apps', ctx?.workspaceId], [account?.id, ctx?.workspaceId]);
  if (!itemId) return <NativeAppLibrary app="canvas" title={t('Canvas')} Icon={Shapes} t={t} client={client} queryRoot={queryRoot} locale={locale}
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
  const filesClient = useMemo(() => createWorkspaceFilesClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId, onlineOnly: true }), [account?.id, ctx?.workspaceId]);
  const [board, setBoard] = useState(null); const boardRef = useRef(null);
  const revisionRef = useRef(1); const [lastSaved, setLastSaved] = useState(''); const [saveState, setSaveState] = useState('saved'); const [message, setMessage] = useState('');
  const [saveConflict, setSaveConflict] = useState(false);
  const [viewport, setViewport] = useState(DEFAULT_VIEWPORT);
  const [selectedIds, setSelectedIds] = useState([]); const [selectedEdgeId, setSelectedEdgeId] = useState(null);
  const [connectFrom, setConnectFrom] = useState(null); const [connectMode, setConnectMode] = useState(false);
  const [tool, setTool] = useState('hand'); const [marquee, setMarquee] = useState(null); const [snapEnabled, setSnapEnabled] = useState(false);
  const [penColor, setPenColor] = useState(DEFAULT_DRAWING_COLOR); const [penStrokeWidth, setPenStrokeWidth] = useState(DEFAULT_STROKE_WIDTH);
  const [drawPreview, setDrawPreview] = useState(null);
  const [panel, setPanel] = useState(null); const [shareOpen, setShareOpen] = useState(false); const [pickerNodeId, setPickerNodeId] = useState(null);
  const [undoStack, setUndoStack] = useState([]); const [redoStack, setRedoStack] = useState([]);
  const [editing, setEditing] = useState(null); const editCancelRef = useRef(false);
  const [gridOpen, setGridOpen] = useState(false); const [grid, setGrid] = useState({ rows: 2, cols: 3, text: '', color: 'mixed' });
  const [linkPicker, setLinkPicker] = useState(false);
  const [linkEditor, setLinkEditor] = useState(null);
  const [inspectorOpen, setInspectorOpen] = useState(() => typeof window === 'undefined' || window.innerWidth > 1180);
  const [titleDraft, setTitleDraft] = useState(''); const titleInputRef = useRef(null); const titleCancelRef = useRef(false);
  const [collabState, setCollabState] = useState({ connected: false, participants: [], you: null });
  const livePeople = useMemo(() => workspacePeople(collabState), [collabState]);
  const collabSocketRef = useRef(null); const pullRemoteRef = useRef(null); const wheelSaveRef = useRef(null); const commitViewportRef = useRef(null);
  const clipboardRef = useRef(null);
  const loaded = useRef(false); const saving = useRef(null); const dragRef = useRef(null); const viewportRef = useRef(null);
  const committed = useRef('');
  const blocked = useRef(false);
  const mounted = useRef(false);
  const pendingTitle = useRef('');
  const leaving = useRef(false);
  const surfaceRef = useRef(null); const followingFit = useRef(false); const ignoreClick = useRef(false);
  const capabilities = query.data?.capabilities || {};
  const canEdit = capabilities.edit !== false;
  const canComment = capabilities.comment === true;
  const canHistory = capabilities.history === true;
  const drawingSupported = Number(capabilities.canvasVersion) >= 2;
  const canDraw = canEdit && drawingSupported;
  const inspectorVisible = inspectorOpen && !panel;
  const [horizontalTools, setHorizontalTools] = useState(false);
  const connectLabel = connectFrom ? t('Choose target') : t('Link objects');
  const boardReady = Boolean(board);

  useEffect(() => {
    const compact = window.matchMedia('(max-width: 1180px)');
    const horizontal = window.matchMedia('(max-width: 900px)');
    const handleWidth = () => { if (compact.matches) setInspectorOpen(false); };
    const updateOrientation = () => setHorizontalTools(horizontal.matches);
    updateOrientation();
    horizontal.addEventListener('change', updateOrientation);
    compact.addEventListener('change', handleWidth);
    return () => {
      horizontal.removeEventListener('change', updateOrientation);
      compact.removeEventListener('change', handleWidth);
    };
  }, []);
  useEffect(() => {
    if ((tool === 'pen' || tool === 'eraser') && !canDraw) {
      dragRef.current = null; setDrawPreview(null); setTool('hand');
    }
  }, [tool, canDraw]);

  function setView(next, fit = false) {
    followingFit.current = fit;
    viewportRef.current = next;
    setViewport(next);
    if (canEdit) setBoardNext({ ...boardRef.current, viewport: next }, false);
  }
  function commitViewport(next, fit = false) {
    followingFit.current = fit;
    if (!canEdit || !boardRef.current) return;
    setBoardNext({ ...boardRef.current, viewport: next }, false);
  }
  commitViewportRef.current = commitViewport;

  function setBoardNext(next, history = true) {
    if (!next || !canEdit) return;
    if (history && boardRef.current) { setUndoStack(stack => [...stack.slice(-29), boardRef.current]); setRedoStack([]); }
    boardRef.current = next; setBoard(next); setSaveState(blocked.current ? 'conflict' : !saving.current && JSON.stringify(next) === committed.current ? 'saved' : 'saving');
  }
  function dirty() {
    return Boolean(canEdit && boardRef.current && (pendingTitle.current || JSON.stringify(boardRef.current) !== committed.current));
  }
  async function commitBoard() {
    if (blocked.current) {
      setMessage(t('This board changed elsewhere. Reload before saving again.'));
      return false;
    }
    setSaveState('saving');
    try {
      const name = pendingTitle.current;
      if (name) {
        let titleOverride = false;
        try { await client.renameItem(itemId, name); }
        catch (error) {
          if (!isFilesServiceUnavailable(error)) throw error;
          try { await filesClient.rename(itemId, name); }
          catch (cause) {
            if (!isFilesServiceUnavailable(cause)) throw cause;
            titleOverride = true;
          }
        }
        // Renaming can take longer than typing or moving a shape. Apply only
        // the acknowledged title to the latest board, never an older snapshot.
        if (pendingTitle.current !== name) return true;
        pendingTitle.current = '';
        const renamed = value => ({ ...value, title: name, titleOverride });
        boardRef.current = renamed(boardRef.current); setBoard(boardRef.current);
        setUndoStack(stack => stack.map(renamed)); setRedoStack(stack => stack.map(renamed));
      }
      const next = boardRef.current;
      const json = JSON.stringify(next);
      const result = await client.save(itemId, next, revisionRef.current);
      revisionRef.current = result.revision; committed.current = json; setLastSaved(json);
      setSaveState(dirty() ? 'saving' : 'saved');
      queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result);
      if (name) setMessage(t('Board renamed'));
      else setMessage(previous => previous === t('Could not save. Your changes remain in this tab.') ? '' : previous);
      return true;
    } catch (cause) {
      if (cause?.code === 'revision_conflict') {
        blocked.current = true; setSaveState('conflict'); setSaveConflict(true);
        setMessage(t('This board changed elsewhere. Reload before saving again.'));
      } else { setSaveState('error'); setMessage(t('Could not save. Your changes remain in this tab.')); }
      return false;
    }
  }
  function saveNow() { return flushWrites(saving, dirty, commitBoard); }
  async function backToBoards() {
    if (leaving.current) return;
    leaving.current = true;
    try {
      if (wheelSaveRef.current) {
        clearTimeout(wheelSaveRef.current); wheelSaveRef.current = null;
        commitViewport(viewportRef.current);
      }
      if (await saveNow() && mounted.current && !dirty()) setParams({});
    } finally { leaving.current = false; }
  }
  useEffect(() => {
    mounted.current = true;
    const protect = event => {
      if (saving.current || dirty()) { event.preventDefault(); event.returnValue = true; }
    };
    window.addEventListener('beforeunload', protect);
    return () => { mounted.current = false; window.removeEventListener('beforeunload', protect); };
  }, [canEdit]);
  function applyRemote(remote, announce = false) {
    const next = normalizeBoard(remote.content, remote.item?.name || 'Board');
    const json = JSON.stringify(next);
    revisionRef.current = remote.revision; committed.current = json; blocked.current = false; pendingTitle.current = ''; setLastSaved(json); setSaveState('saved'); setSaveConflict(false);
    boardRef.current = next; setBoard(next);
    const nextViewport = next.viewport || DEFAULT_VIEWPORT; viewportRef.current = nextViewport; setViewport(nextViewport);
    setSelectedIds(ids => ids.filter(id => next.nodes.some(node => node.id === id)));
    setSelectedEdgeId(id => (id && next.edges.some(edge => edge.id === id) ? id : null));
    setEditing(null); setUndoStack([]); setRedoStack([]); setConnectFrom(null); setConnectMode(false); setMarquee(null); setGridOpen(false); setLinkEditor(null);
    dragRef.current = null; setDrawPreview(null);
    setTitleDraft((next.titleOverride && next.title) || remote.item?.name || next.title || '');
    queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], remote);
    if (announce) setMessage(t('Loaded the latest version'));
  }
  async function reloadLatest() {
    try { const remote = await client.detail(itemId); applyRemote(remote, true); }
    catch (cause) { setMessage(cause?.message || t('Could not reload the latest version.')); }
  }
  async function pullRemote() {
    if (!loaded.current || saving.current || dragRef.current || saveConflict) return;
    if (typeof document !== 'undefined' && titleInputRef.current && document.activeElement === titleInputRef.current) return;
    try {
      const remote = await client.detail(itemId);
      if (!remote || remote.revision <= revisionRef.current || saving.current || blocked.current || pendingTitle.current || dragRef.current || document.activeElement === titleInputRef.current) return;
      const clean = JSON.stringify(boardRef.current) === committed.current;
      if (!clean) { blocked.current = true; setSaveState('conflict'); setSaveConflict(true); setMessage(t('This board changed elsewhere. Reload before saving again.')); return; }
      applyRemote(remote, false);
    } catch { /* polling is best effort */ }
  }
  pullRemoteRef.current = pullRemote;

  function updateNode(id, patch, history = true) {
    if (!canEdit || !boardRef.current) return;
    setBoardNext({ ...boardRef.current, nodes: boardRef.current.nodes.map(node => node.id === id ? { ...node, ...patch } : node) }, history);
  }
  function updateEdge(id, patch, history = false) {
    if (!canEdit || !boardRef.current) return;
    setBoardNext({ ...boardRef.current, edges: boardRef.current.edges.map(edge => edge.id === id ? { ...edge, ...patch } : edge) }, history);
  }
  function startEditing(node) {
    if (!canEdit || connectMode || node.type === 'image' || node.type === 'drawing') return;
    editCancelRef.current = false; setEditing({ id: node.id, text: node.text || '' });
  }
  function commitEditing() {
    if (editCancelRef.current) { editCancelRef.current = false; setEditing(null); return; }
    const current = editing; setEditing(null); if (!current) return;
    const node = boardRef.current.nodes.find(row => row.id === current.id);
    if (node && String(node.text || '') !== current.text) updateNode(current.id, { text: current.text });
  }
  function buildCenteredNode(type, extra = {}) {
    const surface = surfaceRef.current;
    const offset = (boardRef.current.nodes.length % 4) * 12;
    const node = createBoardNode(type, extra);
    if (type === 'group' && !extra.text) node.text = t('Frame');
    if (type === 'shape' && !extra.color) node.color = SHAPE_COLORS[0];
    if (type === 'sticky' && !extra.color) node.color = STICKY_COLORS[0];
    const width = surface?.clientWidth || 900, height = surface?.clientHeight || 600;
    const currentViewport = viewportRef.current;
    node.x = Math.round((width / 2 - currentViewport.x) / currentViewport.zoom - node.w / 2 + offset);
    node.y = Math.round((height / 2 - currentViewport.y) / currentViewport.zoom - node.h / 2 + offset);
    return node;
  }
  function addNode(type, extra = {}) {
    if (!canEdit) return null;
    const node = buildCenteredNode(type, extra);
    setBoardNext({ ...boardRef.current, nodes: [...boardRef.current.nodes, node] });
    setSelectedIds([node.id]); setSelectedEdgeId(null); setPanel(null); setConnectFrom(null); setConnectMode(false);
    if (tool === 'pen' || tool === 'eraser') setTool('select');
    if (type === 'image') setPickerNodeId(node.id);
    return node;
  }
  function addFrame() { return addNode('group'); }
  function addNoteGrid() {
    if (!canEdit) return;
    const start = noteGridStart(boardRef.current.nodes);
    const nodes = noteGridNodes({ rows: grid.rows, cols: grid.cols, startX: start.x, startY: start.y, text: grid.text.trim() || t('New note'), color: grid.color === 'mixed' ? null : grid.color });
    if (!nodes.length) return;
    const allNodes = [...boardRef.current.nodes, ...nodes];
    setBoardNext({ ...boardRef.current, nodes: allNodes });
    setView(surfaceViewport(allNodes, surfaceRef.current), true);
    setSelectedIds(nodes.map(node => node.id)); setSelectedEdgeId(null); setGridOpen(false);
    if (tool === 'pen' || tool === 'eraser') setTool('select');
  }
  function toggleVote(node) { if (!canEdit || !account?.id) return; updateNode(node.id, { votes: toggleNodeVote(node, account.id).votes }); }
  function deleteEdge(id) {
    if (!canEdit || !boardRef.current) return;
    const next = deleteEdges(boardRef.current, [id]);
    if (next === boardRef.current) return;
    setBoardNext(next);
    if (selectedEdgeId === id) setSelectedEdgeId(null);
  }
  function deleteSelected() {
    if (!canEdit || !boardRef.current) return;
    const ids = new Set(selectedIds);
    const edgeIds = new Set(selectedEdgeId ? [selectedEdgeId] : []);
    for (const edge of boardRef.current.edges) if (ids.has(edge.from) || ids.has(edge.to)) edgeIds.add(edge.id);
    if (!ids.size && !edgeIds.size) return;
    let next = boardRef.current;
    if (ids.size) next = deleteNodes(next, ids);
    if (edgeIds.size) next = deleteEdges(next, edgeIds);
    if (next === boardRef.current) return;
    setBoardNext(next);
    setSelectedIds([]); setSelectedEdgeId(null); setConnectFrom(null); setConnectMode(false);
  }
  function duplicateSelected() {
    if (!canEdit || !selectedIds.length || !boardRef.current) return;
    const result = duplicateNodes(boardRef.current, selectedIds);
    if (!result.nodeIds.length) return;
    setBoardNext(result.board);
    setSelectedIds(result.nodeIds); setSelectedEdgeId(result.edgeIds[0] || null);
  }
  function groupSelected() {
    if (!canEdit || selectedIds.length < 2 || !boardRef.current) return;
    const result = groupNodes(boardRef.current, selectedIds, t('Group'));
    if (!result) return;
    setBoardNext(result.board); setSelectedIds([result.groupId]); setSelectedEdgeId(null);
  }
  function ungroup() {
    if (!canEdit || !boardRef.current) return;
    const group = boardRef.current.nodes.find(node => node.id === selectedIds[0] && node.type === 'group');
    if (!group) return;
    const next = ungroupNodes(boardRef.current, group.id);
    if (next === boardRef.current) return;
    setBoardNext(next); setSelectedIds([]); setSelectedEdgeId(null);
  }
  function arrangeSelected(direction) {
    if (!canEdit || !selectedIds.length || !boardRef.current) return;
    const selected = boardRef.current.nodes.filter(node => selectedIds.includes(node.id));
    if (selected.length && selected.every(node => node.type === 'group')) return;
    const nodes = reorderNodes(boardRef.current.nodes, selectedIds, direction);
    if (nodes === boardRef.current.nodes) return;
    setBoardNext({ ...boardRef.current, nodes });
  }
  function alignSelected(mode) {
    if (!canEdit || selectedIds.length < 2 || !boardRef.current) return;
    const nodes = alignNodes(boardRef.current.nodes, selectedIds, mode);
    if (nodes === boardRef.current.nodes) return;
    setBoardNext({ ...boardRef.current, nodes });
  }
  function distributeSelected(axis) {
    if (!canEdit || selectedIds.length < 3 || !boardRef.current) return;
    const nodes = distributeNodes(boardRef.current.nodes, selectedIds, axis);
    if (nodes === boardRef.current.nodes) return;
    setBoardNext({ ...boardRef.current, nodes });
  }
  function selectNode(event, node) {
    if (!canEdit) { setSelectedIds([node.id]); setSelectedEdgeId(null); return; }
    if (connectMode) {
      if (!connectFrom) { setConnectFrom(node.id); setSelectedIds([node.id]); setSelectedEdgeId(null); return; }
      if (connectFrom !== node.id) {
        const edge = { id: crypto.randomUUID(), from: connectFrom, to: node.id, label: '', style: 'solid' };
        setBoardNext({ ...boardRef.current, edges: [...boardRef.current.edges, edge] });
      }
      setConnectFrom(null); setConnectMode(false); setSelectedIds([node.id]); setSelectedEdgeId(null); return;
    }
    if (event.shiftKey) setSelectedIds(prev => prev.includes(node.id) ? prev.filter(id => id !== node.id) : [...prev, node.id]);
    else setSelectedIds([node.id]);
    setSelectedEdgeId(null);
  }
  function selectEdge(edgeId) {
    if (connectMode) return;
    if (tool === 'pen' || tool === 'eraser') setTool('select');
    setSelectedIds([]); setSelectedEdgeId(edgeId);
  }
  function startNodeDrag(event, node) {
    ignoreClick.current = false;
    if (!canEdit || connectMode || event.button !== 0 || editing || tool === 'pen' || tool === 'eraser') return;
    event.stopPropagation();
    const ids = event.shiftKey ? [...new Set([...selectedIds, node.id])] : (selectedIds.includes(node.id) ? selectedIds : [node.id]);
    const group = node.type === 'group' ? boardRef.current.nodes.filter(row => row.groupId === node.id) : [];
    const moveIds = [...new Set([...ids, ...group.map(row => row.id)])];
    const before = boardRef.current;
    dragRef.current = {
      mode: 'nodes', ids, startX: event.clientX, startY: event.clientY, scale: viewportRef.current.zoom || 1, snap: snapEnabled,
      origins: new Map(before.nodes.filter(row => moveIds.includes(row.id)).map(row => [row.id, { x: row.x, y: row.y }])), before,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function startResize(event, node, corner = 'se') {
    ignoreClick.current = false;
    if (!canEdit || connectMode || event.button !== 0 || editing || tool === 'pen' || tool === 'eraser') return;
    event.stopPropagation();
    dragRef.current = {
      mode: 'resize', id: node.id, corner, startX: event.clientX, startY: event.clientY, scale: viewportRef.current.zoom || 1,
      origin: { x: node.x, y: node.y, w: node.w, h: node.h }, before: boardRef.current,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function startPan(event) {
    if (event.button !== 0) return;
    dragRef.current = { mode: 'pan', startX: event.clientX, startY: event.clientY, x: viewportRef.current.x, y: viewportRef.current.y };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function clientToWorld(clientX, clientY) {
    const rect = surfaceRef.current?.getBoundingClientRect?.() || { left: 0, top: 0 };
    return screenToWorld({ x: clientX - rect.left, y: clientY - rect.top }, viewportRef.current);
  }
  function startMarquee(event) {
    const startWorld = clientToWorld(event.clientX, event.clientY);
    dragRef.current = {
      mode: 'marquee', pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, startWorld, additive: event.shiftKey, moved: false, rect: null,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function drawingTolerance() {
    return 10 / Math.max(0.05, viewportRef.current?.zoom || 1);
  }
  function startDrawing(event) {
    const world = clientToWorld(event.clientX, event.clientY);
    const color = safeColor(penColor, DEFAULT_DRAWING_COLOR);
    const strokeWidth = normalizeStrokeWidth(penStrokeWidth, DEFAULT_STROKE_WIDTH);
    dragRef.current = { mode: 'draw', pointerId: event.pointerId, points: [world], color, strokeWidth, moved: false };
    setDrawPreview({ points: [world], color, strokeWidth });
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function eraseDrawingsAlong(drag, from, to) {
    if (!canEdit || !boardRef.current) return;
    const ids = drawingEraserTargetsAlong(boardRef.current.nodes, from, to, { tolerance: drawingTolerance() });
    if (!ids.length) return;
    const next = deleteNodes(boardRef.current, ids);
    if (next === boardRef.current) return;
    boardRef.current = next; setBoard(next);
    drag.removed = true;
    const removedIds = new Set(ids);
    setSelectedIds(previous => previous.filter(id => !removedIds.has(id)));
    setSelectedEdgeId(previous => (previous && !next.edges.some(edge => edge.id === previous) ? null : previous));
  }
  function startErasing(event) {
    const world = clientToWorld(event.clientX, event.clientY);
    const drag = { mode: 'erase', pointerId: event.pointerId, lastWorld: world, before: boardRef.current, removed: false };
    dragRef.current = drag;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    eraseDrawingsAlong(drag, world, world);
  }
  function onViewportPointerDown(event) {
    if (event.button !== 0 || dragRef.current) return;
    if (event.target !== event.currentTarget && !event.target.classList?.contains('canvas-world')) return;
    if ((tool === 'pen' || tool === 'eraser') && canDraw) {
      event.preventDefault();
      setSelectedIds([]); setSelectedEdgeId(null); setConnectMode(false); setConnectFrom(null);
      if (tool === 'pen') startDrawing(event); else startErasing(event);
      return;
    }
    if (!event.shiftKey) { setSelectedIds([]); setSelectedEdgeId(null); }
    if (connectMode) { setConnectMode(false); setConnectFrom(null); return; }
    if (tool === 'select' || event.shiftKey) { startMarquee(event); return; }
    startPan(event);
  }
  function onPointerMove(event) {
    const drag = dragRef.current; if (!drag) return;
    if (drag.pointerId !== undefined && event.pointerId !== undefined && drag.pointerId !== event.pointerId) return;
    if (drag.mode === 'draw') {
      const point = clientToWorld(event.clientX, event.clientY);
      const last = drag.points[drag.points.length - 1];
      const minimumDistance = Math.max(0.5, 0.75 / Math.max(0.05, viewportRef.current?.zoom || 1));
      if (!last || Math.hypot(point.x - last.x, point.y - last.y) < minimumDistance) return;
      if (drag.points.length >= MAX_DRAWING_POINTS) {
        const end = drag.points[drag.points.length - 1];
        drag.points = drag.points.filter((_, index) => index % 2 === 0);
        if (drag.points[drag.points.length - 1] !== end) drag.points.push(end);
      }
      drag.points.push(point); drag.moved = true;
      setDrawPreview({ points: [...drag.points], color: drag.color, strokeWidth: drag.strokeWidth });
      return;
    }
    if (drag.mode === 'erase') {
      const point = clientToWorld(event.clientX, event.clientY);
      eraseDrawingsAlong(drag, drag.lastWorld, point);
      drag.lastWorld = point;
      return;
    }
    if (!drag.moved) {
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 4) return;
      drag.moved = true;
      if (drag.mode === 'nodes') setSelectedIds(drag.ids);
    }
    if (drag.mode === 'pan') {
      followingFit.current = false;
      const next = { ...viewportRef.current, x: drag.x + event.clientX - drag.startX, y: drag.y + event.clientY - drag.startY };
      viewportRef.current = next; setViewport(next); return;
    }
    if (drag.mode === 'marquee') {
      const current = clientToWorld(event.clientX, event.clientY);
      const rect = {
        x: Math.min(drag.startWorld.x, current.x), y: Math.min(drag.startWorld.y, current.y),
        w: Math.abs(current.x - drag.startWorld.x), h: Math.abs(current.y - drag.startWorld.y),
      };
      drag.rect = rect; setMarquee(rect); return;
    }
    const scale = drag.scale || 1;
    const dx = (event.clientX - drag.startX) / scale, dy = (event.clientY - drag.startY) / scale;
    if (drag.mode === 'resize') {
      const box = resizeNodeBox(drag.origin, dx, dy, drag.corner, MIN_NODE_SIZE);
      const next = { ...boardRef.current, nodes: boardRef.current.nodes.map(node => node.id === drag.id ? { ...node, ...box } : node) };
      boardRef.current = next; setBoard(next); return;
    }
    const next = { ...boardRef.current, nodes: boardRef.current.nodes.map(node => {
      const origin = drag.origins.get(node.id); if (!origin) return node;
      const rawX = origin.x + dx, rawY = origin.y + dy;
      return { ...node, x: drag.snap ? snapCoordinate(rawX, GRID_SIZE) : Math.round(rawX), y: drag.snap ? snapCoordinate(rawY, GRID_SIZE) : Math.round(rawY) };
    }) };
    boardRef.current = next; setBoard(next);
  }
  function onPointerUp(event, cancelled = false) {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.pointerId !== undefined && event?.pointerId !== undefined && drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (drag.mode === 'draw') {
      setDrawPreview(null);
      if (cancelled || !canDraw) return;
      let points = drag.points;
      if (event && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
        const finalWorld = clientToWorld(event.clientX, event.clientY);
        const last = points[points.length - 1];
        if (!last || Math.hypot(finalWorld.x - last.x, finalWorld.y - last.y) > 0.0001) points = [...points, finalWorld];
      }
      const node = createDrawingNode(points, { color: drag.color, strokeWidth: drag.strokeWidth });
      if (!node) return;
      setBoardNext({ ...boardRef.current, nodes: [...boardRef.current.nodes, node] });
      setSelectedIds([]); setSelectedEdgeId(null);
      return;
    }
    if (drag.mode === 'erase') {
      if (!drag.removed || !canEdit) return;
      setUndoStack(stack => [...stack.slice(-29), drag.before]); setRedoStack([]);
      setBoardNext({ ...boardRef.current, viewport: viewportRef.current }, false);
      return;
    }
    if (drag.mode === 'marquee') {
      if (drag.moved && drag.rect) {
        const hits = nodesInRect(boardRef.current.nodes, drag.rect);
        setSelectedIds(previous => drag.additive ? [...new Set([...previous, ...hits])] : hits);
        setSelectedEdgeId(null);
      }
      setMarquee(null); return;
    }
    if (!drag.moved || !canEdit) return;
    ignoreClick.current = drag.mode !== 'pan';
    if (drag.mode === 'nodes' || drag.mode === 'resize') {
      setUndoStack(stack => [...stack.slice(-29), drag.before]); setRedoStack([]);
      setBoardNext({ ...boardRef.current, viewport: viewportRef.current }, false);
    } else setBoardNext({ ...boardRef.current, viewport: viewportRef.current }, false);
  }
  function zoom(delta) {
    const surface = surfaceRef.current; const current = viewportRef.current;
    const anchor = surface ? { x: surface.clientWidth / 2, y: surface.clientHeight / 2 } : { x: 0, y: 0 };
    setView(zoomViewport(current, current.zoom + delta, anchor));
  }
  function resetView() { setView({ ...DEFAULT_VIEWPORT }); }
  function fitView() { setView(surfaceViewport(boardRef.current.nodes, surfaceRef.current), true); }
  function focusFrame(frame) {
    const surface = surfaceRef.current; const width = surface?.clientWidth || 900, height = surface?.clientHeight || 600;
    if (tool === 'pen' || tool === 'eraser') setTool('select');
    setSelectedIds([frame.id]); setSelectedEdgeId(null);
    setView(fitViewport([frame.bounds], { width, height }, width < 560 ? 16 : 48, MIN_OVERVIEW_ZOOM), true);
  }
  function restoreStep(next) {
    if (!next) return;
    setBoardNext(next, false);
    const nextViewport = next.viewport || DEFAULT_VIEWPORT;
    viewportRef.current = nextViewport; setViewport(nextViewport);
    setSelectedIds(ids => ids.filter(id => next.nodes.some(node => node.id === id)));
    setSelectedEdgeId(id => (id && next.edges.some(edge => edge.id === id) ? id : null));
    setConnectFrom(null); setConnectMode(false); setMarquee(null); dragRef.current = null; setDrawPreview(null);
  }
  function undo() {
    if (!canEdit || !undoStack.length) return;
    const previous = undoStack.at(-1);
    setRedoStack(stack => [...stack, boardRef.current]);
    setUndoStack(stack => stack.slice(0, -1));
    restoreStep(previous);
  }
  function redo() {
    if (!canEdit || !redoStack.length) return;
    const next = redoStack.at(-1);
    setUndoStack(stack => [...stack, boardRef.current]);
    setRedoStack(stack => stack.slice(0, -1));
    restoreStep(next);
  }
  function exportJson() {
    const name = safeExportName(query.data?.item?.name || boardRef.current?.title || 'board');
    downloadBlob(new Blob([JSON.stringify(boardRef.current, null, 2)], { type: 'application/json' }), `${name}.json`);
  }
  function exportSvg() {
    const title = query.data?.item?.name || boardRef.current?.title || 'Board';
    const svg = boardToSvg(boardRef.current, { title });
    downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `${safeExportName(title)}.svg`);
  }
  function exportMarkdown() {
    const title = query.data?.item?.name || boardRef.current?.title || 'Board';
    const text = boardToMarkdown(boardRef.current, { title, drawingLabel: t('Drawing') });
    downloadBlob(new Blob([text], { type: 'text/markdown;charset=utf-8' }), `${safeExportName(title)}.md`);
  }
  function pickImage(file) { if (pickerNodeId) updateNode(pickerNodeId, { itemId: file.id, src: undefined }); setPickerNodeId(null); }
  function openLinkEditor(mode, nodeId = null) {
    if (!canEdit) return;
    const node = nodeId && boardRef.current ? boardRef.current.nodes.find(row => row.id === nodeId) : null;
    setLinkEditor({ mode, nodeId, url: node?.src && (mode === 'image' || node.type !== 'image') ? node.src : '', error: '' });
  }
  function applyLinkValue(current, url) {
    if (!current) return;
    if (current.mode === 'image') {
      if (current.nodeId) updateNode(current.nodeId, url ? { src: url, itemId: null } : { src: undefined });
      else if (url) {
        const node = buildCenteredNode('image', { src: url });
        setBoardNext({ ...boardRef.current, nodes: [...boardRef.current.nodes, node] });
        setSelectedIds([node.id]); setSelectedEdgeId(null); setPanel(null); setConnectFrom(null); setConnectMode(false);
        if (tool === 'pen' || tool === 'eraser') setTool('select');
      }
    } else if (current.nodeId) updateNode(current.nodeId, { src: url || undefined });
    setLinkEditor(null);
  }
  function submitLinkEditor(event) {
    event?.preventDefault?.();
    const current = linkEditor; if (!current) return;
    const raw = current.url.trim();
    if (current.mode === 'link' && !raw) { applyLinkValue(current, ''); return; }
    const url = current.mode === 'image' ? normalizeImageUrl(raw) : normalizeLinkUrl(raw);
    if (!url) {
      const error = current.mode === 'image' ? t('Enter a valid http or https image link.') : t('Only http, https and mailto links are allowed.');
      setLinkEditor({ ...current, error });
      return;
    }
    applyLinkValue(current, url);
  }
  function openNodeLink(value) {
    const safe = normalizeLinkUrl(value);
    if (!safe) { setMessage(t('Only http, https and mailto links are allowed.')); return; }
    window.open(safe, '_blank', 'noopener,noreferrer');
  }
  function commitTitle() {
    const currentName = pendingTitle.current || (boardRef.current?.titleOverride && boardRef.current.title) || query.data?.item?.name || boardRef.current?.title || '';
    if (titleCancelRef.current) { titleCancelRef.current = false; setTitleDraft(currentName); return; }
    const next = titleDraft.trim();
    if (!next) { setTitleDraft(currentName); setMessage(t('A board name is required.')); return; }
    if (next === currentName) return;
    pendingTitle.current = next; setTitleDraft(next); void saveNow();
  }
  async function restored(result) {
    const next = normalizeBoard(result.content, result.item?.name || 'Board');
    loaded.current = true; boardRef.current = next; setBoard(next); revisionRef.current = result.revision;
    const json = JSON.stringify(next); committed.current = json; blocked.current = false; pendingTitle.current = ''; setLastSaved(json); setSaveState('saved'); setSaveConflict(false);
    const nextViewport = next.viewport || DEFAULT_VIEWPORT; viewportRef.current = nextViewport; setViewport(nextViewport);
    setTitleDraft((next.titleOverride && next.title) || result.item?.name || next.title || '');
    setPanel(null); setSelectedIds([]); setSelectedEdgeId(null); setUndoStack([]); setRedoStack([]);
    setConnectFrom(null); setConnectMode(false); setMarquee(null); setLinkEditor(null); dragRef.current = null; setDrawPreview(null);
    queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result);
  }
  function selectTool(nextTool) {
    if ((nextTool === 'pen' || nextTool === 'eraser') && !canDraw) return;
    if (dragRef.current?.mode === 'draw' || dragRef.current?.mode === 'erase') { dragRef.current = null; setDrawPreview(null); }
    setTool(nextTool); setConnectMode(false); setConnectFrom(null); setMarquee(null);
    if (nextTool === 'pen' || nextTool === 'eraser') { setSelectedIds([]); setSelectedEdgeId(null); setEditing(null); }
  }
  function toggleConnectMode() {
    if (!canEdit) return;
    if (connectMode) { setConnectMode(false); setConnectFrom(null); return; }
    setConnectMode(true); setConnectFrom(null); setTool('select');
  }
  function onNodeKey(event, node) {
    if (event.target !== event.currentTarget || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'Escape') {
      setConnectMode(false); setConnectFrom(null); setSelectedIds([]); setSelectedEdgeId(null); return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault(); selectNode(event, node); return;
    }
    if (!canEdit || connectMode) return;
    if (event.key === 'F2') { event.preventDefault(); startEditing(node); return; }
    if (!selectedIds.includes(node.id)) return;
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); deleteSelected(); return; }
    const step = event.shiftKey ? 1 : 12;
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (!delta) return;
    event.preventDefault();
    setBoardNext({ ...boardRef.current, nodes: boardRef.current.nodes.map(row =>
      selectedIds.includes(row.id) || selectedIds.includes(row.groupId) ? { ...row, x: row.x + delta[0], y: row.y + delta[1] } : row) });
  }

  useEffect(() => {
    if (!query.data || loaded.current) return;
    loaded.current = true;
    const next = normalizeBoard(query.data.content, query.data.item?.name || 'Board');
    const json = JSON.stringify(next);
    boardRef.current = next; setBoard(next);
    const nextViewport = next.viewport || DEFAULT_VIEWPORT; viewportRef.current = nextViewport; setViewport(nextViewport);
    revisionRef.current = query.data.revision; committed.current = json; blocked.current = false; pendingTitle.current = ''; setLastSaved(json); setSaveState('saved'); setSaveConflict(false);
    setTitleDraft((next.titleOverride && next.title) || query.data.item?.name || next.title || '');
  }, [query.data]);
  useEffect(() => {
    if (!loaded.current || !board || !canEdit || saveConflict) return undefined;
    if (JSON.stringify(board) === lastSaved && !pendingTitle.current) { if (!saving.current) setSaveState('saved'); return undefined; }
    setSaveState(previous => previous === 'conflict' ? previous : 'saving');
    const timer = setTimeout(() => { void saveNow(); }, 850);
    return () => clearTimeout(timer);
  }, [board, lastSaved, canEdit, saveConflict]);
  useEffect(() => {
    const timer = setInterval(() => { void pullRemoteRef.current?.(); }, 7000);
    return () => clearInterval(timer);
  }, [itemId]);
  useEffect(() => {
    if (!itemId || query.data?.capabilities?.collab !== true || typeof WebSocket === 'undefined') return undefined;
    let disposed = false, retryTimer = null, socket = null, attempt = 0;
    const schedule = () => {
      if (disposed) return;
      attempt = Math.min(attempt + 1, 5);
      retryTimer = setTimeout(() => { void connect(); }, attempt * 1200);
    };
    async function connect() {
      if (disposed) return;
      try {
        const ticket = await client.collabTicket(itemId);
        if (disposed || !ticket || ticket.protocol !== 'visionary.docs.collab.v1' || typeof ticket.path !== 'string' || typeof ticket.ticket !== 'string') return;
        const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        socket = new WebSocket(scheme + '//' + window.location.host + ticket.path, [ticket.protocol, 'ticket.' + ticket.ticket]);
        collabSocketRef.current = socket;
        socket.onopen = () => { attempt = 0; };
        socket.onmessage = event => {
          let incoming; try { incoming = JSON.parse(event.data); } catch { return; }
          if (!incoming || typeof incoming !== 'object') return;
          if (incoming.type === 'ready') {
            if (!disposed) setCollabState({ connected: true, participants: Array.isArray(incoming.participants) ? incoming.participants : [], you: incoming.you || null });
            return;
          }
          if (incoming.type === 'presence') {
            if (!disposed) setCollabState(previous => ({ ...previous, connected: true, participants: Array.isArray(incoming.participants) ? incoming.participants : [] }));
            return;
          }
          if (incoming.type === 'document-changed') { void pullRemoteRef.current?.(); return; }
          if (['comment-added', 'comment-updated', 'comment-deleted', 'comment-reaction'].includes(incoming.type)) {
            void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'comments', itemId] });
          }
        };
        socket.onclose = () => {
          if (collabSocketRef.current === socket) collabSocketRef.current = null;
          socket = null;
          if (!disposed) { setCollabState(previous => ({ ...previous, connected: false, participants: [] })); schedule(); }
        };
        socket.onerror = () => { try { socket?.close(); } catch { /* close handles scheduling */ } };
      } catch { schedule(); }
    }
    void connect();
    return () => {
      disposed = true; clearTimeout(retryTimer);
      if (collabSocketRef.current) { try { collabSocketRef.current.close(); } catch { /* ignore */ } collabSocketRef.current = null; }
      setCollabState({ connected: false, participants: [], you: null });
    };
  }, [itemId, query.data?.capabilities?.collab, client, queryRoot, queryClient]);
  useEffect(() => {
    const socket = collabSocketRef.current;
    if (!socket || socket.readyState !== 1) return;
    const blockId = selectedIds[0] || selectedEdgeId || null;
    try { socket.send(JSON.stringify({ type: 'presence', presence: { blockId, mode: canEdit ? 'editing' : 'viewing' } })); } catch { /* presence is best effort */ }
  }, [selectedIds, selectedEdgeId, canEdit, collabState.connected]);
  useEffect(() => { viewportRef.current = viewport; }, [viewport]);
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!boardReady || !surface) return undefined;
    const observer = new ResizeObserver(() => {
      const current = viewportRef.current;
      const nodes = boardRef.current.nodes;
      const cropped = nodes.some(node => node.x * current.zoom + current.x < 0 || node.y * current.zoom + current.y < 0
        || (node.x + node.w) * current.zoom + current.x > surface.clientWidth
        || (node.y + node.h) * current.zoom + current.y > surface.clientHeight);
      if ((cropped || followingFit.current) && !dragRef.current && !surface.querySelector('textarea:focus')) {
        followingFit.current = true;
        const next = surfaceViewport(nodes, surface);
        viewportRef.current = next; setViewport(next);
      }
    });
    observer.observe(surface);
    return () => observer.disconnect();
  }, [boardReady]);
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!boardReady || !surface) return undefined;
    function onWheel(event) {
      if (event.target?.closest?.('textarea')) return;
      event.preventDefault();
      const current = viewportRef.current;
      const rect = surface.getBoundingClientRect();
      if (event.ctrlKey || event.metaKey) {
        const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
        const next = zoomViewport(current, current.zoom * factor, { x: event.clientX - rect.left, y: event.clientY - rect.top });
        followingFit.current = false; viewportRef.current = next; setViewport(next);
      } else {
        const dx = event.shiftKey ? event.deltaY : event.deltaX;
        const dy = event.shiftKey ? 0 : event.deltaY;
        if (!dx && !dy) return;
        const next = { ...current, x: current.x - dx, y: current.y - dy };
        followingFit.current = false; viewportRef.current = next; setViewport(next);
      }
      if (wheelSaveRef.current) clearTimeout(wheelSaveRef.current);
      wheelSaveRef.current = setTimeout(() => { wheelSaveRef.current = null; commitViewportRef.current?.(viewportRef.current, false); }, 180);
    }
    surface.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      surface.removeEventListener('wheel', onWheel);
      if (wheelSaveRef.current) { clearTimeout(wheelSaveRef.current); wheelSaveRef.current = null; }
    };
  }, [boardReady, canEdit]);
  useEffect(() => {
    function onKey(event) {
      if (!event.defaultPrevented && (event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 's' && canEdit) {
        event.preventDefault(); titleInputRef.current?.blur(); void saveNow(); return;
      }
      const target = event.target;
      if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) return;
      if (event.defaultPrevented) return;
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return; }
      if (mod && event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); return; }
      if (mod && event.key.toLowerCase() === 'd') { event.preventDefault(); duplicateSelected(); return; }
      if (mod && event.key.toLowerCase() === 'c') {
        if (!selectedIds.length || !boardRef.current) return;
        const snapshot = clipboardSnapshot(boardRef.current, selectedIds);
        if (!snapshot) return;
        event.preventDefault();
        clipboardRef.current = snapshot;
        return;
      }
      if (mod && event.key.toLowerCase() === 'v') {
        if (!canEdit || !boardRef.current || !clipboardRef.current) return;
        const result = pasteClipboardNodes(boardRef.current, clipboardRef.current);
        if (!result.nodeIds.length) return;
        event.preventDefault();
        setBoardNext(result.board);
        setSelectedIds(result.nodeIds); setSelectedEdgeId(result.edgeIds[0] || null);
        clipboardRef.current = clipboardSnapshot(result.board, result.nodeIds);
        if (tool === 'pen' || tool === 'eraser') setTool('select');
        return;
      }
      if (mod && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        if (boardRef.current) { setSelectedIds(boardRef.current.nodes.map(node => node.id)); setSelectedEdgeId(null); }
        return;
      }
      if (mod || event.altKey) return;
      if (event.key === 'Escape') {
        if (dragRef.current?.mode === 'draw' || dragRef.current?.mode === 'erase') { dragRef.current = null; setDrawPreview(null); }
        setConnectMode(false); setConnectFrom(null); setSelectedIds([]); setSelectedEdgeId(null); setEditing(null); setMarquee(null); return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (selectedIds.length || selectedEdgeId) { event.preventDefault(); deleteSelected(); }
        return;
      }
      if (event.key === 'F2') {
        if (!canEdit || !boardRef.current) return;
        const node = boardRef.current.nodes.find(row => row.id === selectedIds[0]);
        if (node) { event.preventDefault(); startEditing(node); }
        return;
      }
      if (event.key === '+' || event.key === '=') { event.preventDefault(); zoom(0.15); return; }
      if (event.key === '-' || event.key === '_') { event.preventDefault(); zoom(-0.15); return; }
      if (event.key === '0') { event.preventDefault(); resetView(); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (query.isPending || (!query.isError && !board)) return <div className="v-page v-apps-page" lang={locale}>
    <WorkspaceSkeleton label={t('Loading…')} variant="editor" />
  </div>;
  if (!board) return <div className="v-page v-apps-page" lang={locale}>
    <StateMessage tone="error" headingLevel={1} title={t('Board unavailable')} detail={t('This item is no longer available.')}>
      <ProductAction onClick={() => setParams({})}>{t('Back to list')}</ProductAction>
      <ProductAction busy={query.isFetching} onClick={() => query.refetch()}>{t('Try again')}</ProductAction>
    </StateMessage>
  </div>;

  const selectedNodes = board.nodes.filter(node => selectedIds.includes(node.id));
  const single = selectedNodes.length === 1 ? selectedNodes[0] : null;
  const selectedEdge = selectedEdgeId ? board.edges.find(edge => edge.id === selectedEdgeId) || null : null;
  const singleVoted = Boolean(single && account?.id && Array.isArray(single.votes) && single.votes.includes(account.id));
  const singleVotes = voteCount(single);
  const frames = boardFrames(board);
  const nodeById = new Map(board.nodes.map(node => [node.id, node]));
  const edgeGeometry = board.edges.map(edge => ({ edge, points: connectorPoints(nodeById.get(edge.from), nodeById.get(edge.to)) })).filter(row => row.points);
  const palette = single?.type === 'sticky' ? STICKY_COLORS : single?.type === 'shape' ? SHAPE_COLORS : single?.type === 'text' ? TEXT_COLORS
    : single?.type === 'drawing' ? (drawingSupported ? DRAWING_COLORS : []) : [];
  const styleColor = single ? safeColor(single.color, single.type === 'text' ? '#1f1f1f' : single.type === 'shape' ? SHAPE_COLORS[0] : single.type === 'drawing' ? DEFAULT_DRAWING_COLOR : STICKY_COLORS[0]) : STICKY_COLORS[0];
  const singleStrokeWidth = single ? normalizeStrokeWidth(single.strokeWidth, DEFAULT_STROKE_WIDTH) : DEFAULT_STROKE_WIDTH;
  const penStroke = normalizeStrokeWidth(penStrokeWidth, DEFAULT_STROKE_WIDTH);
  const penActive = tool === 'pen' && canDraw;
  const eraserActive = tool === 'eraser' && canDraw;
  const drawingLabel = t('Drawing');
  const textEditable = Boolean(single && ['sticky', 'shape', 'text'].includes(single.type));
  const paperColor = boardBackground(board);
  const orderedNodes = [...board.nodes.filter(node => node.type === 'group'), ...board.nodes.filter(node => node.type !== 'group')];
  const groupOnlySelected = selectedNodes.length > 0 && selectedNodes.every(node => node.type === 'group');
  const edgeSelected = selectedEdge;
  const edgeDashed = (edgeSelected?.style || 'solid') === 'dashed';
  const liveOnFrame = frame => !collabState.connected ? [] : livePeople.filter(person =>
    person.connectionId !== collabState.you?.connectionId && (person.blockId === frame.id || frame.childIds.includes(person.blockId)));
  const liveOnNode = node => !collabState.connected ? [] : livePeople.filter(person =>
    person.connectionId !== collabState.you?.connectionId && (person.blockId === node.id || (node.groupId && person.blockId === node.groupId)));
  const gridPreview = Array.from({ length: Math.min(80, Math.max(1, grid.rows) * Math.max(1, grid.cols)) }, (_, index) => grid.color === 'mixed' ? STICKY_COLORS[index % STICKY_COLORS.length] : grid.color);
  const linkEditorNode = linkEditor?.nodeId ? board.nodes.find(node => node.id === linkEditor.nodeId) : null;

  return <div className="v-page v-apps-page v-apps-editor-page v-canvas-page" lang={locale}>
    <EditorHeader capabilities={query.data.capabilities} item={query.data.item} t={t}
      onBack={backToBoards} onShare={() => setShareOpen(true)}
      onHistory={canHistory ? () => setPanel(panel === 'history' ? null : 'history') : undefined}
      onComments={canComment ? () => setPanel(panel === 'comments' ? null : 'comments') : undefined}
      saveState={saveState}
      titleEditor={canEdit ? <input ref={titleInputRef} className="doc-title-input canvas-title-input" value={titleDraft} aria-label={t('Board name')} maxLength={180}
        onChange={event => setTitleDraft(event.target.value)} onBlur={() => void commitTitle()}
        onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
          if (event.key === 'Escape') { titleCancelRef.current = true; event.preventDefault(); event.currentTarget.blur(); }
        }} /> : undefined}>
      {collabState.connected && livePeople.length > 0 && <div className="canvas-presence-stack" role="group" aria-label={livePeople.length === 1 ? t('One person in this board') : t('{count} people in this board', { count: livePeople.length })}>
        {livePeople.slice(0, 6).map(person => {
          const self = person.connectionId === collabState.you?.connectionId;
          const label = `${person.displayName}${self ? ' · ' + t('You') : ''} · ${presenceModeLabel(person.mode, t)}`;
          return <span key={person.connectionId} className="canvas-presence-avatar" style={{ background: person.color || '#1a73e8' }} title={label} aria-label={label}>{initialsForName(person.displayName)}</span>;
        })}
        {livePeople.length > 6 && <span className="canvas-presence-more">+{livePeople.length - 6}</span>}
      </div>}
    </EditorHeader>
    {message && <div className="apps-notice canvas-notice" data-tone={saveState === 'error' || saveState === 'conflict' ? 'error' : 'info'} role="status">
      <span>{message}</span>
      {saveConflict && <ProductAction variant="quiet" type="button" onClick={() => void reloadLatest()}>{t('Reload latest version')}</ProductAction>}
      <button type="button" onClick={() => setMessage('')} aria-label={t('Close')}><X size={15} aria-hidden="true" /></button>
    </div>}
    <EditorToolbar className="canvas-toolbar" label={t('Canvas tools')}>
      <EditorHistory t={t} onUndo={canEdit && undoStack.length ? undo : undefined} onRedo={canEdit && redoStack.length ? redo : undefined} />
      <EditorToolGroup label={t('Editing')}>
        <EditorToolPanel label={t('Insert')} closeLabel={t('Close')} icon={Plus} disabled={!canEdit}>
          <section role="group" aria-label={t('Insert')}>
            <EditorToolAction onClick={() => addNode('sticky')}><StickyNote size={17} aria-hidden="true" />{t('Sticky note')}</EditorToolAction>
            <EditorToolAction onClick={() => addNode('shape')}><Shapes size={17} aria-hidden="true" />{t('Shape')}</EditorToolAction>
            <EditorToolAction onClick={() => addNode('text')}><Type size={17} aria-hidden="true" />{t('Text')}</EditorToolAction>
            <EditorToolAction onClick={() => addNode('image')}><ImageIcon size={17} aria-hidden="true" />{t('Image')}</EditorToolAction>
            <EditorToolAction onClick={() => openLinkEditor('image')}><Link2 size={17} aria-hidden="true" />{t('Image link')}</EditorToolAction>
            <EditorToolAction onClick={() => addNode('group')}><Frame size={17} aria-hidden="true" />{t('Frame')}</EditorToolAction>
            <EditorToolAction onClick={() => setGridOpen(true)}><LayoutGrid size={17} aria-hidden="true" />{t('Note grid')}</EditorToolAction>
          </section>
        </EditorToolPanel>
        <button type="button" className="apps-tool" aria-pressed={connectMode} disabled={!canEdit} aria-label={connectLabel} title={connectLabel}
          onClick={toggleConnectMode}><Workflow size={18} aria-hidden="true" /><span>{connectLabel}</span></button>
        <EditorPanelToggle target="canvas-inspector" label={t('Inspector')} icon={PanelRight} visible={inspectorVisible}
          onToggle={() => { setPanel(null); setInspectorOpen(!inspectorVisible); }} />
      </EditorToolGroup>
      <EditorToolGroup label={t('View')}>
        <button type="button" className="apps-tool" onClick={fitView} aria-label={t('Fit')} title={t('Fit')}>
          <Maximize2 size={17} aria-hidden="true" /><span>{t('Fit')}</span>
        </button>
        <button type="button" className="apps-tool canvas-zoom-btn" disabled={viewport.zoom <= MIN_OVERVIEW_ZOOM} onClick={() => zoom(-0.15)} aria-label={t('Zoom out')} title={t('Zoom out')}><ZoomOut size={17} aria-hidden="true" /></button>
        <span className="canvas-zoom-readout" aria-live="polite">{Math.round(viewport.zoom * 100)}%</span>
        <button type="button" className="apps-tool canvas-zoom-btn" disabled={viewport.zoom >= MAX_ZOOM} onClick={() => zoom(0.15)} aria-label={t('Zoom in')} title={t('Zoom in')}><ZoomIn size={17} aria-hidden="true" /></button>
        <EditorToolPanel label={t('More')} closeLabel={t('Close')}>
          <section role="group" aria-label={t('View')}>
            <EditorToolAction onClick={resetView}><RotateCcw size={17} aria-hidden="true" />{t('Reset view')}</EditorToolAction>
            <EditorToolAction onClick={() => setSnapEnabled(value => !value)} aria-pressed={snapEnabled}><LayoutGrid size={17} aria-hidden="true" />{t('Snap to grid')}</EditorToolAction>
          </section>
          <section role="group" aria-label={t('Export')}>
            <EditorToolAction onClick={exportJson}><Download size={17} aria-hidden="true" />{t('JSON')}</EditorToolAction>
            <EditorToolAction onClick={exportSvg}><Download size={17} aria-hidden="true" />{t('SVG')}</EditorToolAction>
            <EditorToolAction onClick={exportMarkdown}><Download size={17} aria-hidden="true" />{t('Markdown')}</EditorToolAction>
          </section>
        </EditorToolPanel>
      </EditorToolGroup>
    </EditorToolbar>
    <div className={`canvas-layout ${panel || inspectorVisible ? 'has-panel' : ''}`} style={{ '--canvas-paper': paperColor }}>
      <div className="canvas-left-rail">
        <div className="canvas-tool-rail" role="toolbar" aria-label={t('Drawing tools')} aria-orientation={horizontalTools ? 'horizontal' : 'vertical'}>
          <button type="button" className="canvas-rail-tool" aria-pressed={tool === 'hand' && !connectMode}
            onClick={() => selectTool('hand')} aria-label={t('Hand')} title={t('Hand')}><Hand size={18} aria-hidden="true" /><span>{t('Hand')}</span></button>
          <button type="button" className="canvas-rail-tool" aria-pressed={tool === 'select' && !connectMode}
            onClick={() => selectTool('select')} aria-label={t('Select')} title={t('Select')}><MousePointer2 size={18} aria-hidden="true" /><span>{t('Select')}</span></button>
          {drawingSupported ? <>
            <button type="button" className="canvas-rail-tool canvas-rail-pen" aria-pressed={tool === 'pen'} disabled={!canEdit}
              onClick={() => selectTool('pen')} aria-label={t('Pen')} title={t('Pen')}><Pencil size={18} aria-hidden="true" /><span>{t('Pen')}</span></button>
            <button type="button" className="canvas-rail-tool canvas-rail-eraser" aria-pressed={tool === 'eraser'} disabled={!canEdit}
              onClick={() => selectTool('eraser')} aria-label={t('Eraser')} title={t('Eraser')}><Eraser size={18} aria-hidden="true" /><span>{t('Eraser')}</span></button>
          </> : <button type="button" className="canvas-rail-tool canvas-rail-note" disabled
            aria-label={t('Drawing tools are not available on this server.')} title={t('Drawing tools are not available on this server.')}>
            <Pencil size={18} aria-hidden="true" /><span>{t('Pen')}</span>
          </button>}
          <span className="canvas-rail-divider" aria-hidden="true" />
          <button type="button" className="canvas-rail-tool" disabled={!canEdit} onClick={() => addNode('sticky')} aria-label={t('Sticky note')} title={t('Sticky note')}><StickyNote size={18} aria-hidden="true" /><span>{t('Sticky note')}</span></button>
          <button type="button" className="canvas-rail-tool" disabled={!canEdit} onClick={() => addNode('shape')} aria-label={t('Shape')} title={t('Shape')}><Square size={18} aria-hidden="true" /><span>{t('Shape')}</span></button>
          <button type="button" className="canvas-rail-tool" disabled={!canEdit} onClick={() => addNode('text')} aria-label={t('Text')} title={t('Text')}><Type size={18} aria-hidden="true" /><span>{t('Text')}</span></button>
          <button type="button" className="canvas-rail-tool" disabled={!canEdit} onClick={() => addNode('image')} aria-label={t('Image')} title={t('Image')}><ImageIcon size={18} aria-hidden="true" /><span>{t('Image')}</span></button>
          <button type="button" className="canvas-rail-tool" disabled={!canEdit} onClick={() => addNode('group')} aria-label={t('Frame')} title={t('Frame')}><Frame size={18} aria-hidden="true" /><span>{t('Frame')}</span></button>
          <button type="button" className="canvas-rail-tool" disabled={!canEdit} onClick={() => setGridOpen(true)} aria-label={t('Note grid')} title={t('Note grid')}><LayoutGrid size={18} aria-hidden="true" /><span>{t('Note grid')}</span></button>
        </div>
        <aside className="canvas-frame-strip" aria-label={t('Frames')}>
          <header className="canvas-frame-head">
            <h2>{t('Frames')}</h2>
            <div className="canvas-frame-head-actions">
              <button type="button" className="canvas-frame-action" disabled={!canEdit} onClick={addFrame} aria-label={t('Add frame')} title={t('Add frame')}><Plus size={15} aria-hidden="true" /></button>
            </div>
          </header>
          {frames.length === 0 ? <p className="canvas-frame-empty">{t('No frames yet')}</p> : <ol className="canvas-frame-list">
            {frames.map((frame, index) => {
              const live = liveOnFrame(frame);
              const active = selectedIds.length === 1 && selectedIds[0] === frame.id;
              return <li key={frame.id}>
                <button type="button" className="canvas-frame-item" aria-pressed={active} title={frame.text || t('Frame')}
                  aria-label={`${t('Frame')} ${index + 1}: ${frame.text || t('Frame')}`} onClick={() => focusFrame(frame)}>
                  <FrameThumb frame={frame} />
                  <span className="canvas-frame-copy"><strong>{frame.text || t('Frame')}</strong><small>{t('{count} objects', { count: frame.childIds.length })}</small></span>
                  {live.length > 0 && <span className="canvas-frame-presence" aria-hidden="true">{live.slice(0, 2).map(person => <i key={person.connectionId} style={{ background: person.color || '#1a73e8' }}>{initialsForName(person.displayName)}</i>)}</span>}
                </button>
              </li>;
            })}
          </ol>}
        </aside>
      </div>
      <div className="canvas-stage" data-tool={tool}>
        <div className="canvas-viewport" ref={surfaceRef} data-tool={tool} data-connecting={connectMode || undefined}
          onPointerDown={onViewportPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={event => onPointerUp(event, true)}>
          <div className="canvas-world" style={{ '--canvas-zoom': viewport.zoom, transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`, width: 4000, height: 3000 }}>
            <svg className="canvas-edges" width="4000" height="3000" role="group" aria-label={t('Connectors')}>
              <defs><marker id="canvas-arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L0,6 L7,3 z" fill="currentColor" /></marker></defs>
              {edgeGeometry.map(({ edge, points }) => <g key={edge.id} className="canvas-edge-group" data-selected={selectedEdgeId === edge.id || undefined}>
                <line className="canvas-edge-line" data-style={edge.style || 'solid'} x1={points.x1} y1={points.y1} x2={points.x2} y2={points.y2} markerEnd="url(#canvas-arrow)" />
                <line className="canvas-edge-hit" x1={points.x1} y1={points.y1} x2={points.x2} y2={points.y2}
                  onPointerDown={event => { event.stopPropagation(); selectEdge(edge.id); }} />
              </g>)}
              {edgeGeometry.map(({ edge, points }) => edge.label ? <text key={`label-${edge.id}`} className="canvas-edge-label" data-selected={selectedEdgeId === edge.id || undefined}
                x={points.mx} y={points.my - 8} textAnchor="middle" onPointerDown={event => { event.stopPropagation(); selectEdge(edge.id); }}>{edge.label}</text> : null)}
            </svg>
            {orderedNodes.map(node => {
              const selected = selectedIds.includes(node.id);
              const live = liveOnNode(node);
              const textStyle = nodeTextVars(node);
              const drawingD = node.type === 'drawing' ? drawingPathData(node.points, node.w, node.h) : '';
              const drawingStroke = normalizeStrokeWidth(node.strokeWidth, DEFAULT_STROKE_WIDTH);
              const nodeStyle = {
                left: node.x, top: node.y, width: node.w, height: node.h,
                ...textStyle,
                background: node.type === 'sticky' || node.type === 'shape' ? node.color : undefined,
              };
              if (node.type === 'text' && (!node.color || /^#ffffff$/i.test(node.color))) nodeStyle['--canvas-node-ink'] = contrastInk(paperColor);
              return <Fragment key={node.id}>
                <div className="canvas-node" data-type={node.type} data-shape={node.shape} data-align={nodeAlign(node)}
                  data-selected={selected || undefined} data-source={connectFrom === node.id || undefined}
                  style={nodeStyle}
                  {...(editing?.id !== node.id && { role: 'button', 'aria-label': node.text || (node.type === 'drawing' ? drawingLabel : t(node.type === 'image' ? 'Image' : 'Object')), 'aria-pressed': selected, tabIndex: 0 })}
                  onKeyDown={event => onNodeKey(event, node)}
                  onPointerDown={event => startNodeDrag(event, node)} onClick={event => { event.stopPropagation(); if (!ignoreClick.current) selectNode(event, node); }}
                  onDoubleClick={event => { event.stopPropagation(); startEditing(node); }}>
                  {node.type === 'image' ? <CanvasImage itemId={node.itemId} src={node.src} filesClient={filesClient} t={t} /> : node.type === 'drawing'
                    ? <svg className="canvas-drawing" viewBox={`0 0 ${Math.max(1, node.w)} ${Math.max(1, node.h)}`} aria-hidden="true" focusable="false">
                      {drawingD && <>
                        <path className="canvas-drawing-halo" d={drawingD} stroke={contrastInk(node.color)} strokeWidth={drawingStroke + 3} />
                        <path className="canvas-drawing-stroke" d={drawingD} stroke={safeColor(node.color, DEFAULT_DRAWING_COLOR)} strokeWidth={drawingStroke} />
                      </>}
                    </svg>
                    : editing?.id === node.id
                      ? <textarea className="canvas-node-editor" autoFocus value={editing.text} aria-label={t('Edit board object')} onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
                        onChange={event => setEditing({ ...editing, text: event.target.value })} onBlur={commitEditing} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); editCancelRef.current = true; setEditing(null); } if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); event.currentTarget.blur(); } }} />
                      : node.type === 'group' ? <div className="canvas-group"><span>{node.text || t('Frame')}</span></div>
                        : <div className="canvas-node-text" data-placeholder={node.type === 'shape' ? '' : t('Double-click to edit')}>{node.text || ''}</div>}
                  {voteCount(node) > 0 && <span className="canvas-node-votes" aria-label={t('{count} votes', { count: voteCount(node) })}><ThumbsUp size={11} aria-hidden="true" />{voteCount(node)}</span>}
                  {selectedNodes.length === 1 && selected && canEdit && ['nw', 'ne', 'sw', 'se'].map(corner => <span key={corner} className="canvas-node-resize" data-corner={corner} aria-hidden="true"
                    onPointerDown={event => startResize(event, node, corner)} />)}
                  {connectFrom === node.id && <span className="canvas-connect-badge">{t('Start')}</span>}
                  {live.length > 0 && <span className="canvas-node-presence" aria-hidden="true">{live.slice(0, 2).map(person => <i key={person.connectionId} style={{ background: person.color || '#1a73e8' }}>{initialsForName(person.displayName)}</i>)}</span>}
                </div>
                {node.type !== 'image' && node.src && <button type="button" className="canvas-node-link" style={{ left: node.x + 6, top: node.y + 6 }} aria-label={t('Open link')} title={t('Open link')}
                  onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); openNodeLink(node.src); }}><ExternalLink size={12} aria-hidden="true" /></button>}
              </Fragment>;
            })}
            {drawPreview && <svg className="canvas-draw-preview" width="4000" height="3000" aria-hidden="true">
              <path d={worldPathData(drawPreview.points)} stroke={contrastInk(drawPreview.color)} strokeWidth={normalizeStrokeWidth(drawPreview.strokeWidth, DEFAULT_STROKE_WIDTH) + 3} opacity="0.5" />
              <path d={worldPathData(drawPreview.points)} stroke={drawPreview.color} strokeWidth={normalizeStrokeWidth(drawPreview.strokeWidth, DEFAULT_STROKE_WIDTH)} />
            </svg>}
            {marquee && <div className="canvas-marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} aria-hidden="true" />}
          </div>
          {connectMode && <div className="canvas-connect-hint" role="status">{connectFrom ? t('Now choose the target object.') : t('Choose the first object to connect.')}</div>}
          {eraserActive && <div className="canvas-connect-hint canvas-eraser-hint" role="status">{t('Drag over a drawing to erase the whole stroke.')}</div>}
        </div>
        {canEdit && !connectMode && (penActive || single || selectedNodes.length > 1 || edgeSelected) && <div className="canvas-style-toolbar" role="toolbar" aria-label={t('Object actions')}>
          {penActive && <>
            <div className="canvas-style-swatches" role="group" aria-label={t('Color')}>
              {DRAWING_COLORS.map(color => <button key={color} type="button" className="canvas-style-swatch" aria-label={color} title={color}
                aria-pressed={penColor.toLowerCase() === color.toLowerCase()} style={{ background: color }} onClick={() => setPenColor(color)} />)}
            </div>
            <input type="color" className="canvas-color-input canvas-style-color" aria-label={t('Custom color')} value={safeColor(penColor, DEFAULT_DRAWING_COLOR)}
              onChange={event => setPenColor(safeColor(event.target.value, DEFAULT_DRAWING_COLOR))} />
            <label className="canvas-stroke-control">
              <span>{t('Stroke width')}</span>
              <input type="range" min={MIN_STROKE_WIDTH} max={MAX_STROKE_WIDTH} step="1" value={penStroke} aria-label={t('Stroke width')}
                onChange={event => setPenStrokeWidth(normalizeStrokeWidth(Number(event.target.value), DEFAULT_STROKE_WIDTH))} />
              <output>{penStroke}</output>
            </label>
          </>}
          {!penActive && edgeSelected && <>
            <input className="canvas-style-label v-field" value={edgeSelected.label || ''} maxLength={120} placeholder={t('Label')} aria-label={t('Connector label')}
              onChange={event => updateEdge(edgeSelected.id, { label: event.target.value })} />
            <button type="button" className="canvas-style-chip" aria-pressed={edgeDashed} onClick={() => updateEdge(edgeSelected.id, { style: edgeDashed ? 'solid' : 'dashed' }, true)}>{edgeDashed ? t('Dashed') : t('Solid')}</button>
            <button type="button" className="canvas-style-icon" aria-label={t('Delete connector')} title={t('Delete connector')} onClick={() => deleteEdge(edgeSelected.id)}><Trash2 size={15} aria-hidden="true" /></button>
          </>}
          {!penActive && single && <>
            {palette.length > 0 && <div className="canvas-style-swatches" role="group" aria-label={t('Color')}>
              {palette.map(color => <button key={color} type="button" className="canvas-style-swatch" aria-label={color} title={color} aria-pressed={single.color === color}
                style={{ background: color }} onClick={() => updateNode(single.id, { color })} />)}
            </div>}
            {single.type === 'drawing' && drawingSupported && <label className="canvas-stroke-control">
              <span>{t('Stroke width')}</span>
              <input type="range" min={MIN_STROKE_WIDTH} max={MAX_STROKE_WIDTH} step="1" value={singleStrokeWidth} aria-label={t('Stroke width')}
                onChange={event => updateNode(single.id, { strokeWidth: normalizeStrokeWidth(Number(event.target.value), DEFAULT_STROKE_WIDTH) })} />
              <output>{singleStrokeWidth}</output>
            </label>}
            {textEditable && <>
              <label className="canvas-style-size"><span className="sr-only">{t('Font size')}</span>
                <select className="canvas-style-select" value={String(nodeFontSize(single))} aria-label={t('Font size')} title={t('Font size')}
                  onChange={event => updateNode(single.id, { fontSize: normalizeFontSize(Number(event.target.value), 14) })}>
                  {TEXT_SIZES.map(size => <option key={size} value={String(size)}>{size}</option>)}
                </select>
              </label>
              <button type="button" className="canvas-style-icon" aria-label={t('Bold')} title={t('Bold')} aria-pressed={Boolean(single.bold)} onClick={() => updateNode(single.id, { bold: !single.bold })}><Bold size={15} aria-hidden="true" /></button>
              <button type="button" className="canvas-style-icon" aria-label={t('Italic')} title={t('Italic')} aria-pressed={Boolean(single.italic)} onClick={() => updateNode(single.id, { italic: !single.italic })}><Italic size={15} aria-hidden="true" /></button>
              {[['left', AlignLeft, 'Align left'], ['center', AlignCenter, 'Align centre'], ['right', AlignRight, 'Align right']].map(([align, Icon, label]) => <button key={align} type="button" className="canvas-style-icon" aria-label={t(label)} title={t(label)} aria-pressed={nodeAlign(single) === align} onClick={() => updateNode(single.id, { align })}><Icon size={15} aria-hidden="true" /></button>)}
            </>}
            <button type="button" className="canvas-style-chip canvas-style-vote" disabled={!account?.id} aria-pressed={singleVoted} onClick={() => toggleVote(single)}><ThumbsUp size={14} aria-hidden="true" />{singleVoted ? t('Voted') : t('Vote')}{singleVotes > 0 ? ` · ${singleVotes}` : ''}</button>
            {single.type !== 'group' && single.type !== 'drawing' && (single.type === 'image'
              ? <button type="button" className="canvas-style-icon" aria-label={t('Image link')} title={t('Image link')} onClick={() => openLinkEditor('image', single.id)}><Link2 size={15} aria-hidden="true" /></button>
              : <button type="button" className="canvas-style-icon" aria-label={single.src ? t('Link') : t('Add link')} title={single.src ? t('Link') : t('Add link')} onClick={() => openLinkEditor('link', single.id)}><Link2 size={15} aria-hidden="true" /></button>)}
            <button type="button" className="canvas-style-icon" aria-label={t('Duplicate')} title={t('Duplicate')} onClick={duplicateSelected}><Copy size={15} aria-hidden="true" /></button>
            <button type="button" className="canvas-style-icon" aria-label={t('Delete')} title={t('Delete')} onClick={deleteSelected}><Trash2 size={15} aria-hidden="true" /></button>
          </>}
          {!penActive && selectedNodes.length > 1 && <>
            <span className="canvas-style-count">{t('{count} objects selected', { count: selectedNodes.length })}</span>
            <button type="button" className="canvas-style-chip" onClick={groupSelected}>{t('Group')}</button>
            <button type="button" className="canvas-style-chip" aria-label={t('Duplicate')} title={t('Duplicate')} onClick={duplicateSelected}><Copy size={14} aria-hidden="true" />{t('Duplicate')}</button>
            <button type="button" className="canvas-style-chip" aria-label={t('Delete')} title={t('Delete')} onClick={deleteSelected}><Trash2 size={14} aria-hidden="true" />{t('Delete')}</button>
          </>}
        </div>}
      </div>
      {inspectorVisible && <aside id="canvas-inspector" className="apps-side-panel canvas-inspector" aria-label={t('Board inspector')}>
        <header>
          <h2>{t('Inspector')}</h2>
          <EditorPanelClose target="canvas-inspector" label={t('Close')} onClose={() => setInspectorOpen(false)} />
        </header>
        <div className="apps-side-scroll">
          {!selectedNodes.length && !edgeSelected && <p className="apps-muted">{t('Select an object to edit it. Drag the background to pan; use the zoom buttons to change scale.')}</p>}
          {penActive && !single && <section className="canvas-background-section">
            <h3>{t('Pen')}</h3>
            <div className="apps-field">
              <span>{t('Color')}</span>
              <div className="canvas-colors" role="group" aria-label={t('Color')}>
                {DRAWING_COLORS.map(color => <button key={color} type="button" aria-label={color} aria-pressed={penColor.toLowerCase() === color.toLowerCase()}
                  style={{ background: color }} onClick={() => setPenColor(color)} />)}
              </div>
              <input type="color" className="canvas-color-input" aria-label={t('Custom color')} value={safeColor(penColor, DEFAULT_DRAWING_COLOR)}
                onChange={event => setPenColor(safeColor(event.target.value, DEFAULT_DRAWING_COLOR))} />
            </div>
            <label className="apps-field">{t('Stroke width')}
              <div className="canvas-stroke-control">
                <input type="range" min={MIN_STROKE_WIDTH} max={MAX_STROKE_WIDTH} step="1" value={penStroke} aria-label={t('Stroke width')}
                  onChange={event => setPenStrokeWidth(normalizeStrokeWidth(Number(event.target.value), DEFAULT_STROKE_WIDTH))} />
                <output>{penStroke}</output>
              </div>
            </label>
          </section>}
          {selectedNodes.length > 1 && <>
            <p className="apps-muted">{t('{count} objects selected', { count: selectedNodes.length })}</p>
            <div className="slide-inspector-actions" role="group" aria-label={t('Actions')}>
              <ProductAction variant="secondary" disabled={!canEdit} onClick={groupSelected}>{t('Group')}</ProductAction>
              <ProductAction variant="quiet" disabled={!canEdit} onClick={duplicateSelected}><Copy size={15} aria-hidden="true" />{t('Duplicate')}</ProductAction>
              <ProductAction variant="quiet" disabled={!canEdit} onClick={deleteSelected}><Trash2 size={15} aria-hidden="true" />{t('Delete')}</ProductAction>
            </div>
          </>}
          {single && <>
            {single.type === 'group' && <label className="apps-field">{t('Frame name')}<input className="v-field" maxLength={120} value={single.text || ''} disabled={!canEdit} onChange={event => updateNode(single.id, { text: event.target.value }, false)} /></label>}
            {single.type !== 'group' && single.type !== 'image' && single.type !== 'drawing' && <label className="apps-field">{t('Text')}<textarea className="v-field" rows={4} value={single.text || ''} disabled={!canEdit} onChange={event => updateNode(single.id, { text: event.target.value }, false)} /></label>}
            {single.type !== 'group' && single.type !== 'image' && (single.type !== 'drawing' || drawingSupported) && <div className="apps-field">
              <span>{t('Color')}</span>
              <div className="canvas-colors" role="group" aria-label={t('Color')}>
                {palette.map(color => <button key={color} type="button" aria-label={color} aria-pressed={single.color === color} style={{ background: color }} disabled={!canEdit} onClick={() => updateNode(single.id, { color })} />)}
              </div>
              <input type="color" className="canvas-color-input" aria-label={t('Custom color')} value={styleColor} disabled={!canEdit} onChange={event => updateNode(single.id, { color: event.target.value })} />
            </div>}
            {single.type === 'drawing' && drawingSupported && <label className="apps-field">{t('Stroke width')}
              <div className="canvas-stroke-control">
                <input type="range" min={MIN_STROKE_WIDTH} max={MAX_STROKE_WIDTH} step="1" value={singleStrokeWidth} disabled={!canEdit} aria-label={t('Stroke width')}
                  onChange={event => updateNode(single.id, { strokeWidth: normalizeStrokeWidth(Number(event.target.value), DEFAULT_STROKE_WIDTH) })} />
                <output>{singleStrokeWidth}</output>
              </div>
            </label>}
            {single.type === 'shape' && <label className="apps-field">{t('Shape')}<select className="v-field" value={single.shape || 'rect'} disabled={!canEdit} onChange={event => updateNode(single.id, { shape: event.target.value })}><option value="rect">{t('Rectangle')}</option><option value="circle">{t('Circle')}</option></select></label>}
            {textEditable && <div className="apps-field">
              <span>{t('Text')}</span>
              <div className="canvas-text-controls" role="group" aria-label={t('Text')}>
                <label className="canvas-style-size"><span className="sr-only">{t('Font size')}</span>
                  <select className="v-field" value={String(nodeFontSize(single))} aria-label={t('Font size')} disabled={!canEdit} onChange={event => updateNode(single.id, { fontSize: normalizeFontSize(Number(event.target.value), 14) })}>
                    {TEXT_SIZES.map(size => <option key={size} value={String(size)}>{size}</option>)}
                  </select>
                </label>
                <button type="button" className="canvas-text-toggle" aria-label={t('Bold')} title={t('Bold')} aria-pressed={Boolean(single.bold)} disabled={!canEdit} onClick={() => updateNode(single.id, { bold: !single.bold })}><Bold size={15} aria-hidden="true" /></button>
                <button type="button" className="canvas-text-toggle" aria-label={t('Italic')} title={t('Italic')} aria-pressed={Boolean(single.italic)} disabled={!canEdit} onClick={() => updateNode(single.id, { italic: !single.italic })}><Italic size={15} aria-hidden="true" /></button>
                <button type="button" className="canvas-text-toggle" aria-label={t('Align left')} title={t('Align left')} aria-pressed={nodeAlign(single) === 'left'} disabled={!canEdit} onClick={() => updateNode(single.id, { align: 'left' })}><AlignLeft size={15} aria-hidden="true" /></button>
                <button type="button" className="canvas-text-toggle" aria-label={t('Align centre')} title={t('Align centre')} aria-pressed={nodeAlign(single) === 'center'} disabled={!canEdit} onClick={() => updateNode(single.id, { align: 'center' })}><AlignCenter size={15} aria-hidden="true" /></button>
                <button type="button" className="canvas-text-toggle" aria-label={t('Align right')} title={t('Align right')} aria-pressed={nodeAlign(single) === 'right'} disabled={!canEdit} onClick={() => updateNode(single.id, { align: 'right' })}><AlignRight size={15} aria-hidden="true" /></button>
              </div>
            </div>}
            {single.type === 'image' && <div className="slide-inspector-actions">
              <ProductAction variant="secondary" disabled={!canEdit} onClick={() => setPickerNodeId(single.id)}><ImageIcon size={15} aria-hidden="true" />{t('Choose image from Files')}</ProductAction>
              <ProductAction variant="quiet" disabled={!canEdit} onClick={() => openLinkEditor('image', single.id)}><Link2 size={15} aria-hidden="true" />{t('Image link')}</ProductAction>
            </div>}
            {single.type !== 'group' && single.type !== 'image' && single.type !== 'drawing' && <div className="apps-field canvas-link-field">
              <span>{t('Link')}</span>
              <div className="canvas-link-actions" role="group" aria-label={t('Link')}>
                <button type="button" className="canvas-mini-btn" disabled={!canEdit} onClick={() => openLinkEditor('link', single.id)}><Link2 size={14} aria-hidden="true" />{single.src ? t('Edit') : t('Add link')}</button>
                {single.src && <button type="button" className="canvas-mini-btn" onClick={() => openNodeLink(single.src)}><ExternalLink size={14} aria-hidden="true" />{t('Open link')}</button>}
                {single.src && canEdit && <button type="button" className="canvas-mini-btn" onClick={() => updateNode(single.id, { src: undefined })}>{t('Remove link')}</button>}
              </div>
            </div>}
            <details className="editor-position">
              <summary>{t('Position and size')}</summary>
              <div className="apps-field-row"><label className="apps-field">X<input type="number" className="v-field" value={Math.round(single.x)} disabled={!canEdit} onChange={event => { const value = Number(event.target.value); if (Number.isFinite(value)) updateNode(single.id, { x: value }); }} /></label><label className="apps-field">Y<input type="number" className="v-field" value={Math.round(single.y)} disabled={!canEdit} onChange={event => { const value = Number(event.target.value); if (Number.isFinite(value)) updateNode(single.id, { y: value }); }} /></label></div>
              <div className="apps-field-row"><label className="apps-field">W<input type="number" className="v-field" min={MIN_NODE_SIZE.width} value={Math.round(single.w)} disabled={!canEdit} onChange={event => { const value = Number(event.target.value); if (Number.isFinite(value)) updateNode(single.id, { w: Math.max(MIN_NODE_SIZE.width, value) }); }} /></label><label className="apps-field">H<input type="number" className="v-field" min={MIN_NODE_SIZE.height} value={Math.round(single.h)} disabled={!canEdit} onChange={event => { const value = Number(event.target.value); if (Number.isFinite(value)) updateNode(single.id, { h: Math.max(MIN_NODE_SIZE.height, value) }); }} /></label></div>
            </details>
            <div className="canvas-vote-row">
              <ProductAction variant={singleVoted ? 'primary' : 'secondary'} className="canvas-vote-btn" disabled={!canEdit || !account?.id} aria-pressed={singleVoted} onClick={() => toggleVote(single)}><ThumbsUp size={15} aria-hidden="true" />{singleVoted ? t('Voted') : t('Vote')}{singleVotes > 0 ? ` · ${singleVotes}` : ''}</ProductAction>
              {singleVotes > 0 && <span className="apps-muted">{t('{count} votes', { count: singleVotes })}</span>}
            </div>
            <div className="slide-inspector-actions" role="group" aria-label={t('Actions')}>
              {single.type === 'group' && <ProductAction variant="secondary" disabled={!canEdit} onClick={ungroup}>{t('Ungroup')}</ProductAction>}
              <ProductAction variant="quiet" disabled={!canEdit} onClick={duplicateSelected}><Copy size={15} aria-hidden="true" />{t('Duplicate')}</ProductAction><ProductAction variant="quiet" disabled={!canEdit} onClick={deleteSelected}><Trash2 size={15} aria-hidden="true" />{t('Delete')}</ProductAction>
            </div>
          </>}
          {selectedNodes.length > 0 && <section className="canvas-arrange">
            <h3>{t('Arrange')}</h3>
            <div className="canvas-arrange-grid" role="group" aria-label={t('Arrange')}>
              <button type="button" className="canvas-mini-btn" disabled={!canEdit || groupOnlySelected} aria-label={t('Bring to front')} title={t('Bring to front')} onClick={() => arrangeSelected('front')}><ArrowUpToLine size={15} aria-hidden="true" />{t('Bring to front')}</button>
              <button type="button" className="canvas-mini-btn" disabled={!canEdit || groupOnlySelected} aria-label={t('Bring forward')} title={t('Bring forward')} onClick={() => arrangeSelected('forward')}><ArrowUp size={15} aria-hidden="true" />{t('Bring forward')}</button>
              <button type="button" className="canvas-mini-btn" disabled={!canEdit || groupOnlySelected} aria-label={t('Send backward')} title={t('Send backward')} onClick={() => arrangeSelected('backward')}><ArrowDown size={15} aria-hidden="true" />{t('Send backward')}</button>
              <button type="button" className="canvas-mini-btn" disabled={!canEdit || groupOnlySelected} aria-label={t('Send to back')} title={t('Send to back')} onClick={() => arrangeSelected('back')}><ArrowDownToLine size={15} aria-hidden="true" />{t('Send to back')}</button>
            </div>
            {selectedNodes.length > 1 && <>
              <h3>{t('Align')}</h3>
              <div className="canvas-arrange-grid" role="group" aria-label={t('Align selected objects')}>
                <button type="button" className="canvas-mini-btn" disabled={!canEdit} aria-label={t('Align left')} title={t('Align left')} onClick={() => alignSelected('left')}><AlignHorizontalJustifyStart size={15} aria-hidden="true" />{t('Align left')}</button>
                <button type="button" className="canvas-mini-btn" disabled={!canEdit} aria-label={t('Align centre')} title={t('Align centre')} onClick={() => alignSelected('center')}><AlignHorizontalJustifyCenter size={15} aria-hidden="true" />{t('Align centre')}</button>
                <button type="button" className="canvas-mini-btn" disabled={!canEdit} aria-label={t('Align right')} title={t('Align right')} onClick={() => alignSelected('right')}><AlignHorizontalJustifyEnd size={15} aria-hidden="true" />{t('Align right')}</button>
                <button type="button" className="canvas-mini-btn" disabled={!canEdit} aria-label={t('Align top')} title={t('Align top')} onClick={() => alignSelected('top')}><AlignVerticalJustifyStart size={15} aria-hidden="true" />{t('Align top')}</button>
                <button type="button" className="canvas-mini-btn" disabled={!canEdit} aria-label={t('Align middle')} title={t('Align middle')} onClick={() => alignSelected('middle')}><AlignVerticalJustifyCenter size={15} aria-hidden="true" />{t('Align middle')}</button>
                <button type="button" className="canvas-mini-btn" disabled={!canEdit} aria-label={t('Align bottom')} title={t('Align bottom')} onClick={() => alignSelected('bottom')}><AlignVerticalJustifyEnd size={15} aria-hidden="true" />{t('Align bottom')}</button>
              </div>
              <h3>{t('Group and distribute')}</h3>
              <div className="canvas-arrange-grid" role="group" aria-label={t('Group and distribute')}>
                <button type="button" className="canvas-mini-btn" disabled={!canEdit || selectedNodes.length < 3} aria-label={t('Distribute horizontally')} title={t('Distribute horizontally')} onClick={() => distributeSelected('x')}><MoveHorizontal size={15} aria-hidden="true" />{t('Distribute horizontally')}</button>
                <button type="button" className="canvas-mini-btn" disabled={!canEdit || selectedNodes.length < 3} aria-label={t('Distribute vertically')} title={t('Distribute vertically')} onClick={() => distributeSelected('y')}><MoveVertical size={15} aria-hidden="true" />{t('Distribute vertically')}</button>
              </div>
            </>}
          </section>}
          <section className="canvas-background-section">
            <h3>{t('Background')}</h3>
            <div className="canvas-background-swatches" role="group" aria-label={t('Background')}>
              {BOARD_PALETTE.map(color => <button key={color} type="button" aria-label={color} aria-pressed={boardBackground(board) === color} disabled={!canEdit}
                style={{ background: color }} onClick={() => setBoardNext({ ...boardRef.current, background: color })} />)}
            </div>
          </section>
          <section className="canvas-connections"><h3>{t('Connectors')} ({board.edges.length})</h3>
            {board.edges.length === 0 && <p className="apps-muted">{t('Use Connect to link two objects.')}</p>}
            <ul>{board.edges.map(edge => {
              const fromLabel = board.nodes.find(node => node.id === edge.from)?.text || t('Object');
              const toLabel = board.nodes.find(node => node.id === edge.to)?.text || t('Object');
              const dashed = (edge.style || 'solid') === 'dashed';
              return <li key={edge.id} className="canvas-edge-row" data-selected={selectedEdgeId === edge.id || undefined}>
                <div className="canvas-edge-main">
                  <button type="button" className="canvas-edge-ends canvas-edge-ends-btn" aria-pressed={selectedEdgeId === edge.id}
                    aria-label={t('Select {name}', { name: `${fromLabel} → ${toLabel}` })} onClick={() => selectEdge(edge.id)}>{fromLabel} → {toLabel}</button>
                  <div className="canvas-edge-controls">
                    <input className="v-field" value={edge.label || ''} disabled={!canEdit} maxLength={120} placeholder={t('Label')} aria-label={t('Connector label')} onChange={event => updateEdge(edge.id, { label: event.target.value })} />
                    <button type="button" className="canvas-edge-style" disabled={!canEdit} aria-pressed={dashed} onClick={() => updateEdge(edge.id, { style: dashed ? 'solid' : 'dashed' }, true)}>{dashed ? t('Dashed') : t('Solid')}</button>
                  </div>
                </div>
                {canEdit && <button type="button" className="canvas-edge-delete" onClick={() => deleteEdge(edge.id)} aria-label={t('Delete connector')}><Trash2 size={14} aria-hidden="true" /></button>}
              </li>;
            })}</ul>
          </section>
        </div>
      </aside>}
      {panel === 'comments' && <CommentsPanel itemId={itemId} client={client} queryRoot={queryRoot} t={t} locale={locale} currentUid={account?.id}
        activeBlockId={single?.id || selectedEdgeId || null} canComment={canComment} canEdit={capabilities.edit === true}
        commentLifecycle={capabilities.commentLifecycle === true} commentReactions={capabilities.commentReactions === true}
        commentAssignment={capabilities.commentAssignment === true} commentPlaceholder={t('Comment on a block')} onClose={() => setPanel(null)} />}
      {panel === 'history' && <VersionHistoryPanel canRestore={query.data.capabilities?.edit === true} itemId={itemId} client={client} onRestored={restored} t={t} locale={locale} onClose={() => setPanel(null)} />}
    </div>
    <ResourceShareDialog open={shareOpen} onOpenChange={setShareOpen} item={query.data.item} workspaceId={ctx?.workspaceId} accountId={account?.id} t={t} locale={locale} />
    <FilesPickerDialog locale={locale} open={Boolean(pickerNodeId)} onOpenChange={open => { if (!open) setPickerNodeId(null); }} onPick={pickImage} t={t} workspaceId={ctx?.workspaceId} accountId={account?.id}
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
        <div className="canvas-grid-preview" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${Math.max(1, grid.cols)}, minmax(0, 1fr))` }}>
          {gridPreview.map((color, index) => <span key={index} className="canvas-grid-preview-cell" style={{ background: color }} />)}
        </div>
        <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" onClick={() => setGridOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" onClick={addNoteGrid}><Plus size={15} aria-hidden="true" />{t('Add notes')}</ProductAction></DialogFooter>
      </DialogContent>
    </Dialog>
    <FilesPickerDialog locale={locale} open={linkPicker && linkEditor?.mode === 'link'} onOpenChange={setLinkPicker}
      workspaceId={ctx?.workspaceId} accountId={account?.id} t={t} kinds={['file', ...NATIVE_COPY_KINDS]}
      filter={file => Boolean(file.id && !file.trashedAt && file.id !== itemId)}
      onPick={file => setLinkEditor(current => current && { ...current, url: itemShareLink(file), error: '' })} />
    <Dialog open={Boolean(linkEditor)} onOpenChange={open => { if (!open) setLinkEditor(null); }}>
      <DialogContent className="files-dialog apps-picker-dialog canvas-link-dialog">
        <DialogHeader>
          <DialogTitle>{linkEditor?.mode === 'image' ? t('Image link') : t('Add link')}</DialogTitle>
          <DialogDescription>{linkEditor?.mode === 'image' ? t('Enter a valid http or https image link.') : t('Only saved app items are available. Attaching one does not change access.')}</DialogDescription>
        </DialogHeader>
        {linkEditor?.mode === 'link' && <ProductAction type="button" variant="secondary" onClick={() => setLinkPicker(true)}>
          <Link2 size={16} aria-hidden="true" />{t('Choose from Files')}
        </ProductAction>}
        <form className="canvas-link-form" onSubmit={submitLinkEditor}>
          <label className="apps-field">{linkEditor?.mode === 'image' ? t('Image link') : t('Link URL (https:// or mailto:)')}
            <input className="v-field" type="url" autoFocus value={linkEditor?.url || ''}
              onChange={event => setLinkEditor(previous => previous ? { ...previous, url: event.target.value, error: '' } : previous)} />
          </label>
          {linkEditor?.error && <p className="files-dialog-error" role="alert">{linkEditor.error}</p>}
          <DialogFooter className="files-dialog-actions">
            {linkEditorNode?.src && <ProductAction variant="quiet" type="button" onClick={() => applyLinkValue(linkEditor, '')}>{t('Remove link')}</ProductAction>}
            <ProductAction variant="quiet" type="button" onClick={() => setLinkEditor(null)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit">{t('Apply')}</ProductAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}

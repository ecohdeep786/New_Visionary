// Pure Canvas helpers: board templates, sticky-note matrices, voting, viewport fitting and node factories.
export const STICKY_COLORS = ['#fde68a', '#bfdbfe', '#bbf7d0', '#fecaca', '#e9d5ff', '#fed7aa'];
export const DEFAULT_VIEWPORT = { x: 60, y: 40, zoom: 1 };
export const MIN_ZOOM = 0.35;
export const MAX_ZOOM = 2.2;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function newId() {
  return globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `n-${Math.random().toString(36).slice(2)}`;
}

export function blankBoard(name) {
  return { title: name, viewport: { ...DEFAULT_VIEWPORT }, nodes: [], edges: [] };
}

export function createBoardNode(type, extra = {}) {
  const base = {
    id: newId(), type, x: 220, y: 180, w: type === 'text' ? 260 : 200, h: type === 'text' ? 80 : 110,
    text: type === 'sticky' ? 'New note' : type === 'text' ? 'Text' : '', color: type === 'sticky' ? '#fde68a' : '#ffffff', shape: 'rect',
  };
  if (type === 'group') return { ...base, w: 440, h: 300, text: 'Group', color: '#f5f5f7', ...extra };
  if (type === 'image') return { ...base, w: 300, h: 200, itemId: null, ...extra };
  return { ...base, ...extra };
}

export function mindMapTemplate(name) {
  const center = createBoardNode('sticky', { x: 360, y: 240, w: 220, h: 120, text: name, color: '#bfdbfe' });
  const a = createBoardNode('sticky', { x: 80, y: 80, text: 'Main idea', color: '#fde68a' });
  const b = createBoardNode('sticky', { x: 680, y: 90, text: 'Example', color: '#bbf7d0' });
  const c = createBoardNode('sticky', { x: 120, y: 450, text: 'Question', color: '#fecaca' });
  return { ...blankBoard(name), nodes: [center, a, b, c], edges: [
    { id: newId(), from: center.id, to: a.id, label: '' },
    { id: newId(), from: center.id, to: b.id, label: '' },
    { id: newId(), from: center.id, to: c.id, label: '' },
  ] };
}

export function noteGridNodes(options = {}) {
  const rows = Math.max(1, Math.min(8, Math.trunc(Number(options.rows) || 2)));
  const cols = Math.max(1, Math.min(10, Math.trunc(Number(options.cols) || 3)));
  const startX = Number.isFinite(Number(options.startX)) ? Number(options.startX) : 80;
  const startY = Number.isFinite(Number(options.startY)) ? Number(options.startY) : 80;
  const text = String(options.text ?? 'New note').slice(0, 6000);
  const palette = Array.isArray(options.palette) && options.palette.length ? options.palette : STICKY_COLORS;
  const chosen = typeof options.color === 'string' && HEX_COLOR.test(options.color) ? options.color : null;
  const width = 200; const height = 110; const gapX = 28; const gapY = 28;
  const nodes = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const index = row * cols + col;
      nodes.push(createBoardNode('sticky', {
        x: Math.round(startX + col * (width + gapX)), y: Math.round(startY + row * (height + gapY)), w: width, h: height, text,
        color: chosen || palette[index % palette.length],
      }));
    }
  }
  return nodes;
}

export function noteGridStart(nodes, gap = 80) {
  const list = Array.isArray(nodes) ? nodes.filter(node => Number.isFinite(Number(node?.x)) && Number.isFinite(Number(node?.y))) : [];
  if (!list.length) return { x: 80, y: 80 };
  const minX = Math.min(...list.map(node => Number(node.x)));
  const maxY = Math.max(...list.map(node => Number(node.y) + (Number(node.h) || 0)));
  return { x: Math.round(Math.max(60, minX)), y: Math.round(maxY + gap) };
}

export function brainstormTemplate(name) {
  const frame = createBoardNode('group', { x: 80, y: 80, w: 900, h: 440, text: 'Brainstorm' });
  const notes = noteGridNodes({ rows: 2, cols: 3, startX: 130, startY: 170, text: 'New note' }).map(node => ({ ...node, groupId: frame.id }));
  return { ...blankBoard(name), nodes: [frame, ...notes], edges: [] };
}

export function flowchartTemplate(name) {
  const start = createBoardNode('shape', { x: 100, y: 180, w: 170, h: 100, shape: 'circle', color: '#dcfce7', text: 'Start' });
  const collect = createBoardNode('shape', { x: 370, y: 175, w: 220, h: 110, color: '#dbeafe', text: 'Collect ideas' });
  const decide = createBoardNode('shape', { x: 690, y: 175, w: 220, h: 110, color: '#fde68a', text: 'Enough ideas?' });
  const share = createBoardNode('shape', { x: 1010, y: 180, w: 170, h: 100, shape: 'circle', color: '#fecaca', text: 'Share board' });
  return { ...blankBoard(name), nodes: [start, collect, decide, share], edges: [
    { id: newId(), from: start.id, to: collect.id, label: '', style: 'solid' },
    { id: newId(), from: collect.id, to: decide.id, label: '', style: 'solid' },
    { id: newId(), from: decide.id, to: share.id, label: 'Yes', style: 'solid' },
  ] };
}

export function voteCount(node) {
  if (!Array.isArray(node?.votes)) return 0;
  return new Set(node.votes.filter(vote => typeof vote === 'string' && vote)).size;
}

export function toggleNodeVote(node, uid) {
  const current = Array.isArray(node?.votes) ? [...new Set(node.votes.filter(vote => typeof vote === 'string' && vote))] : [];
  if (!uid) return { ...node, votes: current };
  const votes = current.includes(uid) ? current.filter(vote => vote !== uid) : [...current, uid].slice(-200);
  return { ...node, votes };
}

export function fitViewport(nodes, size, padding = 56) {
  const list = Array.isArray(nodes) ? nodes.filter(node => Number.isFinite(Number(node?.x)) && Number.isFinite(Number(node?.y))) : [];
  if (!list.length) return { ...DEFAULT_VIEWPORT };
  const minX = Math.min(...list.map(node => Number(node.x)));
  const minY = Math.min(...list.map(node => Number(node.y)));
  const maxX = Math.max(...list.map(node => Number(node.x) + Math.max(1, Number(node.w) || 1)));
  const maxY = Math.max(...list.map(node => Number(node.y) + Math.max(1, Number(node.h) || 1)));
  const contentW = Math.max(1, maxX - minX); const contentH = Math.max(1, maxY - minY);
  const width = Math.max(160, Number(size?.width) || 900); const height = Math.max(160, Number(size?.height) || 600);
  const pad = Math.max(0, Number(padding) || 0);
  const availableW = Math.max(80, width - pad * 2); const availableH = Math.max(80, height - pad * 2);
  const rawZoom = Math.min(availableW / contentW, availableH / contentH);
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(rawZoom * 100) / 100));
  const x = Math.round(pad + (availableW - contentW * zoom) / 2 - minX * zoom);
  const y = Math.round(pad + (availableH - contentH * zoom) / 2 - minY * zoom);
  return { x, y, zoom };
}

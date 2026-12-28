import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BOARD_PALETTE, DEFAULT_BOARD_BACKGROUND, DEFAULT_DRAWING_COLOR, DEFAULT_STROKE_WIDTH, DEFAULT_VIEWPORT, DRAWING_COLORS, DRAWING_STROKE_WIDTHS,
  GRID_SIZE, MAX_DRAWING_POINTS, MAX_STROKE_WIDTH, MAX_ZOOM, MIN_DRAWING_POINTS, MIN_NODE_SIZE, MIN_OVERVIEW_ZOOM, MIN_STROKE_WIDTH, SHAPE_COLORS,
  STICKY_COLORS, TEXT_COLORS, TEXT_SIZES, alignNodes, boardBackground, boardFrames, boardToMarkdown, boardToSvg, brainstormTemplate,
  clipboardSnapshot, connectorPoints, contrastInk, createBoardNode, createDrawingNode, deleteEdges, deleteNodes, distributeNodes, drawingBounds,
  drawingEraserTarget, drawingEraserTargetsAlong, drawingHitTest, drawingPathData, drawingWorldPoints, duplicateNodes, fitViewport,
  flowchartTemplate, groupNodes, initialsForName, mindMapTemplate, nodeAlign, nodeFontSize, nodeInk, nodeStrokeWidth, nodeTextVars,
  normalizeBoard, normalizeDrawingPoints, normalizeFontSize, normalizeImageUrl, normalizeLinkUrl, normalizeRect, normalizeStrokeWidth,
  noteGridNodes, nodesInRect, pasteClipboardNodes, rectBetween, reorderNodes, resizeNodeBox, safeColor, screenToWorld, snapCoordinate,
  toggleNodeVote, ungroupNodes, voteCount, worldPathData, worldToScreen, zoomViewport,
} from '../src/lib/canvasFormat.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');

const NEW_COPY_KEYS = [
  'A board name is required.',
  'Add frame',
  'Align bottom',
  'Align middle',
  'Align top',
  'Board name',
  'Board renamed',
  'Frame name',
  'Frames',
  'Hand',
  'No frames yet',
  'Select',
  'Snap to grid',
  '{count} objects',
  '{count} people in this board',
];

// Freehand drawing copy rows are reported to the copy lane and tracked here until merged into workspaceAppsCopyData.js.
const NEW_DRAWING_COPY_KEYS = [
  'Drag over a drawing to erase the whole stroke.',
  'Drawing',
  'Drawing tools are not available on this server.',
  'Eraser',
  'Pen',
  'Stroke width',
];

function existingCopyKeys() {
  const keys = new Set();
  for (const line of read('src/lib/workspaceAppsCopyData.js').split(/\r?\n/)) {
    const key = line.split('|')[0];
    if (key) keys.add(key);
  }
  for (const path of ['src/lib/workspaceFilesCopy.js', 'src/lib/workspaceFilesCopyExtra.js']) {
    let text = '';
    try { text = read(path); } catch { text = ''; }
    for (const match of text.matchAll(/'((?:[^'\\]|\\.)*)'\s*:/g)) keys.add(match[1].replace(/\\'/g, "'"));
  }
  return keys;
}

test('Canvas defines Material 3 palettes, contrast ink, text styles and safe link helpers', () => {
  assert.equal(STICKY_COLORS.length, 10);
  assert.deepEqual(STICKY_COLORS.slice(0, 6), ['#fde68a', '#bfdbfe', '#bbf7d0', '#fecaca', '#e9d5ff', '#fed7aa']);
  assert.equal(SHAPE_COLORS.length, 8);
  assert.equal(TEXT_COLORS.length, 8);
  assert.equal(BOARD_PALETTE.length, 8);
  assert.equal(DEFAULT_BOARD_BACKGROUND, BOARD_PALETTE[0]);
  for (const palette of [STICKY_COLORS, SHAPE_COLORS, TEXT_COLORS, BOARD_PALETTE]) {
    assert.equal(new Set(palette).size, palette.length);
    for (const color of palette) assert.match(color, /^#[0-9a-f]{6}$/i);
  }
  assert.equal(TEXT_SIZES.length, 6);
  assert.equal(MIN_NODE_SIZE.width, 40);
  assert.equal(GRID_SIZE, 16);
  assert.equal(MIN_OVERVIEW_ZOOM, 0.05);
  assert.equal(safeColor('#ABCDEF', '#000000'), '#ABCDEF');
  assert.equal(safeColor('yellow', '#123456'), '#123456');
  assert.equal(safeColor(null, '#123456'), '#123456');
  assert.equal(contrastInk('#fde68a'), '#1f1f1f');
  assert.equal(contrastInk('#1f1f1f'), '#ffffff');
  assert.equal(contrastInk('#1a73e8'), '#ffffff');
  assert.equal(contrastInk('invalid'), '#1f1f1f');
  assert.equal(normalizeFontSize('20'), 20);
  assert.equal(normalizeFontSize(15), 14);
  assert.equal(normalizeFontSize(30), 32);
  assert.equal(normalizeFontSize('huge'), 14);
  assert.equal(normalizeFontSize(undefined, 16), 16);
  assert.equal(normalizeFontSize(undefined, 99), 14);
  assert.equal(nodeFontSize({ fontSize: '24' }), 24);
  assert.equal(nodeAlign({ type: 'sticky' }), 'center');
  assert.equal(nodeAlign({ type: 'text' }), 'left');
  assert.equal(nodeAlign({ type: 'shape', align: 'right' }), 'right');
  assert.equal(nodeInk({ type: 'sticky', color: '#fde68a' }), '#1f1f1f');
  assert.equal(nodeInk({ type: 'shape', color: '#1f1f1f' }), '#ffffff');
  assert.equal(nodeInk({ type: 'text', color: '#ffffff' }), '#1f1f1f');
  assert.equal(nodeInk({ type: 'text', color: '#0b57d0' }), '#0b57d0');
  const vars = nodeTextVars({ type: 'sticky', fontSize: 20, bold: true, italic: true, align: 'right', color: '#1f1f1f' });
  assert.equal(vars['--canvas-node-font-size'], '20px');
  assert.equal(vars['--canvas-node-font-weight'], '700');
  assert.equal(vars['--canvas-node-font-style'], 'italic');
  assert.equal(vars['--canvas-node-text-align'], 'right');
  assert.equal(vars['--canvas-node-ink'], '#ffffff');
  assert.equal(normalizeLinkUrl('https://example.test/path'), 'https://example.test/path');
  assert.equal(normalizeLinkUrl('HTTP://EXAMPLE.TEST'), 'http://example.test/');
  assert.equal(normalizeLinkUrl('mailto:user@example.test'), 'mailto:user@example.test');
  assert.equal(normalizeLinkUrl('mailto:user@example.test', { allowMailto: false }), '');
  assert.equal(normalizeLinkUrl('javascript:alert(1)'), '');
  assert.equal(normalizeLinkUrl('data:text/html,hi'), '');
  assert.equal(normalizeLinkUrl('ftp://example.test/file'), '');
  assert.equal(normalizeLinkUrl('/relative'), '');
  assert.equal(normalizeLinkUrl(`https://example.test/${'a'.repeat(2100)}`), '');
  assert.equal(normalizeImageUrl('https://img.example.test/photo.png'), 'https://img.example.test/photo.png');
  assert.equal(normalizeImageUrl('mailto:user@example.test'), '');
  assert.equal(normalizeImageUrl('javascript:alert(1)'), '');
  assert.equal(initialsForName('Ada Lovelace'), 'AL');
  assert.equal(initialsForName('Grace'), 'GR');
  assert.equal(initialsForName('   '), '?');
});

test('viewport transforms, zoom anchoring, snapping, marquee hit testing and resize handles are deterministic', () => {
  const viewport = { x: 60, y: 40, zoom: 1.5 };
  const world = screenToWorld({ x: 360, y: 190 }, viewport);
  assert.equal(world.x, 200);
  assert.equal(world.y, 100);
  assert.deepEqual(worldToScreen(world, viewport), { x: 360, y: 190 });
  assert.deepEqual(zoomViewport({ x: 60, y: 40, zoom: 1 }, 2, { x: 260, y: 140 }), { x: -140, y: -60, zoom: 2 });
  assert.equal(zoomViewport({ x: 0, y: 0, zoom: 1 }, 10, { x: 0, y: 0 }).zoom, MAX_ZOOM);
  assert.equal(zoomViewport({ x: 0, y: 0, zoom: 1 }, 0.01, { x: 0, y: 0 }).zoom, MIN_OVERVIEW_ZOOM);
  assert.deepEqual(zoomViewport({ x: 0, y: 0, zoom: 0 }, 1, { x: 100, y: 100 }), { x: 0, y: 0, zoom: 1 });
  assert.equal(snapCoordinate(23, 16), 16);
  assert.equal(snapCoordinate(25, 16), 32);
  assert.equal(snapCoordinate(-25, 16), -32);
  assert.equal(snapCoordinate(25, 0), 32);
  assert.deepEqual(normalizeRect({ x: 100, y: 80, w: -40, h: -30 }), { x: 60, y: 50, w: 40, h: 30 });
  assert.deepEqual(rectBetween({ x: 20, y: 50 }, { x: 5, y: 10 }), { x: 5, y: 10, w: 15, h: 40 });
  const nodes = [
    { id: 'a', type: 'sticky', x: 0, y: 0, w: 100, h: 100 },
    { id: 'b', type: 'sticky', x: 200, y: 200, w: 100, h: 100 },
    { id: 'c', type: 'sticky', x: 150, y: 50, w: 80, h: 80 },
    { id: 'g', type: 'group', x: -20, y: -20, w: 400, h: 400 },
  ];
  assert.deepEqual(nodesInRect(nodes, { x: 80, y: 80, w: 100, h: 100 }), ['a', 'c']);
  assert.deepEqual(nodesInRect(nodes, { x: 80, y: 80, w: 100, h: 100 }, { includeGroups: true }), ['a', 'c', 'g']);
  assert.deepEqual(nodesInRect(nodes, { x: 0, y: 0, w: 0, h: 0 }), []);
  const origin = { x: 100, y: 100, w: 200, h: 100 };
  assert.deepEqual(resizeNodeBox(origin, 50, 25, 'se'), { x: 100, y: 100, w: 250, h: 125 });
  assert.deepEqual(resizeNodeBox(origin, 40, 20, 'nw'), { x: 140, y: 120, w: 160, h: 80 });
  assert.deepEqual(resizeNodeBox(origin, 50, 30, 'ne'), { x: 100, y: 130, w: 250, h: 70 });
  assert.deepEqual(resizeNodeBox(origin, 20, 40, 'sw'), { x: 120, y: 100, w: 180, h: 140 });
  assert.deepEqual(resizeNodeBox(origin, -500, -500, 'se'), { x: 100, y: 100, w: 40, h: 30 });
  assert.deepEqual(resizeNodeBox(origin, 500, 500, 'nw'), { x: 260, y: 170, w: 40, h: 30 });
});

test('normalizeBoard sanitizes objects, grouping, votes, links, connectors and viewport for the server contract', () => {
  const empty = normalizeBoard(null, 'Fallback');
  assert.equal(empty.title, 'Fallback');
  assert.deepEqual(empty.nodes, []);
  assert.deepEqual(empty.edges, []);
  assert.deepEqual(empty.viewport, DEFAULT_VIEWPORT);
  assert.equal(empty.background, DEFAULT_BOARD_BACKGROUND);
  const board = normalizeBoard({
    title: 'Sanitized',
    background: 'not-a-color',
    viewport: { x: '12', y: 'nope', zoom: 99 },
    nodes: [
      { id: 'g1', type: 'group', x: 0, y: 0, w: 400, h: 300, text: 'Frame', color: '#f5f5f7' },
      { id: 'n1', type: 'sticky', x: '10', y: '20', w: 200, h: 110, text: 'Note', color: 'yellow', shape: 'triangle', votes: ['u1', 'u1', 7, ''], groupId: 'g1', fontSize: 15, bold: true, italic: false, align: 'between' },
      { id: 'n1', type: 'sticky', x: 500, y: 500, w: 100, h: 100 },
      { id: 'n2', type: 'shape', x: 300, y: 10, w: 120, h: 120, shape: 'circle', color: '#dbeafe', groupId: 'missing' },
      { id: 'n3', type: 'text', x: 20, y: 200, w: 200, h: 80, text: 'Link', color: '#ffffff', src: 'mailto:user@example.test' },
      { id: 'n4', type: 'image', x: 20, y: 300, w: 200, h: 140, itemId: 'not-a-uuid', src: 'javascript:alert(1)' },
      { id: 'n5', type: 'image', x: 240, y: 300, w: 200, h: 140, itemId: '00000000-0000-4000-8000-000000000000', src: 'https://img.example.test/a.png' },
      { id: 'bad', type: 'video', x: 0, y: 0, w: 10, h: 10 },
      null,
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2', label: 'Yes', style: 'dashed' },
      { id: 'e1', from: 'n1', to: 'n3', label: 'Duplicate id', style: 'dotted' },
      { id: 'e3', from: 'n1', to: 'missing', label: '' },
      { id: 'e4', from: 'n1', to: 'n1', label: '' },
      { id: 'e5', from: 'n1', to: 'n2', label: 'x'.repeat(200) },
    ],
  }, 'Fallback');
  assert.equal(board.title, 'Sanitized');
  assert.equal(board.background, DEFAULT_BOARD_BACKGROUND);
  assert.deepEqual(board.viewport, { x: 12, y: DEFAULT_VIEWPORT.y, zoom: MAX_ZOOM });
  assert.equal(board.nodes.length, 7);
  assert.equal(new Set(board.nodes.map(node => node.id)).size, board.nodes.length);
  assert.equal(board.nodes.filter(node => node.type === 'sticky').length, 2, 'duplicate ids are reassigned instead of overwriting');
  const sticky = board.nodes.find(node => node.id === 'n1');
  assert.equal(sticky.x, 10);
  assert.equal(sticky.y, 20);
  assert.equal(sticky.color, STICKY_COLORS[0]);
  assert.equal(sticky.shape, 'rect');
  assert.deepEqual(sticky.votes, ['u1']);
  assert.equal(sticky.groupId, 'g1');
  assert.equal(sticky.fontSize, 14);
  assert.equal(sticky.bold, true);
  assert.equal('italic' in sticky, false);
  assert.equal('align' in sticky, false);
  const shape = board.nodes.find(node => node.id === 'n2');
  assert.equal(shape.shape, 'circle');
  assert.equal(shape.groupId, null);
  const text = board.nodes.find(node => node.id === 'n3');
  assert.equal(text.src, 'mailto:user@example.test');
  const image = board.nodes.find(node => node.id === 'n4');
  assert.equal(image.itemId, null);
  assert.equal('src' in image, false);
  assert.equal(board.nodes.find(node => node.id === 'n5').src, 'https://img.example.test/a.png');
  assert.equal(board.edges.length, 3);
  assert.equal(new Set(board.edges.map(edge => edge.id)).size, 3);
  assert.equal(board.edges[0].style, 'dashed');
  assert.equal(board.edges[0].label, 'Yes');
  assert.equal(board.edges[1].style, 'solid');
  assert.equal(board.edges[1].label, 'Duplicate id');
  assert.equal(board.edges[2].label.length, 120);
  const normalizedFlow = normalizeBoard(flowchartTemplate('Flow'), 'Flow');
  assert.equal(normalizedFlow.nodes.length, 4);
  assert.equal(normalizedFlow.edges.length, 3);
  assert.equal(normalizedFlow.edges[2].label, 'Yes');
});

test('delete, duplicate, group, ungroup, layer ordering, alignment and distribution edit boards immutably', () => {
  const board = {
    title: 'Edit', background: DEFAULT_BOARD_BACKGROUND, viewport: { ...DEFAULT_VIEWPORT },
    nodes: [
      { id: 'g1', type: 'group', x: 0, y: 0, w: 500, h: 400, text: 'Frame', color: '#f5f5f7', shape: 'rect' },
      { id: 'a', type: 'sticky', x: 40, y: 40, w: 100, h: 100, text: 'A', color: '#fde68a', shape: 'rect', votes: ['u1'], groupId: 'g1' },
      { id: 'b', type: 'sticky', x: 240, y: 40, w: 100, h: 100, text: 'B', color: '#bfdbfe', shape: 'rect' },
      { id: 'c', type: 'shape', x: 500, y: 200, w: 120, h: 80, text: 'C', color: '#dbeafe', shape: 'rect' },
    ],
    edges: [
      { id: 'e1', from: 'a', to: 'b', label: 'one', style: 'solid' },
      { id: 'e2', from: 'a', to: 'c', label: 'two', style: 'dashed' },
    ],
  };
  const withoutGroup = deleteNodes(board, ['g1']);
  assert.equal(withoutGroup.nodes.length, 3);
  assert.equal(withoutGroup.nodes.find(node => node.id === 'a').groupId, null);
  assert.equal(withoutGroup.edges.length, 2);
  const withoutA = deleteNodes(board, ['a']);
  assert.deepEqual(withoutA.nodes.map(node => node.id), ['g1', 'b', 'c']);
  assert.equal(withoutA.edges.length, 0);
  const withoutEdge = deleteEdges(board, ['e1']);
  assert.deepEqual(withoutEdge.edges.map(edge => edge.id), ['e2']);
  assert.equal(deleteEdges(board, ['missing']), board);

  let nextId = 0;
  const makeId = () => `copy-${++nextId}`;
  const duplicated = duplicateNodes(board, ['g1', 'a'], { makeId, offset: { x: 20, y: 30 } });
  assert.deepEqual(duplicated.nodeIds, ['copy-1', 'copy-2']);
  const copiedGroup = duplicated.board.nodes.find(node => node.id === 'copy-1');
  const copiedChild = duplicated.board.nodes.find(node => node.id === 'copy-2');
  assert.equal(copiedGroup.x, 20);
  assert.equal(copiedChild.x, 60);
  assert.equal(copiedChild.groupId, copiedGroup.id);
  assert.equal('votes' in copiedChild, false);
  const duplicatedPair = duplicateNodes(board, ['a', 'b'], { makeId });
  assert.equal(duplicatedPair.nodeIds.length, 2);
  assert.equal(duplicatedPair.edgeIds.length, 1);
  assert.equal(duplicatedPair.board.edges.length, 3);
  const copiedEdge = duplicatedPair.board.edges.find(edge => edge.id === duplicatedPair.edgeIds[0]);
  assert.ok(duplicatedPair.nodeIds.includes(copiedEdge.from));
  assert.ok(duplicatedPair.nodeIds.includes(copiedEdge.to));
  assert.equal(duplicatedPair.board.nodes.find(node => node.id === duplicatedPair.nodeIds[0]).groupId, 'g1');

  const grouped = groupNodes(board, ['b', 'c'], 'Cluster', { makeId: () => 'g-new', padding: 24 });
  assert.equal(grouped.groupId, 'g-new');
  const newGroup = grouped.board.nodes.find(node => node.id === 'g-new');
  assert.deepEqual({ x: newGroup.x, y: newGroup.y, w: newGroup.w, h: newGroup.h }, { x: 216, y: 16, w: 428, h: 288 });
  assert.equal(grouped.board.nodes.find(node => node.id === 'b').groupId, 'g-new');
  assert.equal(grouped.board.nodes.find(node => node.id === 'c').groupId, 'g-new');
  assert.equal(groupNodes(board, ['b']), null);
  const ungrouped = ungroupNodes(grouped.board, 'g-new');
  assert.equal(ungrouped.nodes.some(node => node.id === 'g-new'), false);
  assert.equal(ungrouped.nodes.find(node => node.id === 'b').groupId, null);

  const layers = ['a', 'b', 'c', 'd'].map(id => ({ id }));
  assert.deepEqual(reorderNodes(layers, ['b'], 'front').map(node => node.id), ['a', 'c', 'd', 'b']);
  assert.deepEqual(reorderNodes(layers, ['b'], 'back').map(node => node.id), ['b', 'a', 'c', 'd']);
  assert.deepEqual(reorderNodes(layers, ['a'], 'forward').map(node => node.id), ['b', 'a', 'c', 'd']);
  assert.deepEqual(reorderNodes(layers, ['d'], 'backward').map(node => node.id), ['a', 'b', 'd', 'c']);
  assert.equal(reorderNodes(layers, ['a'], 'front') === layers, false);
  assert.equal(reorderNodes(layers, ['d'], 'front'), layers);

  const aligned = [
    { id: 'a', type: 'sticky', x: 0, y: 0, w: 100, h: 60 },
    { id: 'b', type: 'sticky', x: 200, y: 120, w: 60, h: 100 },
    { id: 'c', type: 'sticky', x: 360, y: 40, w: 80, h: 80 },
  ];
  assert.deepEqual(alignNodes(aligned, ['a', 'b', 'c'], 'left').map(node => node.x), [0, 0, 0]);
  assert.deepEqual(alignNodes(aligned, ['a', 'b', 'c'], 'right').map(node => node.x + node.w), [440, 440, 440]);
  assert.deepEqual(alignNodes(aligned, ['a', 'b', 'c'], 'center').map(node => node.x + node.w / 2), [220, 220, 220]);
  assert.deepEqual(alignNodes(aligned, ['a', 'b', 'c'], 'top').map(node => node.y), [0, 0, 0]);
  assert.deepEqual(alignNodes(aligned, ['a', 'b', 'c'], 'bottom').map(node => node.y + node.h), [220, 220, 220]);
  assert.deepEqual(alignNodes(aligned, ['a', 'b', 'c'], 'middle').map(node => node.y + node.h / 2), [110, 110, 110]);
  assert.equal(alignNodes(aligned, ['a'], 'left'), aligned);
  assert.equal(alignNodes(aligned, ['a', 'b'], 'unknown'), aligned);

  const distributed = [
    { id: 'a', type: 'sticky', x: 0, y: 0, w: 100, h: 100 },
    { id: 'b', type: 'sticky', x: 300, y: 200, w: 100, h: 60 },
    { id: 'c', type: 'sticky', x: 700, y: 400, w: 100, h: 100 },
  ];
  assert.deepEqual(distributeNodes(distributed, ['a', 'b', 'c'], 'x').map(node => node.x), [0, 350, 700]);
  assert.deepEqual(distributeNodes(distributed, ['a', 'b', 'c'], 'y').map(node => node.y), [0, 220, 400]);
  assert.equal(distributeNodes(distributed, ['a', 'b'], 'x'), distributed);
});

test('connectors, frames, exports and presence initials match the whiteboard experience', () => {
  const horizontal = connectorPoints({ id: 'a', type: 'sticky', x: 0, y: 0, w: 100, h: 100 }, { id: 'b', type: 'shape', shape: 'rect', x: 300, y: 0, w: 100, h: 100 });
  assert.deepEqual(horizontal, { x1: 100, y1: 50, x2: 300, y2: 50, mx: 200, my: 50 });
  const circle = connectorPoints({ id: 'a', type: 'shape', shape: 'circle', x: 0, y: 0, w: 100, h: 100 }, { id: 'b', type: 'sticky', x: 300, y: 0, w: 100, h: 100 });
  assert.deepEqual(circle, { x1: 100, y1: 50, x2: 300, y2: 50, mx: 200, my: 50 });
  const vertical = connectorPoints({ id: 'a', type: 'sticky', x: 0, y: 0, w: 100, h: 100 }, { id: 'b', type: 'sticky', x: 0, y: 300, w: 100, h: 100 });
  assert.deepEqual(vertical, { x1: 50, y1: 100, x2: 50, y2: 300, mx: 50, my: 200 });
  assert.equal(connectorPoints({ x: 0, y: 0, w: 100, h: 100 }, { x: 0, y: 0, w: 100, h: 100 }), null);
  assert.equal(connectorPoints(null, { x: 0, y: 0, w: 100, h: 100 }), null);

  const brainstorm = normalizeBoard(brainstormTemplate('Ideas'), 'Ideas');
  const frames = boardFrames(brainstorm);
  assert.equal(frames.length, 1);
  assert.equal(frames[0].text, 'Brainstorm');
  assert.equal(frames[0].childIds.length, 6);
  assert.deepEqual(frames[0].bounds, { x: 80, y: 80, w: 900, h: 440 });
  assert.deepEqual(boardFrames(mindMapTemplate('Map')), []);
  const outside = boardFrames({ nodes: [
    { id: 'g', type: 'group', x: 0, y: 0, w: 100, h: 100 },
    { id: 'n', type: 'sticky', x: 200, y: 50, w: 100, h: 100, groupId: 'g' },
  ] })[0];
  assert.deepEqual(outside.bounds, { x: 0, y: 0, w: 300, h: 150 });
  assert.equal(boardBackground({ background: '#e6f4ea' }), '#e6f4ea');
  assert.equal(boardBackground({ background: 'bad' }), DEFAULT_BOARD_BACKGROUND);

  const board = {
    title: 'Launch plan', background: '#f0f4f9', viewport: { ...DEFAULT_VIEWPORT },
    nodes: [
      { id: 'g', type: 'group', x: 20, y: 20, w: 500, h: 300, text: 'Frame <One>' },
      { id: 'n1', type: 'sticky', x: 60, y: 80, w: 200, h: 110, text: 'Fix <script>alert(1)</script>', color: '#fde68a', votes: ['u1', 'u2'] },
      { id: 'n2', type: 'shape', x: 360, y: 80, w: 120, h: 120, shape: 'circle', color: '#dbeafe', text: 'Next', groupId: 'g' },
      { id: 'n3', type: 'text', x: 60, y: 360, w: 220, h: 80, text: 'Reference', color: '#0b57d0' },
      { id: 'n4', type: 'image', x: 360, y: 300, w: 200, h: 140, src: 'https://img.example.test/a.png', text: '' },
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2', label: 'Leads & grows', style: 'dashed' },
      { id: 'e2', from: 'n1', to: 'n3', label: '', style: 'solid' },
    ],
  };
  const svg = boardToSvg(board, { title: 'Export' });
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /viewBox="[-0-9. ]+"/);
  assert.match(svg, /fill="#f0f4f9"/);
  assert.match(svg, /stroke-dasharray="8 6"/);
  assert.match(svg, /<ellipse /);
  assert.match(svg, /Leads &amp; grows/);
  assert.match(svg, /Fix &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(svg, /<script>/);
  assert.match(svg, /Frame &lt;One&gt;/);
  assert.match(svg, /href="https:\/\/img\.example\.test\/a\.png"/);
  assert.match(boardToSvg(null), /^<svg xmlns=/);
  const markdown = boardToMarkdown(board, { title: 'Launch plan' });
  assert.match(markdown, /^# Launch plan\n/);
  assert.match(markdown, /## Frame <One>/);
  assert.match(markdown, /- Fix <script>alert\(1\)<\/script> \(2\)/);
  assert.match(markdown, /## Objects/);
  assert.match(markdown, /Reference/);
  assert.match(markdown, /## Connectors/);
  assert.match(markdown, /Leads & grows[^\n]*\[dashed\]/);
  assert.match(boardToMarkdown({ ...brainstormTemplate('No links') }, { title: 'No links' }), /## Brainstorm/);
  assert.equal(voteCount({ votes: ['u1', 'u1', 'u2'] }), 2);
  const voted = toggleNodeVote({ id: 'n', votes: ['u1'] }, 'u2');
  assert.deepEqual(voted.votes, ['u1', 'u2']);
  assert.deepEqual(toggleNodeVote(voted, 'u1').votes, ['u2']);
});

test('freehand drawing helpers normalize points, bounds, paths, hit testing and stroke styles for drawing nodes', () => {
  assert.equal(DRAWING_COLORS.length, 8);
  assert.equal(DEFAULT_DRAWING_COLOR, '#1f1f1f');
  assert.equal(DEFAULT_STROKE_WIDTH, 4);
  assert.equal(MIN_STROKE_WIDTH, 1);
  assert.equal(MAX_STROKE_WIDTH, 64);
  assert.equal(MIN_DRAWING_POINTS, 2);
  assert.equal(MAX_DRAWING_POINTS, 1000);
  assert.deepEqual(DRAWING_STROKE_WIDTHS, [2, 4, 8, 12, 16]);
  for (const color of DRAWING_COLORS) assert.match(color, /^#[0-9a-f]{6}$/i);
  assert.equal(normalizeStrokeWidth(undefined), 4);
  assert.equal(normalizeStrokeWidth('8.5'), 8.5);
  assert.equal(normalizeStrokeWidth(0), 1);
  assert.equal(normalizeStrokeWidth(999), 64);
  assert.equal(normalizeStrokeWidth('bad', 12), 12);
  assert.equal(normalizeStrokeWidth(null, 99), 64);
  assert.equal(nodeStrokeWidth({ strokeWidth: '16' }), 16);
  assert.equal(nodeStrokeWidth({}), 4);

  assert.equal(drawingBounds([], 4), null);
  assert.deepEqual(drawingBounds([{ x: 100, y: 100 }, { x: 200, y: 150 }], 4), { x: 96, y: 96, w: 108, h: 58 });
  assert.deepEqual(drawingBounds([{ x: 100, y: 100 }, { x: 200, y: 150 }], 20), { x: 88, y: 88, w: 124, h: 74 });
  assert.deepEqual(drawingBounds([{ x: 100, y: 100 }], 4), { x: 80, y: 85, w: 40, h: 30 });

  assert.deepEqual(normalizeDrawingPoints(null), []);
  assert.deepEqual(normalizeDrawingPoints([[0.5, 0.5]]), []);
  assert.deepEqual(normalizeDrawingPoints([[2, -1], ['0.5', '0.25'], [0.1], ['x', 0.2]]), [[1, 0], [0.5, 0.25]]);
  const manyPoints = Array.from({ length: 1500 }, (_, index) => [index / 1499, 0.5]);
  const sampled = normalizeDrawingPoints(manyPoints);
  assert.equal(sampled.length, MAX_DRAWING_POINTS);
  assert.deepEqual(sampled[0], [0, 0.5]);
  assert.deepEqual(sampled.at(-1), [1, 0.5]);

  const node = createDrawingNode([{ x: 100, y: 100 }, { x: 180, y: 100 }, { x: 200, y: 160 }], {
    id: 'd1', color: '#0b57d0', strokeWidth: 8, groupId: 'g1', votes: ['u1', 'u1'],
  });
  assert.equal(node.id, 'd1');
  assert.equal(node.type, 'drawing');
  assert.deepEqual([node.x, node.y, node.w, node.h], [94, 94, 112, 72]);
  assert.equal(node.color, '#0b57d0');
  assert.equal(node.strokeWidth, 8);
  assert.equal(node.groupId, 'g1');
  assert.deepEqual(node.votes, ['u1']);
  assert.equal(node.points.length, 3);
  assert.deepEqual(node.points[0], [0.0536, 0.0833]);
  assert.ok(node.points.every(point => point.length === 2 && point.every(value => value >= 0 && value <= 1)));
  const fallback = createDrawingNode([{ x: 0, y: 0 }], { color: 'blue', strokeWidth: 500 });
  assert.equal(fallback.color, DEFAULT_DRAWING_COLOR);
  assert.equal(fallback.strokeWidth, MAX_STROKE_WIDTH);
  assert.equal(fallback.points.length, 2);
  assert.deepEqual(fallback.points[0], fallback.points[1]);
  assert.equal(createDrawingNode([], {}), null);
  assert.equal(createDrawingNode(null, {}), null);
  const longStroke = createDrawingNode(Array.from({ length: 1500 }, (_, index) => ({ x: index, y: 100 + Math.sin(index / 10) * 20 })), {});
  assert.equal(longStroke.points.length, MAX_DRAWING_POINTS);

  assert.equal(drawingPathData([], 100, 100), '');
  assert.equal(drawingPathData([[0, 0], [0.5, 0.5], [1, 1]], 100, 50), 'M 0 0 L 50 25 L 100 50');
  assert.equal(drawingPathData([[0, 0], [1, 1]], 100, 50, { offsetX: 10, offsetY: 20 }), 'M 10 20 L 110 70');
  assert.equal(worldPathData([{ x: 5, y: 6 }]), 'M 5 6 L 5 6');
  assert.equal(worldPathData([{ x: 0, y: 0 }, { x: 10.5, y: 20.25 }]), 'M 0 0 L 10.5 20.25');

  const lineNode = { id: 'line', type: 'drawing', x: 100, y: 100, w: 200, h: 50, points: [[0, 0.5], [1, 0.5]], color: '#1f1f1f', strokeWidth: 4 };
  assert.deepEqual(drawingWorldPoints(lineNode), [{ x: 100, y: 125 }, { x: 300, y: 125 }]);
  assert.equal(drawingHitTest(lineNode, { x: 200, y: 125 }), true);
  assert.equal(drawingHitTest(lineNode, { x: 200, y: 130 }, { tolerance: 0 }), false);
  assert.equal(drawingHitTest(lineNode, { x: 200, y: 130 }, { tolerance: 10 }), true);
  assert.equal(drawingHitTest(lineNode, { x: 200, y: 130 }, 10), true);
  assert.equal(drawingHitTest(lineNode, { x: 50, y: 125 }, 10), false);
  assert.equal(drawingHitTest({ ...lineNode, type: 'sticky' }, { x: 200, y: 125 }), false);

  const lower = { ...lineNode, id: 'lower' };
  const upper = { ...lineNode, id: 'upper', y: 180, h: 20 };
  const nodes = [{ ...lineNode, id: 'sticky', type: 'sticky' }, lower, upper];
  assert.equal(drawingEraserTarget(nodes, { x: 200, y: 125 }, { tolerance: 4 }), 'lower');
  assert.equal(drawingEraserTarget(nodes, { x: 200, y: 190 }, { tolerance: 4 }), 'upper');
  assert.equal(drawingEraserTarget(nodes, { x: 20, y: 20 }, { tolerance: 4 }), null);
  assert.equal(drawingEraserTarget([], { x: 0, y: 0 }), null);
  assert.deepEqual(drawingEraserTargetsAlong(nodes, { x: 200, y: 50 }, { x: 200, y: 250 }, { tolerance: 6 }), ['upper', 'lower']);
  assert.deepEqual(drawingEraserTargetsAlong(nodes, { x: 200, y: 50 }, { x: 200, y: 90 }, { tolerance: 6 }), []);
  assert.deepEqual(drawingEraserTargetsAlong(nodes, null, { x: 200, y: 125 }, { tolerance: 4 }), []);
});

test('drawing nodes survive normalizeBoard, grouping, duplication, resizing, layer edits and SVG/Markdown exports', () => {
  const board = {
    title: 'Sketches', background: DEFAULT_BOARD_BACKGROUND, viewport: { ...DEFAULT_VIEWPORT },
    nodes: [
      { id: 'g1', type: 'group', x: 50, y: 50, w: 500, h: 400, text: 'Frame', color: '#f5f5f7' },
      { id: 'd1', type: 'drawing', x: 100, y: 100, w: 200, h: 100, points: [[0.1, 0.5], [0.9, 0.5]], color: '#0b57d0', strokeWidth: 8, groupId: 'g1', votes: ['u1'] },
      { id: 'bad-short', type: 'drawing', x: 0, y: 0, w: 100, h: 100, points: [[0.5, 0.5]], color: '#1f1f1f' },
      { id: 'bad-missing', type: 'drawing', x: 0, y: 0, w: 100, h: 100, color: '#1f1f1f' },
      { id: 'd2', type: 'drawing', x: '20', y: '30', w: '120', h: '80', points: [[-1, 2], [0.5, '0.25']], color: 'not-a-color', strokeWidth: 999, shape: 'circle' },
      { id: 'sticky', type: 'sticky', x: 400, y: 100, w: 100, h: 100, text: 'Note', color: '#fde68a' },
    ],
    edges: [
      { id: 'e1', from: 'd1', to: 'sticky', label: 'link', style: 'solid' },
      { id: 'e2', from: 'bad-short', to: 'sticky', label: '', style: 'solid' },
    ],
  };
  const normalized = normalizeBoard(board, 'Sketches');
  assert.deepEqual(normalized.nodes.map(node => node.id), ['g1', 'd1', 'd2', 'sticky']);
  assert.equal(normalized.edges.length, 1);
  assert.equal(normalized.edges[0].from, 'd1');
  const d1 = normalized.nodes.find(node => node.id === 'd1');
  assert.deepEqual(d1.points, [[0.1, 0.5], [0.9, 0.5]]);
  assert.equal(d1.color, '#0b57d0');
  assert.equal(d1.strokeWidth, 8);
  assert.equal(d1.groupId, 'g1');
  assert.deepEqual(d1.votes, ['u1']);
  assert.equal('shape' in d1, false);
  const d2 = normalized.nodes.find(node => node.id === 'd2');
  assert.equal(d2.x, 20);
  assert.equal(d2.y, 30);
  assert.equal(d2.w, 120);
  assert.equal(d2.h, 80);
  assert.deepEqual(d2.points, [[0, 1], [0.5, 0.25]]);
  assert.equal(d2.color, DEFAULT_DRAWING_COLOR);
  assert.equal(d2.strokeWidth, MAX_STROKE_WIDTH);
  assert.equal('shape' in d2, false);

  const capped = normalizeBoard({
    ...board,
    nodes: [{ id: 'long', type: 'drawing', x: 0, y: 0, w: 100, h: 100, points: Array.from({ length: 1200 }, (_, index) => [index / 1199, 0.5]), color: '#000000', strokeWidth: 2 }],
    edges: [],
  });
  assert.equal(capped.nodes[0].points.length, MAX_DRAWING_POINTS);
  assert.deepEqual(capped.nodes[0].points.at(-1), [1, 0.5]);

  const roundTrip = normalizeBoard(JSON.parse(JSON.stringify(normalized)), 'Sketches');
  assert.deepEqual(roundTrip.nodes.find(node => node.id === 'd1'), d1);

  assert.deepEqual(nodesInRect(normalized.nodes, { x: 150, y: 150, w: 10, h: 10 }), ['d1']);
  const frames = boardFrames(normalized);
  assert.deepEqual(frames[0].childIds, ['d1']);

  let copies = 0;
  const duplicated = duplicateNodes(normalized, ['d1'], { makeId: () => `copy-${++copies}`, offset: { x: 10, y: 20 } });
  assert.deepEqual(duplicated.nodeIds, ['copy-1']);
  const copy = duplicated.board.nodes.find(node => node.id === 'copy-1');
  assert.equal(copy.x, 110);
  assert.equal(copy.y, 120);
  assert.deepEqual(copy.points, d1.points);
  assert.notEqual(copy.points, d1.points);
  assert.notEqual(copy.points[0], d1.points[0]);
  assert.equal(copy.groupId, 'g1');
  assert.equal('votes' in copy, false);

  const grouped = groupNodes({ ...normalized, nodes: normalized.nodes.filter(node => node.id !== 'g1') }, ['d1', 'sticky'], 'Sketch group', { makeId: () => 'g-new', padding: 0 });
  assert.ok(grouped);
  const group = grouped.board.nodes.find(node => node.id === 'g-new');
  assert.deepEqual({ x: group.x, y: group.y, w: group.w, h: group.h }, { x: 100, y: 100, w: 400, h: 100 });
  assert.equal(grouped.board.nodes.find(node => node.id === 'd1').groupId, 'g-new');
  assert.equal(grouped.board.nodes.find(node => node.id === 'sticky').groupId, 'g-new');

  assert.deepEqual(resizeNodeBox({ x: d1.x, y: d1.y, w: d1.w, h: d1.h }, 100, 50, 'se'), { x: 100, y: 100, w: 300, h: 150 });
  const withoutDrawing = deleteNodes(normalized, ['d1']);
  assert.equal(withoutDrawing.nodes.some(node => node.id === 'd1'), false);
  assert.equal(withoutDrawing.edges.length, 0);
  assert.equal(reorderNodes(normalized.nodes, ['d1'], 'front').at(-1).id, 'd1');

  const svg = boardToSvg({ ...normalized, nodes: normalized.nodes.filter(node => node.id === 'd1') }, { title: 'Sketches' });
  assert.match(svg, /<path d="M 120 150 L 280 150" fill="none" stroke="#0b57d0" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" \/>/);
  const markdown = boardToMarkdown(normalized, { title: 'Sketches' });
  assert.match(markdown, /- Drawing \(1\)/);
  assert.match(boardToMarkdown(normalized, { title: 'Sketches', drawingLabel: 'चित्र' }), /- चित्र \(1\)/);
  const singleMarkdown = boardToMarkdown({ ...normalized, nodes: [{ ...d1, votes: [] }] }, { title: 'One' });
  assert.match(singleMarkdown, /- Drawing/);

  const snapshot = clipboardSnapshot(normalized, ['d1', 'sticky']);
  assert.equal(snapshot.nodes.length, 2);
  assert.equal(snapshot.edges.length, 1);
  assert.deepEqual(snapshot.nodes.find(node => node.id === 'd1').points, d1.points);
  assert.notEqual(snapshot.nodes.find(node => node.id === 'd1').points, d1.points);
  assert.equal('groupId' in snapshot.nodes.find(node => node.id === 'd1'), false);
  assert.equal(clipboardSnapshot(normalized, []), null);
  let pasted = 0;
  const paste = pasteClipboardNodes(normalized, snapshot, { makeId: () => `paste-${++pasted}` });
  assert.deepEqual(paste.nodeIds, ['paste-1', 'paste-2']);
  assert.deepEqual(paste.edgeIds, ['paste-3']);
  const pastedDrawing = paste.board.nodes.find(node => node.id === 'paste-1');
  assert.equal(pastedDrawing.type, 'drawing');
  assert.equal(pastedDrawing.x, d1.x + 36);
  assert.equal(pastedDrawing.y, d1.y + 36);
  assert.deepEqual(pastedDrawing.points, d1.points);
  assert.notEqual(pastedDrawing.points, d1.points);
  assert.equal(pastedDrawing.color, '#0b57d0');
  assert.equal(pastedDrawing.strokeWidth, 8);
  assert.equal('votes' in pastedDrawing, false);
  const pastedEdge = paste.board.edges.find(edge => edge.id === 'paste-3');
  assert.equal(pastedEdge.from, 'paste-1');
  assert.equal(pastedEdge.to, 'paste-2');
  const groupedSnapshot = clipboardSnapshot(normalized, ['g1', 'd1']);
  let groupedPasteId = 0;
  const groupedPaste = pasteClipboardNodes(normalized, groupedSnapshot, { makeId: () => `gp-${++groupedPasteId}` });
  const pastedGroup = groupedPaste.board.nodes.find(node => node.id === 'gp-1');
  const pastedChild = groupedPaste.board.nodes.find(node => node.id === 'gp-2');
  assert.equal(pastedChild.groupId, pastedGroup.id);
  assert.equal(pasteClipboardNodes(normalized, { nodes: [] }).board, normalized);
  assert.equal(pasteClipboardNodes(normalized, null).nodeIds.length, 0);
});

test('Canvas imports scoped Material 3 chrome and renders real rail, filmstrip, style toolbar and inspector controls', () => {
  const page = read('src/pages/dashboard/WorkspaceCanvas.jsx');
  const format = read('src/lib/canvasFormat.js');
  const css = read('src/styles/canvas-google-material3.css');
  assert.ok(page.indexOf("import '@/styles/workspace-apps.css';") >= 0);
  assert.ok(page.indexOf("import '@/styles/canvas-google-material3.css';") > page.indexOf("import '@/styles/workspace-apps.css';"));
  for (const token of [
    'canvas-node-editor', 'canvas-node-votes', 'canvas-vote-btn', 'canvas-edge-style', 'canvas-edge-label', 'canvas-grid-dialog', 'addNoteGrid',
    'fitView', 'commitEditing', 'toggleVote', 'Brainstorm', 'Flowchart', 'Note grid', 'canvas-rail-tool', 'canvas-frame-strip',
    'canvas-frame-item', 'canvas-style-toolbar', 'canvas-style-swatch', 'canvas-marquee', 'canvas-presence-stack', 'canvas-node-resize',
    'canvas-edge-hit', 'canvas-link-dialog', 'canvas-grid-preview', 'canvas-background-swatches', 'addFrame', 'focusFrame',
    'arrangeSelected', 'alignSelected', 'distributeSelected', 'duplicateNodes', 'deleteNodes', 'groupNodes', 'ungroupNodes', 'resizeNodeBox',
    'nodesInRect', 'connectorPoints', 'boardToSvg', 'boardToMarkdown', 'boardFrames', 'normalizeBoard', 'collabTicket',
    'capabilities?.collab !== true', 'document-changed', 'pullRemote', 'reloadLatest', 'commitTitle', 'filesClient.rename', 'openNodeLink',
    'onWheel', 'ResizeObserver', 'setPointerCapture', 'snapCoordinate', 'zoomViewport', 'screenToWorld', 'normalizeImageUrl', 'normalizeLinkUrl',
    'nodeTextVars', 'contrastInk', 'safeColor', 'canvas-rail-pen', 'canvas-rail-eraser', 'canvas-rail-note', 'canvas-drawing', 'canvas-draw-preview',
    'canvas-stroke-control', 'canvas-style-color', 'createDrawingNode', 'normalizeStrokeWidth', 'drawingPathData', 'worldPathData',
    'drawingEraserTargetsAlong', 'drawingHitTest', 'drawingBounds', 'normalizeDrawingPoints', 'canvasVersion', 'clipboardSnapshot',
    'pasteClipboardNodes',
  ]) {
    assert.ok(page.includes(token) || format.includes(token), `Canvas exposes ${token}`);
  }
  for (const token of ['boardFrames', 'normalizeBoard', 'deleteNodes', 'deleteEdges', 'duplicateNodes', 'groupNodes', 'ungroupNodes', 'reorderNodes', 'alignNodes',
    'distributeNodes', 'connectorPoints', 'nodesInRect', 'resizeNodeBox', 'screenToWorld', 'worldToScreen', 'zoomViewport', 'snapCoordinate',
    'normalizeLinkUrl', 'normalizeImageUrl', 'safeColor', 'contrastInk', 'nodeTextVars', 'boardToSvg', 'boardToMarkdown', 'createDrawingNode',
    'drawingBounds', 'drawingPathData', 'worldPathData', 'drawingWorldPoints', 'drawingHitTest', 'drawingEraserTarget', 'drawingEraserTargetsAlong',
    'normalizeDrawingPoints', 'normalizeStrokeWidth', 'nodeStrokeWidth', 'clipboardSnapshot', 'pasteClipboardNodes']) {
    assert.match(format, new RegExp(`export function ${token}`), `${token} is implemented`);
  }
  for (const token of ['canvas-rail-tool', 'canvas-frame-strip', 'canvas-frame-item', 'canvas-frame-thumb', 'canvas-style-toolbar', 'canvas-style-swatch',
    'canvas-marquee', 'canvas-presence-stack', 'canvas-node-votes', 'canvas-node-resize', 'canvas-edge-hit', 'canvas-edge-label', 'canvas-grid-preview',
    'canvas-inspector', 'canvas-connections', 'canvas-background-swatches', 'canvas-rail-note', 'canvas-drawing', 'canvas-drawing-halo',
    'canvas-drawing-stroke', 'canvas-draw-preview', 'canvas-eraser-hint', 'canvas-style-color', 'canvas-stroke-control',
    '@media (max-width: 1180px)', '@media (max-width: 900px)',
    '@media (max-width: 767px)', '@media (prefers-reduced-motion: reduce)', '@media (forced-colors: active)']) {
    assert.ok(css.includes(token), `Canvas Material 3 stylesheet defines ${token}`);
  }
  assert.match(css, /\.canvas-node\[data-type="drawing"\]/);
  assert.match(css, /\.canvas-viewport\[data-tool="pen"\]/);
  assert.match(css, /\.canvas-viewport\[data-tool="eraser"\]/);
  assert.match(css, /\.canvas-viewport:is\(\[data-tool="pen"\], \[data-tool="eraser"\]\)/);
  assert.match(css, /--canvas-primary: #1a73e8/);
  assert.match(css, /--canvas-primary-strong: #0b57d0/);
  assert.match(css, /--canvas-surface-container: #f0f4f9/);
  assert.match(css, /--canvas-primary-container: #d3e3fd/);
  assert.match(css, /@supports \(color: light-dark\(white, black\)\)/);
  assert.match(css, /--canvas-primary: light-dark\(#1a73e8, #a8c7fa\)/);
  assert.match(css, /@supports not \(color: light-dark\(white, black\)\)/);
  assert.match(css, /\.visionary-workspace\[data-dark="true"\] \.v-apps-page\.v-canvas-page/);
  assert.match(css, /@media \(forced-colors: active\)[\s\S]*outline: 2px solid Highlight/);
  assert.match(css, /var\(--ease-out-apple/);
  assert.doesNotMatch(css, /cubic-bezier\(/);
  assert.doesNotMatch(css, /#[a-zA-Z]+\(/);
  assert.doesNotMatch(page, /Google Jamboard|Google Workspace|Google LLC|jamboard\.google|google\.com/i);
  assert.doesNotMatch(css, /Google Jamboard|Google Workspace|Google LLC|jamboard\.google|google\.com/i);
  assert.match(page, /aria-label=\{t\('Board inspector'\)\}/);
  assert.match(page, /aria-label=\{t\('Frames'\)\}/);
  assert.match(page, /aria-label=\{t\('Object actions'\)\}/);
  assert.match(page, /canvas-color-input/);
  assert.match(page, /type="color"/);
});

test('Canvas capability-gates collaboration, commentary, history, sharing and stays inside backend canvas contract values', () => {
  const page = read('src/pages/dashboard/WorkspaceCanvas.jsx');
  const css = read('src/styles/canvas-google-material3.css');
  const contract = read('../backend/upstream/backend/src/workspace-apps/workspace-apps.contract.ts');
  const authority = read('../backend/upstream/backend/src/workspace-apps/workspace-apps.authority.ts');
  const socket = read('../backend/upstream/backend/src/workspace-apps/document-collab.socket.ts');
  assert.match(contract, /\['sticky', 'shape', 'text', 'image', 'group', 'drawing'\]\.includes\(node\.type\)/);
  assert.match(contract, /node\.type === 'drawing'/);
  assert.match(contract, /node\.points\.length < 2 \|\| node\.points\.length > 1000/);
  assert.match(contract, /value >= 0 && value <= 1/);
  assert.match(contract, /node\.strokeWidth < 1 \|\| node\.strokeWidth > 64/);
  assert.match(contract, /\['rect', 'circle'\]\.includes\(String\(node\.shape\)\)/);
  assert.match(contract, /\['solid', 'dashed'\]\.includes\(String\(edge\.style\)\)/);
  assert.match(contract, /node\.votes\.length > 200/);
  assert.match(contract, /edge\.label\.length > 120/);
  assert.match(contract, /if \(node\.src\) safeHttpUrl\(node\.src\)/);
  assert.match(contract, /if \(value\.viewport !== undefined\)/);
  assert.match(authority, /canvasVersion: doc\.app === 'canvas' \? 2 : undefined/);
  assert.match(authority, /collab: true/);
  assert.match(authority, /comment: canEdit \|\| access\.role === 'commenter'/);
  assert.match(socket, /type: 'ready'/);
  assert.match(socket, /payload\.type === 'presence'/);
  assert.match(page, /query\.data\?\.capabilities\?\.collab !== true/);
  assert.match(page, /const canComment = capabilities\.comment === true;/);
  assert.match(page, /const canHistory = capabilities\.history === true;/);
  assert.match(page, /onComments=\{canComment \?/);
  assert.match(page, /onHistory=\{canHistory \?/);
  assert.match(page, /capabilities=\{query\.data\.capabilities\}/);
  assert.match(page, /canRestore=\{query\.data\.capabilities\?\.edit === true\}/);
  assert.match(page, /const canEdit = capabilities\.edit !== false;/);
  assert.match(page, /const drawingSupported = Number\(capabilities\.canvasVersion\) >= 2;/);
  assert.match(page, /const canDraw = canEdit && drawingSupported;/);
  assert.match(page, /disabled=\{!canEdit/);
  assert.match(page, /value="rect">\{t\('Rectangle'\)\}/);
  assert.match(page, /value="circle">\{t\('Circle'\)\}/);
  assert.match(page, /edgeDashed \? 'solid' : 'dashed'/);
  assert.match(page, /drawingSupported \? <>/);
  assert.match(page, /selectTool\('pen'\)/);
  assert.match(page, /selectTool\('eraser'\)/);
  assert.match(page, /if \(\(nextTool === 'pen' \|\| nextTool === 'eraser'\) && !canDraw\) return;/);
  assert.match(page, /if \(\(tool === 'pen' \|\| tool === 'eraser'\) && !canDraw\)/);
  assert.match(page, /single\.type === 'drawing' && drawingSupported/);
  assert.match(page, /single\.type !== 'drawing' \|\| drawingSupported/);
  assert.match(page, /t\('Drawing tools are not available on this server\.'\)/);
  assert.match(page, /t\('Drag over a drawing to erase the whole stroke\.'\)/);
  assert.match(page, /createDrawingNode\(points, \{ color: drag\.color, strokeWidth: drag\.strokeWidth \}\)/);
  assert.match(page, /deleteNodes\(boardRef\.current, ids\)/);
  assert.match(page, /drawingEraserTargetsAlong\(boardRef\.current\.nodes, from, to, \{ tolerance: drawingTolerance\(\) \}\)/);
  assert.match(page, /setDrawPreview\(\{ points: \[\.\.\.drag\.points\], color: drag\.color, strokeWidth: drag\.strokeWidth \}\);/);
  assert.match(page, /onPointerCancel=\{event => onPointerUp\(event, true\)\}/);
  assert.match(page, /drag\.pointerId !== event\.pointerId/);
  assert.match(page, /drag\.mode === 'draw'/);
  assert.match(page, /drag\.mode === 'erase'/);
  assert.match(page, /if \(mod && event\.key\.toLowerCase\(\) === 'c'\)/);
  assert.match(page, /if \(mod && event\.key\.toLowerCase\(\) === 'v'\)/);
  assert.match(page, /clipboardSnapshot\(boardRef\.current, selectedIds\)/);
  assert.match(page, /pasteClipboardNodes\(boardRef\.current, clipboardRef\.current\)/);
  assert.match(css, /pointer-events: none/);
  assert.doesNotMatch(page, /'dotted'|'triangle'|'diamond'/);
  assert.doesNotMatch(page, /node\.type === 'pen'|type: 'pen'/);
  assert.doesNotMatch(css, /https?:\/\//);
});

test('Canvas source exposes the audited new English copy keys and keeps existing selectors intact', () => {
  const page = read('src/pages/dashboard/WorkspaceCanvas.jsx');
  const existing = existingCopyKeys();
  const keys = new Set();
  for (const match of page.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) keys.add(match[1].replace(/\\'/g, "'"));
  const missing = [...keys].filter(key => !existing.has(key)).sort();
  assert.deepEqual(missing, [], 'all Canvas copy keys have trilingual rows');
  for (const key of [...NEW_COPY_KEYS, ...NEW_DRAWING_COPY_KEYS, 'Actions']) assert.ok(existing.has(key), `Canvas copy key ${key} has a trilingual row`);
  for (const key of NEW_COPY_KEYS) assert.ok(page.includes(`t('${key}'`), `Canvas calls t('${key}')`);
  for (const key of NEW_DRAWING_COPY_KEYS) assert.ok(page.includes(`t('${key}'`), `Canvas calls t('${key}')`);
  for (const key of ['Align left', 'Align centre', 'Align right', 'Distribute horizontally', 'Distribute vertically', 'Bring to front', 'Bring forward',
    'Send backward', 'Send to back', 'Connector label', 'Delete connector', 'Only http, https and mailto links are allowed.',
    'Enter a valid http or https image link.', 'Image link', 'Link URL (https:// or mailto:)', 'Add link', 'Remove link', 'Open link',
    'Comment on a block', 'Reload latest version', 'This board changed elsewhere. Reload before saving again.']) {
    assert.ok(page.includes(key), `Canvas reuses existing copy key ${key}`);
  }
  for (const token of ['ResourceShareDialog', 'VersionHistoryPanel', 'CommentsPanel', 'FilesPickerDialog', 'EditorHistory',
    'EditorToolPanel', 'EditorToolbar', 'canvas-vote-btn', 'canvas-edge-style', 'canvas-edge-label', 'canvas-grid-dialog', 'canvas-node-editor']) {
    assert.ok(page.includes(token), `Canvas keeps ${token}`);
  }
  assert.match(page, /role="toolbar"/);
  assert.match(page, /aria-orientation=\{horizontalTools \? 'horizontal' : 'vertical'\}/);
  assert.match(page, /onWheel/);
  assert.match(page, /onPointerDown=\{onViewportPointerDown\}/);
  assert.match(page, /const hits = nodesInRect\(boardRef\.current\.nodes, drag\.rect\)/);
  assert.match(page, /flex-wrap|canvas-toolbar/);
  assert.match(read('src/styles/canvas-google-material3.css'), /\.canvas-toolbar/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_VIEWPORT, MAX_ZOOM, MIN_ZOOM, STICKY_COLORS, blankBoard, brainstormTemplate, createBoardNode, fitViewport, flowchartTemplate,
  mindMapTemplate, noteGridNodes, noteGridStart, toggleNodeVote, voteCount,
} from '../src/lib/canvasFormat.js';

test('board templates have unique node ids and every connector points at real distinct nodes', () => {
  for (const builder of [mindMapTemplate, brainstormTemplate, flowchartTemplate]) {
    const board = builder('Template');
    assert.equal(board.title, 'Template');
    assert.deepEqual(board.viewport, DEFAULT_VIEWPORT);
    const ids = new Set(board.nodes.map(node => node.id));
    assert.equal(ids.size, board.nodes.length, 'node ids are unique');
    const edgeIds = new Set(board.edges.map(edge => edge.id));
    assert.equal(edgeIds.size, board.edges.length, 'edge ids are unique');
    for (const edge of board.edges) {
      assert.ok(ids.has(edge.from) && ids.has(edge.to), 'connector endpoints exist');
      assert.notEqual(edge.from, edge.to);
    }
  }
  const map = mindMapTemplate('Ecosystem');
  assert.equal(map.nodes.length, 4);
  assert.equal(map.edges.length, 3);
  assert.equal(map.nodes[0].text, 'Ecosystem');
  const brainstorm = brainstormTemplate('Ideas');
  assert.equal(brainstorm.nodes.length, 7);
  assert.equal(brainstorm.nodes[0].type, 'group');
  assert.equal(brainstorm.nodes.filter(node => node.type === 'sticky').length, 6);
  assert.ok(brainstorm.nodes.slice(1).every(node => node.groupId === brainstorm.nodes[0].id));
  const flow = flowchartTemplate('Flow');
  assert.equal(flow.nodes.length, 4);
  assert.equal(flow.edges.length, 3);
  assert.equal(flow.edges[2].label, 'Yes');
  for (const node of flow.nodes) assert.equal(node.type, 'shape');
});

test('sticky-note matrices create bounded grids with mixed or fixed colors and text', () => {
  const notes = noteGridNodes({ rows: 2, cols: 3, startX: 100, startY: 200, text: 'Idea' });
  assert.equal(notes.length, 6);
  assert.ok(notes.every(note => note.type === 'sticky' && note.text === 'Idea'));
  assert.deepEqual(notes.map(note => note.x), [100, 328, 556, 100, 328, 556]);
  assert.deepEqual(notes.map(note => note.y), [200, 200, 200, 338, 338, 338]);
  assert.equal(notes[0].color, STICKY_COLORS[0]);
  assert.equal(notes[5].color, STICKY_COLORS[5]);
  const fixed = noteGridNodes({ rows: 9, cols: 12, color: '#bbf7d0', text: 'Same' });
  assert.equal(fixed.length, 80);
  assert.ok(fixed.every(note => note.color === '#bbf7d0'));
  const fallback = noteGridNodes({ color: 'green' });
  assert.equal(fallback.length, 6);
  assert.ok(fallback.every(note => STICKY_COLORS.includes(note.color)));
});

test('grid placement, node defaults and votes behave deterministically', () => {
  assert.deepEqual(noteGridStart([]), { x: 80, y: 80 });
  assert.deepEqual(noteGridStart([{ x: 20, y: 40, h: 100 }, { x: 300, y: 220, w: 200, h: 110 }]), { x: 60, y: 410 });
  assert.equal(createBoardNode('sticky').text, 'New note');
  assert.equal(createBoardNode('text').w, 260);
  assert.equal(createBoardNode('group').w, 440);
  assert.equal(createBoardNode('image').itemId, null);
  assert.equal(createBoardNode('shape', { shape: 'circle', text: 'Go' }).shape, 'circle');
  const uid = 'user-1';
  const voted = toggleNodeVote({ id: 'n1' }, uid);
  assert.deepEqual(voted.votes, [uid]);
  assert.equal(voteCount(voted), 1);
  assert.equal(voteCount({ id: 'n1' }), 0);
  const toggled = toggleNodeVote(voted, uid);
  assert.deepEqual(toggled.votes, []);
  assert.deepEqual(toggleNodeVote({ votes: [uid, uid, 'user-2', 7] }, 'user-3').votes, [uid, 'user-2', 'user-3']);
  assert.equal(voteCount({ votes: [uid, uid, 'user-2'] }), 2);
});

test('fit viewport centers content, clamps zoom and falls back for empty boards', () => {
  assert.deepEqual(fitViewport([], { width: 1000, height: 800 }), DEFAULT_VIEWPORT);
  assert.deepEqual(fitViewport([{ x: 0, y: 0, w: 100, h: 100 }], { width: 1000, height: 800 }, 50), { x: 390, y: 290, zoom: MAX_ZOOM });
  const wide = fitViewport([{ x: 0, y: 0, w: 4000, h: 100 }], { width: 1000, height: 800 }, 50);
  assert.equal(wide.zoom, MIN_ZOOM);
  const mid = fitViewport([{ x: 100, y: 100, w: 1000, h: 500 }], { width: 1200, height: 700 }, 50);
  assert.equal(mid.zoom, 1.1);
  assert.ok(Number.isFinite(mid.x) && Number.isFinite(mid.y));
  assert.equal(blankBoard('Empty').nodes.length, 0);
});

test('an explicit overview can fit a large board into a phone editor with room for labels', () => {
  const nodes = [{ x: -120, y: 10, w: 1090, h: 400 }];
  const fit = fitViewport(nodes, { width: 280, height: 320 }, 16, 0.05);
  assert.ok(fit.zoom < MIN_ZOOM && fit.zoom >= 0.05);
  assert.ok(fit.x + nodes[0].x * fit.zoom >= 16);
  assert.ok(fit.x + (nodes[0].x + nodes[0].w) * fit.zoom <= 264);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { sheetSourcePath, sheetSourceSelection } from '../src/lib/sheetFormat.js';
import { buildResponseSheet, isResponseDestination } from '../src/lib/formFormat.js';
import { createBoardNode, normalizeBoard } from '../src/lib/canvasFormat.js';
import { itemShareLink } from '../src/lib/fileCrossApp.js';

const tabs = [{ id: 'first' }, { id: 'class & team' }, { id: 'hidden', hidden: true }];
const workbook = { sheets: tabs, activeSheetId: 'first' };

test('a linked chart opens the actual source tab and selection without writing the active tab', () => {
  const path = sheetSourcePath({ sourceSheetId: 'sample', sourceTabId: tabs[1].id, sourceRange: '$B$2:D9' });
  const url = new URL(path, 'https://student.example');
  assert.equal(url.pathname, '/dashboard/sheets');
  assert.equal(url.searchParams.get('item'), 'sample');
  assert.deepEqual(sheetSourceSelection(workbook, url.searchParams), { sheet: tabs[1], anchor: 'B2', focus: 'D9' });
  assert.equal(workbook.activeSheetId, 'first');
});

test('missing, hidden and malformed chart sources never select out-of-range cells', () => {
  for (const args of ['sheet=hidden&range=C1:D2', 'sheet=gone&range=C1:D2', 'range=C2:C9:C7', 'range=B2:C99999', 'range=Z10']) {
    assert.deepEqual(sheetSourceSelection(workbook, new URLSearchParams(args)), { sheet: tabs[0], anchor: 'A1', focus: 'A1' });
  }
});

test('a response sheet must still point back to the same form and have its original response tab', () => {
  const content = buildResponseSheet('Review', [], [], { id: 'f' });
  const item = { id: 's', kind: 'sheet' };
  const target = { content, item, capabilities: { edit: true } };
  const allowed = patch => isResponseDestination({ ...target, ...patch }, 's', 'f');
  assert.equal(allowed({}), true);
  for (const patch of [
    { item: { ...item, id: 'other' } }, { item: { ...item, trashedAt: 'now' } },
    { item: { ...item, kind: 'form' } }, { capabilities: {} }, { capabilities: { edit: false } },
    { content: { ...content, linkedFormId: 'other' } }, { content: { ...content, sheets: [{ id: 'work' }] } },
  ]) assert.equal(allowed(patch), false);
});

test('Canvas keeps a selected item link through board reload without embedding the original file or granting access', () => {
  for (const [kind, app] of [['sheet','sheets'], ['slide','slides'], ['form','forms'], ['document','documents'], ['file','files']]) {
    const src = itemShareLink({ id: 'example', kind }, 'https://student.example');
    const board = normalizeBoard({ nodes: [createBoardNode('sticky', { src })] });
    assert.equal(board.nodes[0].src, 'https://student.example/dashboard/' + app + '?item=example');
    assert.equal(board.nodes[0].itemId, undefined);
  }
});

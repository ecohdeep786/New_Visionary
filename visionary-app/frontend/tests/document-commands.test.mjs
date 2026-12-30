import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDocumentCommands, buildDocumentMenus, commandState, flattenMenuCommands, matchesShortcut, searchMenuCommands, shortcutLabel,
} from '../src/lib/documentCommands.js';

function stubContext(overrides = {}) {
  return {
    t: value => value, templates: [], reusableBlocks: [], canEdit: true, canComment: true, canShare: true, canHistory: true,
    mode: 'editing', activeBlock: null, activeText: null, activeTable: false, activeTableBlock: null, activeImage: null,
    activeStyle: 'normal', inlineState: {}, hasSelection: false, hasEditableTarget: false, undoAvailable: false, redoAvailable: false,
    panel: null, railOpen: true, rulerOpen: true, pageless: false, nonPrinting: false, fullScreen: false, menusHidden: false,
    zoom: 100, saving: false, language: 'en', columns: 1, orientation: 'portrait', paintFormat: false, commentsFilter: 'all',
    hasOpenSuggestions: false, spellcheck: true, lineNumbersEnabled: false, tableCanMerge: false, tableCanUnmerge: false,
    voiceAvailable: false, ...overrides,
  };
}
const labelOf = item => item.type === 'submenu' ? item.label : (item.label || item.command.label);
const childLabels = menu => menu.items.filter(item => item.type !== 'separator').map(labelOf);
const submenu = (nodes, id) => {
  for (const node of nodes) {
    if (node.type === 'submenu' && node.id === id) return node;
    if (Array.isArray(node.items)) {
      const found = submenu(node.items, id);
      if (found) return found;
    }
  }
  return null;
};

test('document command registry has unique ids, complete state contract and no orphaned menu references', () => {
  const ctx = stubContext({
    templates: [{ id: 'report', label: 'Report', description: 'Report template' }],
    reusableBlocks: [{ id: 'saved-1', name: 'Saved intro', blocks: [] }],
    activeText: { id: 'b1', type: 'paragraph', runs: [{ text: 'Hello' }] },
    activeBlock: { id: 'b1', type: 'paragraph', runs: [{ text: 'Hello' }] },
  });
  const commands = buildDocumentCommands(ctx);
  assert.ok(commands.length > 140);
  assert.equal(new Set(commands.map(command => command.id)).size, commands.length, 'command ids are unique');
  for (const command of commands) {
    assert.equal(typeof command.id, 'string');
    assert.equal(typeof command.label, 'string');
    assert.equal(typeof command.icon, 'string');
    assert.equal(typeof command.shortcut, 'string');
    assert.equal(typeof command.isAvailable(), 'boolean');
    assert.equal(typeof command.isActive(), 'boolean');
    assert.equal(typeof command.isDisabled(), 'boolean');
    assert.equal(typeof command.disabledReason(), 'string');
    assert.equal(typeof command.execute, 'function');
  }
  const menus = buildDocumentMenus(ctx, commands);
  assert.deepEqual(menus.map(menu => menu.label), ['File', 'Edit', 'View', 'Insert', 'Format', 'Tools', 'Help']);
  assert.equal(menus.some(menu => menu.label === 'Extensions'), false, 'empty extensions menu stays hidden');
  const byId = new Map(commands.map(command => [command.id, command]));
  const visited = new Set();
  function visit(items) {
    for (const item of items) {
      if (item.type === 'submenu') visit(item.items);
      if (item.type === 'command') {
        assert.ok(byId.has(item.command.id), `menu references known command ${item.command.id}`);
        visited.add(item.command.id);
      }
    }
  }
  for (const menu of menus) visit(menu.items);
  for (const id of [
    'file.new', 'file.download.docx', 'file.download.md', 'file.history', 'edit.find', 'edit.copyMarkdown', 'edit.pasteMarkdown',
    'view.mode.viewing', 'insert.pageBreak', 'insert.footnote', 'insert.drawingNew', 'insert.chart.column', 'insert.chart.bar',
    'insert.chart.line', 'insert.chart.pie',
    'format.direction.ltr', 'format.direction.rtl',
    'format.bold', 'format.tableHeader', 'format.tableMerge', 'format.tableUnmerge', 'format.tableDistributeRows',
    'format.tableDistributeCols', 'format.tableOptions', 'tools.wordCount',
    'tools.lineNumbersToggle', 'tools.lineNumbersOptions', 'format.imageCrop', 'format.imageReset', 'format.imageReplaceUpload',
    'format.orientation.portrait', 'format.orientation.landscape', 'help.menuSearch', 'help.shortcuts',
  ]) {
    assert.ok(visited.has(id), `${id} is reachable from the menu bar`);
  }
  assert.ok(visited.has('file.template.report'));
  assert.ok(visited.has('insert.saved.saved-1'));
  for (const removed of ['edit.copyPlain', 'format.orientation']) {
    assert.equal(byId.has(removed), false, `${removed} is not part of the Google Docs command set`);
  }
});

test('menus, toolbar, shortcuts and menu search share the same command instances', () => {
  const ctx = stubContext();
  const commands = buildDocumentCommands(ctx);
  const menus = buildDocumentMenus(ctx, commands);
  const flat = flattenMenuCommands(menus);
  assert.ok(flat.length > 100);
  assert.equal(flat.find(entry => entry.command.id === 'format.bold').command, commands.find(command => command.id === 'format.bold'));
  const words = searchMenuCommands(menus, 'word').map(entry => entry.command.label);
  assert.equal(words[0], 'Word count');
  assert.ok(searchMenuCommands(menus, 'docx').some(entry => entry.command.id === 'file.download.docx'));
  assert.equal(searchMenuCommands(menus, 'zzzz-no-command').length, 0);
  assert.deepEqual(searchMenuCommands(menus, '').length, Math.min(120, flat.length));
});

test('command availability and disabled reasons follow editor context permissions', () => {
  const viewer = stubContext({ canEdit: false, canComment: false, canShare: false, canHistory: false, mode: 'viewing' });
  const viewerCommands = new Map(buildDocumentCommands(viewer).map(command => [command.id, command]));
  assert.equal(commandState(viewerCommands.get('format.bold')).disabled, true);
  assert.equal(commandState(viewerCommands.get('view.mode.editing')).disabled, true);
  assert.equal(commandState(viewerCommands.get('insert.comment')).available, false);
  assert.equal(commandState(viewerCommands.get('insert.table')).disabled, true);
  assert.equal(commandState(viewerCommands.get('file.print')).available, true);
  assert.equal(commandState(viewerCommands.get('view.mode.viewing')).disabled, false);
  assert.match(commandState(viewerCommands.get('insert.imageUpload')).reason, /Viewing mode/);
  const editor = stubContext({
    activeBlock: { id: 't1', type: 'table', rows: [['', '']] }, activeTable: true,
    activeTableBlock: { id: 't1', type: 'table', rows: [['', '']] },
  });
  const editorCommands = new Map(buildDocumentCommands(editor).map(command => [command.id, command]));
  assert.equal(commandState(editorCommands.get('format.tableHeader')).disabled, false);
  assert.equal(commandState(editorCommands.get('format.tableDelete')).disabled, false);
  assert.equal(commandState(editorCommands.get('format.bold')).disabled, true);
  assert.match(commandState(editorCommands.get('format.bold')).reason, /cursor in text/i);
});

test('new parity commands are reachable from menus with honest availability', () => {
  const ctx = stubContext({
    templates: [{ id: 'report', label: 'Report', description: 'Report template' }],
    activeText: { id: 'b1', type: 'paragraph', runs: [{ text: 'Hello' }] },
    activeBlock: { id: 'b1', type: 'paragraph', runs: [{ text: 'Hello' }] },
    inlineState: { smallCaps: true }, pageless: true, textWidth: 'narrow', hasSelection: true, hasEditableTarget: true,
    coverImage: { enabled: true, itemId: null, src: 'https://example.test/c.jpg', alt: '', height: 220 },
    offlineAvailable: true, voiceAvailable: true, equationToolbar: true, showMarkups: true, hasHeader: true, hasFooter: true,
    pageNumbersEnabled: true, coverImageSet: true,
  });
  const commands = buildDocumentCommands(ctx);
  const menus = buildDocumentMenus(ctx, commands);
  const flat = flattenMenuCommands(menus);
  const ids = new Set(flat.map(entry => entry.command.id));
  for (const id of [
    'file.emailDraft', 'file.offline', 'edit.copy', 'edit.paste',
    'view.mode.commenting', 'view.textWidth.narrow', 'view.equationToolbar', 'view.markups', 'insert.coverUrl', 'insert.columnBreak',
    'insert.sectionBreakNext', 'insert.equation', 'insert.tab', 'insert.chip.place', 'insert.specialCharacter', 'insert.emoji', 'insert.pageNumbers', 'insert.header', 'insert.footer',
    'format.smallCaps', 'format.fontSizeIncrease', 'format.customSpacing', 'format.keepWithNext', 'format.columnsOptions',
    'format.removeHeader', 'format.removeFooter', 'format.removePageNumbers', 'format.tableSortAsc', 'tools.voiceTyping',
    'format.imageCrop', 'format.imageReset', 'format.imageReplaceUpload', 'format.imageReplaceFiles', 'format.imageReplaceUrl',
    'tools.lineNumbersToggle', 'tools.lineNumbersOptions', 'format.tableMerge', 'format.tableUnmerge', 'format.tableOptions',
  ]) assert.ok(ids.has(id), `${id} is reachable from the menu bar`);
  const byId = new Map(commands.map(command => [command.id, command]));
  assert.equal(commandState(byId.get('view.mode.commenting')).disabled, false);
  assert.equal(commandState(byId.get('format.smallCaps')).active, true);
  assert.equal(commandState(byId.get('file.offline')).active, true);
  assert.equal(commandState(byId.get('view.textWidth.narrow')).active, true);
  assert.equal(commandState(byId.get('insert.coverRemove')).available, true);
  assert.equal(commandState(byId.get('format.removeHeader')).disabled, false);
  const viewer = stubContext({ canEdit: false, canComment: true, mode: 'commenting', pageless: true, textWidth: 'narrow' });
  const viewerCommands = new Map(buildDocumentCommands(viewer).map(command => [command.id, command]));
  assert.equal(commandState(viewerCommands.get('view.mode.commenting')).disabled, false);
  assert.equal(commandState(viewerCommands.get('view.textWidth.narrow')).disabled, true);
  assert.equal(commandState(viewerCommands.get('format.smallCaps')).disabled, true);
  assert.ok(searchMenuCommands(menus, 'offline').some(entry => entry.command.id === 'file.offline'));
  assert.ok(searchMenuCommands(menus, 'commenting').some(entry => entry.command.id === 'view.mode.commenting'));
  assert.ok(searchMenuCommands(menus, 'custom spacing').some(entry => entry.command.id === 'format.customSpacing'));
});

test('menus follow Google Docs top-level and submenu order with only backed items', () => {
  const ctx = stubContext();
  const commands = buildDocumentCommands(ctx);
  const menus = buildDocumentMenus(ctx, commands);
  assert.deepEqual(menus.map(menu => menu.label), ['File', 'Edit', 'View', 'Insert', 'Format', 'Tools', 'Help']);
  assert.deepEqual(childLabels(menus[0]), [
    'New', 'Open', 'Make a copy', 'Share', 'Email', 'Download', 'Rename', 'Move', 'Add shortcut', 'Move to bin',
    'Version history', 'Make available offline', 'Details', 'Language', 'Page setup', 'Print preview', 'Print',
  ]);
  assert.deepEqual(childLabels(menus.find(menu => menu.id === 'edit')), [
    'Undo', 'Redo', 'Cut', 'Copy', 'Copy as Markdown', 'Paste', 'Paste without formatting', 'Paste from Markdown',
    'Select all', 'Delete', 'Find and replace',
  ]);
  assert.deepEqual(childLabels(menus.find(menu => menu.id === 'view')), [
    'Mode', 'Comments', 'Collapse tabs and outlines sidebar', 'Text width', 'Show print layout', 'Show ruler',
    'Show equation toolbar', 'Show non-printing characters', 'Show markups', 'Zoom', 'Full screen',
  ]);
  assert.deepEqual(childLabels(menus.find(menu => menu.id === 'insert')), [
    'Image', 'Cover image', 'Table', 'Building blocks', 'Smart chips', 'Link', 'Drawing', 'Chart', 'Symbols', 'Equation', 'Tab',
    'Horizontal line', 'Break', 'Bookmark', 'Page elements', 'Comment',
  ]);
  assert.deepEqual(childLabels(menus.find(menu => menu.id === 'format')), [
    'Left-to-right text', 'Right-to-left text', 'Text', 'Paragraph styles', 'Align and indent', 'Line & paragraph spacing',
    'Columns', 'Bullets and numbering',
    'Headers and footers', 'Page numbers', 'Page orientation', 'Switch to pageless format', 'Table', 'Image',
    'Borders and lines', 'Clear formatting',
  ]);
  assert.deepEqual(childLabels(menus.find(menu => menu.id === 'tools')), [
    'Spelling and grammar', 'Word count', 'Review suggested edits', 'Compare documents', 'Citations', 'Add to Tasks', 'Variables', 'Linked objects', 'Line numbers', 'Voice typing', 'Preferences',
  ]);
  assert.deepEqual(childLabels(menus.find(menu => menu.id === 'help')), ['Search the menus', 'Keyboard shortcuts']);

  assert.deepEqual(childLabels(submenu(menus, 'file.download')), [
    'Microsoft Word (.docx)', 'PDF document (.pdf)', 'OpenDocument format (.odt)', 'Plain text (.txt)',
    'Rich Text Format (.rtf)', 'Web page (.html, zipped)', 'EPUB publication (.epub)', 'Markdown (.md)',
  ]);
  assert.deepEqual(childLabels(submenu(menus, 'file.versionHistory')), ['See version history', 'Name current version']);
  assert.deepEqual(childLabels(submenu(menus, 'view.commentsMenu')), ['Show all comments', 'Hide comments']);
  assert.deepEqual(childLabels(submenu(menus, 'insert.break')), [
    'Page break', 'Column break', 'Section break (next page)', 'Section break (continuous)',
  ]);
  assert.deepEqual(childLabels(submenu(menus, 'insert.pageElements')), ['Table of contents', 'Watermark', 'Footnote']);
  assert.deepEqual(childLabels(submenu(menus, 'format.alignIndent')), [
    'Left', 'Center', 'Right', 'Justify', 'Indent options', 'Decrease indent', 'Increase indent',
  ]);
  assert.equal(submenu(menus, 'format.alignIndent').items.find(item => item.type === 'command' && item.command.id === 'format.align.left').label, 'Left');
  assert.deepEqual(childLabels(submenu(menus, 'format.spacing')).slice(0, 8), [
    'Single', '1.15', '1.5', 'Double', 'Custom spacing', 'Add space before paragraph', 'Remove space before paragraph', 'Add space after paragraph',
  ]);
  assert.deepEqual(childLabels(submenu(menus, 'format.lists')), ['Bulleted list', 'Numbered list', 'Checklist', 'Restart numbering']);
  assert.deepEqual(childLabels(submenu(menus, 'format.columnsMenu')), ['One column', 'Two columns', 'Three columns', 'More options']);
  assert.deepEqual(childLabels(submenu(menus, 'format.orientationMenu')), ['Portrait', 'Landscape']);
  assert.deepEqual(childLabels(submenu(menus, 'format.table')), [
    'Insert row above', 'Insert row below', 'Delete row', 'Insert column left', 'Insert column right', 'Delete column',
    'Merge cells', 'Unmerge cells', 'Distribute rows', 'Distribute columns', 'Table options', 'Pin header row',
    'Sort table A to Z', 'Sort table Z to A', 'Delete table',
  ]);
  assert.deepEqual(childLabels(submenu(menus, 'insert.drawingMenu')), ['New']);
  assert.deepEqual(childLabels(submenu(menus, 'insert.chartMenu')), ['Bar', 'Column', 'Line', 'Pie', 'From Sheets']);
  assert.deepEqual(childLabels(submenu(menus, 'format.image')), [
    'Image options', 'Crop image', 'Reset image', 'Replace image', 'Delete image',
  ]);
  assert.deepEqual(childLabels(submenu(menus, 'format.imageReplace')), ['Upload from computer', 'Choose from Files', 'By URL']);
  assert.deepEqual(childLabels(submenu(menus, 'tools.lineNumbersMenu')), ['Show line numbers', 'Line numbering options']);
  assert.deepEqual(childLabels(submenu(menus, 'format.case')), ['lowercase', 'UPPERCASE', 'Title Case']);

  const flat = flattenMenuCommands(menus);
  const allLabels = new Set(flat.map(entry => entry.label || entry.command.label));
  for (const unsupported of [
    'Approvals', 'Unlock', 'Record video', 'Security limitations', 'Show variables', 'Audio buttons', 'eSignature fields',
    'eSignature', 'Tasks', 'Explore', 'Dictionary',
    'Translate document', 'Accessibility', 'Activity dashboard', 'Docs Help', 'Training', 'Updates', 'Hide the menus',
    'Copy without formatting',
  ]) assert.equal(allLabels.has(unsupported), false, `${unsupported} is not shown as a dead menu item`);
  assert.ok(searchMenuCommands(menus, 'markdown').some(entry => entry.command.id === 'file.download.md'));
  assert.ok(searchMenuCommands(menus, 'left').some(entry => entry.command.id === 'format.align.left'));
  assert.ok(searchMenuCommands(menus, 'left-to-right').some(entry => entry.command.id === 'format.direction.ltr'));
  assert.ok(searchMenuCommands(menus, 'line numbers').some(entry => entry.command.id === 'tools.lineNumbersToggle'));
});

test('table, image and line-number parity commands honour editor context', () => {
  const viewer = stubContext({ canEdit: false, mode: 'viewing', activeImage: { id: 'img' }, lineNumbersEnabled: true });
  const viewerCommands = new Map(buildDocumentCommands(viewer).map(command => [command.id, command]));
  for (const id of ['format.imageCrop', 'format.imageReset', 'format.imageReplaceUpload', 'format.tableOptions', 'tools.lineNumbersToggle', 'format.orientation.portrait']) {
    assert.equal(commandState(viewerCommands.get(id)).disabled, true, `${id} is disabled without edit access`);
  }
  const editor = stubContext({
    activeBlock: { id: 'img', type: 'image' }, activeImage: { id: 'img', crop: { top: 10 } },
    activeTable: true, activeTableBlock: { id: 't1', type: 'table', rows: [['a', 'b']], headerRow: true },
    tableCanMerge: true, tableCanUnmerge: true, lineNumbersEnabled: true, pageless: false,
  });
  const editorCommands = new Map(buildDocumentCommands(editor).map(command => [command.id, command]));
  assert.equal(commandState(editorCommands.get('format.imageCrop')).disabled, false);
  assert.equal(commandState(editorCommands.get('format.imageReset')).disabled, false);
  assert.equal(commandState(editorCommands.get('format.imageReplaceUrl')).disabled, false);
  assert.equal(commandState(editorCommands.get('tools.lineNumbersToggle')).active, true);
  assert.equal(commandState(editorCommands.get('tools.lineNumbersToggle')).disabled, false);
  assert.equal(commandState(editorCommands.get('format.tableMerge')).disabled, false);
  assert.equal(commandState(editorCommands.get('format.tableUnmerge')).disabled, false);
  assert.equal(commandState(editorCommands.get('format.tableOptions')).disabled, false);
  assert.equal(commandState(editorCommands.get('format.tableDistributeRows')).disabled, false);
  assert.equal(commandState(editorCommands.get('format.tableDistributeCols')).disabled, false);
  assert.equal(commandState(editorCommands.get('format.tableHeader')).active, true);
  const directionBlock = { id: 'p', type: 'paragraph', runs: [{ text: 'Hello' }], direction: 'rtl' };
  const directionCommands = new Map(buildDocumentCommands(stubContext({ activeBlock: directionBlock })).map(command => [command.id, command]));
  assert.equal(commandState(directionCommands.get('format.direction.rtl')).active, true);
  assert.equal(commandState(directionCommands.get('format.direction.ltr')).active, false);
  assert.equal(commandState(directionCommands.get('format.direction.rtl')).disabled, false);
  assert.equal(commandState(viewerCommands.get('insert.drawingNew')).disabled, true);
  assert.equal(commandState(viewerCommands.get('insert.chart.bar')).disabled, true);
  const pageless = stubContext({ pageless: true, lineNumbersEnabled: false });
  const pagelessCommands = new Map(buildDocumentCommands(pageless).map(command => [command.id, command]));
  assert.equal(commandState(pagelessCommands.get('tools.lineNumbersToggle')).disabled, true);
  assert.match(commandState(pagelessCommands.get('tools.lineNumbersToggle')).reason, /Pages mode/);
  assert.equal(commandState(pagelessCommands.get('format.tableMerge')).disabled, true);
  const switched = buildDocumentMenus(stubContext({ pageless: true }), buildDocumentCommands(stubContext({ pageless: true })));
  assert.ok(flattenMenuCommands(switched).some(entry => entry.command.id === 'format.pageMode' && entry.command.label === 'Switch to pages'));
});

test('shortcut helpers resolve platform modifiers and special keys', () => {
  assert.match(shortcutLabel('Mod+Shift+Z'), /Ctrl\+Shift\+Z|⌘⇧Z/);
  assert.match(shortcutLabel('Alt+/'), /Alt\+\/|⌥\//);
  const event = { key: '7', code: 'Digit7', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true };
  assert.equal(matchesShortcut(event, 'Mod+Shift+7'), true);
  assert.equal(matchesShortcut(event, 'Mod+Shift+8'), false);
  assert.equal(matchesShortcut({ key: '/', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false }, 'Alt+/'), true);
  assert.equal(matchesShortcut({ key: 'Enter', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }, 'Mod+Enter'), true);
  const commands = new Map(buildDocumentCommands(stubContext()).map(command => [command.id, command]));
  assert.equal(commands.get('tools.spellcheck').shortcut, 'Mod+Alt+X', 'spelling and grammar check uses Google’s Ctrl+Alt+X');
  assert.equal(commands.get('view.collapseMenus').shortcut, 'Mod+Shift+F', 'hide menus uses Google’s Ctrl+Shift+F');
  assert.equal(commands.get('view.fullScreen').shortcut, '');
  assert.equal(commands.get('format.indent').shortcut, 'Mod+]');
  assert.equal(commands.get('format.indent').alternateShortcut, 'Tab');
  assert.equal(commands.get('format.outdent').shortcut, 'Mod+[');
  assert.equal(commands.get('format.outdent').alternateShortcut, 'Shift+Tab');
  assert.equal(commands.get('edit.redo').alternateShortcut, 'Mod+Shift+Z');
  assert.equal(matchesShortcut({ key: ']', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }, 'Mod+]'), true);
  assert.equal(matchesShortcut({ key: '[', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }, 'Mod+['), true);
});

test('research commands are searchable and open the correct panel', () => {
  const seen = [];
  const ctx = stubContext({ openToolPanel: name => seen.push(name) });
  const commands = buildDocumentCommands(ctx);
  const menus = buildDocumentMenus(ctx, commands);
  for (const [name, search] of [['citations', 'Citations'], ['variables', 'Variables'], ['linked', 'Linked objects']]) {
    const id = 'tools.' + name;
    assert.ok(searchMenuCommands(menus, search).some(entry => entry.command.id === id));
    commands.find(command => command.id === id).execute();
  }
  assert.deepEqual(seen, ['citations', 'variables', 'linked']);
});

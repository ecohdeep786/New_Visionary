import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSlideCommands, buildSlideMenus, SLIDE_EXPORTS, SLIDE_INSERT_CHART_IDS, SLIDE_VISIONARY_EXPORTS, SLIDE_ZOOMS,
} from '../src/lib/slideCommands.js';
import { commandState, flattenMenuCommands, matchesShortcut, searchMenuCommands } from '../src/lib/documentCommands.js';

function context(overrides = {}) {
  const calls = [];
  const noop = name => (...args) => calls.push([name, ...args]);
  const base = {
    t: (key, replacements = {}) => String(key).replace(/\{(\w+)\}/g, (_, name) => replacements[name] ?? ''),
    canEdit: true, canEditCapability: true, mode: 'editing', canShare: true, canHistory: true, canComment: true, supportsV2: true, canPresent: true,
    deck: { slides: [{ id: 's1' }, { id: 's2' }] }, activeSlide: { id: 's1', elements: [{ id: 'e1' }] }, selected: null, selectedCount: 0, canUngroup: false, slideIndex: 0,
    canUndo: true, canRedo: false, clipboardHas: true, panel: null, railVisible: true, showNotesEditor: false,
    fullScreen: false, zoom: 'fit', themeId: 'light', layoutId: 'title-content', transitionType: 'none',
    goBack: noop('goBack'), newPresentation: noop('newPresentation'), openShare: noop('openShare'), renameDeck: noop('renameDeck'), openHistory: noop('openHistory'),
    toggleComments: noop('toggleComments'), openComments: noop('openComments'), closeComments: noop('closeComments'), exportDeck: noop('exportDeck'),
    undo: noop('undo'), redo: noop('redo'), cutSelection: noop('cut'), copySelection: noop('copy'), pasteClipboard: noop('paste'),
    duplicateSelection: noop('duplicateSelection'), deleteSelection: noop('deleteSelection'),
    startPresenting: noop('startPresenting'), setMode: noop('setMode'), toggleRail: noop('toggleRail'),
    toggleNotesEditor: noop('toggleNotesEditor'), toggleFullScreen: noop('toggleFullScreen'), setZoom: noop('setZoom'),
    insertElement: noop('insertElement'), openImagePicker: noop('openImagePicker'), uploadImage: noop('uploadImage'),
    insertTable: noop('insertTable'), openTableDialog: noop('openTableDialog'), openSlideNumbers: noop('openSlideNumbers'), openContextPanel: noop('openContextPanel'),
    toggleBold: noop('toggleBold'), toggleItalic: noop('toggleItalic'), toggleUnderline: noop('toggleUnderline'),
    toggleStrike: noop('toggleStrike'), updateSelected: noop('updateSelected'), stepFontSize: noop('stepFontSize'),
    applyTheme: noop('applyTheme'), layerElement: noop('layerElement'), alignElement: noop('alignElement'), centerElements: noop('centerElements'),
    rotateElement: noop('rotateElement'), distributeElements: noop('distributeElements'), groupSelection: noop('groupSelection'), ungroupSelection: noop('ungroupSelection'),
    selectAllElements: noop('selectAllElements'), addSlide: noop('addSlide'), setSlideLayout: noop('setSlideLayout'), setLayoutDialog: noop('setLayoutDialog'),
    duplicateSlide: noop('duplicateSlide'), deleteSlide: noop('deleteSlide'), toggleHidden: noop('toggleHidden'),
    moveSlideTo: noop('moveSlideTo'), moveSlideToEdge: noop('moveSlideToEdge'), applyBackgroundToAll: noop('applyBackgroundToAll'),
    applyTransitionToAll: noop('applyTransitionToAll'), setSlideTransition: noop('setSlideTransition'), toggleSlideNumbers: noop('toggleSlideNumbers'),
    openPreferences: noop('openPreferences'), openShortcuts: noop('openShortcuts'), openMenuSearch: noop('openMenuSearch'),
    printDeck: noop('printDeck'), makeCopy: noop('makeCopy'), trashDeck: noop('trashDeck'), openTemplateGallery: noop('openTemplateGallery'),
    openMediaDialog: noop('openMediaDialog'), openLink: noop('openLink'), canTrash: true,
    openDestination: noop('openDestination'), openShareChat: noop('openShareChat'), openSheetChartDialog: noop('openSheetChartDialog'),
    openImport: noop('openImport'),
  };
  return { ctx: { ...base, ...overrides }, calls };
}

const menuById = (ctx, id) => buildSlideMenus(ctx, buildSlideCommands(ctx)).find(menu => menu.id === id);
const labels = items => items.filter(item => item.type === 'command').map(item => item.command.label);
const submenu = (menu, id) => menu.items.find(item => item.id === id);

test('menu bar follows Google order and becomes File/Edit/View/Tools/Help in view-only mode', () => {
  const { ctx } = context();
  const commands = buildSlideCommands(ctx);
  const ids = commands.map(command => command.id);
  assert.equal(new Set(ids).size, ids.length);
  const menus = buildSlideMenus(ctx, commands);
  assert.deepEqual(menus.map(menu => menu.id), ['file', 'edit', 'view', 'insert', 'format', 'slide', 'arrange', 'tools', 'help']);
  const flat = flattenMenuCommands(menus);
  assert.ok(flat.length > 30);
  for (const entry of flat) assert.ok(entry.command, 'menu command exists');
  const readOnly = context({ canEdit: false, canEditCapability: false, mode: 'viewing' }).ctx;
  const viewOnlyMenus = buildSlideMenus(readOnly, buildSlideCommands(readOnly));
  assert.deepEqual(viewOnlyMenus.map(menu => menu.id), ['file', 'edit', 'view', 'tools', 'help']);
});

test('menus keep only backed Google items and drop invalid/extraneous placement', () => {
  const { ctx } = context();
  const menus = buildSlideMenus(ctx, buildSlideCommands(ctx));
  const file = menus.find(menu => menu.id === 'file');
  const edit = menus.find(menu => menu.id === 'edit');
  const view = menus.find(menu => menu.id === 'view');
  const insert = menus.find(menu => menu.id === 'insert');
  const format = menus.find(menu => menu.id === 'format');
  const slide = menus.find(menu => menu.id === 'slide');
  const arrange = menus.find(menu => menu.id === 'arrange');
  const tools = menus.find(menu => menu.id === 'tools');
  const help = menus.find(menu => menu.id === 'help');

  assert.deepEqual(labels(file.items), ['Open…', 'Import from Files…', 'Make a copy', 'Share', 'Rename…', 'Move', 'Add a shortcut to Drive', 'Move to bin', 'Print']);
  assert.equal(flatMenuHas(file, 'file.shareChat'), false);
  assert.deepEqual(labels(submenu(file, 'file.download').items), ['Microsoft PowerPoint (.pptx)', 'OpenDocument Presentation (.odp)', 'PDF Document (.pdf)', 'JPEG image (.jpg)', 'PNG image (.png)', 'Scalable Vector Graphics (.svg)', 'Plain Text (.txt)']);
  assert.deepEqual(labels(submenu(file, 'file.newMenu').items), ['Blank presentation', 'From template gallery']);
  assert.deepEqual(labels(edit.items), ['Undo', 'Redo', 'Cut', 'Copy', 'Paste', 'Delete', 'Select all']);
  assert.equal(labels(edit.items).includes('Duplicate'), false);
  assert.equal(flatMenuHas(file, 'file.comments'), false);
  assert.equal(flatMenuHas(file, 'file.download.html'), false);
  assert.equal(flatMenuHas(file, 'file.moveToBin'), true);

  assert.equal(flatMenuHas(view, 'view.present'), false);
  assert.equal(flatMenuHas(view, 'view.presenter'), false);
  assert.equal(flatMenuHas(view, 'view.inspector'), false);
  assert.deepEqual(labels(submenu(view, 'view.mode').items), ['Editing', 'Commenting', 'Viewing']);
  assert.deepEqual(labels(submenu(view, 'view.commentsMenu').items), ['Show all comments', 'Hide comments']);
  assert.equal(flatMenuHas(view, 'view.notes'), true);
  assert.equal(flatMenuHas(view, 'view.filmstrip'), true);

  assert.equal(flatMenuHas(insert, 'insert.imageUpload'), true);
  assert.equal(flatMenuHas(insert, 'insert.imageFiles'), true);
  assert.equal(flatMenuHas(insert, 'insert.tableDialog'), true);
  assert.equal(flatMenuHas(insert, 'insert.slideNumbers'), true);
  assert.equal(flatMenuHas(insert, 'insert.animation'), true);
  assert.equal(flatMenuHas(insert, 'insert.diagram'), false);
  assert.equal(flatMenuHas(insert, 'insert.video'), true);
  assert.equal(flatMenuHas(insert, 'insert.audio'), true);
  assert.equal(flatMenuHas(insert, 'insert.line'), true);
  assert.equal(flatMenuHas(insert, 'insert.arrow'), true);
  assert.equal(flatMenuHas(insert, 'insert.elbow'), true);
  assert.equal(flatMenuHas(insert, 'insert.curved'), true);
  assert.equal(flatMenuHas(insert, 'insert.link'), true);
  assert.equal(flatMenuHas(insert, 'insert.templates'), false);
  assert.deepEqual(labels(submenu(insert, 'insert.chart').items), ['Column chart', 'Bar chart', 'Line chart', 'Pie chart', 'From Sheets']);
  assert.equal(labels(submenu(insert, 'insert.shape').items).includes('Line'), false);
  assert.equal(labels(submenu(insert, 'insert.shape').items).includes('Cloud'), true);
  assert.equal(flatMenuHas(insert, 'insert.line'), true);

  assert.equal(flatMenuHas(format, 'format.theme.dark'), false);
  assert.equal(flatMenuHas(format, 'format.options'), true);
  assert.equal(flatMenuHas(format, 'format.tableOptions'), true);
  assert.equal(labels(submenu(format, 'format.alignMenu').items).includes('Align center'), true);
  assert.equal(labels(submenu(format, 'format.alignMenu').items).includes('Align centre'), false);
  const textMenu = submenu(format, 'format.textMenu');
  assert.equal(labels(textMenu.items).includes('Superscript'), true);
  assert.equal(labels(textMenu.items).includes('Subscript'), true);
  assert.equal(flatMenuHas(format, 'format.autofit.shrink'), true);
  assert.equal(flatMenuHas(format, 'format.autofit.resize'), true);
  assert.equal(flatMenuHas(format, 'format.bulletStyle.square'), true);
  assert.equal(flatMenuHas(format, 'format.numberStyle.upperRoman'), true);

  assert.deepEqual(labels(slide.items), ['New slide', 'Duplicate slide', 'Delete slide', 'Change background', 'Change layout', 'Change theme', 'Transition', 'Skip slide']);
  assert.deepEqual(labels(submenu(slide, 'slide.moveMenu').items), ['Move slide up', 'Move slide down', 'Move slide to beginning', 'Move slide to end']);
  assert.equal(flatMenuHas(slide, 'slide.hidden') && labels(slide.items).includes('Skip slide'), true);
  assert.equal(labels(slide.items).includes('Hide slide'), false);
  assert.equal(labels(slide.items).includes('Slide numbers'), false);
  assert.equal(labels(slide.items).includes('Apply background to all slides'), false);
  assert.equal(labels(slide.items).includes('Apply transition to all slides'), false);

  assert.deepEqual(Object.keys(Object.fromEntries(arrange.items.map(item => [item.id, item]))), ['arrange.orderMenu', 'arrange.alignMenu', 'arrange.distributeMenu', 'arrange.centerMenu', 'arrange.rotateMenu', 'arrange.groupMenu']);
  assert.equal(flatMenuHas(arrange, 'arrange.center.horizontal'), true);
  assert.equal(flatMenuHas(arrange, 'arrange.center.vertical'), true);
  assert.deepEqual(labels(tools.items), ['Preferences']);
  assert.equal(labels(tools.items).includes('Comments'), false);
  assert.equal(labels(tools.items).includes('Keyboard shortcuts'), false);
  assert.deepEqual(labels(help.items), ['Search the menus', 'Keyboard shortcuts']);
});

function flatMenuHas(menu, id) {
  const stack = [menu];
  while (stack.length) {
    const current = stack.pop();
    if (current.type === 'command') { if (current.command.id === id) return true; }
    if (Array.isArray(current.items)) stack.push(...current.items);
  }
  return false;
}

test('capability gating hides v2-only insert commands while keeping legacy elements available', () => {
  const legacy = context({ supportsV2: false }).ctx;
  const legacyCommands = new Map(buildSlideCommands(legacy).map(command => [command.id, command]));
  assert.equal(commandState(legacyCommands.get('insert.shape.star')).available, true);
  assert.equal(commandState(legacyCommands.get('insert.shape.heart')).available, false);
  assert.equal(commandState(legacyCommands.get('insert.shape.cloud')).available, false);
  assert.equal(commandState(legacyCommands.get('insert.tableDialog')).available, false);
  assert.equal(commandState(legacyCommands.get('insert.video')).available, false);
  assert.equal(commandState(legacyCommands.get('insert.audio')).available, false);
  assert.equal(commandState(legacyCommands.get('insert.chart.pie')).available, true);
  assert.equal(commandState(legacyCommands.get('insert.chart.horizontalBar')).available, false);
  const current = context().ctx;
  const currentCommands = new Map(buildSlideCommands(current).map(command => [command.id, command]));
  assert.equal(commandState(currentCommands.get('insert.shape.heart')).available, true);
  assert.equal(commandState(currentCommands.get('insert.shape.cloud')).available, true);
  assert.equal(commandState(currentCommands.get('insert.tableDialog')).available, true);
  assert.equal(commandState(currentCommands.get('insert.video')).available, true);
  assert.equal(commandState(currentCommands.get('insert.audio')).available, true);
  assert.equal(commandState(currentCommands.get('insert.chart.horizontalBar')).available, true);
});

test('menus hide empty capability-gated submenus when history or comments are unavailable', () => {
  const limited = context({ canHistory: false, canComment: false }).ctx;
  const commands = buildSlideCommands(limited);
  const menus = buildSlideMenus(limited, commands);
  const file = menus.find(menu => menu.id === 'file');
  const view = menus.find(menu => menu.id === 'view');
  assert.equal(submenu(file, 'file.versionHistory'), undefined);
  assert.equal(flatMenuHas(file, 'file.history'), false);
  assert.equal(submenu(view, 'view.commentsMenu'), undefined);
  const limitedCommands = new Map(commands.map(command => [command.id, command]));
  assert.equal(commandState(limitedCommands.get('file.history')).available, false);
  assert.equal(commandState(limitedCommands.get('view.comments.show')).available, false);
});

test('commands run real context actions and respect selection and read-only reasons', () => {
  const { ctx, calls } = context();
  const commands = new Map(buildSlideCommands(ctx).map(command => [command.id, command]));
  assert.equal(commandState(commands.get('edit.copy')).disabled, true);
  assert.equal(commandState(commands.get('edit.delete')).disabled, true);
  assert.ok(commandState(commands.get('edit.delete')).reason.length > 0);
  commands.get('edit.duplicate').execute();
  assert.deepEqual(calls.pop(), ['duplicateSelection']);
  commands.get('slide.new').execute();
  assert.deepEqual(calls.pop(), ['addSlide']);
  commands.get('slide.newLayout.two-column').execute();
  assert.deepEqual(calls.pop(), ['addSlide', 'two-column']);
  commands.get('slide.transition.fade').execute();
  assert.deepEqual(calls.pop(), ['setSlideTransition', 'fade']);
  commands.get('file.download.pdf').execute();
  assert.deepEqual(calls.pop(), ['exportDeck', 'pdf']);
  for (const format of ['pptx', 'odp', 'jpeg', 'png', 'svg', 'txt']) {
    commands.get('file.download.' + format).execute();
    assert.deepEqual(calls.pop(), ['exportDeck', format]);
  }
  commands.get('file.print').execute();
  assert.deepEqual(calls.pop(), ['printDeck']);
  commands.get('file.makeCopy').execute();
  assert.deepEqual(calls.pop(), ['makeCopy']);
  commands.get('file.import').execute();
  assert.deepEqual(calls.pop(), ['openImport']);
  commands.get('file.move').execute();
  assert.deepEqual(calls.pop(), ['openDestination', 'move']);
  commands.get('file.shortcut').execute();
  assert.deepEqual(calls.pop(), ['openDestination', 'shortcut']);
  commands.get('insert.chart.sheets').execute();
  assert.deepEqual(calls.pop(), ['openSheetChartDialog']);
  commands.get('file.moveToBin').execute();
  assert.deepEqual(calls.pop(), ['trashDeck']);
  commands.get('file.newTemplate').execute();
  assert.deepEqual(calls.pop(), ['openTemplateGallery']);
  commands.get('insert.shape.heart').execute();
  assert.deepEqual(calls.pop(), ['insertElement', 'shape', { shape: 'heart' }]);
  commands.get('insert.shape.cloud').execute();
  assert.deepEqual(calls.pop(), ['insertElement', 'shape', { shape: 'rect', shapeVariant: 'cloud' }]);
  commands.get('insert.line').execute();
  assert.deepEqual(calls.pop(), ['insertElement', 'shape', { shape: 'line' }]);
  commands.get('insert.arrow').execute();
  assert.deepEqual(calls.pop(), ['insertElement', 'shape', { shape: 'line', endArrow: 'triangle' }]);
  commands.get('insert.elbow').execute();
  assert.deepEqual(calls.pop(), ['insertElement', 'shape', { shape: 'line', linePath: 'elbow', endArrow: 'triangle' }]);
  commands.get('insert.curved').execute();
  assert.deepEqual(calls.pop(), ['insertElement', 'shape', { shape: 'line', linePath: 'curved', endArrow: 'triangle' }]);
  commands.get('insert.video').execute();
  assert.deepEqual(calls.pop(), ['openMediaDialog', 'video']);
  commands.get('insert.audio').execute();
  assert.deepEqual(calls.pop(), ['openMediaDialog', 'audio']);
  commands.get('insert.link').execute();
  assert.deepEqual(calls.pop(), ['openLink']);
  commands.get('insert.tableDialog').execute();
  assert.deepEqual(calls.pop(), ['openTableDialog']);
  commands.get('view.zoom.100').execute();
  assert.deepEqual(calls.pop(), ['setZoom', 100]);
  commands.get('slide.theme').execute();
  assert.deepEqual(calls.pop(), ['openContextPanel', 'theme']);
  commands.get('slide.hidden').execute();
  assert.deepEqual(calls.pop(), ['toggleHidden']);
  commands.get('slide.moveFirst').execute();
  assert.deepEqual(calls.pop(), ['moveSlideToEdge', 'start']);
  commands.get('arrange.center.horizontal').execute();
  assert.deepEqual(calls.pop(), ['centerElements', 'horizontal']);
  assert.equal(SLIDE_EXPORTS.some(([format]) => format === 'pdf'), true);
  for (const format of ['pptx', 'odp', 'jpeg', 'png', 'svg', 'txt']) assert.equal(SLIDE_EXPORTS.some(([row]) => row === format), true);
  assert.equal(SLIDE_EXPORTS.some(([format]) => format === 'html'), false);
  assert.equal(SLIDE_VISIONARY_EXPORTS.some(([format]) => format === 'html'), true);
  assert.equal(SLIDE_ZOOMS.includes('fit'), true);
  assert.deepEqual(SLIDE_INSERT_CHART_IDS, ['bar', 'horizontalBar', 'line', 'pie']);
  const readOnly = context({ canEdit: false, canEditCapability: false, canUndo: false }).ctx;
  const readOnlyCommands = new Map(buildSlideCommands(readOnly).map(command => [command.id, command]));
  assert.equal(commandState(readOnlyCommands.get('edit.undo')).disabled, true);
  assert.equal(commandState(readOnlyCommands.get('slide.new')).disabled, true);
  assert.equal(commandState(readOnlyCommands.get('file.move')).disabled, true);
  assert.equal(commandState(readOnlyCommands.get('file.import')).available, true, 'importing a new deck is not gated by edit access');
  assert.equal(commandState(readOnlyCommands.get('file.import')).disabled, false);
  assert.match(commandState(readOnlyCommands.get('insert.text')).reason, /view this presentation/i);
});

test('Share in Chat stays hidden unless available and executes the local conversation dialog', () => {
  const hidden = context().ctx;
  assert.equal(flatMenuHas(menuById(hidden, 'file'), 'file.shareChat'), false);
  const { ctx, calls } = context({ canShareChat: true });
  const file = menuById(ctx, 'file');
  assert.equal(flatMenuHas(file, 'file.shareChat'), true);
  const commands = new Map(buildSlideCommands(ctx).map(command => [command.id, command]));
  assert.equal(commandState(commands.get('file.shareChat')).available, true);
  commands.get('file.shareChat').execute();
  assert.deepEqual(calls.pop(), ['openShareChat']);
});

test('selection formatting commands toggle state and shortkeys map to expected commands', () => {
  const selected = { id: 'e1', type: 'text', weight: 700, italic: true, align: 'center', list: 'bullet' };
  const { ctx, calls } = context({ selected });
  const commands = new Map(buildSlideCommands(ctx).map(command => [command.id, command]));
  assert.equal(commandState(commands.get('format.bold')).active, true);
  assert.equal(commandState(commands.get('format.italic')).active, true);
  assert.equal(commandState(commands.get('format.align.center')).active, true);
  assert.equal(commandState(commands.get('format.list.bullet')).active, true);
  commands.get('format.strike').execute();
  assert.deepEqual(calls.pop(), ['toggleStrike']);
  commands.get('format.align.right').execute();
  assert.deepEqual(calls.pop(), ['updateSelected', { align: 'right' }]);
  const shapeOnly = context({ selected: { id: 's', type: 'shape' } }).ctx;
  const shapeCommands = new Map(buildSlideCommands(shapeOnly).map(command => [command.id, command]));
  assert.equal(commandState(shapeCommands.get('format.bold')).disabled, true);
  assert.equal(commandState(shapeCommands.get('format.options')).disabled, false);
  const event = (key, extras = {}) => ({ key, code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...extras });
  assert.equal(matchesShortcut(event('d', { ctrlKey: true }), 'Mod+D'), true);
  assert.equal(matchesShortcut(event('z', { ctrlKey: true, shiftKey: true }), 'Mod+Z'), false);
  assert.equal(matchesShortcut(event('/', { altKey: true }), 'Alt+/'), true);
  assert.equal(matchesShortcut(event('7', { ctrlKey: true, shiftKey: true, code: 'Digit7' }), 'Mod+Shift+7'), true);
  const menus = buildSlideMenus(ctx, [...commands.values()]);
  const results = searchMenuCommands(menus, 'skip slide');
  assert.ok(results.some(entry => entry.command.id === 'slide.hidden'));
  const motion = searchMenuCommands(menus, 'motion');
  assert.ok(motion.some(entry => entry.command.id === 'view.motion'));
});

test('multi-selection commands gate grouping, distribution, centering and select all on selection count', () => {
  const none = context().ctx;
  const noneCommands = new Map(buildSlideCommands(none).map(command => [command.id, command]));
  assert.equal(commandState(noneCommands.get('arrange.group')).disabled, true);
  assert.equal(commandState(noneCommands.get('arrange.distribute.horizontal')).disabled, true);
  assert.equal(commandState(noneCommands.get('arrange.ungroup')).disabled, true);
  assert.equal(commandState(noneCommands.get('edit.selectAll')).disabled, false);
  const { ctx, calls } = context({ selectedCount: 3, canUngroup: true, selected: { id: 'e1', type: 'shape' } });
  const commands = new Map(buildSlideCommands(ctx).map(command => [command.id, command]));
  assert.equal(commandState(commands.get('arrange.distribute.horizontal')).disabled, false);
  assert.equal(commandState(commands.get('arrange.group')).disabled, false);
  assert.equal(commandState(commands.get('arrange.ungroup')).disabled, false);
  commands.get('arrange.distribute.vertical').execute();
  assert.deepEqual(calls.pop(), ['distributeElements', 'vertical']);
  commands.get('arrange.center.vertical').execute();
  assert.deepEqual(calls.pop(), ['centerElements', 'vertical']);
  commands.get('arrange.group').execute();
  assert.deepEqual(calls.pop(), ['groupSelection']);
  commands.get('arrange.ungroup').execute();
  assert.deepEqual(calls.pop(), ['ungroupSelection']);
  commands.get('edit.selectAll').execute();
  assert.deepEqual(calls.pop(), ['selectAllElements']);
  const menus = buildSlideMenus(ctx, [...commands.values()]);
  const search = searchMenuCommands(menus, 'center on page');
  assert.ok(search.some(entry => entry.command.id === 'arrange.center.horizontal'));
});

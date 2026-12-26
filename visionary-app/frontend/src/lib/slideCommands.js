// Central command registry for Visionary Slides. Menus, toolbar, context
// menus, keyboard shortcuts and menu search all read this one source.
// Google parity keeps only real backed capabilities in the menus.
import {
  CHART_TYPE_OPTIONS, LEGACY_CHART_TYPES, LEGACY_SHAPES, SLIDE_AUTOFIT_OPTIONS, SLIDE_BULLET_STYLES, SLIDE_LAYOUTS, SLIDE_NUMBER_STYLES,
  SLIDE_SHAPE_OPTIONS, SLIDE_TRANSITIONS, normalizeAutofit, normalizeBaseline, normalizeListStyle,
} from './slideFormat.js';

function buildCommand(id, label, icon, shortcut, extras = {}) {
  return {
    id, label, icon, shortcut: shortcut || '', alternateShortcut: extras.alternateShortcut || '',
    keywords: extras.keywords || '',
    toggle: extras.toggle === true || extras.active !== undefined,
    isAvailable: typeof extras.available === 'function' ? extras.available : () => extras.available !== false,
    isActive: typeof extras.active === 'function' ? extras.active : () => extras.active === true,
    isDisabled: typeof extras.disabled === 'function' ? extras.disabled : () => Boolean(extras.disabled),
    disabledReason: typeof extras.reason === 'function' ? extras.reason : () => extras.reason || '',
    execute: typeof extras.execute === 'function' ? extras.execute : () => {},
  };
}

// Google's Download submenu keeps its native document formats. Visionary's
// extra developer/export formats live in a clearly Visionary overflow instead.
export const SLIDE_EXPORTS = [
  ['pptx', 'Microsoft PowerPoint (.pptx)', 'Presentation'],
  ['odp', 'OpenDocument Presentation (.odp)', 'FileText'],
  ['pdf', 'PDF Document (.pdf)', 'Printer'],
  ['jpeg', 'JPEG image (.jpg)', 'Image'],
  ['png', 'PNG image (.png)', 'Image'],
  ['svg', 'Scalable Vector Graphics (.svg)', 'Image'],
  ['txt', 'Plain Text (.txt)', 'FileText'],
];
export const SLIDE_VISIONARY_EXPORTS = [
  ['html', 'HTML presentation (.html)', 'Code'],
  ['md', 'Speaker notes and outline (.md)', 'FileText'],
  ['json', 'Slides JSON (.json)', 'FileText'],
];
export const SLIDE_ZOOMS = ['fit', 50, 75, 100, 125, 150];
export const SLIDE_ZOOM_LABELS = { fit: 'Fit', 50: '50%', 75: '75%', 100: '100%', 125: '125%', 150: '150%' };
export const SLIDE_INSERT_CHART_IDS = ['bar', 'horizontalBar', 'line', 'pie'];
export const SLIDE_LINE_COMMANDS = [
  ['insert.line', 'Line', 'Minus', { shape: 'line' }],
  ['insert.arrow', 'Arrow', 'MoveUp', { shape: 'line', endArrow: 'triangle' }],
  ['insert.elbow', 'Elbow connector', 'CornerUpRight', { shape: 'line', linePath: 'elbow', endArrow: 'triangle' }],
  ['insert.curved', 'Curved connector', 'GitCompare', { shape: 'line', linePath: 'curved', endArrow: 'triangle' }],
];

export function buildSlideCommands(ctx) {
  const commands = [];
  const add = (id, label, icon, shortcut, extras) => { commands.push(buildCommand(id, label, icon, shortcut, extras)); };
  const canEdit = () => ctx.canEdit === true;
  const hasSelection = () => Boolean(ctx.selected);
  const hasText = () => Boolean(ctx.selected && (ctx.selected.type === 'text' || (ctx.selected.type === 'shape' && ctx.selected.text !== undefined) || ctx.selected.type === 'table'));
  const selectionReason = () => ctx.selected ? ctx.t('You can view this presentation but not edit it.') : ctx.t('Select an object on the slide first.');
  const editReason = () => ctx.canEdit === false ? ctx.t('You can view this presentation but not edit it.') : selectionReason();
  const editSelection = () => !canEdit() || !hasSelection();
  const textSelection = () => !canEdit() || !hasText();
  const requireSlide = () => !canEdit() || !ctx.activeSlide;

  // ---------- File ----------
  add('file.newBlank', 'Blank presentation', 'FilePlus', '', { keywords: 'new create presentation', disabled: () => !canEdit(), reason: () => ctx.t('You can view this presentation but not edit it.'), execute: ctx.newPresentation });
  add('file.newTemplate', 'From template gallery', 'LayoutTemplate', '', { keywords: 'new template design gallery', disabled: () => !canEdit(), reason: () => ctx.t('You can view this presentation but not edit it.'), execute: () => ctx.openTemplateGallery?.() });
  add('file.open', 'Open…', 'FolderOpen', 'Mod+O', { keywords: 'browse presentations home library', execute: ctx.goBack });
  add('file.import', 'Import from Files…', 'Upload', '', { keywords: 'import pptx odp powerpoint opendocument presentation file upload', execute: () => ctx.openImport?.() });
  add('file.makeCopy', 'Make a copy', 'Copy', '', { available: () => ctx.canMakeCopy !== false, keywords: 'duplicate presentation clone', execute: () => ctx.makeCopy?.() });
  add('file.share', 'Share', 'Share2', '', { available: () => ctx.canShare !== false, keywords: 'people access link', execute: ctx.openShare });
  add('file.shareChat', 'Share in Chat', 'MessageSquare', '', { available: () => ctx.canShareChat === true, keywords: 'chat messages send conversation', execute: () => ctx.openShareChat?.() });
  add('file.rename', 'Rename…', 'Pencil', '', { disabled: () => !canEdit(), reason: () => ctx.t('You can view this presentation but not edit it.'), execute: ctx.renameDeck });
  add('file.move', 'Move', 'FolderInput', '', { available: () => ctx.canMove !== false, disabled: () => !canEdit(), reason: () => ctx.t('You can view this presentation but not edit it.'), keywords: 'move folder drive destination', execute: () => ctx.openDestination?.('move') });
  add('file.shortcut', 'Add a shortcut to Drive', 'CornerUpRight', '', { available: () => ctx.canMove !== false, disabled: () => !canEdit(), reason: () => ctx.t('You can view this presentation but not edit it.'), keywords: 'shortcut folder drive link', execute: () => ctx.openDestination?.('shortcut') });
  add('file.moveToBin', 'Move to bin', 'Trash2', '', { available: () => ctx.canTrash === true, disabled: () => !canEdit(), reason: () => ctx.t('You can view this presentation but not edit it.'), keywords: 'trash delete remove', execute: () => ctx.trashDeck?.() });
  add('file.history', 'See version history', 'History', 'Mod+Alt+Shift+H', { available: () => ctx.canHistory !== false, keywords: 'revisions versions', execute: () => ctx.openHistory() });
  for (const [format, label, icon] of SLIDE_EXPORTS) {
    add('file.download.' + format, label, icon, '', { keywords: 'export save download ' + format, execute: () => ctx.exportDeck(format) });
  }
  add('file.print', 'Print', 'Printer', 'Mod+P', { keywords: 'pdf paper print preview', execute: () => ctx.printDeck ? ctx.printDeck() : ctx.exportDeck('print') });

  // ---------- Edit ----------
  add('edit.undo', 'Undo', 'Undo2', 'Mod+Z', { disabled: () => !canEdit() || !ctx.canUndo, execute: ctx.undo });
  add('edit.redo', 'Redo', 'Redo2', 'Mod+Y', { alternateShortcut: 'Mod+Shift+Z', disabled: () => !canEdit() || !ctx.canRedo, execute: ctx.redo });
  add('edit.cut', 'Cut', 'Scissors', 'Mod+X', { disabled: editSelection, reason: editReason, execute: ctx.cutSelection });
  add('edit.copy', 'Copy', 'Copy', 'Mod+C', { disabled: () => !hasSelection(), reason: editReason, execute: ctx.copySelection });
  add('edit.paste', 'Paste', 'ClipboardPaste', 'Mod+V', { disabled: () => !canEdit() || !ctx.clipboardHas, reason: () => ctx.t('Copy a slide object first.'), execute: ctx.pasteClipboard });
  add('edit.delete', 'Delete', 'Trash2', 'Delete', { alternateShortcut: 'Backspace', disabled: editSelection, reason: editReason, execute: ctx.deleteSelection });
  add('edit.selectAll', 'Select all', 'SquareDashedMousePointer', 'Mod+A', { disabled: () => !ctx.activeSlide?.elements?.length, keywords: 'everything objects slide', execute: ctx.selectAllElements });

  // Duplicate is a slide/object context and slide-menu action in Google Slides.
  add('edit.duplicate', 'Duplicate', 'Copy', 'Mod+D', { disabled: () => !canEdit() || (!ctx.selected && !ctx.activeSlide), keywords: 'clone object slide duplicate', execute: ctx.duplicateSelection });

  // ---------- View ----------
  add('view.mode.editing', 'Editing', 'Pencil', '', { available: () => ctx.canEditCapability !== false, active: () => ctx.mode !== 'commenting' && ctx.mode !== 'viewing', execute: () => ctx.setMode('editing') });
  add('view.mode.commenting', 'Commenting', 'MessageSquare', '', { available: () => ctx.canEditCapability !== false && ctx.canComment !== false, active: () => ctx.mode === 'commenting', execute: () => ctx.setMode('commenting') });
  add('view.mode.viewing', 'Viewing', 'Eye', '', { available: () => true, active: () => ctx.mode === 'viewing' || ctx.canEditCapability === false, execute: () => ctx.setMode('viewing') });
  add('view.motion', 'Motion', 'Play', '', { available: () => ctx.canEdit === true, keywords: 'animation transition panel', execute: () => ctx.openContextPanel('motion') });
  add('view.comments.show', 'Show all comments', 'MessageSquare', 'Mod+Alt+M', { available: () => ctx.canComment !== false, active: () => ctx.panel === 'comments', keywords: 'comments panel', execute: () => ctx.openComments() });
  add('view.comments.hide', 'Hide comments', 'MessageSquareOff', '', { available: () => ctx.panel === 'comments', execute: () => ctx.closeComments() });
  add('view.filmstrip', 'Show filmstrip', 'LayoutTemplate', '', { toggle: true, active: () => ctx.railVisible, keywords: 'slide rail thumbnails strip', execute: ctx.toggleRail });
  add('view.notes', 'Show speaker notes', 'FileText', 'Mod+Alt+Shift+S', { toggle: true, active: () => ctx.showNotesEditor, keywords: 'notes panel', execute: ctx.toggleNotesEditor });
  add('view.fullScreen', 'Full screen', 'Maximize2', 'Ctrl+Shift+F', { toggle: true, active: () => ctx.fullScreen, keywords: 'hide menus compact', execute: ctx.toggleFullScreen });
  for (const zoom of SLIDE_ZOOMS) {
    add('view.zoom.' + zoom, SLIDE_ZOOM_LABELS[zoom], zoom === ctx.zoom ? 'Check' : 'ZoomIn', '', {
      active: () => String(ctx.zoom) === String(zoom), execute: () => ctx.setZoom(zoom),
    });
  }

  // ---------- Insert ----------
  add('insert.text', 'Text box', 'Type', '', { disabled: requireSlide, reason: editReason, keywords: 'textbox label', execute: () => ctx.insertElement('text') });
  add('insert.link', 'Link', 'Link', 'Mod+K', { disabled: editSelection, reason: editReason, keywords: 'hyperlink url', execute: () => ctx.openLink?.() });
  for (const [id, label, icon, patch] of SLIDE_LINE_COMMANDS) {
    add(id, label, icon, '', { disabled: requireSlide, reason: editReason, keywords: 'rule connector line arrow ' + id, execute: () => ctx.insertElement('shape', patch) });
  }
  for (const shape of SLIDE_SHAPE_OPTIONS) {
    if (shape.id === 'line') continue;
    const needsV2 = !LEGACY_SHAPES.includes(shape.id) || Boolean(shape.base);
    add('insert.shape.' + shape.id, shape.label, 'Shapes', '', {
      available: () => !needsV2 || ctx.supportsV2 !== false,
      disabled: requireSlide, reason: editReason, keywords: 'draw ' + shape.id,
      execute: () => ctx.insertElement('shape', shape.base ? { shape: shape.base, shapeVariant: shape.id } : { shape: shape.id }),
    });
  }
  add('insert.imageUpload', 'Upload from computer', 'Upload', '', { disabled: requireSlide, reason: editReason, keywords: 'device picture photo file', execute: () => ctx.uploadImage('new') });
  add('insert.imageFiles', 'Choose from Files', 'Image', '', { disabled: requireSlide, reason: editReason, keywords: 'workspace files picture photo gallery', execute: () => ctx.openImagePicker('new') });
  add('insert.tableDialog', 'Table', 'Table2', '', {
    available: () => ctx.supportsV2 !== false, disabled: requireSlide, reason: editReason, keywords: 'grid cells rows columns insert table',
    execute: ctx.openTableDialog,
  });
  for (const chart of CHART_TYPE_OPTIONS.filter(row => SLIDE_INSERT_CHART_IDS.includes(row.id))) {
    add('insert.chart.' + chart.id, chart.label, 'BarChart3', '', {
      available: () => !LEGACY_CHART_TYPES.includes(chart.id) ? ctx.supportsV2 !== false : true,
      disabled: requireSlide, reason: editReason, keywords: 'graph data ' + chart.id, execute: () => ctx.insertElement('chart', { chartType: chart.id }),
    });
  }
  add('insert.chart.sheets', 'From Sheets', 'BarChart3', '', {
    available: () => ctx.canInsertSheetChart !== false, disabled: requireSlide, reason: editReason, keywords: 'linked chart spreadsheet sheets data',
    execute: () => ctx.openSheetChartDialog?.(),
  });
  add('insert.video', 'Video', 'MonitorPlay', '', {
    available: () => ctx.supportsV2 !== false, disabled: requireSlide, reason: editReason, keywords: 'movie youtube vimeo embed media video url',
    execute: () => ctx.openMediaDialog?.('video'),
  });
  add('insert.audio', 'Audio', 'Play', '', {
    available: () => ctx.supportsV2 !== false, disabled: requireSlide, reason: editReason, keywords: 'sound music mp3 embed media audio url',
    execute: () => ctx.openMediaDialog?.('audio'),
  });
  add('insert.animation', 'Animation', 'Play', '', { disabled: requireSlide, reason: editReason, keywords: 'object animation motion', execute: () => ctx.openContextPanel('motion') });
  add('insert.slideNumbers', 'Slide numbers', 'Hash', '', { disabled: requireSlide, reason: editReason, keywords: 'numbering page number footer', execute: ctx.openSlideNumbers });
  add('insert.comment', 'Comment', 'MessageSquarePlus', 'Mod+Alt+M', {
    available: () => ctx.canComment !== false, disabled: requireSlide, reason: editReason, keywords: 'note review add comment', execute: () => ctx.openComments(),
  });

  // ---------- Format ----------
  add('format.bold', 'Bold', 'Bold', 'Mod+B', { disabled: textSelection, reason: editReason, toggle: true, active: () => (ctx.selected?.weight || 500) >= 650, execute: ctx.toggleBold });
  add('format.italic', 'Italic', 'Italic', 'Mod+I', { disabled: textSelection, reason: editReason, toggle: true, active: () => Boolean(ctx.selected?.italic), execute: ctx.toggleItalic });
  add('format.underline', 'Underline', 'Underline', 'Mod+U', { disabled: textSelection, reason: editReason, toggle: true, active: () => Boolean(ctx.selected?.underline), execute: ctx.toggleUnderline });
  add('format.strike', 'Strikethrough', 'Strikethrough', 'Alt+Shift+5', { alternateShortcut: 'Mod+Shift+X', disabled: textSelection, reason: editReason, toggle: true, active: () => Boolean(ctx.selected?.strike), execute: ctx.toggleStrike });
  add('format.superscript', 'Superscript', 'Superscript', 'Mod+.', { disabled: textSelection, reason: editReason, toggle: true, active: () => normalizeBaseline(ctx.selected?.baseline) === 'super', keywords: 'exponent raise', execute: () => ctx.updateSelected({ baseline: normalizeBaseline(ctx.selected?.baseline) === 'super' ? 'normal' : 'super' }) });
  add('format.subscript', 'Subscript', 'Subscript', 'Mod+,', { disabled: textSelection, reason: editReason, toggle: true, active: () => normalizeBaseline(ctx.selected?.baseline) === 'sub', keywords: 'index lower', execute: () => ctx.updateSelected({ baseline: normalizeBaseline(ctx.selected?.baseline) === 'sub' ? 'normal' : 'sub' }) });
  add('format.size.increase', 'Increase font size', 'Plus', 'Mod+Shift+.', { disabled: textSelection, reason: editReason, execute: () => ctx.stepFontSize(4) });
  add('format.size.decrease', 'Decrease font size', 'Minus', 'Mod+Shift+,', { disabled: textSelection, reason: editReason, execute: () => ctx.stepFontSize(-4) });
  add('format.align.left', 'Align left', 'AlignLeft', 'Mod+Shift+L', { disabled: textSelection, reason: editReason, toggle: true, active: () => (ctx.selected?.align || 'left') === 'left', execute: () => ctx.updateSelected({ align: 'left' }) });
  add('format.align.center', 'Align center', 'AlignCenter', 'Mod+Shift+E', { disabled: textSelection, reason: editReason, toggle: true, active: () => ctx.selected?.align === 'center', execute: () => ctx.updateSelected({ align: 'center' }) });
  add('format.align.right', 'Align right', 'AlignRight', 'Mod+Shift+R', { disabled: textSelection, reason: editReason, toggle: true, active: () => ctx.selected?.align === 'right', execute: () => ctx.updateSelected({ align: 'right' }) });
  for (const height of [1, 1.15, 1.5, 2]) {
    add('format.lineHeight.' + height, String(height), 'AlignJustify', '', {
      disabled: textSelection, reason: editReason, toggle: true, active: () => (ctx.selected?.lineHeight || 1.25) === height,
      execute: () => ctx.updateSelected({ lineHeight: height }),
    });
  }
  for (const list of [['none', 'None', 'Minus'], ['bullet', 'Bulleted list', 'List'], ['number', 'Numbered list', 'ListOrdered']]) {
    add('format.list.' + list[0], list[1], list[2], list[0] === 'bullet' ? 'Mod+Shift+8' : list[0] === 'number' ? 'Mod+Shift+7' : '', {
      disabled: () => textSelection() || ctx.selected?.type === 'table', reason: editReason, toggle: true,
      active: () => (ctx.selected?.list || 'none') === list[0], execute: () => ctx.updateSelected({ list: list[0] }),
    });
  }
  for (const style of SLIDE_BULLET_STYLES) {
    add('format.bulletStyle.' + style.id, style.label, 'List', '', {
      disabled: () => textSelection() || ctx.selected?.type === 'table', reason: editReason, toggle: true,
      active: () => ctx.selected?.list === 'bullet' && normalizeListStyle('bullet', ctx.selected?.listStyle) === style.id,
      keywords: 'bullets list marker ' + style.id, execute: () => ctx.updateSelected({ list: 'bullet', listStyle: style.id }),
    });
  }
  for (const style of SLIDE_NUMBER_STYLES) {
    add('format.numberStyle.' + style.id, style.label, 'ListOrdered', '', {
      disabled: () => textSelection() || ctx.selected?.type === 'table', reason: editReason, toggle: true,
      active: () => ctx.selected?.list === 'number' && normalizeListStyle('number', ctx.selected?.listStyle) === style.id,
      keywords: 'numbering list marker ' + style.id, execute: () => ctx.updateSelected({ list: 'number', listStyle: style.id }),
    });
  }
  for (const option of SLIDE_AUTOFIT_OPTIONS) {
    add('format.autofit.' + option.id, option.label, 'Type', '', {
      disabled: textSelection, reason: editReason, toggle: true, active: () => normalizeAutofit(ctx.selected?.autofit) === option.id,
      keywords: 'text fitting autofit overflow ' + option.id, execute: () => ctx.updateSelected({ autofit: option.id }),
    });
  }
  add('format.options', 'Format options', 'SlidersHorizontal', '', { keywords: 'size position rotation opacity text fitting sidebar', execute: () => ctx.openContextPanel('format') });
  add('format.tableOptions', 'Table options', 'Table2', '', {
    available: () => ctx.selected?.type === 'table', keywords: 'table rows columns cells sidebar',
    execute: () => ctx.openContextPanel('format'),
  });
  add('format.clear', 'Clear formatting', 'RemoveFormatting', 'Mod+\\', {
    disabled: textSelection, reason: editReason, keywords: 'reset styles',
    execute: () => ctx.updateSelected({ weight: 500, italic: false, underline: false, strike: false, highlight: undefined, list: 'none', listStyle: undefined, baseline: 'normal', letterSpacing: 0 }),
  });
  add('format.replaceImage', 'Replace image…', 'Image', '', {
    available: () => ctx.selected?.type === 'image' && !ctx.selected?.mediaKind, disabled: editSelection, reason: editReason, keywords: 'swap picture',
    execute: () => ctx.openImagePicker('replace'),
  });
  add('format.altText', 'Alt text', 'Image', 'Mod+Alt+Y', {
    available: () => ctx.selected?.type === 'image', disabled: editSelection, reason: editReason, keywords: 'accessibility description image',
    execute: () => ctx.openContextPanel('format'),
  });

  // ---------- Arrange ----------
  for (const [id, label, icon] of [['front', 'Bring to front', 'MoveUp'], ['forward', 'Bring forward', 'MoveUp'], ['backward', 'Send backward', 'MoveDown'], ['back', 'Send to back', 'MoveDown']]) {
    add('arrange.' + id, label, icon, '', { disabled: editSelection, reason: editReason, keywords: 'order layer z', execute: () => ctx.layerElement(id) });
  }
  for (const [id, label] of [['left', 'Left'], ['center', 'Center'], ['right', 'Right'], ['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']]) {
    add('arrange.align.' + id, label, 'AlignCenter', '', { disabled: editSelection, reason: editReason, keywords: 'position align ' + id, execute: () => ctx.alignElement(id) });
  }
  const selectedCount = () => Number(ctx.selectedCount || (ctx.selected ? 1 : 0));
  add('arrange.distribute.horizontal', 'Distribute horizontally', 'AlignJustify', '', { disabled: () => !canEdit() || selectedCount() < 3, reason: () => ctx.t('Select at least three objects.'), keywords: 'space evenly across', execute: () => ctx.distributeElements('horizontal') });
  add('arrange.distribute.vertical', 'Distribute vertically', 'AlignJustify', '', { disabled: () => !canEdit() || selectedCount() < 3, reason: () => ctx.t('Select at least three objects.'), keywords: 'space evenly down', execute: () => ctx.distributeElements('vertical') });
  add('arrange.center.horizontal', 'Horizontally', 'AlignCenter', '', { disabled: editSelection, reason: editReason, keywords: 'center on page horizontal slide', execute: () => ctx.centerElements('horizontal') });
  add('arrange.center.vertical', 'Vertically', 'AlignCenter', '', { disabled: editSelection, reason: editReason, keywords: 'center on page vertical slide', execute: () => ctx.centerElements('vertical') });
  add('arrange.rotateLeft', 'Rotate left 90°', 'RotateCcw', '', { disabled: editSelection, reason: editReason, execute: () => ctx.rotateElement(90) });
  add('arrange.rotateRight', 'Rotate right 90°', 'RotateCw', '', { disabled: editSelection, reason: editReason, execute: () => ctx.rotateElement(-90) });
  add('arrange.resetRotation', 'Reset rotation', 'RotateCcw', '', { disabled: editSelection, reason: editReason, execute: () => ctx.updateSelected({ rot: 0 }) });
  add('arrange.group', 'Group', 'Blocks', 'Mod+Alt+G', { disabled: () => !canEdit() || selectedCount() < 2, reason: () => ctx.t('Select at least two objects.'), keywords: 'combine objects', execute: ctx.groupSelection });
  add('arrange.ungroup', 'Ungroup', 'Layers', 'Mod+Alt+Shift+G', { disabled: () => !canEdit() || !ctx.canUngroup, reason: () => ctx.t('Select a grouped object.'), keywords: 'separate split group', execute: ctx.ungroupSelection });

  // ---------- Slide ----------
  add('slide.new', 'New slide', 'Plus', 'Mod+M', { disabled: () => !canEdit(), reason: editReason, execute: () => ctx.addSlide() });
  for (const layout of SLIDE_LAYOUTS) {
    add('slide.newLayout.' + layout.id, layout.label, 'LayoutTemplate', '', {
      disabled: () => !canEdit(), reason: editReason, keywords: 'new slide with layout', execute: () => ctx.addSlide(layout.id),
    });
  }
  add('slide.duplicate', 'Duplicate slide', 'Copy', '', { disabled: requireSlide, reason: editReason, execute: ctx.duplicateSlide });
  add('slide.delete', 'Delete slide', 'Trash2', '', { disabled: () => requireSlide() || (ctx.deck?.slides?.length || 0) <= 1, reason: () => (ctx.deck?.slides?.length || 0) <= 1 ? ctx.t('A deck needs at least one slide.') : editReason(), execute: ctx.deleteSlide });
  add('slide.background', 'Change background', 'Palette', '', { disabled: requireSlide, reason: editReason, keywords: 'background color', execute: () => ctx.openContextPanel('background') });
  add('slide.layout', 'Change layout', 'LayoutTemplate', '', { disabled: requireSlide, reason: editReason, keywords: 'layout slide', execute: () => ctx.setLayoutDialog('change') });
  add('slide.theme', 'Change theme', 'Palette', '', { disabled: requireSlide, reason: editReason, keywords: 'theme colors fonts', execute: () => ctx.openContextPanel('theme') });
  add('slide.transition', 'Transition', 'Play', '', { disabled: requireSlide, reason: editReason, keywords: 'slide transition motion', execute: () => ctx.openContextPanel('motion') });
  add('slide.hidden', 'Skip slide', 'EyeOff', '', { disabled: requireSlide, reason: editReason, toggle: true, active: () => Boolean(ctx.activeSlide?.hidden), execute: ctx.toggleHidden });
  add('slide.moveUp', 'Move slide up', 'ArrowUp', '', { disabled: () => requireSlide() || ctx.slideIndex <= 0, reason: editReason, execute: () => ctx.moveSlideTo(ctx.slideIndex, -1) });
  add('slide.moveDown', 'Move slide down', 'ArrowDown', '', { disabled: () => requireSlide() || ctx.slideIndex >= (ctx.deck?.slides?.length || 1) - 1, reason: editReason, execute: () => ctx.moveSlideTo(ctx.slideIndex, 1) });
  add('slide.moveFirst', 'Move slide to beginning', 'ArrowUp', '', { disabled: () => requireSlide() || ctx.slideIndex <= 0, reason: editReason, execute: () => ctx.moveSlideToEdge('start') });
  add('slide.moveLast', 'Move slide to end', 'ArrowDown', '', { disabled: () => requireSlide() || ctx.slideIndex >= (ctx.deck?.slides?.length || 1) - 1, reason: editReason, execute: () => ctx.moveSlideToEdge('end') });
  for (const transition of SLIDE_TRANSITIONS) {
    add('slide.transition.' + transition.id, transition.label, transition.id === ctx.transitionType ? 'Check' : 'Play', '', {
      disabled: requireSlide, reason: editReason, toggle: true, active: () => ctx.transitionType === transition.id, keywords: 'transition animation', execute: () => ctx.setSlideTransition(transition.id),
    });
  }

  // ---------- Tools ----------
  add('tools.preferences', 'Preferences', 'SlidersHorizontal', '', { keywords: 'settings snap to center', execute: ctx.openPreferences });

  // ---------- Help ----------
  add('help.menuSearch', 'Search the menus', 'Search', 'Alt+/', { keywords: 'find command', execute: ctx.openMenuSearch });
  add('help.shortcuts', 'Keyboard shortcuts', 'Keyboard', 'Mod+/', { keywords: 'keys reference', execute: ctx.openShortcuts });
  return commands;
}

export function buildSlideMenus(ctx, commands) {
  const byId = new Map(commands.map(command => [command.id, command]));
  const cmd = id => ({ type: 'command', command: byId.get(id) });
  const sub = (id, label, icon, items) => ({ type: 'submenu', id, label, icon, items });
  const sep = () => ({ type: 'separator' });
  const shapeItems = SLIDE_SHAPE_OPTIONS.filter(shape => shape.id !== 'line').map(shape => cmd('insert.shape.' + shape.id));
  const chartItems = [...SLIDE_INSERT_CHART_IDS.map(id => cmd('insert.chart.' + id)), sep(), cmd('insert.chart.sheets')];
  const zoomItems = SLIDE_ZOOMS.map(zoom => cmd('view.zoom.' + zoom));
  const lineItems = SLIDE_LINE_COMMANDS.map(row => cmd(row[0]));
  const orderItems = [cmd('arrange.front'), cmd('arrange.forward'), sep(), cmd('arrange.backward'), cmd('arrange.back')];
  const alignElementItems = [cmd('arrange.align.left'), cmd('arrange.align.center'), cmd('arrange.align.right'), sep(), cmd('arrange.align.top'), cmd('arrange.align.middle'), cmd('arrange.align.bottom')];
  const distributeItems = [cmd('arrange.distribute.horizontal'), cmd('arrange.distribute.vertical')];
  const centerItems = [cmd('arrange.center.horizontal'), cmd('arrange.center.vertical')];
  const rotateItems = [cmd('arrange.rotateLeft'), cmd('arrange.rotateRight'), sep(), cmd('arrange.resetRotation')];
  const groupItems = [cmd('arrange.group'), cmd('arrange.ungroup')];
  const historyMenu = ctx.canHistory === true ? [sub('file.versionHistory', 'Version history', 'History', [cmd('file.history')])] : [];
  const commentsMenu = ctx.canComment === true ? [sub('view.commentsMenu', 'Comments', 'MessageSquare', [cmd('view.comments.show'), cmd('view.comments.hide')])] : [];
  const shareChatItems = ctx.canShareChat === true ? [cmd('file.shareChat')] : [];
  const fileMenu = { id: 'file', label: 'File', items: [
    sub('file.newMenu', 'New', 'FilePlus', [cmd('file.newBlank'), cmd('file.newTemplate')]), cmd('file.open'), cmd('file.import'), sep(),
    cmd('file.makeCopy'), cmd('file.share'), ...shareChatItems, sub('file.download', 'Download', 'Download', SLIDE_EXPORTS.map(([format]) => cmd('file.download.' + format))), sep(),
    cmd('file.rename'), cmd('file.move'), cmd('file.shortcut'), cmd('file.moveToBin'), ...historyMenu, sep(), cmd('file.print'),
  ] };
  const editMenu = { id: 'edit', label: 'Edit', items: [
    cmd('edit.undo'), cmd('edit.redo'), sep(), cmd('edit.cut'), cmd('edit.copy'), cmd('edit.paste'), sep(), cmd('edit.delete'), sep(), cmd('edit.selectAll'),
  ] };
  const viewMenu = { id: 'view', label: 'View', items: [
    sub('view.mode', 'Mode', 'Eye', [cmd('view.mode.editing'), cmd('view.mode.commenting'), cmd('view.mode.viewing')]),
    cmd('view.motion'), sep(),
    ...commentsMenu,
    cmd('view.filmstrip'), cmd('view.notes'), sep(), cmd('view.fullScreen'), sub('view.zoom', 'Zoom', 'ZoomIn', zoomItems),
  ] };
  const insertMenu = { id: 'insert', label: 'Insert', items: [
    sub('insert.image', 'Image', 'Image', [cmd('insert.imageUpload'), cmd('insert.imageFiles')]), cmd('insert.text'), sub('insert.lineMenu', 'Line', 'Minus', lineItems),
    sub('insert.shape', 'Shape', 'Shapes', shapeItems), cmd('insert.tableDialog'),
    sub('insert.chart', 'Chart', 'BarChart3', chartItems), cmd('insert.video'), cmd('insert.audio'), sep(),
    cmd('insert.link'), cmd('insert.animation'), cmd('insert.slideNumbers'), sep(), cmd('insert.comment'),
  ] };
  const bulletStyleItems = SLIDE_BULLET_STYLES.map(style => cmd('format.bulletStyle.' + style.id));
  const numberStyleItems = SLIDE_NUMBER_STYLES.map(style => cmd('format.numberStyle.' + style.id));
  const autofitItems = SLIDE_AUTOFIT_OPTIONS.map(option => cmd('format.autofit.' + option.id));
  const formatMenu = { id: 'format', label: 'Format', items: [
    sub('format.textMenu', 'Text', 'Type', [cmd('format.bold'), cmd('format.italic'), cmd('format.underline'), cmd('format.strike'), sep(), cmd('format.superscript'), cmd('format.subscript'), sep(), cmd('format.size.increase'), cmd('format.size.decrease')]),
    sub('format.alignMenu', 'Align', 'AlignLeft', [cmd('format.align.left'), cmd('format.align.center'), cmd('format.align.right')]),
    sub('format.lineSpacingMenu', 'Line spacing', 'AlignJustify', [cmd('format.lineHeight.1'), cmd('format.lineHeight.1.15'), cmd('format.lineHeight.1.5'), cmd('format.lineHeight.2')]),
    sub('format.listMenu', 'Bullets & numbering', 'List', [cmd('format.list.none'), cmd('format.list.bullet'), cmd('format.list.number'), sep(), sub('format.bulletStyleMenu', 'Bullet style', 'List', bulletStyleItems), sub('format.numberStyleMenu', 'Number style', 'ListOrdered', numberStyleItems)]),
    sub('format.autofitMenu', 'Text fitting', 'Type', autofitItems), sep(),
    cmd('format.options'), cmd('format.tableOptions'), sep(), cmd('format.clear'),
  ] };
  const slideMenu = { id: 'slide', label: 'Slide', items: [
    cmd('slide.new'), cmd('slide.duplicate'), cmd('slide.delete'), sep(),
    cmd('slide.background'), cmd('slide.layout'), cmd('slide.theme'), cmd('slide.transition'), sep(),
    sub('slide.moveMenu', 'Move', 'ArrowUp', [cmd('slide.moveUp'), cmd('slide.moveDown'), sep(), cmd('slide.moveFirst'), cmd('slide.moveLast')]),
    cmd('slide.hidden'),
  ] };
  const arrangeMenu = { id: 'arrange', label: 'Arrange', items: [
    sub('arrange.orderMenu', 'Order', 'Layers', orderItems), sub('arrange.alignMenu', 'Align', 'AlignCenter', alignElementItems),
    sub('arrange.distributeMenu', 'Distribute', 'AlignJustify', distributeItems), sub('arrange.centerMenu', 'Center on page', 'AlignCenter', centerItems),
    sub('arrange.rotateMenu', 'Rotate', 'RotateCw', rotateItems), sub('arrange.groupMenu', 'Group', 'Blocks', groupItems),
  ] };
  const toolsMenu = { id: 'tools', label: 'Tools', items: [cmd('tools.preferences')] };
  const helpMenu = { id: 'help', label: 'Help', items: [cmd('help.menuSearch'), cmd('help.shortcuts')] };
  if (ctx.canEdit === false) return [fileMenu, editMenu, viewMenu, toolsMenu, helpMenu];
  return [fileMenu, editMenu, viewMenu, insertMenu, formatMenu, slideMenu, arrangeMenu, toolsMenu, helpMenu];
}

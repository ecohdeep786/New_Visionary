// Central command registry for Visionary Documents. Menus, toolbar, context
// menus, keyboard shortcuts and menu search all read this one source.
export const DOCUMENT_LANGUAGES = [
  ['en', 'English (United States)'], ['en-GB', 'English (United Kingdom)'], ['hi', 'हिन्दी'], ['bn', 'বাংলা'],
  ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['pt', 'Português (Brasil)'], ['it', 'Italiano'], ['nl', 'Nederlands'],
  ['ru', 'Русский'], ['uk', 'Українська'], ['pl', 'Polski'], ['tr', 'Türkçe'], ['ar', 'العربية'], ['fa', 'فارسی'],
  ['he', 'עברית'], ['ur', 'اردو'], ['zh-CN', '中文（中国）'], ['zh-TW', '中文（台灣）'], ['ja', '日本語'], ['ko', '한국어'],
  ['id', 'Bahasa Indonesia'], ['ms', 'Bahasa Melayu'], ['vi', 'Tiếng Việt'], ['th', 'ไทย'], ['sw', 'Kiswahili'],
  ['ta', 'தமிழ்'], ['te', 'తెలుగు'], ['mr', 'मराठी'], ['gu', 'ગુજરાતી'], ['kn', 'ಕನ್ನಡ'], ['ml', 'മലയാളം'],
  ['pa', 'ਪੰਜਾਬੀ'], ['ne', 'नेपाली'], ['si', 'සිංහල'],
];
export const DOCUMENT_ZOOMS = [50, 75, 80, 90, 100, 110, 125, 150, 200];
export const DOCUMENT_EXPORTS = [
  ['docx', 'Microsoft Word (.docx)', 'FileText'],
  ['pdf', 'PDF document (.pdf)', 'Printer'],
  ['odt', 'OpenDocument format (.odt)', 'FileText'],
  ['txt', 'Plain text (.txt)', 'FileText'],
  ['rtf', 'Rich Text Format (.rtf)', 'FileText'],
  ['html', 'Web page (.html, zipped)', 'Code'],
  ['epub', 'EPUB publication (.epub)', 'BookOpen'],
  ['md', 'Markdown (.md)', 'FileText'],
];
export const DOCUMENT_TEXT_WIDTHS = [['narrow', 'Narrow'], ['medium', 'Medium'], ['wide', 'Wide'], ['full', 'Full']];
export const DOCUMENT_TEMPLATES = [
  { id: 'blank', label: 'Blank document', description: 'Start with an empty page', category: 'General' },
  { id: 'report', label: 'Report', description: 'Title, introduction, sections and conclusion', category: 'Work' },
  { id: 'lesson', label: 'Lesson plan', description: 'Objectives, materials, activities and reflection', category: 'Education' },
  { id: 'letter', label: 'Letter', description: 'Simple formal letter layout', category: 'Personal' },
  { id: 'proposal', label: 'Project proposal', description: 'Overview, scope, timeline and budget', category: 'Work' },
  { id: 'meetingNotes', label: 'Meeting notes', description: 'Attendees, agenda, notes and action items', category: 'Work' },
  { id: 'reviewTracker', label: 'Review tracker', description: 'Items, reviewers, status and due dates', category: 'Work' },
  { id: 'newsletter', label: 'Newsletter', description: 'Lead story, updates and closing', category: 'Work' },
];

export function isMacPlatform() {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
}
export function shortcutLabel(shortcut) {
  if (!shortcut) return '';
  const mac = isMacPlatform();
  return String(shortcut).split('+').map(token => {
    const key = token.toLowerCase();
    if (token === 'Mod') return mac ? '⌘' : 'Ctrl';
    if (token === 'Alt') return mac ? '⌥' : 'Alt';
    if (token === 'Shift') return mac ? '⇧' : 'Shift';
    if (token === 'Ctrl') return mac ? '⌃' : 'Ctrl';
    return token;
  }).join(mac ? '' : '+');
}
export function matchesShortcut(event, shortcut) {
  if (!event || !shortcut) return false;
  const mac = isMacPlatform();
  const parts = String(shortcut).split('+');
  const key = parts[parts.length - 1].toLowerCase();
  const needsMod = parts.includes('Mod');
  const needsCtrl = parts.includes('Ctrl');
  const needsAlt = parts.includes('Alt');
  const needsShift = parts.includes('Shift');
  if (needsMod && !(mac ? event.metaKey : event.ctrlKey)) return false;
  if (needsCtrl && !event.ctrlKey) return false;
  if (needsAlt !== Boolean(event.altKey)) return false;
  if (needsShift !== Boolean(event.shiftKey)) return false;
  if (!needsMod && !needsCtrl && (event.ctrlKey || event.metaKey)) return false;
  const eventKey = String(event.key || '').toLowerCase();
  if (key === 'space') return eventKey === ' ' || event.code === 'Space';
  if (key === 'plus') return eventKey === '+' || eventKey === '=';
  if (/^[0-9]$/.test(key)) return eventKey === key || event.code === 'Digit' + key || event.code === 'Numpad' + key;
  return eventKey === key;
}

function buildCommand(id, label, icon, shortcut, extras = {}) {
  const disabled = extras.disabled ?? false;
  return {
    id, label, icon, shortcut: shortcut || '', alternateShortcut: extras.alternateShortcut || '',
    keywords: extras.keywords || '',
    toggle: extras.toggle === true || extras.active !== undefined,
    isAvailable: typeof extras.available === 'function' ? extras.available : () => extras.available !== false,
    isActive: typeof extras.active === 'function' ? extras.active : () => extras.active === true,
    isDisabled: typeof disabled === 'function' ? disabled : () => Boolean(disabled),
    disabledReason: typeof extras.reason === 'function' ? extras.reason : () => extras.reason || '',
    execute: typeof extras.execute === 'function' ? extras.execute : () => {},
  };
}
export function commandState(command) {
  if (!command.isAvailable()) return { available: false, active: false, disabled: true, reason: '' };
  const disabled = command.isDisabled();
  return { available: true, active: command.isActive(), disabled, reason: disabled ? command.disabledReason() : '' };
}
export function runCommand(registry, id, ...args) {
  const command = registry.get(id);
  if (!command) return undefined;
  const state = commandState(command);
  if (!state.available || state.disabled) return undefined;
  return command.execute(...args);
}

export function buildDocumentCommands(ctx) {
  const commands = [];
  const add = (id, label, icon, shortcut, extras) => { commands.push(buildCommand(id, label, icon, shortcut, extras)); };
  const canEdit = () => ctx.canEdit === true;
  const requireEdit = reason => !canEdit() || ctx.mode !== 'editing';
  const editReason = () => ctx.mode === 'viewing' ? ctx.t('Viewing mode') : ctx.mode === 'suggesting' ? ctx.t('Switch to Editing to change the document') : ctx.t('You can view this document but not edit it.');
  const activeText = () => Boolean(ctx.activeBlock && ['paragraph', 'heading1', 'heading2', 'heading3'].includes(ctx.activeBlock.type) && !ctx.activeBlock.role);
  const activeBlock = () => Boolean(ctx.activeBlock);

  // ---------- File ----------
  add('file.new', 'Document', 'FilePlus', 'Mod+Alt+N', { keywords: 'new blank create', execute: ctx.newDocument });
  add('file.open', 'Open', 'FolderOpen', 'Mod+O', { keywords: 'browse workspace', execute: ctx.openDocument });
  add('file.copy', 'Make a copy', 'Copy', '', { keywords: 'duplicate clone', disabled: () => Boolean(ctx.saving), execute: ctx.makeCopy });
  add('file.share', 'Share', 'Share2', '', { available: () => ctx.canShare, keywords: 'people access link', execute: ctx.openShare });
  add('file.emailDraft', 'Email draft', 'Mail', '', { keywords: 'email message draft', disabled: requireEdit, reason: editReason, execute: () => ctx.insertPreset('emailDraft') });
  add('file.rename', 'Rename', 'Pencil', 'F2', { disabled: requireEdit, reason: editReason, execute: ctx.renameDocument });
  add('file.move', 'Move', 'FolderInput', '', { disabled: () => Boolean(ctx.saving), execute: ctx.moveDocument });
  add('file.shortcut', 'Add shortcut', 'CornerUpRight', '', { keywords: 'shortcut folder', disabled: () => Boolean(ctx.saving), execute: ctx.addShortcut });
  add('file.trash', 'Move to bin', 'Trash2', '', { keywords: 'trash delete bin', disabled: () => !ctx.canEdit || ctx.mode !== 'editing', reason: editReason, execute: ctx.trashDocument });
  add('file.history', 'See version history', 'History', 'Mod+Alt+Shift+H', { keywords: 'version history revisions', available: () => ctx.canHistory, execute: () => ctx.openHistory(false) });
  add('file.nameVersion', 'Name current version', 'Tag', '', { available: () => ctx.canHistory && canEdit(), disabled: () => !canEdit(), execute: () => ctx.openHistory(true) });
  add('file.offline', 'Make available offline', 'CloudOff', '', { keywords: 'offline cache local', available: () => ctx.canOffline !== false, active: () => Boolean(ctx.offlineAvailable), execute: ctx.toggleOffline });
  add('file.details', 'Details', 'Info', 'Mod+Alt+Shift+B', { keywords: 'document information properties', execute: ctx.openDetails });
  add('file.pageSetup', 'Page setup', 'Settings', '', { disabled: requireEdit, reason: editReason, execute: ctx.openPageSetup });
  add('file.printPreview', 'Print preview', 'Eye', '', { execute: ctx.openPrintPreview });
  add('file.print', 'Print', 'Printer', 'Mod+P', { keywords: 'pdf paper', execute: ctx.printDocument });
  for (const [language, label] of DOCUMENT_LANGUAGES) {
    add('file.language.' + language, label, language === ctx.language ? 'Check' : 'Globe', '', {
      active: () => ctx.language === language,
      execute: () => ctx.setLanguage(language),
    });
  }
  for (const [format, label, icon] of DOCUMENT_EXPORTS) {
    add('file.download.' + format, label, icon, '', {
      keywords: 'export save ' + format,
      execute: () => ctx.exportFormat(format),
    });
  }

  // ---------- Edit ----------
  add('edit.undo', 'Undo', 'Undo2', 'Mod+Z', { disabled: () => !canEdit() || !ctx.undoAvailable, execute: ctx.undo });
  add('edit.redo', 'Redo', 'Redo2', 'Mod+Y', { keywords: 'repeat', disabled: () => !canEdit() || !ctx.redoAvailable, execute: ctx.redo, alternateShortcut: 'Mod+Shift+Z' });
  add('edit.cut', 'Cut', 'Scissors', 'Mod+X', { disabled: () => requireEdit() || !ctx.hasSelection, reason: () => ctx.hasSelection ? editReason() : ctx.t('Select text to cut'), execute: ctx.cutSelection });
  add('edit.copy', 'Copy', 'Copy', 'Mod+C', { disabled: () => !ctx.hasSelection, reason: () => ctx.t('Select text to copy'), execute: () => ctx.copySelection(false) });
  add('edit.copyMarkdown', 'Copy as Markdown', 'Clipboard', '', { keywords: 'markdown copy export', execute: ctx.copyMarkdown });
  add('edit.paste', 'Paste', 'ClipboardPaste', 'Mod+V', { disabled: requireEdit, reason: editReason, execute: () => ctx.pasteClipboard(false) });
  add('edit.pastePlain', 'Paste without formatting', 'ClipboardPaste', 'Mod+Shift+V', { disabled: requireEdit, reason: editReason, execute: () => ctx.pasteClipboard(true) });
  add('edit.pasteMarkdown', 'Paste from Markdown', 'ClipboardPaste', '', { keywords: 'markdown paste', disabled: () => requireEdit() || !activeBlock(), reason: () => !activeBlock() ? ctx.t('Place the cursor in a block first') : editReason(), execute: ctx.pasteMarkdown });
  add('edit.selectAll', 'Select all', 'SquareDashedMousePointer', 'Mod+A', { disabled: () => !ctx.hasEditableTarget, reason: () => ctx.t('Open a text block to select its text'), execute: ctx.selectAll });
  add('edit.delete', 'Delete', 'Eraser', 'Delete', { disabled: () => requireEdit() || !ctx.hasSelection, reason: () => ctx.hasSelection ? editReason() : ctx.t('Select text to delete'), execute: ctx.deleteSelection });
  add('edit.find', 'Find and replace', 'Search', 'Mod+H', { keywords: 'search replace', execute: () => ctx.openFind(true) });
  add('edit.paintFormat', 'Paint format', 'Paintbrush', '', { keywords: 'copy formatting', active: () => Boolean(ctx.paintFormat), disabled: () => requireEdit() || !activeBlock(), reason: () => !activeBlock() ? ctx.t('Select a block to copy its formatting') : editReason(), execute: ctx.togglePaintFormat });

  // ---------- View ----------
  for (const [mode, label] of [['editing', 'Editing'], ['suggesting', 'Suggesting'], ['commenting', 'Commenting'], ['viewing', 'Viewing']]) {
    add('view.mode.' + mode, label, mode === 'editing' ? 'Pencil' : mode === 'suggesting' ? 'MessageSquarePlus' : mode === 'commenting' ? 'MessageSquare' : 'Eye', '', {
      active: () => ctx.mode === mode,
      available: () => mode !== 'commenting' || ctx.canComment === true,
      disabled: () => mode === 'commenting' ? ctx.canComment !== true : mode !== 'viewing' && !canEdit(),
      reason: () => mode === 'commenting' ? ctx.t('You do not have comment access') : ctx.t('You do not have edit access'),
      execute: () => ctx.setMode(mode),
    });
  }
  add('view.comments', 'Show all comments', 'MessageSquare', 'Mod+Alt+M', { keywords: 'comments panel', active: () => ctx.panel === 'comments', execute: () => ctx.toggleComments() });
  add('view.commentsHide', 'Hide comments', 'MessageSquareOff', '', { available: () => ctx.panel === 'comments', execute: () => ctx.setPanel(null) });
  add('view.rail', ctx.railOpen ? 'Collapse tabs and outlines sidebar' : 'Expand tabs and outlines sidebar', 'PanelLeft', 'Mod+Alt+A', { keywords: 'tabs outline sidebar', active: () => ctx.railOpen, execute: ctx.toggleRail });
  add('view.textWidth.narrow', 'Narrow', 'Columns1', '', { active: () => ctx.textWidth === 'narrow', disabled: () => !ctx.pageless || requireEdit(), reason: () => !ctx.pageless ? ctx.t('Switch to pageless format to change text width') : editReason(), execute: () => ctx.setTextWidth('narrow') });
  add('view.textWidth.medium', 'Medium', 'Columns2', '', { active: () => ctx.textWidth === 'medium', disabled: () => !ctx.pageless || requireEdit(), reason: () => !ctx.pageless ? ctx.t('Switch to pageless format to change text width') : editReason(), execute: () => ctx.setTextWidth('medium') });
  add('view.textWidth.wide', 'Wide', 'Columns3', '', { active: () => ctx.textWidth === 'wide', disabled: () => !ctx.pageless || requireEdit(), reason: () => !ctx.pageless ? ctx.t('Switch to pageless format to change text width') : editReason(), execute: () => ctx.setTextWidth('wide') });
  add('view.textWidth.full', 'Full', 'Maximize2', '', { active: () => ctx.textWidth === 'full', disabled: () => !ctx.pageless || requireEdit(), reason: () => !ctx.pageless ? ctx.t('Switch to pageless format to change text width') : editReason(), execute: () => ctx.setTextWidth('full') });
  add('view.printLayout', 'Show print layout', 'FileText', '', { active: () => !ctx.pageless, disabled: () => requireEdit(), reason: editReason, execute: ctx.togglePrintLayout });
  add('view.ruler', 'Show ruler', 'Ruler', '', { active: () => ctx.rulerOpen, execute: ctx.toggleRuler });
  add('view.equationToolbar', 'Show equation toolbar', 'Sigma', '', { active: () => Boolean(ctx.equationToolbar), execute: ctx.toggleEquationToolbar });
  add('view.nonPrinting', 'Show non-printing characters', 'Pilcrow', 'Mod+Shift+P', { active: () => ctx.nonPrinting, execute: ctx.toggleNonPrinting });
  add('view.markups', 'Show markups', 'MessageSquareText', '', { active: () => ctx.showMarkups !== false, execute: ctx.toggleMarkups });
  add('view.fullScreen', 'Full screen', 'Maximize2', '', { active: () => ctx.fullScreen, keywords: 'distraction free hide menus', execute: ctx.toggleFullScreen });
  add('view.collapseMenus', 'Hide the menus', 'ChevronUp', 'Mod+Shift+F', { active: () => ctx.menusHidden, execute: ctx.toggleMenusHidden });
  for (const zoom of DOCUMENT_ZOOMS) {
    add('view.zoom.' + zoom, zoom + '%', zoom === ctx.zoom ? 'Check' : 'ZoomIn', '', {
      active: () => ctx.zoom === zoom,
      execute: () => ctx.setZoom(zoom),
    });
  }

  // ---------- Insert ----------
  add('insert.imageUpload', 'Upload from computer', 'Upload', '', { disabled: requireEdit, reason: editReason, execute: ctx.insertImageUpload });
  add('insert.imageFiles', 'Choose from Files', 'Image', '', { disabled: requireEdit, reason: editReason, execute: ctx.insertImageFiles });
  add('insert.imageUrl', 'By URL', 'Link2', '', { disabled: requireEdit, reason: editReason, execute: ctx.insertImageUrl });
  add('insert.coverUpload', 'Upload from computer', 'Upload', '', { disabled: requireEdit, reason: editReason, execute: ctx.insertCoverUpload });
  add('insert.coverFiles', 'Choose from Files', 'Image', '', { disabled: requireEdit, reason: editReason, execute: ctx.insertCoverFiles });
  add('insert.coverUrl', 'By URL', 'Link2', '', { disabled: requireEdit, reason: editReason, execute: ctx.insertCoverUrl });
  add('insert.coverRemove', 'Remove cover image', 'Trash2', '', { disabled: () => requireEdit() || !ctx.coverImage?.enabled, reason: () => !ctx.coverImage?.enabled ? ctx.t('This document has no cover image') : editReason(), execute: ctx.removeCoverImage });
  add('insert.table', 'Insert table', 'Table2', '', { disabled: requireEdit, reason: editReason, execute: ctx.openTablePicker });
  add('insert.divider', 'Horizontal line', 'Minus', '', { disabled: requireEdit, reason: editReason, execute: ctx.insertDivider });
  add('insert.pageBreak', 'Page break', 'SeparatorHorizontal', 'Mod+Enter', { disabled: requireEdit, reason: editReason, execute: ctx.insertPageBreak });
  add('insert.columnBreak', 'Column break', 'SeparatorHorizontal', '', { disabled: requireEdit, reason: editReason, execute: () => ctx.insertBreak('column') });
  add('insert.sectionBreakNext', 'Section break (next page)', 'SeparatorHorizontal', '', { disabled: requireEdit, reason: editReason, execute: () => ctx.insertBreak('section') });
  add('insert.sectionBreakContinuous', 'Section break (continuous)', 'SeparatorHorizontal', '', { disabled: requireEdit, reason: editReason, execute: () => ctx.insertBreak('section-continuous') });
  add('insert.toc', 'Table of contents', 'ListTree', '', { disabled: requireEdit, reason: editReason, execute: ctx.insertToc });
  add('insert.link', 'Link', 'Link', 'Mod+K', { disabled: () => requireEdit() || !ctx.hasEditableTarget, reason: () => ctx.hasEditableTarget ? editReason() : ctx.t('Open a text block to add a link'), execute: ctx.openLinkDialog });
  add('insert.drawingNew', 'New', 'Shapes', '', { keywords: 'drawing shape canvas', disabled: requireEdit, reason: editReason, execute: ctx.insertDrawing });
  for (const [kind, label] of [['bar', 'Bar'], ['column', 'Column'], ['line', 'Line'], ['pie', 'Pie']]) {
    add('insert.chart.' + kind, label, 'BarChart3', '', { keywords: 'chart graph ' + kind, disabled: requireEdit, reason: editReason, execute: () => ctx.insertChart(kind) });
  }
  add('insert.chart.fromSheets', 'From Sheets', 'Table2', '', { keywords: 'chart graph spreadsheet sheets linked range', disabled: requireEdit, reason: editReason, execute: ctx.openChartFromSheets });
  add('format.unlink', 'Remove link', 'Unlink', '', { disabled: () => requireEdit() || !ctx.hasEditableTarget, reason: () => ctx.hasEditableTarget ? editReason() : ctx.t('Open a text block to edit a link'), execute: ctx.removeLink });
  add('insert.comment', 'Comment', 'MessageSquarePlus', 'Mod+Alt+M', { available: () => ctx.canComment, disabled: () => !ctx.activeBlock && !ctx.hasSelection, reason: () => ctx.t('Select a block or some text first'), execute: ctx.commentAction });
  add('insert.specialCharacter', 'Special characters', 'Omega', '', { disabled: () => !ctx.hasEditableTarget, reason: () => ctx.t('Open a text block to insert a character'), execute: ctx.openSpecialChars });
  add('insert.emoji', 'Emoji', 'Smile', '', { disabled: requireEdit, reason: editReason, execute: ctx.openEmoji });
  add('insert.equation', 'Equation', 'Sigma', '', { disabled: requireEdit, reason: editReason, execute: ctx.insertEquation });
  add('insert.tab', 'Tab', 'FilePlus', 'Mod+Alt+T', { disabled: requireEdit, reason: editReason, execute: ctx.addTab });
  add('insert.bookmark', 'Bookmark', 'Bookmark', '', { disabled: requireEdit, reason: editReason, execute: ctx.insertBookmark });
  add('insert.footnote', 'Footnote', 'Superscript', 'Mod+Alt+F', { disabled: () => requireEdit() || !activeText(), reason: () => !activeText() ? ctx.t('Place the cursor in text to add a footnote') : editReason(), execute: ctx.openFootnote });
  add('insert.watermark', 'Watermark', 'Droplet', '', { disabled: requireEdit, reason: editReason, execute: ctx.openWatermark });
  add('insert.header', 'Header', 'PanelTop', '', { disabled: requireEdit, reason: editReason, execute: () => ctx.openHeaderFooter('header') });
  add('insert.footer', 'Footer', 'PanelBottom', '', { disabled: requireEdit, reason: editReason, execute: () => ctx.openHeaderFooter('footer') });
  add('insert.headerFooter', 'More options', 'Settings2', '', { disabled: requireEdit, reason: editReason, execute: () => ctx.openHeaderFooter('header') });
  add('insert.pageNumbers', 'Page numbers', 'Hash', '', { disabled: requireEdit, reason: editReason, execute: ctx.openPageNumbers });
  for (const [kind, label, icon] of [
    ['meetingNotes', 'Meeting notes', 'CalendarDays'], ['emailDraft', 'Email draft', 'Mail'], ['calendarEvent', 'Calendar event draft', 'CalendarDays'],
    ['code', 'Code block', 'Code'], ['bookmark', 'Web bookmark', 'Bookmark'], ['signature', 'Sign-off', 'PenLine'],
    ['taskTracker', 'Task tracker', 'Table2'], ['decisionLog', 'Decision log', 'Table2'], ['reviewTracker', 'Review tracker', 'Table2'],
  ]) {
    add('insert.preset.' + kind, label, icon, '', { disabled: requireEdit, reason: editReason, execute: () => ctx.insertPreset(kind) });
  }
  for (const [kind, label, icon] of [['date', 'Date', 'CalendarDays'], ['person', 'People', 'User'], ['file', 'File', 'FileText'], ['event', 'Calendar event', 'CalendarDays'], ['place', 'Place', 'MapPin'], ['dropdown', 'Dropdown', 'ListFilter'], ['task', 'Task', 'CheckSquare'], ['status', 'Status', 'Tag']]) {
    add('insert.chip.' + kind, label, icon, '', { disabled: requireEdit, reason: editReason, execute: () => ctx.insertChip(kind) });
  }

  // ---------- Format ----------
  for (const [direction, label] of [['ltr', 'Left-to-right text'], ['rtl', 'Right-to-left text']]) {
    add('format.direction.' + direction, label, direction === 'rtl' ? 'AlignRight' : 'AlignLeft', '', {
      keywords: 'direction bidi paragraph ' + direction,
      active: () => (direction === 'rtl' ? ctx.activeBlock?.direction === 'rtl' : ctx.activeBlock?.direction !== 'rtl'),
      disabled: () => requireEdit() || !activeBlock() || !['paragraph', 'heading1', 'heading2', 'heading3', 'bullets', 'numbers', 'checklist', 'table'].includes(ctx.activeBlock?.type),
      reason: () => !activeBlock() ? ctx.t('Place the cursor in a block first') : editReason(),
      execute: () => ctx.setDirection(direction),
    });
  }
  for (const [kind, label, icon, shortcut, keyword] of [
    ['bold', 'Bold', 'Bold', 'Mod+B'], ['italic', 'Italic', 'Italic', 'Mod+I'], ['underline', 'Underline', 'Underline', 'Mod+U'],
    ['strike', 'Strikethrough', 'Strikethrough', 'Mod+Shift+X', 'line through'], ['superscript', 'Superscript', 'Superscript', 'Mod+.', 'power'],
    ['subscript', 'Subscript', 'Subscript', 'Mod+,', 'index'],
  ]) {
    add('format.' + kind, label, icon, shortcut, {
      active: () => Boolean(ctx.inlineState && ctx.inlineState[kind]),
      disabled: () => requireEdit() || !activeText(), reason: () => !activeText() ? ctx.t('Place the cursor in text to format it') : editReason(),
      execute: () => ctx.formatInline(kind), keywords: keyword || '',
    });
  }
  add('format.smallCaps', 'Small caps', 'CaseSensitive', 'Alt+Shift+K', { active: () => Boolean(ctx.inlineState && ctx.inlineState.smallCaps), disabled: () => requireEdit() || !activeText(), reason: () => !activeText() ? ctx.t('Place the cursor in text to format it') : editReason(), execute: ctx.formatSmallCaps });
  for (const [kind, label] of [['upper', 'UPPERCASE'], ['lower', 'lowercase'], ['title', 'Title Case']]) {
    add('format.case.' + kind, label, 'CaseSensitive', '', { disabled: () => requireEdit() || !ctx.hasSelection, reason: () => ctx.t('Select text to change its capitalization'), execute: () => ctx.changeCase(kind) });
  }
  add('format.clear', 'Clear formatting', 'RemoveFormatting', 'Mod+\\', { disabled: () => requireEdit() || !activeBlock(), reason: () => !activeBlock() ? ctx.t('Place the cursor in a block first') : editReason(), execute: ctx.clearFormatting });
  add('format.fontFamily', 'Font', 'Type', '', { disabled: () => requireEdit() || !activeText(), reason: () => !activeText() ? ctx.t('Place the cursor in text to change its font') : editReason(), execute: family => ctx.setFontFamily(family) });
  add('format.fontSize', 'Font size', 'Type', '', { disabled: () => requireEdit() || !activeText(), reason: () => !activeText() ? ctx.t('Place the cursor in text to change its size') : editReason(), execute: size => ctx.setFontSize(size) });
  add('format.fontSizeIncrease', 'Increase font size', 'Plus', 'Mod+Shift+.', { disabled: () => requireEdit() || !activeText(), reason: () => !activeText() ? ctx.t('Place the cursor in text to change its size') : editReason(), execute: () => ctx.stepFontSize(1) });
  add('format.fontSizeDecrease', 'Decrease font size', 'Minus', 'Mod+Shift+,', { disabled: () => requireEdit() || !activeText(), reason: () => !activeText() ? ctx.t('Place the cursor in text to change its size') : editReason(), execute: () => ctx.stepFontSize(-1) });
  add('format.textColor', 'Text colour', 'Droplet', '', { disabled: () => requireEdit() || !activeText(), reason: () => !activeText() ? ctx.t('Place the cursor in text to change its color') : editReason(), execute: color => ctx.setTextColor(color) });
  add('format.highlightColor', 'Highlight colour', 'Highlighter', '', { disabled: () => requireEdit() || !activeText(), reason: () => !activeText() ? ctx.t('Place the cursor in text to highlight it') : editReason(), execute: color => ctx.setHighlightColor(color) });
  for (const [style, label] of [['normal', 'Normal text'], ['title', 'Title'], ['subtitle', 'Subtitle'], ['heading1', 'Heading 1'], ['heading2', 'Heading 2'], ['heading3', 'Heading 3'], ['heading4', 'Heading 4'], ['heading5', 'Heading 5'], ['heading6', 'Heading 6']]) {
    add('format.style.' + style, label, 'Type', style.startsWith('heading') ? 'Mod+Alt+' + style.slice(-1) : '', {
      active: () => ctx.activeStyle === style,
      disabled: () => requireEdit() || !activeBlock(), reason: () => !activeBlock() ? ctx.t('Place the cursor in a block first') : editReason(),
      execute: () => ctx.applyParagraphStyle(style),
    });
  }
  for (const [align, label, icon, shortcut] of [['left', 'Align left', 'AlignLeft', 'Mod+Shift+L'], ['center', 'Align center', 'AlignCenter', 'Mod+Shift+E'], ['right', 'Align right', 'AlignRight', 'Mod+Shift+R'], ['justify', 'Justify', 'AlignJustify', 'Mod+Shift+J']]) {
    add('format.align.' + align, label, icon, shortcut, {
      active: () => (ctx.activeBlock?.align || 'left') === align,
      disabled: () => requireEdit() || !activeBlock(), reason: () => !activeBlock() ? ctx.t('Place the cursor in a block first') : editReason(),
      execute: () => ctx.setAlign(align),
    });
  }
  add('format.indent', 'Increase indent', 'IndentIncrease', 'Mod+]', { alternateShortcut: 'Tab', disabled: () => requireEdit() || !activeBlock(), reason: () => !activeBlock() ? ctx.t('Place the cursor in a block first') : editReason(), execute: () => ctx.changeIndent(1) });
  add('format.outdent', 'Decrease indent', 'IndentDecrease', 'Mod+[', { alternateShortcut: 'Shift+Tab', disabled: () => requireEdit() || !activeBlock() || !(ctx.activeBlock?.indent > 0), reason: () => ctx.activeBlock?.indent > 0 ? editReason() : ctx.t('This block is not indented'), execute: () => ctx.changeIndent(-1) });
  add('format.indentOptions', 'Indent options', 'Settings2', '', { disabled: () => requireEdit() || !activeBlock(), reason: () => !activeBlock() ? ctx.t('Place the cursor in a block first') : editReason(), execute: ctx.openIndentationOptions });
  for (const [value, label] of [[1, 'Single'], [1.15, '1.15'], [1.5, '1.5'], [2, 'Double']]) {
    add('format.lineSpacing.' + value, label, value === (ctx.activeBlock?.lineHeight || 1.15) ? 'Check' : 'AlignJustify', '', {
      active: () => Number(ctx.activeBlock?.lineHeight || 1.15) === value,
      disabled: () => requireEdit() || !activeBlock(), reason: editReason,
      execute: () => ctx.setLineSpacing(value),
    });
  }
  add('format.spaceBeforeAdd', 'Add space before paragraph', 'MoveUp', '', { disabled: () => requireEdit() || !activeBlock(), reason: editReason, execute: () => ctx.adjustSpacing('spaceBefore', 8) });
  add('format.spaceBeforeRemove', 'Remove space before paragraph', 'MoveUp', '', { disabled: () => requireEdit() || !activeBlock() || !ctx.activeBlock?.spaceBefore, reason: editReason, execute: () => ctx.adjustSpacing('spaceBefore', -8) });
  add('format.spaceAfterAdd', 'Add space after paragraph', 'MoveDown', '', { disabled: () => requireEdit() || !activeBlock(), reason: editReason, execute: () => ctx.adjustSpacing('spaceAfter', 8) });
  add('format.spaceAfterRemove', 'Remove space after paragraph', 'MoveDown', '', { disabled: () => requireEdit() || !activeBlock() || !ctx.activeBlock?.spaceAfter, reason: editReason, execute: () => ctx.adjustSpacing('spaceAfter', -8) });
  add('format.customSpacing', 'Custom spacing', 'Settings2', '', { disabled: () => requireEdit() || !activeBlock(), reason: editReason, execute: ctx.openCustomSpacing });
  add('format.keepWithNext', 'Keep with next', 'MoveDown', '', { active: () => Boolean(ctx.activeBlock?.keepWithNext), disabled: () => requireEdit() || !activeBlock(), reason: editReason, execute: () => ctx.toggleBlockFlag('keepWithNext') });
  add('format.keepLinesTogether', 'Keep lines together', 'AlignJustify', '', { active: () => Boolean(ctx.activeBlock?.keepLinesTogether), disabled: () => requireEdit() || !activeBlock(), reason: editReason, execute: () => ctx.toggleBlockFlag('keepLinesTogether') });
  add('format.preventSingleLines', 'Prevent single lines', 'AlignJustify', '', { active: () => Boolean(ctx.activeBlock?.preventSingleLines), disabled: () => requireEdit() || !activeBlock(), reason: editReason, execute: () => ctx.toggleBlockFlag('preventSingleLines') });
  add('format.pageBreakBefore', 'Add page break before', 'SeparatorHorizontal', '', { active: () => Boolean(ctx.activeBlock?.pageBreakBefore), disabled: () => requireEdit() || !activeBlock(), reason: editReason, execute: () => ctx.toggleBlockFlag('pageBreakBefore') });
  for (const count of [1, 2, 3]) {
    add('format.columns.' + count, count === 1 ? 'One column' : count === 2 ? 'Two columns' : 'Three columns', 'Columns' + count, '', {
      active: () => (ctx.columns || 1) === count,
      disabled: requireEdit, reason: editReason,
      execute: () => ctx.setColumns(count),
    });
  }
  add('format.columnsOptions', 'More options', 'Settings2', '', { disabled: requireEdit, reason: editReason, execute: ctx.openColumnsOptions });
  for (const [kind, label, icon, shortcut] of [['bullets', 'Bulleted list', 'List', 'Mod+Shift+8'], ['numbers', 'Numbered list', 'ListOrdered', 'Mod+Shift+7'], ['checklist', 'Checklist', 'ListChecks', 'Mod+Shift+9']]) {
    add('format.list.' + kind, label, icon, shortcut, {
      active: () => ctx.activeBlock?.type === kind,
      disabled: () => requireEdit() || !activeBlock(), reason: editReason,
      execute: () => ctx.setListType(kind),
    });
  }
  add('format.list.restart', 'Restart numbering', 'RotateCcw', '', { disabled: () => requireEdit() || ctx.activeBlock?.type !== 'numbers', reason: () => ctx.t('Place the cursor in a numbered list first'), execute: ctx.restartNumbering });
  add('format.orientation.portrait', 'Portrait', 'RotateCw', '', { active: () => ctx.orientation !== 'landscape', disabled: requireEdit, reason: editReason, execute: () => ctx.setOrientation('portrait') });
  add('format.orientation.landscape', 'Landscape', 'RotateCw', '', { active: () => ctx.orientation === 'landscape', disabled: requireEdit, reason: editReason, execute: () => ctx.setOrientation('landscape') });
  add('format.pageMode', ctx.pageless ? 'Switch to pages' : 'Switch to pageless format', 'FileText', '', { disabled: requireEdit, reason: editReason, execute: ctx.togglePages });
  add('format.removeHeader', 'Remove header', 'PanelTop', '', { disabled: () => requireEdit() || !ctx.hasHeader, reason: () => !ctx.hasHeader ? ctx.t('This document has no header') : editReason(), execute: ctx.removeHeader });
  add('format.removeFooter', 'Remove footer', 'PanelBottom', '', { disabled: () => requireEdit() || !ctx.hasFooter, reason: () => !ctx.hasFooter ? ctx.t('This document has no footer') : editReason(), execute: ctx.removeFooter });
  add('format.removePageNumbers', 'Remove page numbers', 'Hash', '', { disabled: () => requireEdit() || !ctx.pageNumbersEnabled, reason: () => !ctx.pageNumbersEnabled ? ctx.t('Page numbers are not enabled') : editReason(), execute: ctx.removePageNumbers });
  add('format.tableHeader', ctx.activeTableBlock?.headerRow ? 'Unpin header row' : 'Pin header row', 'TableProperties', '', { disabled: () => requireEdit() || !ctx.activeTable, reason: () => ctx.t('Place the cursor in a table first'), active: () => Boolean(ctx.activeTableBlock?.headerRow), execute: ctx.toggleTableHeader });
  add('format.tableRowAbove', 'Insert row above', 'Table2', '', { disabled: () => requireEdit() || !ctx.activeTable, reason: () => ctx.t('Place the cursor in a table first'), execute: () => ctx.tableEdit('rowAbove') });
  add('format.tableRowBelow', 'Insert row below', 'Table2', '', { disabled: () => requireEdit() || !ctx.activeTable, reason: () => ctx.t('Place the cursor in a table first'), execute: () => ctx.tableEdit('rowBelow') });
  add('format.tableColLeft', 'Insert column left', 'Table2', '', { disabled: () => requireEdit() || !ctx.activeTable, reason: () => ctx.t('Place the cursor in a table first'), execute: () => ctx.tableEdit('colLeft') });
  add('format.tableColRight', 'Insert column right', 'Table2', '', { disabled: () => requireEdit() || !ctx.activeTable, reason: () => ctx.t('Place the cursor in a table first'), execute: () => ctx.tableEdit('colRight') });
  add('format.tableDeleteRow', 'Delete row', 'Table2', '', { disabled: () => requireEdit() || !ctx.activeTable || (ctx.activeTableBlock?.rows?.length || 0) <= 1, reason: () => ctx.t('A table needs at least one row'), execute: () => ctx.tableEdit('deleteRow') });
  add('format.tableDeleteCol', 'Delete column', 'Table2', '', { disabled: () => requireEdit() || !ctx.activeTable || (ctx.activeTableBlock?.rows?.[0]?.length || 0) <= 1, reason: () => ctx.t('A table needs at least one column'), execute: () => ctx.tableEdit('deleteCol') });
  add('format.tableDelete', 'Delete table', 'Trash2', '', { disabled: () => requireEdit() || !ctx.activeTable, reason: () => ctx.t('Place the cursor in a table first'), execute: () => ctx.tableEdit('deleteTable') });
  add('format.tableSortAsc', 'Sort table A to Z', 'ListOrdered', '', { disabled: () => requireEdit() || !ctx.activeTable, reason: () => ctx.t('Place the cursor in a table first'), execute: () => ctx.tableSort('asc') });
  add('format.tableSortDesc', 'Sort table Z to A', 'ListOrdered', '', { disabled: () => requireEdit() || !ctx.activeTable, reason: () => ctx.t('Place the cursor in a table first'), execute: () => ctx.tableSort('desc') });
  add('format.tableMerge', 'Merge cells', 'Table2', '', { disabled: () => requireEdit() || !ctx.activeTable || !ctx.tableCanMerge, reason: () => !ctx.activeTable ? ctx.t('Place the cursor in a table first') : ctx.t('Select two or more cells to merge.'), execute: ctx.mergeSelectedCells });
  add('format.tableUnmerge', 'Unmerge cells', 'Table2', '', { disabled: () => requireEdit() || !ctx.activeTable || !ctx.tableCanUnmerge, reason: () => !ctx.activeTable ? ctx.t('Place the cursor in a table first') : ctx.t('Select a merged cell to unmerge.'), execute: ctx.unmergeSelectedCells });
  add('format.tableDistributeRows', 'Distribute rows', 'AlignJustify', '', { keywords: 'table equal row height', disabled: () => requireEdit() || !ctx.activeTable, reason: () => ctx.t('Place the cursor in a table first'), execute: ctx.distributeTableRows });
  add('format.tableDistributeCols', 'Distribute columns', 'Columns2', '', { keywords: 'table equal column width', disabled: () => requireEdit() || !ctx.activeTable, reason: () => ctx.t('Place the cursor in a table first'), execute: ctx.distributeTableCols });
  add('format.tableOptions', 'Table options', 'TableProperties', '', { disabled: () => requireEdit() || !ctx.activeTable, reason: () => ctx.t('Place the cursor in a table first'), execute: () => ctx.openTableOptions() });
  add('format.imageOptions', 'Image options', 'Image', '', { disabled: () => requireEdit() || !ctx.activeImage, reason: () => !ctx.activeImage ? ctx.t('Select an image first') : editReason(), execute: ctx.openImageOptions });
  add('format.imageCrop', 'Crop image', 'Image', '', { disabled: () => requireEdit() || !ctx.activeImage, reason: () => !ctx.activeImage ? ctx.t('Select an image first') : editReason(), execute: ctx.openImageCrop });
  add('format.imageReset', 'Reset image', 'RotateCcw', '', { disabled: () => requireEdit() || !ctx.activeImage, reason: () => !ctx.activeImage ? ctx.t('Select an image first') : editReason(), execute: ctx.resetActiveImage });
  add('format.imageReplaceUpload', 'Upload from computer', 'Upload', '', { disabled: () => requireEdit() || !ctx.activeImage, reason: () => !ctx.activeImage ? ctx.t('Select an image first') : editReason(), execute: ctx.replaceImageUpload });
  add('format.imageReplaceFiles', 'Choose from Files', 'Image', '', { disabled: () => requireEdit() || !ctx.activeImage, reason: () => !ctx.activeImage ? ctx.t('Select an image first') : editReason(), execute: ctx.replaceImageFiles });
  add('format.imageReplaceUrl', 'By URL', 'Link2', '', { disabled: () => requireEdit() || !ctx.activeImage, reason: () => !ctx.activeImage ? ctx.t('Select an image first') : editReason(), execute: ctx.replaceImageUrl });
  add('format.imageDelete', 'Delete image', 'Trash2', '', { disabled: () => requireEdit() || !ctx.activeImage, reason: () => ctx.t('Select an image first'), execute: ctx.deleteActiveImage });
  add('format.bordersShading', 'Borders and shading', 'Square', '', { disabled: () => requireEdit() || !activeBlock(), reason: editReason, execute: ctx.openBordersShading });

  // ---------- Tools ----------
  add('tools.spellcheck', 'Show spelling suggestions', 'SpellCheck', 'Mod+Alt+X', { active: () => ctx.spellcheck, execute: ctx.toggleSpellcheck });
  add('tools.wordCount', 'Word count', 'Hash', 'Mod+Shift+C', { keywords: 'words characters pages', execute: ctx.openWordCount });
  add('tools.suggestions', 'Review suggested edits', 'ListChecks', '', { active: () => ctx.panel === 'comments' && ctx.commentsFilter === 'suggestions', execute: ctx.openSuggestions });
  add('tools.acceptAll', 'Accept all suggestions', 'CheckCheck', '', { disabled: () => !ctx.hasOpenSuggestions || requireEdit(), reason: () => !ctx.hasOpenSuggestions ? ctx.t('There are no open suggestions') : editReason(), execute: ctx.acceptAllSuggestions });
  add('tools.rejectAll', 'Reject all suggestions', 'XCircle', '', { disabled: () => !ctx.hasOpenSuggestions || requireEdit(), reason: () => !ctx.hasOpenSuggestions ? ctx.t('There are no open suggestions') : editReason(), execute: ctx.rejectAllSuggestions });
  add('tools.compare', 'Compare documents', 'GitCompare', '', { disabled: () => !canEdit() || ctx.mode !== 'editing', reason: editReason, execute: ctx.openCompare });
  for (const [tool, label, icon, keywords] of [
    ['citations', 'Citations', 'BookOpen', 'research sources references bibliography APA MLA Chicago'],
    ['variables', 'Variables', 'Braces', 'reusable values template fields'],
    ['linked', 'Linked objects', 'Link', 'charts sheets update sources'],
  ]) {
    add('tools.' + tool, label, icon, '', {
      keywords, active: () => ctx.panel === tool, execute: () => ctx.openToolPanel(tool),
    });
  }
  add('tools.addToTasks', 'Add to Tasks', 'CheckSquare', '', { keywords: 'task create follow up checklist', disabled: requireEdit, reason: editReason, execute: ctx.addToTasks });
  const lineNumbersDisabled = () => requireEdit() || Boolean(ctx.pageless && !ctx.lineNumbersEnabled);
  const lineNumbersReason = () => ctx.pageless && !ctx.lineNumbersEnabled ? ctx.t('Line numbers are available in Pages mode.') : editReason();
  add('tools.lineNumbersToggle', 'Show line numbers', 'Hash', '', { active: () => Boolean(ctx.lineNumbersEnabled), disabled: lineNumbersDisabled, reason: lineNumbersReason, execute: ctx.toggleLineNumbers });
  add('tools.lineNumbersOptions', 'Line numbering options', 'Settings2', '', { disabled: lineNumbersDisabled, reason: lineNumbersReason, execute: ctx.openLineNumberOptions });
  add('tools.voiceTyping', 'Voice typing', 'Mic', 'Mod+Shift+S', { keywords: 'speech dictation microphone', disabled: () => !ctx.voiceAvailable || !canEdit() || ctx.mode !== 'editing', reason: () => !ctx.voiceAvailable ? ctx.t('Voice typing is not supported in this browser') : editReason(), execute: ctx.openVoiceTyping });
  add('tools.preferences', 'Preferences', 'SlidersHorizontal', '', { keywords: 'smart quotes auto capitalize detect links', execute: ctx.openPreferences });

  // ---------- Help ----------
  add('help.menuSearch', 'Search the menus', 'Search', 'Alt+/', { keywords: 'command palette find command', execute: ctx.openMenuSearch });
  add('help.shortcuts', 'Keyboard shortcuts', 'Keyboard', 'Mod+/', { keywords: 'keys hotkeys', execute: ctx.openShortcuts });

  // Dynamic template, saved block and table-of-contents commands.
  for (const template of ctx.templates || []) {
    add('file.template.' + template.id, ctx.t(template.label), template.id === 'blank' ? 'FilePlus' : 'LayoutTemplate', '', {
      keywords: 'new template gallery ' + template.description,
      execute: () => ctx.newFromTemplate(template.id),
    });
  }
  for (const saved of ctx.reusableBlocks || []) {
    add('insert.saved.' + saved.id, saved.name, 'Bookmark', '', {
      disabled: requireEdit, reason: editReason,
      execute: () => ctx.insertPreset('saved:' + saved.id),
    });
  }
  add('insert.removedSaved', 'More building blocks', 'Blocks', '', { disabled: requireEdit, reason: editReason, execute: () => ctx.openInsertDialog() });

  return commands;
}

export function buildDocumentMenus(ctx, commands) {
  const byId = new Map(commands.map(command => [command.id, command]));
  const cmd = (id, label) => ({ type: 'command', command: byId.get(id), label });
  const sub = (id, label, icon, items) => ({ type: 'submenu', id, label, icon, items });
  const sep = () => ({ type: 'separator' });
  const templateItems = (ctx.templates || []).map(template => cmd('file.template.' + template.id));
  const languageItems = DOCUMENT_LANGUAGES.map(([code]) => cmd('file.language.' + code));
  const downloadItems = DOCUMENT_EXPORTS.map(([format]) => cmd('file.download.' + format));
  const zoomItems = DOCUMENT_ZOOMS.map(zoom => cmd('view.zoom.' + zoom));
  const styleItems = ['normal', 'title', 'subtitle', 'heading1', 'heading2', 'heading3', 'heading4', 'heading5', 'heading6'].map(style => cmd('format.style.' + style));
  const imageItems = [cmd('insert.imageUpload'), cmd('insert.imageFiles'), cmd('insert.imageUrl')];
  const coverItems = [cmd('insert.coverUpload'), cmd('insert.coverFiles'), cmd('insert.coverUrl'), sep(), cmd('insert.coverRemove')];
  const breakItems = [cmd('insert.pageBreak'), cmd('insert.columnBreak'), cmd('insert.sectionBreakNext'), cmd('insert.sectionBreakContinuous')];
  const pageElementItems = [cmd('insert.toc'), sep(), cmd('insert.watermark'), cmd('insert.footnote')];
  const presetItems = [
    ...['meetingNotes', 'emailDraft', 'calendarEvent', 'code', 'bookmark', 'signature', 'taskTracker', 'decisionLog', 'reviewTracker'].map(key => cmd('insert.preset.' + key)),
    ...((ctx.reusableBlocks || []).length ? [sep(), ...ctx.reusableBlocks.map(row => cmd('insert.saved.' + row.id))] : []),
    sep(), cmd('insert.removedSaved'),
  ];
  const chipItems = ['date', 'person', 'file', 'event', 'place', 'dropdown', 'task', 'status'].map(kind => cmd('insert.chip.' + kind));
  const drawingItems = [cmd('insert.drawingNew')];
  const chartItems = [...['bar', 'column', 'line', 'pie'].map(kind => cmd('insert.chart.' + kind)), sep(), cmd('insert.chart.fromSheets')];
  const directionItems = [cmd('format.direction.ltr'), cmd('format.direction.rtl')];
  const tableItems = [
    cmd('format.tableRowAbove'), cmd('format.tableRowBelow'), cmd('format.tableDeleteRow'), sep(),
    cmd('format.tableColLeft'), cmd('format.tableColRight'), cmd('format.tableDeleteCol'), sep(),
    cmd('format.tableMerge'), cmd('format.tableUnmerge'), sep(),
    cmd('format.tableDistributeRows'), cmd('format.tableDistributeCols'), sep(),
    cmd('format.tableOptions'), cmd('format.tableHeader'), sep(),
    cmd('format.tableSortAsc'), cmd('format.tableSortDesc'), sep(), cmd('format.tableDelete'),
  ];
  const textItems = [
    cmd('format.bold'), cmd('format.italic'), cmd('format.underline'), cmd('format.strike'), cmd('format.smallCaps'), sep(),
    cmd('format.superscript'), cmd('format.subscript'), sep(),
    sub('format.size', 'Size', 'Type', [cmd('format.fontSizeIncrease'), cmd('format.fontSizeDecrease')]),
    sub('format.case', 'Capitalization', 'CaseSensitive', [cmd('format.case.lower'), cmd('format.case.upper'), cmd('format.case.title')]),
  ];
  const alignItems = [
    cmd('format.align.left', 'Left'), cmd('format.align.center', 'Center'), cmd('format.align.right', 'Right'), cmd('format.align.justify', 'Justify'), sep(),
    cmd('format.indentOptions'), cmd('format.outdent'), cmd('format.indent'),
  ];
  const spacingItems = [cmd('format.lineSpacing.1'), cmd('format.lineSpacing.1.15'), cmd('format.lineSpacing.1.5'), cmd('format.lineSpacing.2'), sep(), cmd('format.customSpacing'), sep(), cmd('format.spaceBeforeAdd'), cmd('format.spaceBeforeRemove'), cmd('format.spaceAfterAdd'), cmd('format.spaceAfterRemove'), sep(), cmd('format.keepWithNext'), cmd('format.keepLinesTogether'), cmd('format.preventSingleLines'), cmd('format.pageBreakBefore')];
  const columnsItems = [cmd('format.columns.1'), cmd('format.columns.2'), cmd('format.columns.3'), sep(), cmd('format.columnsOptions')];
  const listItems = [cmd('format.list.bullets'), cmd('format.list.numbers'), cmd('format.list.checklist'), sep(), cmd('format.list.restart')];
  const headerFooterItems = [cmd('insert.header'), cmd('insert.footer'), sep(), cmd('format.removeHeader'), cmd('format.removeFooter'), sep(), cmd('insert.headerFooter')];
  const pageNumberItems = [cmd('insert.pageNumbers'), cmd('format.removePageNumbers')];
  const orientationItems = [cmd('format.orientation.portrait'), cmd('format.orientation.landscape')];
  const imageOptionsItems = [
    cmd('format.imageOptions'), cmd('format.imageCrop'), cmd('format.imageReset'),
    sub('format.imageReplace', 'Replace image', 'Image', [cmd('format.imageReplaceUpload'), cmd('format.imageReplaceFiles'), cmd('format.imageReplaceUrl')]),
    sep(), cmd('format.imageDelete'),
  ];
  const suggestionItems = [cmd('tools.suggestions'), sep(), cmd('tools.acceptAll'), cmd('tools.rejectAll')];
  const lineNumberItems = [cmd('tools.lineNumbersToggle'), cmd('tools.lineNumbersOptions')];

  return [
    {
      id: 'file', label: 'File', items: [
        sub('file.newMenu', 'New', 'FilePlus', [cmd('file.new'), sep(), ...templateItems]),
        cmd('file.open'), cmd('file.copy'), cmd('file.share'),
        sub('file.email', 'Email', 'Mail', [cmd('file.emailDraft')]),
        sub('file.download', 'Download', 'Download', downloadItems), sep(),
        cmd('file.rename'), cmd('file.move'), cmd('file.shortcut'), cmd('file.trash'), sep(),
        sub('file.versionHistory', 'Version history', 'History', [cmd('file.history'), cmd('file.nameVersion')]),
        cmd('file.offline'), sep(), cmd('file.details'), sub('file.language', 'Language', 'Globe', languageItems), sep(),
        cmd('file.pageSetup'), cmd('file.printPreview'), cmd('file.print'),
      ],
    },
    {
      id: 'edit', label: 'Edit', items: [
        cmd('edit.undo'), cmd('edit.redo'), sep(), cmd('edit.cut'), cmd('edit.copy'), cmd('edit.copyMarkdown'),
        cmd('edit.paste'), cmd('edit.pastePlain'), cmd('edit.pasteMarkdown'), sep(),
        cmd('edit.selectAll'), cmd('edit.delete'), sep(), cmd('edit.find'),
      ],
    },
    {
      id: 'view', label: 'View', items: [
        sub('view.mode', 'Mode', 'Eye', [cmd('view.mode.editing'), cmd('view.mode.suggesting'), cmd('view.mode.commenting'), cmd('view.mode.viewing')]),
        sub('view.commentsMenu', 'Comments', 'MessageSquare', [cmd('view.comments'), cmd('view.commentsHide')]), sep(),
        cmd('view.rail'), sep(),
        sub('view.textWidth', 'Text width', 'Columns2', [cmd('view.textWidth.narrow'), cmd('view.textWidth.medium'), cmd('view.textWidth.wide'), cmd('view.textWidth.full')]), sep(),
        cmd('view.printLayout'), cmd('view.ruler'), cmd('view.equationToolbar'), cmd('view.nonPrinting'), cmd('view.markups'), sep(),
        sub('view.zoom', 'Zoom', 'ZoomIn', zoomItems), sep(), cmd('view.fullScreen'),
      ],
    },
    {
      id: 'insert', label: 'Insert', items: [
        sub('insert.image', 'Image', 'Image', imageItems), sub('insert.cover', 'Cover image', 'Image', coverItems), sep(),
        sub('insert.tableMenu', 'Table', 'Table2', [cmd('insert.table')]),
        sub('insert.buildingBlocks', 'Building blocks', 'Blocks', presetItems),
        sub('insert.chips', 'Smart chips', 'Sparkles', chipItems), sep(),
        cmd('insert.link'),
        sub('insert.drawingMenu', 'Drawing', 'Shapes', drawingItems),
        sub('insert.chartMenu', 'Chart', 'BarChart3', chartItems), sep(),
        sub('insert.symbols', 'Symbols', 'Omega', [cmd('insert.emoji'), cmd('insert.specialCharacter')]),
        cmd('insert.equation'), sep(), cmd('insert.tab'), cmd('insert.divider'),
        sub('insert.break', 'Break', 'SeparatorHorizontal', breakItems), sep(),
        cmd('insert.bookmark'), sub('insert.pageElements', 'Page elements', 'LayoutTemplate', pageElementItems), sep(), cmd('insert.comment'),
      ],
    },
    {
      id: 'format', label: 'Format', items: [
        ...directionItems, sep(),
        sub('format.text', 'Text', 'Type', textItems),
        sub('format.styles', 'Paragraph styles', 'Heading', styleItems),
        sub('format.alignIndent', 'Align and indent', 'AlignLeft', alignItems),
        sub('format.spacing', 'Line & paragraph spacing', 'AlignJustify', spacingItems),
        sub('format.columnsMenu', 'Columns', 'Columns2', columnsItems),
        sub('format.lists', 'Bullets and numbering', 'List', listItems),
        sub('format.headersFooters', 'Headers and footers', 'PanelTop', headerFooterItems),
        sub('format.pageNumbersMenu', 'Page numbers', 'Hash', pageNumberItems),
        sub('format.orientationMenu', 'Page orientation', 'RotateCw', orientationItems),
        cmd('format.pageMode'), sep(),
        sub('format.table', 'Table', 'Table2', tableItems),
        sub('format.image', 'Image', 'Image', imageOptionsItems),
        sub('format.bordersLines', 'Borders and lines', 'Square', [cmd('format.bordersShading')]), sep(), cmd('format.clear'),
      ],
    },
    {
      id: 'tools', label: 'Tools', items: [
        sub('tools.spelling', 'Spelling and grammar', 'SpellCheck', [cmd('tools.spellcheck')]),
        cmd('tools.wordCount'),
        sub('tools.suggestionsMenu', 'Review suggested edits', 'ListChecks', suggestionItems),
        cmd('tools.compare'), cmd('tools.citations'), cmd('tools.addToTasks'), cmd('tools.variables'), sep(),
        cmd('tools.linked'),
        sub('tools.lineNumbersMenu', 'Line numbers', 'Hash', lineNumberItems), sep(),
        cmd('tools.voiceTyping'), cmd('tools.preferences'),
      ],
    },
    {
      id: 'help', label: 'Help', items: [
        cmd('help.menuSearch'), cmd('help.shortcuts'),
      ],
    },
  ];
}

export function flattenMenuCommands(menus, path = []) {
  const out = [];
  for (const item of menus) {
    if (!item) continue;
    if (item.type === 'command' && item.command) {
      const label = item.label || item.command.label;
      out.push({ command: item.command, label, path: [...path, label].join(' › '), top: path[0] || '', trail: path });
    } else if (item.type === 'submenu') {
      out.push(...flattenMenuCommands(item.items, [...path, item.label]));
    } else if (Array.isArray(item.items)) {
      out.push(...flattenMenuCommands(item.items, [...path, item.label]));
    }
  }
  return out;
}
export function searchMenuCommands(menus, query) {
  const flat = flattenMenuCommands(menus);
  const q = String(query || '').trim().toLowerCase();
  if (!q) return flat.slice(0, 120);
  const tokens = q.split(/\s+/);
  return flat.map(entry => {
    const displayLabel = entry.label || entry.command.label;
    const haystack = `${displayLabel} ${entry.command.label} ${entry.path} ${entry.command.keywords || ''} ${entry.command.shortcut || ''}`.toLowerCase();
    if (!tokens.every(token => haystack.includes(token))) return null;
    const label = displayLabel.toLowerCase();
    const score = label === q ? 0 : label.startsWith(q) ? 1 : label.includes(q) ? 2 : 3;
    return { entry, score };
  }).filter(Boolean).sort((a, b) => a.score - b.score).slice(0, 80).map(row => row.entry);
}

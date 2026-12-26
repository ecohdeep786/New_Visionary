import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { workspaceAppsCopy } from '../src/lib/workspaceAppsCopy.js';
import { NOTE_COLORS, normalizeNoteColor } from '../src/lib/noteFormat.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');

test('Notes palette locks the live 12-colour gallery, labels and legacy aliases', () => {
  assert.deepEqual(NOTE_COLORS.map(color => color.id), [
    'default', 'coral', 'peach', 'sand', 'mint', 'sage', 'fog', 'storm', 'dusk', 'blossom', 'clay', 'chalk',
  ]);
  assert.deepEqual(NOTE_COLORS.map(color => color.swatch), [
    '#ffffff', '#faafa8', '#f39f76', '#fff8b8', '#e2f6d3', '#b4ddd3',
    '#d4e4ed', '#aeccdc', '#d3bfdb', '#f6e2dd', '#e9e3d4', '#efeff1',
  ]);
  assert.deepEqual(NOTE_COLORS.map(color => color.label), [
    'Default', 'Coral', 'Peach', 'Sand', 'Mint', 'Sage', 'Fog', 'Storm', 'Dusk', 'Blossom', 'Clay', 'Chalk',
  ]);
  assert.equal(new Set(NOTE_COLORS.map(color => color.swatch)).size, 12);
  assert.equal(normalizeNoteColor('white'), 'default');
  assert.equal(normalizeNoteColor('red'), 'coral');
  assert.equal(normalizeNoteColor('orange'), 'peach');
  assert.equal(normalizeNoteColor('yellow'), 'sand');
  assert.equal(normalizeNoteColor('green'), 'mint');
  assert.equal(normalizeNoteColor('teal'), 'sage');
  assert.equal(normalizeNoteColor('blue'), 'fog');
  assert.equal(normalizeNoteColor('darkBlue'), 'storm');
  assert.equal(normalizeNoteColor('purple'), 'dusk');
  assert.equal(normalizeNoteColor('pink'), 'blossom');
  assert.equal(normalizeNoteColor('brown'), 'clay');
  assert.equal(normalizeNoteColor('gray'), 'chalk');
  assert.equal(normalizeNoteColor('lavender'), 'dusk');
  assert.equal(normalizeNoteColor('blush'), 'blossom');
  for (const old of ['white', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'darkBlue', 'purple', 'pink', 'brown', 'gray']) {
    assert.ok(!NOTE_COLORS.some(color => color.id === old), `${old} is no longer a canonical palette id`);
  }
});

test('Notes top bar, five-item navigation and flat layout mirror the live Keep screenshot', () => {
  const page = read('src/pages/dashboard/WorkspaceNotes.jsx');
  const css = read('src/styles/notes-google-material3.css');
  assert.match(page, /import '@\/styles\/notes-google-material3\.css';/);
  assert.match(page, /from '@\/lib\/noteFormat'/);
  assert.doesNotMatch(page, /EditorToolPanel|EditorHeader|CommentsPanel|VersionHistoryPanel|ResourceShareDialog/);

  // Top bar: menu, Search (#f0f4f9, 48px), single view toggle, Settings gear. The shared shell owns branding.
  for (const token of [
    'className="notes-topbar"', '<SearchField', 'label={t(\'Search\')}',
    'clearLabel={t(\'Clear search\')}', 'List view', 'Grid view', 't(\'Settings\')', 'setSettingsOpen(true)',
  ]) assert.ok(page.includes(token), `Notes top bar exposes ${token}`);
  assert.doesNotMatch(page, /notes-topbar-wordmark|WorkspaceAppLogo/);
  assert.doesNotMatch(page, /notes-pane-head|notes-template-btn|NOTE_TEMPLATES|templateNote|LayoutTemplate|NotebookPen|t\('New'\)|t\('Template'\)/);

  // Left navigation: exactly Notes, Reminders, Edit labels, Archive, Bin — no counts, no label list, no extras.
  const nav = page.slice(page.indexOf('<aside className="notes-nav"'), page.indexOf('</aside>'));
  for (const token of ['t(\'Notes\')', 't(\'Reminders\')', 't(\'Edit labels\')', 't(\'Archive\')', 't(\'Bin\')', 'Lightbulb', 'Bell', 'Pencil', 'Trash2']) {
    assert.ok(nav.includes(token), `Notes nav exposes ${token}`);
  }
  assert.equal((nav.match(/<button /g) || []).length, 5, 'left navigation has exactly five items');
  assert.match(nav, /aria-current=\{view === 'notes' && !filterTag \? 'page' : undefined\}/);
  assert.match(nav, /onClick=\{\(\) => setLabelsOpen\(true\)\}/);
  assert.doesNotMatch(page, /selectView\('all'\)|selectView\('pinned'\)|selectView\('shared'\)|selectView\('trash'\)|t\('All notes'\)|t\('Shared'\)/);
  assert.doesNotMatch(page, /notes-rail-brand|notes-rail-foot|notes-nav-count|notes-label-nav|notes-nav-section|Notes stay private in your workspace/);
  assert.doesNotMatch(page, /selectFilter|filter === 'all'|filter === 'pinned'|filter === 'shared'/);

  // Flat 280px nav, #feefc3 pill, no rounded layout card or tint.
  assert.match(css, /grid-template-columns: 280px minmax\(0, 1fr\);/);
  assert.match(css, /--notes-active-bg: #feefc3;/);
  assert.match(css, /height: 64px;/);
  assert.match(css, /--notes-search: #f0f4f9;/);
  assert.match(css, /border-radius: 0 25px 25px 0;/);
  assert.match(css, /\.notes-layout[\s\S]*?border: 0;[\s\S]*?border-radius: 0;[\s\S]*?box-shadow: none;/);
  assert.doesNotMatch(css, /border-radius: 28px/);
});

test('Notes board keeps the centered 600x46 Take a note pill, inline composer and row-major 240px cards', () => {
  const page = read('src/pages/dashboard/WorkspaceNotes.jsx');
  const css = read('src/styles/notes-google-material3.css');
  const quick = page.slice(page.indexOf('function QuickCapture'), page.indexOf('function NoteCard('));
  for (const token of ['notes-quick-capture', 'notes-quick-open', 't(\'Take a note…\')', 't(\'New list\')', 't(\'New note with drawing\')', 't(\'New note with image\')', 'CheckSquare', 'PenLine', 'ImageIcon']) {
    assert.ok(quick.includes(token), `Quick capture exposes ${token}`);
  }
  assert.doesNotMatch(page, /t\('Checklist'\)/);
  assert.match(page, /onNote=\{\(\) => openDraft\(blankNote\(\)\)\}/);
  assert.match(page, /onList=\{\(\) => openDraft\(newListContent\(\)\)\}/);
  assert.match(page, /onDrawing=\{\(\) => openDraft\(blankNote\(\), \{ startDrawing: true \}\)\}/);
  assert.match(page, /draft\s*\?\s*<NoteEditor key=\{draft\.key\} inline draftContent=\{draft\.content\} startDrawing=\{draft\.startDrawing === true\} \{\.\.\.editorProps\} \/>/);
  assert.match(page, /const result = await client\.appCreate\('notes', fileName, notePayload\(current\)\)/);
  assert.match(page, /if \(current && !noteIsEmpty\(current\)\) \{/);
  assert.match(page, /if \(noteIsEmpty\(current\) \|\| savingRef\.current\) return null;/);
  assert.match(page, /function handleQuickImage\(file\) \{[\s\S]*?if \(!isImageFile\(file\)\) \{ setCreateError\(t\('Choose an image file\.'\)\); return; \}[\s\S]*?openDraft\(blankNote\(\{ attachments:/);
  assert.match(css, /width: 600px;[\s\S]*?height: 46px;/);
  assert.match(css, /margin: 0 auto 16px;/);

  for (const token of ['notes-section-label', 't(\'Pinned\')', 't(\'Others\')', 'notes-card-masonry', 'notes-card-column']) {
    assert.ok(page.includes(token), `Board exposes ${token}`);
  }
  assert.match(page, /const grouped = view === 'notes' \|\| Boolean\(filterTag\);/);
  assert.match(page, /cards\.forEach\(\(card, index\) => \{ buckets\[index % count\]\.push\(card\); \}\);/);
  assert.match(page, /\(Date\.parse\(b\.note\.createdAt \|\| b\.note\.updatedAt\) \|\| 0\) - \(Date\.parse\(a\.note\.createdAt \|\| a\.note\.updatedAt\) \|\| 0\)/);
  assert.match(css, /flex: 0 0 240px; width: 240px;/);
  assert.match(css, /gap: 16px;/);
  assert.match(css, /font-size: 11px;[\s\S]*?letter-spacing: \.8px;[\s\S]*?text-transform: uppercase;/);
  assert.match(css, /border: 1px solid var\(--note-border\);/);
  assert.match(css, /border-radius: 8px;/);
  assert.match(css, /--note-border: #e0e0e0;/);
  assert.doesNotMatch(css, /color-mix/);

  // Live empty-state copy and Bin banner.
  for (const token of [
    'Notes that you add appear here', 'Your archived notes appear here', 'Notes with upcoming reminders appear here',
    'No matching results.', 'No notes with this label yet', 'No notes in Recycle Bin',
    'Notes in the Recycle Bin are deleted after 7 days.', 'Empty bin? All notes in Recycle Bin will be permanently deleted.',
    'Empty Bin', 'notes-bin-banner', 'emptyTitle',
  ]) assert.ok(page.includes(token), `Notes exposes empty/bin copy ${token}`);
});

test('Notes cards show title, list rows, chips and live hover actions; invented card extras are removed', () => {
  const page = read('src/pages/dashboard/WorkspaceNotes.jsx');
  const card = page.slice(page.indexOf('function NoteCard('), page.indexOf('function NoteCardMasonry('));
  for (const token of [
    'notes-card-title', 'notes-card-text', 'notes-card-checklist', 'notes-card-chips', 'notes-reminder-chip',
    'data-overdue', 'notes-attachment-chip', 'notes-label-chip', 'notes-card-actions', 't(\'Delete note\')', 't(\'Make a copy\')',
    't(pinned ? \'Unpin\' : \'Pin\')', 't(archived ? \'Unarchive\' : \'Archive\')', 't(\'Restore\')', 't(\'Delete forever\')', 'NoteColorMenu',
    'CardReminderMenu', 't(\'Remind me\')', 't(\'Collaborator\')', 't(\'Add image\')', 'onRemind(card, iso)', 'onCollaborator(card)', 'onAddImage(card)',
    't(\'List item\')', 'onFilterLabel(tag)', 'notes-card-pin-wrap',
  ]) assert.ok(card.includes(token), `NoteCard exposes ${token}`);
  assert.doesNotMatch(card, /Open<\/DropdownMenuItem>|t\('Open'\)|t\('Move to trash'\)|t\('Archived'\)|t\('Shared'\)|Linked notes|notes-card-date|progress|checklist-more|notes-pin-marker/);
  assert.doesNotMatch(page, /notes-card-date|notes-card-progress|notes-progress-track|notes-progress-label|role="progressbar"|notes-card-checklist-more|checklistPercent|checklistProgress|t\('Archived'\)|t\('Shared'\)|t\('Open'\)|t\('Move to trash'\)/);
  assert.match(card, /aria-label=\{t\(pinned \? 'Unpin' : 'Pin'\)\}/);
  assert.match(card, /<Pin size=\{18\} fill=\{pinned \? 'currentColor' : 'none'\}/);
});

test('Notes editor is a 600px note card with live meta row, toolbar order, Close text button and More order', () => {
  const page = read('src/pages/dashboard/WorkspaceNotes.jsx');
  const editor = page.slice(page.indexOf('function NoteEditor('), page.indexOf('export default function WorkspaceNotes()'));
  for (const token of [
    'inline = false', 'className="notes-editor-dialog"', 'note-editor-inline', 'note-editor-card', 'note-title-input',
    'placeholder={t(\'Title\')}', 'NoteBody', 'placeholder={t(\'Take a note…\')}', 'note-editor-pin', 'note-editor-meta',
    't(\'Edited at {time}\', { time: editedLabel })', 't(list ? \'List\' : \'Note\')', 'note-toolbar', 'note-tool-icon',
    't(\'Formatting options\')', 't(\'Background options\')', 't(\'Remind me\')', 't(\'Collaborator\')', 't(\'Add image\')',
    't(content.archived ? \'Unarchive\' : \'Archive\')', 't(\'More\')', 't(\'Undo\')', 't(\'Redo\')', 'note-close-btn', 't(\'Close\')',
    't(tags.length ? \'Change labels\' : \'Add label\')', 't(\'Make a copy\')', 't(list ? \'Hide tick boxes\' : \'Show tick boxes\')',
    't(\'Copy to Docs\')', 't(\'Version history\')', 't(\'Delete note\')',
    'note-list-items', 'note-list-input', 'note-list-actions', 'note-list-add', 'toggleChecklistIndent', 'moveChecklistItem',
    't(\'Mark item done\')', 't(\'List item\')', 't(\'Indent item\')', 't(\'Outdent item\')', 't(\'Move up\')', 't(\'Move down\')', 't(\'Remove item\')',
    'note-format-bar', 'formatOpen', 't(\'Bold\')', 't(\'Italic\')', 't(\'Underline\')', 't(\'Heading 1\')', 't(\'Heading 2\')', 't(\'Normal text\')', 't(\'Remove formatting\')',
    'note-label-chips', 'LabelNoteDialog', 'ReminderPicker',
    'note-images', 'NoteImage', 'note-file-chips', 'AttachmentChip', 't(\'Choose an image file.\')',
  ]) assert.ok(editor.includes(token), `NoteEditor exposes ${token}`);
  assert.doesNotMatch(editor, /Back to list|'Saved'|t\('Share'\)|CommentsPanel|VersionHistoryPanel|ResourceShareDialog|Linked notes|note-linked|Notebook|t\('Tags'\)|Details|Export note|Plain text|Markdown|Convert to document|note-attachments|Attach file|note-stats|note-details|saveState|EditorHeader|hasSelection|checkSelection|Take a note\.\.\./);
  assert.match(editor, /const card = <div className="note-editor-card"/);
  assert.match(editor, /if \(inline\) return <div className="note-editor-inline">\{card\}\{extras\}<\/div>;/);
  assert.match(editor, /<button type="button" className="note-close-btn" onClick=\{\(\) => void requestClose\(\)\}>\{t\('Close'\)\}<\/button>/);

  // Live More menu order: Add/Change labels, Make a copy, Show/Hide tick boxes, Copy to Docs, Version history, Delete note.
  const more = editor.slice(editor.indexOf("aria-label={t('More')}"), editor.indexOf('</DropdownMenuContent>', editor.indexOf("aria-label={t('More')}")));
  const order = [
    "t(tags.length ? 'Change labels' : 'Add label')", "t('Add drawing')", "t('Make a copy')", "t(list ? 'Hide tick boxes' : 'Show tick boxes')",
    "t('Copy to Docs')", "t('Version history')", '<DropdownMenuSeparator />', "t('Delete note')",
  ].map(token => more.indexOf(token));
  assert.ok(order.every((index, position) => index >= 0 && (position === 0 || index > order[position - 1])), JSON.stringify(order));

  // Toolbar order: Formatting options, Background options, Remind me, Collaborator, Add image, Archive, More, Undo, Redo, Close.
  const toolbar = editor.slice(editor.indexOf('<footer className="note-toolbar">'), editor.indexOf('</footer>', editor.indexOf('<footer className="note-toolbar">')));
  const toolbarOrder = [
    "t('Formatting options')", "t('Background options')", "t('Remind me')", "t('Collaborator')", "t('Add image')",
    "t(content.archived ? 'Unarchive' : 'Archive')", "t('More')", "t('Undo')", "t('Redo')", 'note-close-btn',
  ].map(token => toolbar.indexOf(token));
  assert.ok(toolbarOrder.every((index, position) => index >= 0 && (position === 0 || index > toolbarOrder[position - 1])), JSON.stringify(toolbarOrder));

  const reminderPicker = page.slice(page.indexOf('function ReminderPicker('), page.indexOf('function LabelNoteDialog('));
  for (const token of ['t(\'Remind me later\')', 'REMINDER_QUICK_PRESETS.map', 't(\'Select date and time\')', 'REMINDER_PRESETS.map', 't(\'Delete reminder\')', 't(\'Back\')', 't(\'Save\')', 'reminderPreset(id, new Date())']) {
    assert.ok(reminderPicker.includes(token), `ReminderPicker exposes ${token}`);
  }
  assert.doesNotMatch(page, /noteWordCount|checklistPercent|checklistProgress|checklistProgress\(|formatDocument|EditorHistory/);
  assert.ok(page.includes("t('Label note')"), 'Label note dialog exposes its title');
  assert.ok(page.includes("t('Edit labels')"), 'Edit labels dialog title and nav item use the same copy');

  // Draft handling: inline composer saves on close only when content exists.
  assert.match(page, /function requestClose\(\) \{[\s\S]*?if \(current && !noteIsEmpty\(current\)\) \{[\s\S]*?const created = await ensureSaved\(\);[\s\S]*?if \(!created\) return;/);
  assert.match(page, /async function ensureSaved\(\) \{[\s\S]*?if \(noteIsEmpty\(current\) \|\| savingRef\.current\) return null;/);

  // Copy to Docs stays in the note and offers the live "Copied to Docs" + "Open Doc" snackbar; version history is download-only.
  assert.match(editor, /client\.appCreate\('documents', title, \{ title, blocks, header: '', footer: '', margins: 'normal' \}\)/);
  assert.match(editor, /setSnack\(\{ docId: result\.item\.id \}\);/);
  assert.match(editor, /t\('Copied to Docs'\)/);
  assert.match(editor, /t\('Open Doc'\)/);
  assert.doesNotMatch(editor, /restoreRevision|onOpenDocument\(result\.item\.id\)/);
  assert.match(page, /downloadBlob\(new Blob\(\[notePlainText\(normalized\)\]/);
  assert.match(page, /function VersionHistoryDialog[\s\S]*?queryFn: \(\{ signal \}\) => client\.revisions\(itemId, signal\)/);

  // Real collaborator flow uses Files shares with editor capability, no fake link/role controls.
  const collaborators = page.slice(page.indexOf('function CollaboratorDialog('), page.indexOf('function NoteEditor('));
  assert.match(collaborators, /filesClient\.shares\(itemId, signal\)/);
  assert.match(collaborators, /filesClient\.addShare\(itemId, value, 'editor'\)/);
  assert.match(collaborators, /filesClient\.revokeShare\(itemId, share\.id\)/);
  assert.match(collaborators, /t\('Only the owner can add collaborators\.'\)/);
  assert.doesNotMatch(collaborators, /createLink|revokeLink|linkExpiry|role.*viewer/);

  // Edit labels dialog with rename/delete/create and delete confirmation.
  const editLabels = page.slice(page.indexOf('function EditLabelsDialog('), page.indexOf('function NotesSettingsDialog('));
  for (const token of ['t(\'Edit labels\')', 't(\'Rename label\')', 't(\'Delete label\')', 't(\'Create new label\')', 't(\'Create\')', 't(\'Delete\')', 't(\'Done\')', 't(\'Cancel\')', 'onRename', 'onDelete', 'onCreate']) {
    assert.ok(editLabels.includes(token), `Edit labels dialog exposes ${token}`);
  }
  assert.match(page, /function renameLabel\(previous, next\) \{[\s\S]*?return mutateLabels\(/);
  assert.match(page, /function deleteLabel\(label\) \{[\s\S]*?return mutateLabels\(/);
  assert.match(page, /async function mutateLabels\(mutate\) \{/);
});

test('Notes settings dialog wires list defaults and dark theme to workspace appearance with live copy', () => {
  const page = read('src/pages/dashboard/WorkspaceNotes.jsx');
  const settings = page.slice(page.indexOf('function NotesSettingsDialog('), page.indexOf('function VersionHistoryDialog('));
  for (const token of [
    't(\'Settings\')', 't(\'Notes and lists\')', 't(\'Add new items to the bottom\')', 't(\'Move ticked items to bottom\')',
    't(\'Enable dark theme\')', 't(\'Save\')', 't(\'Cancel\')', 't(\'Preferences saved\')', 't(\'Preferences could not be saved.\')',
    'const [draft, setDraft] = useState(settings);', 'onChange(draft); onClose();',
  ]) assert.ok(settings.includes(token), `Settings dialog exposes ${token}`);
  assert.match(page, /import \{ useSettingsAction \} from '@\/hooks\/useSettingsAction';/);
  assert.match(page, /const \{ ctx, preference, displaySettings, updateDisplaySettings \} = workspaceScope;/);
  assert.match(page, /darkAction\.run\(\{ theme: next \? 'dark' : 'light' \}, preference\?\.revision \?\? 0, updateDisplaySettings\)/);
  assert.match(page, /useEffect\(\(\) => \{ cacheNoteSettings\(settings\); \}, \[settings\]\);/);
  assert.match(page, /useEffect\(\(\) => \{ cacheNoteLabels\(draftScope, customLabels\); \}, \[customLabels, draftScope\]\);/);
  assert.match(page, /addChecklistItem\(contentRef\.current\.checklist \|\| \[\], \{ toBottom: settings\.addNewItemsToBottom, afterId \}\)/);
  assert.match(page, /if \(patch\.done !== undefined && settings\.moveCheckedToBottom\) checklist = sortCheckedToBottom\(checklist\);/);
  assert.match(page, /if \(settings\.moveCheckedToBottom\) checklist = sortCheckedToBottom\(checklist\);/);
  assert.doesNotMatch(settings, /Enable sharing|Display rich link previews|Link sharing|Notes and Lists|Enable Dark Mode|Move checked items/);
});

test('Notes uses real server APIs, native lifecycle, per-user pin, order and excludes archived notes from Notes search results', () => {
  const page = read('src/pages/dashboard/WorkspaceNotes.jsx');
  for (const token of [
    'client.appList(\'notes\', {}, signal)', 'client.appList(\'notes\', { trash: 1 }, signal)', 'client.detail(note.id, signal)',
    'client.appCreate(\'notes\'', 'client.appCreate(\'documents\'', 'client.save(id, notePayload(next), revisionRef.current)',
    'filesClient.star(card.note.id, nextPinned)', 'client.trashItem(card.note.id)', 'client.trashItem(id)',
    'client.restoreItem(card.note.id)', 'client.deleteItemForever(card.note.id)', 'client.emptyTrash(\'notes\')',
    'client.renameItem(id, title)', 'filesClient.content(attachment.itemId)', 'client.revisions(itemId, signal)',
    'queryClient.invalidateQueries({ queryKey: listKey })', 'filesClient.star(id, next)',
    'saveCardContent(card.note.id, detail, { ...content, reminderAt: iso || null })', 'attachments: [...attachments, { itemId: file.id',
    'client.appCreate(\'notes\', title, { ...content, title, archived: false, pinned: false, order: undefined })',
  ]) assert.ok(page.includes(token), `Notes wires ${token}`);
  assert.match(page, /function handlePin\(card\) \{[\s\S]*?if \(card\.content\.pinned\)[\s\S]*?filesClient\.star\(card\.note\.id, nextPinned\);/);
  assert.doesNotMatch(page, /pinned: nextPinned/);
  const archiveGuard = page.indexOf('if (card.archived !== (view === \'archive\')) return false;');
  const searchGuard = page.indexOf('if (searching) return noteMatchesQuery(card.content, searchQuery);');
  assert.ok(archiveGuard > 0 && searchGuard > archiveGuard, 'archived cards are filtered out before search matching');
  assert.match(page, /if \(view === 'reminders' && !card\.content\.reminderAt\) return false;/);
  assert.match(page, /if \(filterTag && !\(card\.content\.tags \|\| \[\]\)\.includes\(filterTag\)\) return false;/);
  assert.doesNotMatch(page, /filesClient\.(?:trash|restore|deleteForever|list|rename)\(/);
  assert.doesNotMatch(page, /\bfetch\s*\(/);
});

test('Notes adds real drawing notes, persisted themes, drag reorder, 7-day bin countdown and reminder delivery', () => {
  const page = read('src/pages/dashboard/WorkspaceNotes.jsx');
  const format = read('src/lib/noteFormat.js');
  const css = read('src/styles/notes-google-material3.css');
  // Drawing editor: pointer canvas, tools, colours, undo/redo, eraser, persistence and card/editor rendering.
  for (const token of [
    'function DrawingEditor', 'function DrawingPreview', 'notes-drawing-overlay', 'notes-drawing-canvas', 'notes-drawing-toolbar',
    'onPointerDown={startStroke}', 'onPointerMove={moveStroke}', 'onPointerUp={endStroke}', 'eraseDrawingStrokes', 'drawingPath',
    'DRAWING_TOOLS.map', 'DRAWING_COLORS', 't(row.label)', 't(\'More colors\')', 't(\'Brush size\')', 't(\'Grid\')', 't(\'Clear drawing\')',
    't(\'Undo\')', 't(\'Redo\')', 't(\'Done\')', 'saveDrawing', 'createNoteDrawing', 'normalizeDrawingStrokes', 'notes-card-drawings',
    'note-drawings', 't(\'Edit drawing\')', 't(\'Remove drawing\')', 'openDrawing(null)', 't(\'Add drawing\')', 'startDrawing={draft.startDrawing === true}',
    'index: null, drawing: null',
  ]) assert.ok((page + format).includes(token) || css.includes(token), `Drawing implementation exposes ${token}`);

  // Themed backgrounds: palette, persistence, card/editor rendering, dark mode.
  for (const token of ['NOTE_THEMES', 'normalizeNoteTheme', 'Groceries', 'Food', 'Music', 'Recipes', 'Places', 'Travel', 'Celebration',
    'notes-theme-grid', 'notes-theme-thumb', 'BackgroundSwatches', 'onChangeTheme', 'data-theme={theme}', 'theme: normalizeNoteTheme(theme)',
    'handleSetTheme', 'theme: \'default\'']) {
    assert.ok((page + format + css).includes(token), `Themes expose ${token}`);
  }
  for (const theme of ['groceries', 'food', 'music', 'recipes', 'notes', 'places', 'travel', 'video', 'celebration']) {
    assert.ok(css.includes(`[data-theme="${theme}"]`), `theme stylesheet covers ${theme}`);
  }

  // Native 7-day bin countdown, delete confirmation, empty bin and reminder delivery.
  for (const token of [
    'trashRetention', 'trashRetentionLabel', 't(\'Deleted in {days} days\', { days: retention.daysLeft })', 't(\'Deleted today\')',
    't(\'Deletion pending\')', 'setDeleteForeverTarget(card)', 't(\'Delete note forever?\')', 'confirmDeleteForever', 'client.emptyTrash(\'notes\')',
    'dueReminderAlerts', 'readNoteFiredReminders', 'cacheNoteFiredReminders', 'readFiredReminders', 'storeFiredReminders', 'window.Notification.requestPermission()',
    'new window.Notification(title, { body, tag: entry.key })', 'notes-reminder-alerts', 't(\'Open note\')', 't(\'Dismiss\')',
    'splitReminderCards', 't(\'Overdue\')', 't(\'Upcoming\')', 't(\'Enable notifications\')', 't(\'Reminders are delivered while this tab is open.\')',
  ]) assert.ok((page + format + css).includes(token), `Depth behavior exposes ${token}`);

  // Manual drag reorder persisted through the note order field.
  for (const token of ['draggable={Boolean(canReorder', 'onDragStart={dragStart}', 'onDragOver={dragOverCard}', 'onDrop={dropCard}',
    'handleReorder', 'reorderNoteIds', 'sequenceNoteOrders', 'order: nextOrder', 'data-dragging', 'data-drag-over', 'canReorderNow']) {
    assert.ok((page + format + css).includes(token), `Drag reorder exposes ${token}`);
  }

  // Card More menu closes backed gaps and Bin ignores non-trashed rows from older servers.
  for (const token of ['onAddLabel(card)', 'onAddDrawing(card)', 'onToggleChecklist(card)', 't(\'Add label\')', 't(\'Add drawing\')',
    't(list ? \'Hide tick boxes\' : \'Show tick boxes\')', 'Boolean(item.trashedAt)', 'toggleCardLabel', 'handleCardToggleChecklist']) {
    assert.ok(page.includes(token), `Card organization exposes ${token}`);
  }
});

test('Notes stylesheet keeps live metrics, palette, overlay, inline editor, dark mode, responsive and accessibility contracts', () => {
  const css = read('src/styles/notes-google-material3.css');
  for (const swatch of ['#ffffff', '#faafa8', '#f39f76', '#fff8b8', '#e2f6d3', '#b4ddd3', '#d4e4ed', '#aeccdc', '#d3bfdb', '#f6e2dd', '#e9e3d4', '#efeff1']) {
    assert.ok(css.includes(swatch), `stylesheet includes ${swatch}`);
  }
  for (const id of ['default', 'coral', 'peach', 'sand', 'mint', 'sage', 'fog', 'storm', 'dusk', 'blossom', 'clay', 'chalk']) {
    assert.ok(css.includes(`[data-color="${id}"]`), `stylesheet covers ${id}`);
    assert.ok(css.includes(`.notes-color-dot[data-color="${id}"]`), `swatch dot covers ${id}`);
  }
  assert.doesNotMatch(css, /data-color="(?:white|red|orange|yellow|green|teal|blue|darkBlue|purple|pink|brown|gray)"/);
  for (const token of [
    'height: 64px', 'grid-template-columns: 280px minmax(0, 1fr)', '--notes-active-bg: #feefc3', '--notes-search: #f0f4f9',
    '--notes-overlay: rgba(32, 33, 36, .6)', 'width: 600px', 'height: 46px', 'flex: 0 0 240px', 'width: 240px', 'gap: 16px',
    'border-radius: 8px', '--note-border: #e0e0e0', 'font-size: 11px', 'letter-spacing: .8px', 'text-transform: uppercase',
    'body:has(.v-notes-page)', 'body:has(.visionary-workspace[data-dark="true"] .v-notes-page)',
    '.notes-editor-dialog', 'max-width: 600px', '.note-editor-inline', '.note-editor-card', '.note-editor-meta', '.note-kind',
    '.note-edited', '.note-close-btn', '.notes-card-pin-wrap', '.notes-bin-banner', '.notes-reminder-quick-item',
    '.note-toolbar', '.notes-dialog', '.note-snackbar', '.notes-color-grid', '.notes-reminder-picker', '.note-list-items', '.note-format-bar',
    '.notes-theme-grid', '.notes-theme-swatch', '.notes-card-drawings', '.note-drawings', '.note-drawing-preview',
    '.notes-drawing-overlay', '.notes-drawing-dialog', '.notes-drawing-canvas', '.notes-drawing-toolbar',
    '.notes-trash-chip', '.notes-reminder-alerts', '.notes-reminder-alert',
    '@media (hover: hover) and (pointer: fine)', '@media (hover: none)', '@media (max-width: 720px)',
    '@media (prefers-reduced-motion: reduce)', '@media (forced-colors: active)', 'CanvasText', 'Highlight',
    'transition: none !important',
  ]) assert.ok(css.includes(token), `Notes stylesheet covers ${token}`);
  assert.match(css, /\.notes-editor-dialog > button:not\(\.notes-primary-btn\):not\(\.notes-link-btn\) \{ display: none; \}/);
  assert.doesNotMatch(css, /color-mix|backdrop-filter: blur|#feefc3\(|#[0-9a-fA-F]{3,8}\(/);
  assert.doesNotMatch(css, /Google/);
});

test('Notes live Keep spacing metrics, topbar controls and shared-typography overrides are locked', () => {
  const page = read('src/pages/dashboard/WorkspaceNotes.jsx');
  const css = read('src/styles/notes-google-material3.css');
  for (const token of [
    'className="notes-icon-btn notes-topbar-menu"', 'aria-controls="notes-navigation"', 'aria-expanded={!navCollapsed}',
    't(\'Main menu\')', 't(\'Refresh\')', 'RefreshCw', '<Menu size={24}', 'data-nav-collapsed={navCollapsed ? \'true\' : undefined}',
    'id="notes-navigation"', '<Lightbulb size={24}', '<CheckSquare size={24}',
  ]) assert.ok(page.includes(token), `Notes live topbar exposes ${token}`);
  // Live Google Keep (2186x1450): topbar 8px padding, 48px hamburger/actions, 722x48 search at x=250,
  // 280px nav with 25px pill and 24px icon -> text x=81, board 49px gutters, 600x46 quick capture at x=933 y=96.
  assert.match(css, /height: 64px;[\s\S]*?padding: 0 8px;[\s\S]*?box-shadow: inset 0 -1px 0 var\(--notes-divider\);/);
  assert.match(css, /\.notes-search \{[\s\S]*?flex: 0 1 722px;[\s\S]*?width: 722px;[\s\S]*?height: 48px !important;[\s\S]*?margin: 0 0 0 10px !important;/);
  assert.match(css, /\.notes-search > label \{[\s\S]*?flex: 0 0 56px;[\s\S]*?width: 56px;[\s\S]*?height: 46px;/);
  assert.match(css, /\.notes-nav-item \{[\s\S]*?gap: 32px;[\s\S]*?padding: 0 16px 0 25px;[\s\S]*?border-radius: 0 25px 25px 0;/);
  assert.match(css, /\.notes-nav-item > svg \{ width: 24px; height: 24px;/);
  assert.match(css, /\.notes-board-pane \{[\s\S]*?padding: 32px 49px 56px;/);
  assert.match(css, /\.notes-card-masonry \{ display: flex; align-items: flex-start; gap: 16px; margin: 0 16px; width: auto; \}/);
  assert.match(css, /\.notes-quick-capture \{[\s\S]*?gap: 6px;[\s\S]*?margin: 0 auto 16px;[\s\S]*?padding: 0 11px 0 16px;/);
  assert.match(css, /\.notes-quick-icon \{[\s\S]*?width: 48px;[\s\S]*?height: 48px;/);
  assert.match(css, /\.notes-section \{ margin-top: 32px; \}[\s\S]*?\.notes-section \+ \.notes-section \{ margin-top: 72px; \}/);
  assert.match(css, /\.notes-section-label \{[\s\S]*?margin: 0 32px 8px;[\s\S]*?font-size: 11px;[\s\S]*?letter-spacing: \.8px;[\s\S]*?line-height: 16px;[\s\S]*?text-transform: uppercase;/);
  // Card: title 20/25 400 padding 16, body 15/24 padding 12 16, 30px/12px chips, in-flow 34px footer with 3px margins.
  assert.match(css, /\.notes-card-main \{ display: block; min-width: 0; padding: 0; \}/);
  assert.match(css, /\.notes-card-title \{[\s\S]*?padding: 16px 16px 0;[\s\S]*?font-size: 1.25rem;[\s\S]*?line-height: 1.5625rem;[\s\S]*?letter-spacing: \.0142857em;/);
  assert.match(css, /\.notes-card-text \{[\s\S]*?padding: 12px 16px;[\s\S]*?font-size: \.9375rem;[\s\S]*?line-height: 1\.5rem;/);
  assert.match(css, /\.notes-card-chips \{[\s\S]*?margin: 0;[\s\S]*?padding: 5px 10px; \}/);
  assert.match(css, /\.notes-chip \{[\s\S]*?min-height: 30px;[\s\S]*?border-radius: 12px;[\s\S]*?font-size: 11px;[\s\S]*?line-height: 20px;/);
  assert.match(css, /\.notes-card-footer \{ position: static;[\s\S]*?height: 34px;[\s\S]*?margin: 4px 0;/);
  assert.match(css, /\.notes-card-actions \.notes-card-icon \{ margin: 0 3px; \}/);
  // Editor: 600px card padding 0, title 16px padding, body 15/24, 34px toolbar targets with 8px margins, 15px Close margin.
  assert.match(css, /\[role="dialog"\]\.notes-editor-dialog \{[\s\S]*?width: min\(calc\(100vw - 32px\), 600px\) !important;[\s\S]*?border: 1px solid var\(--notes-border\) !important;/);
  assert.match(css, /\.note-editor-card \{[\s\S]*?min-height: 0;[\s\S]*?padding: 0;/);
  assert.match(css, /\.note-title-input \{[\s\S]*?padding: 16px 16px 0;[\s\S]*?font-size: 1.25rem;[\s\S]*?font-weight: 400;[\s\S]*?line-height: 1\.5rem;/);
  assert.match(css, /\.note-body-editor \{[\s\S]*?min-height: 42px;[\s\S]*?padding: 12px 16px 4px;[\s\S]*?font-size: \.9375rem;[\s\S]*?line-height: 1\.5rem;/);
  assert.match(css, /\.note-toolbar \{ display: flex; align-items: center; flex-wrap: wrap; gap: 0; margin: 4px 0 0; \}/);
  assert.match(css, /\.note-tool-icon \{[\s\S]*?width: 34px;[\s\S]*?min-width: 34px;[\s\S]*?height: 34px;[\s\S]*?margin: 0 8px;/);
  assert.match(css, /\.note-close-btn \{[\s\S]*?margin: 0 15px 0 auto;[\s\S]*?padding: 8px 24px;/);
  // Palette 452x105 single-row gallery, 302px reminder popover, 360px dialogs.
  assert.match(css, /\.notes-color-popover \{ width: 452px;[\s\S]*?border-radius: 10px;/);
  assert.match(css, /\.notes-color-grid \{ display: grid; grid-template-columns: repeat\(12, 32px\);/);
  assert.match(css, /\.notes-theme-grid \{ display: grid; grid-template-columns: repeat\(10, 40px\);/);
  assert.match(css, /\.notes-theme-thumb \{[\s\S]*?width: 40px;[\s\S]*?height: 40px;[\s\S]*?border-radius: 50%;/);
  assert.match(css, /\.notes-reminder-popover \{ width: 302px;[\s\S]*?padding: 6px 0;[\s\S]*?border-radius: 4px; \}/);
  assert.match(css, /\.notes-reminder-quick-item \{[\s\S]*?height: 35px;[\s\S]*?margin: 5px 0;[\s\S]*?padding: 10px 15px;/);
  assert.match(css, /\[role="dialog"\]\.notes-dialog \{[\s\S]*?width: min\(calc\(100vw - 32px\), 360px\) !important;/);
  // Shared product-typography !important rules must be overridden in the same cascade layer.
  assert.match(css, /@layer product-typography \{[\s\S]*?\.notes-section-label \{[\s\S]*?font-size: 11px !important;[\s\S]*?\.notes-nav-item \{[\s\S]*?font-size: \.875rem !important;[\s\S]*?\.notes-quick-open \{[\s\S]*?font-size: 1rem !important;/);
  assert.match(css, /@layer product-typography \{[\s\S]*?\.notes-card \.notes-card-title \{[\s\S]*?font-size: 1\.25rem !important;[\s\S]*?font-weight: 400 !important;/);
  assert.match(css, /@layer product-typography \{[\s\S]*?\.notes-card \.notes-card-text \{[\s\S]*?font-size: \.9375rem !important;[\s\S]*?line-height: 1\.5rem !important;/);
  assert.match(css, /@layer product-typography \{[\s\S]*?\.note-title-input,[\s\S]*?font-size: 1\.25rem !important;[\s\S]*?line-height: 1\.5rem !important;/);
  assert.match(css, /@layer product-typography \{[\s\S]*?\.notes-dialog h2 \{[\s\S]*?font-size: 1rem !important;[\s\S]*?font-weight: 500 !important;/);
});

test('Notes parity keeps Visionary branding, localization for existing keys, and no third-party marks', () => {
  const page = read('src/pages/dashboard/WorkspaceNotes.jsx');
  const css = read('src/styles/notes-google-material3.css');
  const format = read('src/lib/noteFormat.js');
  assert.doesNotMatch(page + css + format, /Google Keep|Google Workspace|Google Docs|Google Drive|googleapis|gstatic|fonts\.google|Google logo/i);
  assert.doesNotMatch(page, /notes-topbar-wordmark|WorkspaceAppLogo/, 'shared shell owns the product brand');
  assert.ok(page.includes("t('Notes')"), 'Notes keeps its translated product name');
  assert.doesNotMatch(page + format, /\bTODO\b|\bFIXME\b|lorem ipsum/i);
  assert.ok(!page.includes('>Keep<') && !page.includes("t('Keep')"), 'wordmark stays Notes, never Keep');

  const en = workspaceAppsCopy('en'); const hi = workspaceAppsCopy('hi'); const bn = workspaceAppsCopy('bn');
  const existingKeys = [
    'Notes', 'Reminders', 'Archive', 'Bin', 'Trash', 'Settings', 'Search', 'Clear search', 'Title', 'Save',
    'Cancel', 'Done', 'Close', 'Create', 'Add label', 'Labels', 'Delete', 'Make a copy', 'Version history', 'Add image',
    'More', 'Default', 'Coral', 'Peach', 'Sand', 'Mint', 'Sage', 'Fog', 'Storm', 'Bold', 'Italic', 'Underline',
    'Heading 1', 'Heading 2', 'Download', 'Loading…', 'Try again', 'Note editor', 'Note body', 'List item', 'Mark item done',
    'Move up', 'Move down', 'Remove item', 'Empty bin', 'Delete forever', 'Delete note', 'Restore', 'List view', 'Grid view',
    'Pinned', 'Others', 'Share', 'No one else has access yet.', 'Access updated', 'Access removed', 'Share failed', 'Can edit',
    'Email address', 'Add people', 'Add', 'Preferences saved', 'Preferences could not be saved.', 'Saving…', 'Version {number}',
    'Current', 'Version history could not be loaded.', 'Note could not be updated.', 'Note could not be created.', 'Notes could not be loaded.',
    'Copy of {title}', 'Untitled note', 'Attachment', 'Take a note…', 'Collaborator', 'Note', 'List', 'Back',
    'New note with image', 'Copy to Docs', 'Open Doc', 'No labels yet', 'No versions yet.', 'Could not convert this note.',
    'Next week', 'Label note', 'Create new label', 'Delete reminder', 'Background options', 'Indent item', 'Outdent item',
    'Normal text', 'Remove formatting', 'Only the owner can add collaborators.', 'Choose an image file.', 'Edit labels', 'Add collaborator',
  ];
  for (const key of existingKeys) {
    assert.equal(en(key), key);
    assert.ok(hi(key) !== key && bn(key) !== key, `${key} keeps Hindi and Bengali copy`);
  }
  // New live copy keys that still need rows in workspaceAppsCopyData.js (English fallback until the primary adds hi/bn).
  const newKeys = [
    'Afternoon', 'Blossom', 'Chalk', 'Change labels', 'Clay', 'Copied to Docs', 'Dusk', 'Edited at {time}', 'Empty Bin',
    'Empty bin? All notes in Recycle Bin will be permanently deleted.', 'Enable dark theme', 'Evening', 'Formatting options',
    'Hide tick boxes', 'Later today', 'Morning', 'Move ticked items to bottom', 'Night', 'No matching results.',
    'No notes in Recycle Bin', 'No notes with this label yet', 'Notes and lists', 'Notes in the Recycle Bin are deleted after 7 days.',
    'Notes that you add appear here', 'Notes with upcoming reminders appear here', 'Remind me', 'Remind me later',
    'Select date and time', 'Show tick boxes', 'Unarchive', 'Unpin', 'Your archived notes appear here',
  ];
  for (const key of newKeys) {
    assert.ok(page.includes(key) || format.includes(key) || css.includes(key), `Notes uses new copy key ${key}`);
  }
});

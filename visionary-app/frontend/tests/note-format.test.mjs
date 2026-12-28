import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DRAWING_COLORS, DRAWING_TOOLS, DRAWING_VIEWBOX, NOTE_COLORS, NOTE_COLOR_ALIASES, NOTE_IMAGE_MAX_BYTES, NOTE_MAX_ATTACHMENTS,
  NOTE_THEMES, REMINDER_PRESETS, REMINDER_QUICK_PRESETS, TRASH_RETENTION_DAYS, addChecklistItem, checklistPercent, checklistProgress,
  checklistToNote, createNoteDrawing, drawingPath, drawingToolOpacity, dueReminderAlerts, eraseDrawingStrokes, fromDateTimeLocal,
  isImageMimeType, isListNote, moveChecklistItem, normalizeDrawingStrokes, normalizeNote, normalizeNoteColor, normalizeNoteDrawings,
  normalizeNoteTheme, noteBodyText, noteCalendarHref, noteCardPreview, noteColorSwatch, noteDisplayTitle, noteEditedLabel,
  noteEventLink, noteFileName, notePayload, noteIsEmpty, noteMarkdown, noteMatchesQuery, notePlainText, noteRunsToMarkdown, noteToChecklist,
  noteToDocBlocks, noteWordCount, reminderNotificationKey, reminderPreset, reminderState, removeChecklistItem, reorderNoteIds,
  sequenceNoteOrders, sortCheckedToBottom, splitReminderCards, strokeHitByPoint, toDateTimeLocal, toggleChecklistIndent, trashRetention,
  validateNoteImageUpload,
} from '../src/lib/noteFormat.js';

const fileId = '00000000-0000-4000-8000-000000000000';
const secondId = '11111111-1111-4111-8111-111111111111';
const linkedId = '22222222-2222-4222-8222-222222222222';

test('notes use the live 12-colour background gallery, labels and legacy aliases', () => {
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
  for (const color of NOTE_COLORS) {
    assert.equal(normalizeNoteColor(color.id), color.id);
    assert.equal(noteColorSwatch(color.id), color.swatch);
  }
  assert.deepEqual(NOTE_COLOR_ALIASES, {
    white: 'default', red: 'coral', orange: 'peach', yellow: 'sand', green: 'mint', teal: 'sage', blue: 'fog',
    darkBlue: 'storm', purple: 'dusk', pink: 'blossom', brown: 'clay', gray: 'chalk', lavender: 'dusk', blush: 'blossom',
  });
  const legacy = {
    white: 'default', red: 'coral', orange: 'peach', yellow: 'sand', green: 'mint', teal: 'sage', blue: 'fog',
    darkBlue: 'storm', purple: 'dusk', pink: 'blossom', brown: 'clay', gray: 'chalk', lavender: 'dusk', blush: 'blossom',
  };
  for (const [before, after] of Object.entries(legacy)) {
    assert.equal(normalizeNoteColor(before), after);
    assert.equal(noteColorSwatch(before), NOTE_COLORS.find(color => color.id === after).swatch);
  }
  assert.equal(normalizeNoteColor('neon'), 'default');
  assert.equal(normalizeNoteColor(null), 'default');
  assert.equal(noteColorSwatch(null), '#ffffff');
});

test('notes normalize legacy fields, allow empty titles and keep list indentation', () => {
  const normalized = normalizeNote({
    title: 'Chromatography', color: 'mint', archived: true, heading: 'h2', tags: ['biology', ' biology ', 'practical', 'biology', ''],
    blocks: [{ type: 'paragraph', runs: [{ text: 'Solvent moves up the paper.', bold: true }] }],
    checklist: [{ text: 'Label baseline', done: true, indent: 1 }, { id: 'keep', text: 'Spot samples', done: false, indent: 5 }],
    attachment: { itemId: fileId, name: 'method.pdf', mimeType: 'application/pdf' },
    attachments: [{ itemId: secondId, name: 'photo.png', mimeType: 'image/png' }, { itemId: fileId, name: 'duplicate.pdf' }, { itemId: 'bad', name: 'no' }],
    linkedNotes: [{ id: linkedId, title: 'Field observations' }, { id: '', title: 'Ignored' }],
    reminderAt: '2026-12-22T09:30:00.000Z',
  });
  assert.equal(normalized.title, 'Chromatography');
  assert.equal(normalized.color, 'mint');
  assert.equal(normalized.archived, true);
  assert.equal(normalized.heading, 'h2');
  assert.deepEqual(normalized.tags, ['biology', 'practical']);
  assert.equal(normalized.attachment, undefined);
  assert.equal(normalized.attachments.length, 2);
  assert.equal(normalized.attachments[0].name, 'photo.png');
  assert.equal(normalized.attachments[1].name, 'duplicate.pdf');
  assert.equal(normalized.checklist.length, 2);
  assert.ok(normalized.checklist[0].id);
  assert.equal(normalized.checklist[0].indent, 1);
  assert.equal(normalized.checklist[1].id, 'keep');
  assert.equal(normalized.checklist[1].indent, 0);
  assert.equal(normalized.linkedNotes.length, 1);
  assert.equal(normalized.reminderAt, '2026-12-22T09:30:00.000Z');
  assert.equal(normalized.notebook, '');
  assert.equal(normalizeNote(null).title, '');
  assert.equal(normalizeNote({}, 'Fallback').title, 'Fallback');
  assert.equal(normalizeNote({ title: '' }, 'Fallback').title, '');
  assert.equal(normalizeNote({ heading: 'h6' }).heading, 'normal');
  assert.equal(normalizeNote({ reminderAt: 'not-a-date' }).reminderAt, null);
  assert.equal(normalizeNote(null).color, 'default');
  assert.equal(normalizeNote({ color: 'coral' }).color, 'coral');
});

test('notes convert between text notes and lists without losing lines', () => {
  const textNote = normalizeNote({ title: 'Plan', blocks: [{ runs: [{ text: 'First line\n\nSecond line\nThird line' }] }] });
  assert.equal(isListNote(textNote), false);
  const list = noteToChecklist(textNote);
  assert.equal(isListNote(list), true);
  assert.deepEqual(list.checklist.map(item => item.text), ['First line', 'Second line', 'Third line']);
  assert.ok(list.checklist.every(item => item.done === false && item.indent === 0 && item.id));
  assert.equal(noteBodyText(list), '');
  assert.equal(noteToChecklist(list), list);
  const empty = noteToChecklist(normalizeNote({ title: 'Empty' }));
  assert.equal(empty.checklist.length, 1);
  assert.equal(empty.checklist[0].text, '');
  const mixed = noteToChecklist(normalizeNote({
    title: 'Mixed', blocks: [{ runs: [{ text: 'Body line' }] }], checklist: [{ text: 'Existing item', done: true }],
  }));
  assert.deepEqual(mixed.checklist.map(item => item.text), ['Body line', 'Existing item']);
  assert.equal(mixed.checklist[1].done, true);
  const back = checklistToNote({ ...list, checklist: [...list.checklist.slice(0, 2), { id: 'c', text: 'Third line', done: true, indent: 1 }] });
  assert.equal(isListNote(back), false);
  assert.equal(back.checklist.length, 0);
  assert.equal(noteBodyText(back), 'First line\nSecond line\nThird line');
  assert.equal(checklistToNote(normalizeNote({ title: 'Empty' })).checklist.length, 0);
});

test('list rows add, remove, move, indent and sort checked items', () => {
  const base = [{ id: 'a', text: 'One', done: false, indent: 0 }, { id: 'b', text: 'Two', done: true, indent: 0 }];
  const top = addChecklistItem(base, { text: 'Top' });
  assert.equal(top.checklist[0].text, 'Top');
  assert.equal(top.checklist[0].id, top.id);
  const bottom = addChecklistItem(base, { toBottom: true, text: 'Bottom' });
  assert.equal(bottom.checklist.at(-1).text, 'Bottom');
  const after = addChecklistItem(base, { afterId: 'a', text: 'Middle' });
  assert.deepEqual(after.checklist.map(item => item.text), ['One', 'Middle', 'Two']);
  const missing = addChecklistItem(base, { afterId: 'missing', text: 'End' });
  assert.deepEqual(missing.checklist.map(item => item.text), ['One', 'Two', 'End']);
  assert.deepEqual(removeChecklistItem(base, 'a').map(item => item.id), ['b']);
  assert.deepEqual(removeChecklistItem(null, 'a'), []);
  assert.deepEqual(moveChecklistItem(base, 'a', 1).map(item => item.id), ['b', 'a']);
  assert.deepEqual(moveChecklistItem(base, 'a', -1).map(item => item.id), ['a', 'b']);
  assert.deepEqual(moveChecklistItem(base, 'missing', 1).map(item => item.id), ['a', 'b']);
  assert.deepEqual(moveChecklistItem(base, 'b', 1).map(item => item.id), ['a', 'b']);
  assert.equal(addChecklistItem([], { text: 'x' }).checklist.length, 1);
  assert.equal(toggleChecklistIndent(base, 'a')[0].indent, 0, 'the first item cannot be indented');
  assert.equal(toggleChecklistIndent(base, 'b')[1].indent, 1);
  assert.equal(toggleChecklistIndent(toggleChecklistIndent(base, 'b'), 'b')[1].indent, 0);
  assert.deepEqual(sortCheckedToBottom(base).map(item => item.id), ['a', 'b']);
  assert.deepEqual(sortCheckedToBottom([...base].reverse()).map(item => item.id), ['a', 'b']);
  assert.deepEqual(sortCheckedToBottom(null), []);
});

test('card previews, display titles, emptiness and search cover note content', () => {
  const untitled = normalizeNote({ blocks: [{ runs: [{ text: 'First body line\nSecond body line' }] }] });
  assert.deepEqual(noteCardPreview(untitled), { title: 'First body line', text: 'Second body line' });
  assert.equal(noteDisplayTitle(untitled), 'First body line');
  assert.equal(noteFileName(untitled), 'First body line');
  const titled = normalizeNote({ title: '  Title  ', blocks: [{ runs: [{ text: 'Body' }] }] });
  assert.deepEqual(noteCardPreview(titled), { title: 'Title', text: 'Body' });
  const list = normalizeNote({ title: '', checklist: [{ text: 'Buy milk', done: false }, { text: 'Walk', done: true }] });
  assert.deepEqual(noteCardPreview(list), { title: '', text: '' });
  assert.equal(noteDisplayTitle(list), 'Buy milk');
  assert.equal(noteFileName(normalizeNote(null)), 'Untitled note');
  assert.equal(noteIsEmpty(normalizeNote(null)), true);
  assert.equal(noteIsEmpty(normalizeNote({ color: 'default' })), true);
  assert.equal(noteIsEmpty(normalizeNote({ title: 'x' })), false);
  assert.equal(noteIsEmpty(normalizeNote({ checklist: [{ text: 'task', done: false }] })), false);
  assert.equal(noteIsEmpty(normalizeNote({ checklist: [{ text: '  ', done: false }] })), true);
  assert.equal(noteIsEmpty(normalizeNote({ color: 'mint' })), false);
  assert.equal(noteIsEmpty(normalizeNote({ archived: true })), false);

  const content = normalizeNote({
    title: 'Chromatography lab',
    notebook: 'Science',
    tags: ['biology'],
    blocks: [{ runs: [{ text: 'Solvent moves up the paper' }] }],
    checklist: [{ text: 'Label baseline', done: true }, { text: 'Spot samples', done: false }],
    attachments: [{ itemId: '00000000-0000-4000-8000-000000000000', name: 'method.pdf' }],
  });
  assert.equal(noteMatchesQuery(content, ''), true);
  assert.equal(noteMatchesQuery(content, '   '), true);
  assert.equal(noteMatchesQuery(content, 'chromatography'), true);
  assert.equal(noteMatchesQuery(content, 'paper biology'), true);
  assert.equal(noteMatchesQuery(content, 'baseline'), true);
  assert.equal(noteMatchesQuery(content, 'method.pdf'), true);
  assert.equal(noteMatchesQuery(content, 'physics'), false);
  assert.equal(noteMatchesQuery(content, 'Science'), false, 'legacy notebook is not a search field');
  assert.equal(noteMatchesQuery(null, 'anything'), false);
});

test('notes export plain text and Markdown for both notes and lists', () => {
  const content = normalizeNote({
    title: 'Chromatography', notebook: 'Biology', tags: ['practical', 'biology'], pinned: true,
    blocks: [{ runs: [{ text: 'Solvent ', bold: true }, { text: 'moves', italic: true }, { text: ' up', underline: true }] }],
    checklist: [{ text: 'Label the baseline', done: true }, { text: 'Spot samples', done: false }],
    attachments: [{ itemId: fileId, name: 'method.pdf', mimeType: 'application/pdf' }],
    linkedNotes: [{ id: linkedId, title: 'Field observations' }],
    reminderAt: '2026-12-22T09:30:00.000Z',
  });
  const plain = notePlainText(content);
  assert.equal(plain, 'Solvent moves up\n\n[x] Label the baseline\n[ ] Spot samples');
  assert.equal(noteBodyText(content), 'Solvent moves up');
  assert.equal(noteRunsToMarkdown(content.blocks[0].runs), '**Solvent ***moves*<u> up</u>');
  const markdown = noteMarkdown(content);
  assert.match(markdown, /^# Chromatography/);
  assert.match(markdown, /\*\*Solvent \*\*\*moves\*<u> up<\/u>/);
  assert.match(markdown, /- \[x\] Label the baseline/);
  assert.match(markdown, /- \[ \] Spot samples/);
  assert.match(markdown, /- Notebook: Biology/);
  assert.match(markdown, /- Tags: practical, biology/);
  assert.match(markdown, /- Linked notes: Field observations/);
  assert.match(markdown, /- Attachments: method\.pdf/);

  const list = normalizeNote({ title: 'Groceries', checklist: [{ text: 'Milk', done: false, indent: 0 }, { text: 'Bread', done: true, indent: 1 }] });
  assert.equal(notePlainText(list), '[ ] Milk\n[x] Bread');
  const listMarkdown = noteMarkdown(list);
  assert.match(listMarkdown, /## Checklist/);
  assert.match(listMarkdown, /- \[ \] Milk/);
  assert.match(listMarkdown, /  - \[x\] Bread/);
  assert.doesNotMatch(listMarkdown, /Notebook:/);
});

test('reminder presets follow live Keep quick picks and time-of-day choices', () => {
  assert.deepEqual(REMINDER_PRESETS.map(row => [row.id, row.label, row.hour]), [
    ['morning', 'Morning', 8], ['afternoon', 'Afternoon', 13], ['evening', 'Evening', 18], ['night', 'Night', 20],
  ]);
  assert.deepEqual(REMINDER_QUICK_PRESETS.map(row => [row.id, row.label]), [
    ['laterToday', 'Later today'], ['tomorrow', 'Tomorrow'], ['nextWeek', 'Next week'],
  ]);
  const base = new Date(2026, 11, 23, 10, 15, 0); // Wednesday
  assert.equal(toDateTimeLocal(reminderPreset('laterToday', base)), '2026-12-23T20:00');
  assert.equal(toDateTimeLocal(reminderPreset('tomorrow', base)), '2026-12-24T08:00');
  assert.equal(toDateTimeLocal(reminderPreset('nextWeek', base)), '2026-12-28T08:00');
  assert.equal(toDateTimeLocal(reminderPreset('morning', base)), '2026-12-24T08:00');
  assert.equal(toDateTimeLocal(reminderPreset('afternoon', base)), '2026-12-23T13:00');
  assert.equal(toDateTimeLocal(reminderPreset('evening', base)), '2026-12-23T18:00');
  assert.equal(toDateTimeLocal(reminderPreset('night', base)), '2026-12-23T20:00');
  const late = new Date(2026, 11, 23, 21, 30, 0);
  assert.equal(toDateTimeLocal(reminderPreset('laterToday', late)), '2026-12-23T22:00');
  const veryLate = new Date(2026, 11, 23, 23, 30, 0);
  assert.equal(toDateTimeLocal(reminderPreset('laterToday', veryLate)), '2026-12-24T08:00');
  const monday = new Date(2026, 11, 28, 10, 0, 0);
  assert.equal(toDateTimeLocal(reminderPreset('nextWeek', monday)), '2027-01-04T08:00');
  assert.equal(reminderPreset('later', base), null);
  assert.equal(reminderPreset('morning', new Date('invalid')), null);
});

test('edited-at labels show a 24-hour time today and a short date otherwise', () => {
  const base = new Date(2026, 11, 23, 23, 0, 0);
  assert.equal(noteEditedLabel(new Date(2026, 11, 23, 21, 59, 0).toISOString(), 'en', base), '21:59');
  assert.equal(noteEditedLabel(new Date(2026, 11, 22, 9, 0, 0).toISOString(), 'en', base), 'Dec 22');
  assert.equal(noteEditedLabel('', 'en', base), '');
  assert.equal(noteEditedLabel('not-a-date', 'en', base), '');
});

test('notes support the nine live themed backgrounds with normalization and persisted content style', () => {
  assert.deepEqual(NOTE_THEMES.map(theme => theme.id), [
    'default', 'groceries', 'food', 'music', 'recipes', 'notes', 'places', 'travel', 'video', 'celebration',
  ]);
  assert.deepEqual(NOTE_THEMES.map(theme => theme.label), [
    'Default', 'Groceries', 'Food', 'Music', 'Recipes', 'Notes', 'Places', 'Travel', 'Video', 'Celebration',
  ]);
  assert.equal(new Set(NOTE_THEMES.map(theme => theme.id)).size, 10);
  for (const theme of NOTE_THEMES) assert.equal(normalizeNoteTheme(theme.id), theme.id);
  assert.equal(normalizeNoteTheme('grocery'), 'groceries');
  assert.equal(normalizeNoteTheme('recipe'), 'recipes');
  assert.equal(normalizeNoteTheme('neon'), 'default');
  assert.equal(normalizeNoteTheme(null), 'default');
  const themed = normalizeNote({ title: 'Weekly shop', theme: 'groceries', color: 'coral', order: 20 });
  assert.equal(themed.theme, 'groceries');
  assert.equal(themed.color, 'coral');
  assert.equal(themed.order, 20);
  assert.equal(normalizeNote({ theme: 'unknown' }).theme, 'default');
  assert.equal(normalizeNote({ order: 'first' }).order, null);
  assert.equal(noteIsEmpty(normalizeNote({ theme: 'music' })), false);
  assert.equal(noteIsEmpty(normalizeNote({})), true);
});

test('drawing notes normalize strokes, render paths, hit-test erasing and persist through note content', () => {
  assert.equal(DRAWING_VIEWBOX.width, 1000);
  assert.equal(DRAWING_VIEWBOX.height, 750);
  assert.deepEqual(DRAWING_TOOLS.map(tool => tool.id), ['pen', 'marker', 'highlighter', 'eraser']);
  assert.equal(DRAWING_COLORS.filter(color => color.primary).length, 7);
  assert.ok(DRAWING_COLORS.length >= 28);
  assert.equal(drawingToolOpacity('highlighter'), 0.35);

  const strokes = normalizeDrawingStrokes([
    { tool: 'marker', color: '#FF0000', size: 99, points: [[-20, 10], [50, 60], [50, 60], [1200, 900]] },
    { tool: 'bogus', color: 'red', size: 'x', points: [[100, 100]] },
    { tool: 'pen', color: '#abc', points: [[20, 20], ['bad', 4]] },
    { tool: 'pen', points: [] },
  ]);
  assert.equal(strokes.length, 3);
  assert.equal(strokes[0].tool, 'marker');
  assert.equal(strokes[0].color, '#ff0000');
  assert.equal(strokes[0].size, 64);
  assert.deepEqual(strokes[0].points, [[0, 10], [50, 60], [1000, 750]]);
  assert.equal(strokes[1].tool, 'pen');
  assert.equal(strokes[1].color, '#202124');
  assert.equal(strokes[2].color, '#aabbcc');
  assert.equal(strokes[2].points.length, 1);
  assert.equal(normalizeDrawingStrokes([{ points: [] }]).length, 0);

  const drawing = createNoteDrawing(strokes);
  assert.ok(drawing.id);
  assert.equal(drawing.strokes.length, 3);
  const normalized = normalizeNote({ title: 'Sketch', drawings: [drawing, { strokes: [] }, null] });
  assert.equal(normalized.drawings.length, 1);
  assert.equal(normalized.drawings[0].strokes[0].tool, 'marker');
  assert.equal(noteIsEmpty(normalizeNote({ drawings: [drawing] })), false);
  assert.equal(noteIsEmpty(normalizeNote({ drawings: [] })), true);
  assert.match(noteMarkdown(normalized), /- Drawings: 1/);

  assert.equal(drawingPath([]), '');
  assert.equal(drawingPath([[10, 10]]), 'M 10 10 L 10 10');
  assert.equal(drawingPath([[0, 0], [10, 10], [20, 0]]), 'M 0 0 Q 10 10 15 5 L 20 0');

  const line = { id: 'l', tool: 'pen', color: '#202124', size: 6, points: [[100, 100], [200, 100]] };
  assert.equal(strokeHitByPoint(line, 150, 105, 10), true);
  assert.equal(strokeHitByPoint(line, 150, 200, 10), false);
  assert.equal(strokeHitByPoint({ ...line, points: [[50, 50]] }, 55, 50, 10), true);
  const erased = eraseDrawingStrokes([line, { ...line, id: 'other', points: [[500, 500], [550, 500]] }], 150, 100, 10);
  assert.deepEqual(erased.strokes.map(stroke => stroke.id), ['other']);
  assert.equal(erased.removed, 1);
  assert.equal(normalizeNoteDrawings({}).length, 0);
});

test('manual card reorder helpers preserve ids and produce persisted sequence orders', () => {
  assert.deepEqual(reorderNoteIds(['a', 'b', 'c', 'd'], 'a', 'c'), ['b', 'c', 'a', 'd']);
  assert.deepEqual(reorderNoteIds(['a', 'b', 'c', 'd'], 'd', 'b'), ['a', 'd', 'b', 'c']);
  assert.deepEqual(reorderNoteIds(['a', 'b', 'c'], 'a', 'a'), ['a', 'b', 'c']);
  assert.deepEqual(reorderNoteIds(['a', 'b'], 'x', 'a'), ['a', 'b']);
  assert.deepEqual(reorderNoteIds(null, 'a', 'b'), []);
  assert.deepEqual(sequenceNoteOrders(['a', 'b', 'c']), [
    { id: 'a', order: 10 }, { id: 'b', order: 20 }, { id: 'c', order: 30 },
  ]);
  assert.deepEqual(sequenceNoteOrders(null), []);
});

test('trash retention and reminder grouping/delivery helpers follow 7-day bin and due semantics', () => {
  assert.equal(TRASH_RETENTION_DAYS, 7);
  const now = new Date('2026-12-24T12:00:00.000Z').getTime();
  assert.equal(trashRetention(null, now), null);
  assert.equal(trashRetention('bad-date', now), null);
  const fresh = trashRetention('2026-12-24T10:00:00.000Z', now);
  assert.equal(fresh.daysLeft, 7);
  assert.equal(fresh.expired, false);
  assert.equal(fresh.purgeAt, '2026-12-31T10:00:00.000Z');
  const lastDay = trashRetention('2026-12-18T10:00:00.000Z', now);
  assert.equal(lastDay.daysLeft, 1);
  assert.equal(lastDay.expired, false);
  const expired = trashRetention('2026-12-16T10:00:00.000Z', now);
  assert.equal(expired.daysLeft, 0);
  assert.equal(expired.expired, true);

  assert.equal(reminderState(null, now), null);
  assert.equal(reminderState('bad', now), null);
  assert.equal(reminderState('2026-12-24T11:00:00.000Z', now).overdue, true);
  const upcoming = reminderState('2026-12-24T13:00:00.000Z', now);
  assert.equal(upcoming.overdue, false);
  assert.equal(upcoming.remainingMs, 3600000);

  const cards = [
    { note: { id: 'later' }, content: { reminderAt: '2026-12-25T09:00:00.000Z' } },
    { note: { id: 'past' }, content: { reminderAt: '2026-12-23T09:00:00.000Z' } },
    { note: { id: 'soon' }, content: { reminderAt: '2026-12-24T14:00:00.000Z' } },
    { note: { id: 'due' }, content: { reminderAt: '2026-12-24T11:00:00.000Z' } },
    { note: { id: 'none' }, content: {} },
  ];
  const split = splitReminderCards(cards, now);
  assert.deepEqual(split.overdue.map(card => card.note.id), ['past', 'due']);
  assert.deepEqual(split.upcoming.map(card => card.note.id), ['soon', 'later']);
  assert.deepEqual(splitReminderCards(null, now), { overdue: [], upcoming: [] });

  const key = reminderNotificationKey('due', '2026-12-24T11:00:00.000Z');
  assert.equal(key, 'due|2026-12-24T11:00:00.000Z');
  const firstDue = dueReminderAlerts(cards, now, new Set());
  assert.deepEqual(firstDue.map(entry => entry.noteId), ['past', 'due']);
  assert.equal(firstDue[1].key, key);
  assert.deepEqual(dueReminderAlerts(cards, now, new Set([key, reminderNotificationKey('past', '2026-12-23T09:00:00.000Z')])), []);
  assert.deepEqual(dueReminderAlerts(null, now, new Set()), []);
});

test('Copy to Docs blocks preserve heading, formatted runs, checklist and images while skipping drawings', () => {
  const imageId = '33333333-3333-4333-8333-333333333333';
  const pdfId = '44444444-4444-4444-8444-444444444444';
  const content = normalizeNote({
    title: 'Lab plan',
    blocks: [
      { id: 'b1', runs: [
        { text: '  Bold ', bold: true },
        { text: 'and italic\n', italic: true },
        { text: 'Underlined', underline: true },
      ] },
      { runs: [{ text: 'Second line' }] },
    ],
    checklist: [{ text: 'Bring samples', done: true }, { text: 'Label slides', done: false, indent: 1 }],
    attachments: [
      { itemId: imageId, name: 'gel.png', mimeType: 'image/png', size: 1200 },
      { itemId: pdfId, name: 'notes.pdf', mimeType: 'application/pdf' },
    ],
    drawings: [{ id: 'd1', strokes: [{ id: 's1', tool: 'pen', color: '#202124', size: 6, points: [[0, 0], [10, 10]] }] }],
  });
  assert.equal(content.attachments[0].size, 1200);
  const blocks = noteToDocBlocks(content, { title: 'Lab plan' });
  assert.equal(blocks[0].type, 'heading1');
  assert.deepEqual(blocks[0].runs, [{ text: 'Lab plan' }]);
  const paragraphs = blocks.filter(block => block.type === 'paragraph');
  assert.equal(paragraphs.length, 3);
  assert.deepEqual(paragraphs[0].runs, [
    { text: 'Bold ', bold: true },
    { text: 'and italic', italic: true },
  ]);
  assert.deepEqual(paragraphs[1].runs, [{ text: 'Underlined', underline: true }]);
  assert.deepEqual(paragraphs[2].runs, [{ text: 'Second line' }]);
  const checklist = blocks.find(block => block.type === 'checklist');
  assert.deepEqual(checklist.items, [{ text: 'Bring samples', done: true }, { text: 'Label slides', done: false }]);
  const images = blocks.filter(block => block.type === 'image');
  assert.equal(images.length, 1);
  assert.equal(images[0].itemId, imageId);
  assert.equal(images[0].src, '');
  assert.equal(images[0].alt, 'gel.png');
  assert.equal(images[0].caption, 'gel.png');
  assert.equal(images[0].width, 100);
  assert.equal(images[0].align, 'center');
  assert.equal(images[0].borderStyle, 'solid');
  assert.equal(images[0].recolor, 'none');
  assert.equal(blocks.filter(block => block.type === 'drawing').length, 0, 'drawings are honestly skipped');
  assert.equal(new Set(blocks.map(block => block.id)).size, blocks.length);
  const fallback = noteToDocBlocks(normalizeNote({ checklist: [{ text: 'Only item', done: false }] }));
  assert.equal(fallback[0].runs[0].text, 'Only item');
  assert.ok(fallback.some(block => block.type === 'checklist'));
});

test('note image upload validation enforces supported types, size and non-empty files', () => {
  assert.equal(NOTE_MAX_ATTACHMENTS, 20);
  assert.equal(NOTE_IMAGE_MAX_BYTES, 25 * 1024 * 1024);
  assert.equal(isImageMimeType('image/png'), true);
  assert.equal(isImageMimeType('application/pdf'), false);
  assert.deepEqual(validateNoteImageUpload({ name: 'photo.PNG', type: 'image/png', size: 1024 }), { ok: true, mimeType: 'image/png', size: 1024 });
  assert.equal(validateNoteImageUpload({ name: 'photo.jpg', type: '', size: 10 }).ok, true);
  assert.equal(validateNoteImageUpload({ name: 'photo.jpeg', type: 'image/jpeg', size: 10 }).ok, true);
  assert.equal(validateNoteImageUpload({ name: 'photo.webp', type: 'image/webp', size: 10 }).ok, true);
  assert.equal(validateNoteImageUpload({ name: 'anim.gif', type: 'image/gif', size: 10 }).error, 'type');
  assert.equal(validateNoteImageUpload({ name: 'doc.pdf', type: 'application/pdf', size: 10 }).error, 'type');
  assert.equal(validateNoteImageUpload({ name: 'photo.png', type: 'image/jpeg', size: 10 }).error, 'type');
  assert.equal(validateNoteImageUpload({ name: 'photo.png', type: 'image/png', size: 0 }).error, 'empty');
  assert.equal(validateNoteImageUpload({ name: 'photo.png', type: 'image/png', size: NOTE_IMAGE_MAX_BYTES + 1 }).error, 'size');
  assert.equal(validateNoteImageUpload(null).error, 'type');
});

test('linked Calendar events and copied doc references normalize and resolve to Calendar day links', () => {
  const eventId = '55555555-5555-4555-8555-555555555555';
  const copiedDocId = '66666666-6666-4666-8666-666666666666';
  const startsAt = new Date(2026, 11, 24, 9, 30).toISOString();
  const normalized = normalizeNote({
    title: 'Lesson', linkedEventId: eventId, eventTitle: '  Biology lesson  ', copiedDocId, reminderAt: startsAt,
  });
  assert.equal(normalized.linkedEventId, eventId);
  assert.equal(normalized.eventTitle, 'Biology lesson');
  assert.equal(normalized.copiedDocId, copiedDocId);
  assert.equal(normalizeNote(normalized).linkedEventId, eventId, 'edit/save normalization preserves linkedEventId');
  assert.equal(noteIsEmpty(normalizeNote({ linkedEventId: eventId })), false);
  assert.deepEqual(noteEventLink(normalized), { eventId, title: 'Biology lesson', date: '2026-12-24' });
  assert.equal(noteCalendarHref(normalized), `/dashboard/calendar?event=${eventId}&date=2026-12-24&view=day`);
  const withoutReminder = normalizeNote({ linkedEventId: eventId, eventTitle: 'Lesson' });
  assert.equal(noteCalendarHref(withoutReminder), `/dashboard/calendar?event=${eventId}&view=day`);
  const explicitStart = normalizeNote({ linkedEventId: eventId, eventStartsAt: new Date(2026, 11, 25, 12, 0).toISOString(), reminderAt: startsAt });
  assert.equal(noteEventLink(explicitStart).date, '2026-12-25');
  assert.equal(noteEventLink({ linkedEventId: eventId, eventDate: '2026-12-26' }).date, '2026-12-26');
  assert.equal(normalizeNote({ linkedEventId: eventId, linkedEventTitle: 'Lab', eventTitle: '' }).eventTitle, 'Lab');
  assert.equal(noteEventLink({ linkedEventId: 'not-a-uuid', eventTitle: 'Bad' }), null);
  assert.equal(noteCalendarHref({}), '');
  assert.equal(normalizeNote({ linkedEventId: 'not-a-uuid', copiedDocId: 'bad' }).linkedEventId, null);
  assert.equal(normalizeNote({ linkedEventId: 'not-a-uuid', copiedDocId: 'bad' }).copiedDocId, undefined);
  assert.equal(noteMatchesQuery(normalized, 'biology'), true);
});

test('note word count, checklist helpers and datetime conversion remain available', () => {
  const content = { blocks: [{ runs: [{ text: 'Three word note' }] }], checklist: [{ text: 'Do it', done: true }, { text: 'And this', done: false }] };
  assert.equal(noteWordCount(content), 7);
  assert.equal(noteWordCount({ blocks: [], checklist: [] }), 0);
  assert.deepEqual(checklistProgress(content), { done: 1, total: 2 });
  assert.equal(checklistPercent(content), 50);
  assert.equal(checklistPercent({}), 0);
  assert.equal(checklistPercent({ checklist: [{ text: 'a', done: true }, { text: 'b', done: false }, { text: 'c', done: false }] }), 33);
  const local = '2026-12-22T09:30';
  const iso = fromDateTimeLocal(local);
  assert.ok(iso);
  assert.equal(toDateTimeLocal(iso), local);
  assert.equal(fromDateTimeLocal(''), null);
  assert.equal(toDateTimeLocal(''), '');
});

test('new and duplicated notes omit unset positions from the server payload', () => {
  for (const order of [undefined, null, '', NaN]) {
    const wire = JSON.parse(JSON.stringify(notePayload(normalizeNote({ title: 'Revision', order }))));
    assert.equal(Object.hasOwn(wire, 'order'), false);
  }
  for (const order of [0, 10, -20]) assert.equal(normalizeNote({ order }).order, order);
});

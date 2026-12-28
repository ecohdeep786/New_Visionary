import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');

test('Notes Copy to Docs uses structured blocks with images and keeps a persistent Open Doc action', () => {
  const page = read('src/pages/dashboard/WorkspaceNotes.jsx');
  const format = read('src/lib/noteFormat.js');
  const editor = page.slice(page.indexOf('function NoteEditor('), page.indexOf('export default function WorkspaceNotes()'));
  assert.match(editor, /const blocks = noteToDocBlocks\(current, \{ title \}\);/);
  assert.match(editor, /client\.appCreate\('documents', title, \{ title, blocks, header: '', footer: '', margins: 'normal' \}\)/);
  assert.match(editor, /update\(\{ copiedDocId: result\.item\.id \}\);/);
  assert.ok(editor.includes('content.copiedDocId && !showSnack'));
  assert.match(editor, /onOpenDocument\(content\.copiedDocId\)/);
  assert.match(editor, /t\('Drawings are not copied\.'\)/);
  assert.match(format, /export function noteToDocBlocks/);
  assert.match(format, /type: 'image', itemId: file\.itemId, src: '', caption: name, alt: name/);
  assert.match(format, /if \(!isImageMimeType\(file\.mimeType\) && !isImageMimeType\(file\.type\)\) continue;/);
});

test('Notes image pickers filter to images and offer validated upload from computer with embedded media fallback', () => {
  const page = read('src/pages/dashboard/WorkspaceNotes.jsx');
  const css = read('src/styles/notes-google-material3.css');
  assert.equal((page.match(/<FilesPickerDialog/g) || []).length, 3);
  assert.equal((page.match(/filter=\{isImageFile\}/g) || []).length, 3);
  assert.equal((page.match(/<NoteImageSourceDialog/g) || []).length, 3);
  assert.ok(page.includes('filesClient.upload(file, { parentId: null })'));
  assert.ok(page.includes('validateNoteImageUpload(file)'));
  assert.ok(page.includes('function NoteImageSourceDialog'));
  assert.ok(page.includes('accept={NOTE_IMAGE_ACCEPT}'));
  assert.ok(page.includes("uploading ? t('Uploading…') : t('Upload image')"));
  assert.ok(page.includes("t('Choose a PNG, JPG or WebP image.')"));
  assert.ok(page.includes("t('Image is larger than {size} MB.'"));
  assert.ok(page.includes("t('You can add up to {count} images.'"));
  assert.ok(page.includes("t('Upload from computer')"));
  assert.ok(page.includes("t('Choose from Files')"));
  assert.match(page, /noteId=\{activeIdRef\.current \|\| itemId \|\| null\}/);
  assert.match(page, /typeof client\?\.embeddedMedia === 'function'/);
  assert.match(page, /client\.embeddedMedia\(noteId, attachment\.itemId\)/);
  assert.match(page, /filesClient\.content\(attachment\.itemId\)/);
  assert.ok((page.match(/size: Number\.isFinite\(Number\(file\.size\)\) \? Number\(file\.size\) : 0/g) || []).length >= 3);
  assert.ok(page.includes("params.get('linkedEventId')"));
  assert.ok(page.includes("params.get('date')"));
  for (const token of ['.note-image-upload', '.note-image-source-actions', '.notes-event-chip', '.note-copied-doc', '.notes-collaborator-suggestions']) {
    assert.ok(css.includes(token), `Notes stylesheet covers ${token}`);
  }
});

test('Notes show linked Calendar event chips on cards and editors, open Calendar day view and consume deep links', () => {
  const page = read('src/pages/dashboard/WorkspaceNotes.jsx');
  const format = read('src/lib/noteFormat.js');
  const card = page.slice(page.indexOf('function NoteCard('), page.indexOf('function NoteCardMasonry('));
  const editor = page.slice(page.indexOf('function NoteEditor('), page.indexOf('export default function WorkspaceNotes()'));
  assert.match(card, /const eventLink = trash \? null : noteEventLink\(content\);/);
  assert.match(card, /className="notes-chip notes-event-chip"/);
  assert.ok(card.includes('onOpenEvent?.(content)'));
  assert.match(editor, /const eventLink = noteEventLink\(content\);/);
  assert.match(editor, /className="notes-chip notes-event-chip"/);
  assert.ok(editor.includes('onOpenEvent?.(content)'));
  assert.ok(editor.includes("t('Open event')"));
  assert.match(page, /function openLinkedEvent\(content\) \{[\s\S]*?const href = noteCalendarHref\(content\);[\s\S]*?if \(href\) navigate\(href\);/);
  assert.ok((page.match(/onOpenEvent: openLinkedEvent/g) || []).length >= 2);
  assert.match(page, /params\.get\('linkedEventId'\)/);
  assert.match(page, /params\.get\('eventTitle'\)/);
  assert.match(page, /params\.get\('reminderAt'\)/);
  assert.match(format, /export function noteEventLink/);
  assert.match(format, /export function noteCalendarHref/);
  assert.match(format, /\/dashboard\/calendar\?event=/);
  assert.match(format, /&view=day/);
});

test('Notes collaborator dialog offers directory member suggestions when available and keeps manual sharing', () => {
  const page = read('src/pages/dashboard/WorkspaceNotes.jsx');
  const collab = page.slice(page.indexOf('function CollaboratorDialog('), page.indexOf('function NoteEditor('));
  assert.ok(collab.includes("typeof client?.workspaceDirectory === 'function'"));
  assert.ok(collab.includes('client.workspaceDirectory(deferredDirectorySearch.trim(), signal)'));
  assert.ok(collab.includes('const directoryMembers = useMemo'));
  assert.ok(collab.includes('notes-collaborator-suggestions'));
  assert.ok(collab.includes('onClick={() => void addEmail(member.email)}'));
  assert.ok(collab.includes("filesClient.addShare(itemId, value, 'editor')"));
  assert.ok(collab.includes("t('Add people')"));
  assert.ok(collab.includes('type="email"'));
  assert.ok(collab.includes("t('Email address')"));
  assert.ok(page.includes('filesClient={filesClient} client={client}'));
  assert.doesNotMatch(collab, /createLink|revokeLink|linkExpiry/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checklistProgress, fromDateTimeLocal, noteBodyText, noteMarkdown, notePlainText, noteRunsToMarkdown, noteWordCount, normalizeNote, toDateTimeLocal,
} from '../src/lib/noteFormat.js';

const fileId = '00000000-0000-4000-8000-000000000000';
const secondId = '11111111-1111-4111-8111-111111111111';
const linkedId = '22222222-2222-4222-8222-222222222222';

test('notes normalize legacy attachments, reminders, links and checklist bounds', () => {
  const normalized = normalizeNote({
    title: 'Chromatography', pinned: true, notebook: 'Biology', tags: ['practical', ' biology ', ''],
    blocks: [{ type: 'paragraph', runs: [{ text: 'Solvent moves up the paper.', bold: true }] }],
    checklist: [{ text: 'Label baseline', done: true }, { id: 'keep', text: 'Spot samples', done: false }],
    attachment: { itemId: fileId, name: 'method.pdf', mimeType: 'application/pdf' },
    attachments: [{ itemId: secondId, name: 'photo.png', mimeType: 'image/png' }, { itemId: fileId, name: 'duplicate.pdf' }, { itemId: 'bad', name: 'no' }],
    linkedNotes: [{ id: linkedId, title: 'Field observations' }, { id: '', title: 'Ignored' }],
    reminderAt: '2026-12-22T09:30:00.000Z',
  }, 'Fallback');
  assert.equal(normalized.title, 'Chromatography');
  assert.equal(normalized.attachment, undefined);
  assert.equal(normalized.attachments.length, 2);
  assert.equal(normalized.attachments[0].name, 'photo.png');
  assert.equal(normalized.attachments[1].name, 'duplicate.pdf');
  assert.deepEqual(normalized.tags, ['practical', 'biology']);
  assert.equal(normalized.checklist.length, 2);
  assert.ok(normalized.checklist[0].id);
  assert.equal(normalized.checklist[1].id, 'keep');
  assert.equal(normalized.linkedNotes.length, 1);
  assert.equal(normalized.linkedNotes[0].title, 'Field observations');
  assert.equal(normalized.reminderAt, '2026-12-22T09:30:00.000Z');
  assert.equal(normalizeNote(null).title, 'Untitled note');
  assert.equal(normalizeNote({ reminderAt: 'not-a-date' }).reminderAt, null);
});

test('notes export plain text and Markdown with styled runs, checklist, tags, links and attachments', () => {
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
});

test('note word count, checklist progress and reminder conversion work', () => {
  const content = { blocks: [{ runs: [{ text: 'Three word note' }] }], checklist: [{ text: 'Do it', done: true }, { text: 'And this', done: false }] };
  assert.equal(noteWordCount(content), 7);
  assert.equal(noteWordCount({ blocks: [], checklist: [] }), 0);
  assert.deepEqual(checklistProgress(content), { done: 1, total: 2 });
  assert.deepEqual(checklistProgress({}), { done: 0, total: 0 });
  const local = '2026-12-22T09:30';
  const iso = fromDateTimeLocal(local);
  assert.ok(iso);
  assert.equal(toDateTimeLocal(iso), local);
  assert.equal(fromDateTimeLocal(''), null);
  assert.equal(toDateTimeLocal(''), '');
});

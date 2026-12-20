import test from 'node:test';
import assert from 'node:assert/strict';
import { inlineInstructions, formatInstructions } from '../src/lib/instructionFormat.js';
import { rubricRows } from '../src/services/classroomAssessment.js';

test('importing spreadsheet rows requires named, bounded criteria with the exact total', () => {
  assert.deepEqual(rubricRows('Direction\t7\tUse arrows\r\nLabels\t3', 10), [
    { label: 'Direction', maxPoints: 7, description: 'Use arrows' },
    { label: 'Labels', maxPoints: 3, description: '' },
  ]);
  for (const text of ['Name\tPoints', 'A\t9', 'A\t0\nB\t10', 'A\t5\na\t5', 'A\t10\tB\tC',
    'A\t=10', 'A\t10\t' + 'x'.repeat(201), '\t10', 'A\t10.5']) assert.equal(rubricRows(text, 10), null);
});

test('formatting preserves multilingual content and leaves HTML as text', () => {
  for (const [style, tag] of [['bold', 'strong'], ['italic', 'em'], ['underline', 'u']]) {
    const original = 'दिशा দেখান';
    const marked = formatInstructions(original, 0, original.length, style);
    assert.deepEqual(inlineInstructions(marked.text).filter(token => token.type), [{ type: tag, value: original }]);
    assert.equal(formatInstructions(marked.text, marked.start, marked.end, 'clear').text, original);
  }
  for (const literal of ['a_b_c', '2 ** 3', '1 + 2', '<svg onload="test">']) {
    assert.deepEqual(inlineInstructions(literal), [{ value: literal }]);
  }
});
test('a list applies to the selected lines, preserves the rest and toggles off', () => {
  const original = 'Instructions\nDraw.\nExplain.\nFinish.';
  const marked = formatInstructions(original, 14, original.indexOf('Finish'), 'bullets');
  assert.equal(marked.text, 'Instructions\n• Draw.\n• Explain.\nFinish.');
  assert.equal(formatInstructions(marked.text, marked.start, marked.end, 'bullets').text, original);
  assert.equal(formatInstructions(original, 2, 2, 'bold'), null);
});

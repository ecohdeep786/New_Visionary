import test from 'node:test';
import assert from 'node:assert/strict';
import { classCodeDigits, pastedClassCode } from '../src/lib/classCode.js';

test('a class code is an identifier including leading zeroes', () => {
  for (const code of ['0123-4567', ' 0123 4567 ', '०१२३४५६७', '০১২৩৪৫৬৭', '０１２３４５６７']) {
    assert.equal(pastedClassCode(code), '01234567');
  }
  assert.equal(classCodeDigits('০১'), '01');
});
test('clipboard text cannot accidentally join another class through truncation', () => {
  for (const code of ['', null, '12345', '123456789', 'ab12345678', '12345678\n87654321']) {
    assert.equal(pastedClassCode(code), '');
  }
});

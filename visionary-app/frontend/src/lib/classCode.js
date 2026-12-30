import { normalizeDigits } from './classroomCopy.js';

// Preserve leading zeroes. A long paste must never become a different, valid code.
export function classCodeDigits(input) {
  return normalizeDigits(input).replace(/[\s-]/gu, '');
}

export function pastedClassCode(text) {
  const digits = classCodeDigits(text);
  return /^[0-9]{8}$/.test(digits) ? digits : '';
}

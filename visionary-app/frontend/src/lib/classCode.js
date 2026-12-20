// Preserve leading zeroes. A long paste must never become a different, valid code.
export function classCodeDigits(input) {
  return String(input ?? '').replace(/[०-९০-৯０-９]/gu, digit => {
    const value = digit.charCodeAt(0);
    return String(value - (value >= 0xff10 ? 0xff10 : value >= 0x09e6 ? 0x09e6 : 0x0966));
  }).replace(/[\s-]/gu, '');
}

export function pastedClassCode(text) {
  const digits = classCodeDigits(text);
  return /^[0-9]{8}$/.test(digits) ? digits : '';
}

import { dateLocale } from './datetime.js';

export function checkedUsage(usage) {
  const number = value => Number.isSafeInteger(value) && value >= 0;
  if (!usage || !number(usage.usedBytes) || !number(usage.limitBytes) || !usage.limitBytes) return null;
  const { usedBytes, limitBytes, currentBytes, historyBytes, trashBytes } = usage;
  const breakdown = [currentBytes, historyBytes, trashBytes].every(number) ? { currentBytes, historyBytes, trashBytes } : null;
  return { usedBytes, limitBytes, remaining: Math.max(0, limitBytes - usedBytes),
    percent: Math.min(100, usedBytes / limitBytes * 100), breakdown };
}

// Round down so that a partially used allowance never reads as completely used.
export function storageSize(bytes, locale) {
  if (bytes < 1024) return new Intl.NumberFormat(dateLocale(locale)).format(bytes) + ' B';
  const index = Math.min(4, Math.floor(Math.log(Math.max(1, bytes)) / Math.log(1024)));
  return new Intl.NumberFormat(dateLocale(locale), {
    style: 'unit', unit: ['byte','kilobyte','megabyte','gigabyte','terabyte'][index], unitDisplay: 'short',
    maximumFractionDigits: 1, roundingMode: 'floor',
  }).format(bytes / Math.pow(1024, index));
}

// Never label a small upload as empty, or a nearly full workspace as full.
export function storagePercent(percent, locale) {
  const format = new Intl.NumberFormat(dateLocale(locale), { style: 'percent', maximumFractionDigits: 0 });
  if (percent > 0 && percent < 1) return '<' + format.format(0.01);
  if (percent > 99 && percent < 100) return '>' + format.format(0.99);
  return format.format(percent / 100);
}

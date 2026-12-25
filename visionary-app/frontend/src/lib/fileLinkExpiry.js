import { grantInstant, grantTimeLabel, grantTimeLimits, localGrantTime, suggestedGrantTime } from './fileGrantExpiry.js';

export const linkExpiryPresets = [
  ['never', 'Never expires', null],
  ['24', '1 day', 24],
  ['168', '7 days', 168],
  ['720', '30 days', 720],
  ['custom', 'Custom date and time', null],
];

export function linkPresetValue(preset) {
  return linkExpiryPresets.find(([value]) => value === preset) || linkExpiryPresets[0];
}

// Return the wire value for createLink: hours for a preset, an absolute ISO
// instant for a custom date/time, null for a link that never expires.
export function linkExpiryRequest(preset, customValue) {
  if (preset === 'custom') return grantInstant(customValue);
  return linkPresetValue(preset)[2];
}

export function linkExpiryDraft(link) {
  return link?.expiresAt ? localGrantTime(link.expiresAt) : null;
}

export function linkExpiryInstant(value) {
  return value === null ? null : grantInstant(value);
}

export function linkState(link) {
  if (!link || link.revoked || link.state === 'revoked') return 'revoked';
  if (link.expired || link.state === 'expired') return 'expired';
  return 'active';
}

export function linkStateLabel(link, t) {
  const state = linkState(link);
  return t(state === 'active' ? 'Active' : state === 'expired' ? 'Expired' : 'Revoked');
}

export function linkExpirySummary(link, locale, t) {
  if (linkState(link) === 'revoked') {
    return link.revokedAt ? t('Revoked {date}', { date: grantTimeLabel(link.revokedAt, locale) }) : t('Revoked');
  }
  return link.expiresAt
    ? t('Expires {date}', { date: grantTimeLabel(link.expiresAt, locale) })
    : t('Never expires');
}

export { grantInstant, grantTimeLabel, grantTimeLimits, localGrantTime, suggestedGrantTime };

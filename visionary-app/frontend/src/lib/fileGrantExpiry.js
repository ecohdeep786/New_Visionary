const day = 86400000;
const minute = 60000;

export function localGrantTime(instant) {
  const date = new Date(instant);
  if (!Number.isFinite(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * minute).toISOString().slice(0, 16);
}

export const suggestedGrantTime = (now = Date.now()) => localGrantTime(now + 7 * day);
export const grantTimeLimits = (now = Date.now()) => ({
  min: localGrantTime(now + minute),
  max: localGrantTime(now + 365 * day),
});

// null is a deliberate choice to remove the deadline. A partially typed date
// or a missing hour at a daylight saving transition must never mean "forever".
export function grantInstant(value, now = Date.now()) {
  if (value === null) return null;
  if (!value || value.length !== 16 || localGrantTime(value) !== value) return undefined;
  const instant = new Date(value);
  if (instant.getTime() <= now || instant.getTime() > now + 365 * day) return undefined;
  return instant.toISOString();
}

export function grantTimeLabel(instant, locale) {
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(new Date(instant));
}

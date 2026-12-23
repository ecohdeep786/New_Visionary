import { normalizeStoredZones } from '../lib/calendarZones.ts';

// This device cache can retain only display choices. File content, search
// history, user and workspace IDs, access grants and receipts never belong here.
const key = 'visionary.files.preferences.v1';
function displayChoices(value: unknown) {
  const input = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    startPage: input.startPage === 'my' ? 'my' : 'home',
    density: input.density === 'compact' ? 'compact' : 'comfortable',
    previewCards: input.previewCards !== false,
    foldersFirst: input.foldersFirst === true,
    rememberSearches: input.rememberSearches !== false,
    fullPdf: input.fullPdf === true,
    transferSounds: input.transferSounds === true,
    suggestFiles: input.suggestFiles !== false,
    suggestNames: input.suggestNames !== false,
  };
}

export function readFilePreferences() {
  if (typeof window === 'undefined') return displayChoices(null);
  try { return displayChoices(JSON.parse(window.localStorage.getItem(key) || 'null')); }
  catch { return displayChoices(null); }
}

export function cacheFilePreferences(value: unknown) {
  if (typeof window === 'undefined') return false;
  try {
    // Earlier builds used a shared, unscoped suggestion list. Never read it.
    window.localStorage.removeItem('visionary.files.recent-searches.v1');
    window.localStorage.setItem(key, JSON.stringify(displayChoices(value)));
    return true;
  } catch { return false; }
}

// Keep the existing world clock setting across upgrades. Accept only the
// supported time zone list, never event data or arbitrary strings.
const zoneKey = 'visionary-calendar-zones';

export function readCalendarZones(): string[] {
  if (typeof window === 'undefined') return [];
  try { return normalizeStoredZones(window.localStorage.getItem(zoneKey)); }
  catch { return []; }
}

export function cacheCalendarZones(value: unknown): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(zoneKey, JSON.stringify(normalizeStoredZones(value)));
    return true;
  } catch { return false; }
}

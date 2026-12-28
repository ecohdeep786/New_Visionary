export const CALENDAR_TIMEZONES = ['UTC', 'Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney'];

export function normalizeStoredZones(raw: unknown): string[] {
  let parsed;
  try { parsed = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { parsed = null; }
  if (!Array.isArray(parsed)) return [];
  const out: string[] = [];
  for (const zone of parsed) if (typeof zone === 'string' && CALENDAR_TIMEZONES.includes(zone) && !out.includes(zone)) out.push(zone);
  return out.slice(0, 6);
}

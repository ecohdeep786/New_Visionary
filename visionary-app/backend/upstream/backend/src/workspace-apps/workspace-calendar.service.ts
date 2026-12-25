import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { FirebaseAdminService } from '../auth/firebase/firebase-admin.service';
import { WorkspaceAppsAuthority, sha, type Actor, type Tx } from './workspace-apps.authority';
import {
  appConflict, appName, appText, invalidAppRequest, iso, isoRequired, parseCommandFlexible, parseDate, resourceMissing, safeHttpUrl, safeJson, validTimeZone,
} from './workspace-apps.contract';

type EventRow = {
  id: string; workspace_id: string; created_by: string; title: string; description: string; location: string; meeting_url: string;
  starts_at: Date; ends_at: Date; all_day: boolean; timezone: string; recurrence: any; recurrence_exceptions: any;
  reminder_minutes: number | null; color: string | null; source_kind: string | null; source_id: string | null; created_at: Date; updated_at: Date;
};
type AttendeeRow = { event_id: string; uid: string; email: string; status: string; created_at: Date; updated_at: Date };
type MeetingLinkRow = {
  id: string; workspace_id: string; event_id: string | null; host_uid: string; title: string; join_code: string;
  scheduled_at: Date | null; status: string; waiting_room: boolean;
};
type MeetingLinkInfo = { id: string; joinCode: string };
type MeetingInviteCommand = { meetingId: string | null; code: string };
type Recurrence = { freq: 'daily' | 'weekly' | 'monthly'; interval: number; count?: number; until?: string };
type Exception = { date: string; cancelled?: boolean };
const UUID = /^[a-f0-9-]{36}$/i;
const normalizeJoinCode = (value: unknown) => String(value ?? '').trim().toUpperCase().replace(/[\s-]+/g, '');
// Parse a Visionary Meet invite link/route (canonical `/dashboard/meetings?meeting=<id>&code=<code>`).
// External URLs and arbitrary sites return null so they remain plain conferencing URLs.
function parseInternalMeetingInvite(value: unknown): MeetingInviteCommand | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!raw) return null;
  if (UUID.test(raw)) return { meetingId: raw, code: '' };
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (!/^https?:$/i.test(url.protocol)) return null;
  if (!/\/dashboard\/meetings\/?$/i.test(url.pathname)) return null;
  const meetingParam = url.searchParams.get('meeting') || '';
  const meetingId = UUID.test(meetingParam) ? meetingParam : null;
  const code = normalizeJoinCode(url.searchParams.get('code') || '');
  if (!meetingId && !code) return null;
  return { meetingId, code };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
// Deleted calendar events are retained in the same table for 30 days (Google
// Calendar Bin retention). source_kind/source_id are internal markers: trashed
// rows never expose sourceKind and deletedAt is decoded from source_id. This
// keeps the Bin real and server-backed without requiring a schema migration.
const TRASH_KIND = 'trash';
const BIN_RETENTION_MS = 30 * 86400000;
function trashCutoff() { return new Date(Date.now() - BIN_RETENTION_MS).toISOString(); }
const fmtCache = new Map<string, Intl.DateTimeFormat>();
function partsInZone(date: Date, timeZone: string) {
  let formatter = fmtCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    fmtCache.set(timeZone, formatter);
  }
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(date)) if (part.type !== 'literal') parts[part.type] = Number(part.value);
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour, minute: parts.minute, second: parts.second };
}
function dateKey(year: number, month: number, day: number) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
function localDateKey(date: Date, timeZone: string) {
  const p = partsInZone(date, timeZone);
  return dateKey(p.year, p.month, p.day);
}
function localDateTimeToUtc(year: number, month: number, day: number, hour: number, minute: number, timeZone: string) {
  const target = Date.UTC(year, month - 1, day, hour, minute, 0);
  let candidate = target;
  for (let i = 0; i < 4; i++) {
    const p = partsInZone(new Date(candidate), timeZone);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const offset = asUtc - candidate;
    const next = target - offset;
    if (next === candidate) break;
    candidate = next;
  }
  return new Date(candidate);
}
function addDays(year: number, month: number, day: number, days: number) {
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}
function addMonths(year: number, month: number, day: number, months: number) {
  const total = year * 12 + (month - 1) + months;
  const nextYear = Math.floor(total / 12), nextMonth = ((total % 12) + 12) % 12 + 1;
  const last = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  return { year: nextYear, month: nextMonth, day: Math.min(day, last) };
}
function numericDate(key: string) { const [y, m, d] = key.split('-').map(Number); return Date.UTC(y, m - 1, d); }
function addDaysToKey(key: string, days: number) { const [y, m, d] = key.split('-').map(Number); return dateKey(...Object.values(addDays(y, m, d, days)) as [number, number, number]); }

export function normalizeRecurrence(value: unknown): Recurrence | null {
  if (value === null || value === undefined || value === '') return null;
  const raw = typeof value === 'string' ? safeJson<any>(value, null) : value;
  if (!raw || typeof raw !== 'object') throw invalidAppRequest('Choose a valid repeat rule.');
  if (!['daily', 'weekly', 'monthly'].includes(raw.freq)) throw invalidAppRequest('Choose a valid repeat rule.');
  const interval = raw.interval === undefined ? 1 : Number(raw.interval);
  if (!Number.isSafeInteger(interval) || interval < 1 || interval > 52) throw invalidAppRequest('Choose a valid repeat interval.');
  const out: Recurrence = { freq: raw.freq, interval };
  if (raw.count !== undefined && raw.count !== null && raw.count !== '') {
    const count = Number(raw.count);
    if (!Number.isSafeInteger(count) || count < 1 || count > 366) throw invalidAppRequest('Choose a repeat count between 1 and 366.');
    out.count = count;
  }
  if (raw.until !== undefined && raw.until !== null && raw.until !== '') {
    if (typeof raw.until !== 'string' || !DATE.test(raw.until)) throw invalidAppRequest('Choose a valid repeat end date.');
    out.until = raw.until;
  }
  if (!out.count && !out.until) out.count = 52;
  return out;
}
function normalizeExceptions(value: unknown): Exception[] {
  const list = safeJson<any[]>(value, []);
  if (!Array.isArray(list)) return [];
  return list.filter(item => item && typeof item.date === 'string' && DATE.test(item.date)).slice(0, 400)
    .map(item => ({ date: item.date, cancelled: Boolean(item.cancelled) }));
}
function normalizeEventColor(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) throw invalidAppRequest('Choose a valid event color.');
  return value.toLowerCase();
}
function mapEvent(row: EventRow, attendees: AttendeeRow[] = [], meeting: MeetingLinkInfo | null = null) {
  const trashed = row.source_kind === TRASH_KIND;
  const deletedAt = trashed && row.source_id && Number.isFinite(Date.parse(row.source_id)) ? new Date(row.source_id).toISOString() : null;
  return {
    id: row.id, workspaceId: row.workspace_id, createdBy: row.created_by, title: row.title, description: row.description,
    location: row.location, meetingUrl: row.meeting_url, meetingId: trashed ? null : meeting?.id ?? null,
    joinCode: trashed ? null : meeting?.joinCode ?? null,
    startsAt: isoRequired(row.starts_at), endsAt: isoRequired(row.ends_at),
    allDay: row.all_day, timezone: row.timezone, recurrence: row.recurrence ? safeJson<Recurrence>(row.recurrence, null as any) : null,
    recurrenceExceptions: normalizeExceptions(row.recurrence_exceptions), reminderMinutes: row.reminder_minutes, color: row.color || null,
    sourceKind: trashed ? null : row.source_kind || null, sourceId: trashed ? null : row.source_id || null,
    deletedAt, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
    attendees: attendees.map(attendee => ({ uid: attendee.uid, email: attendee.email, status: attendee.status })),
  };
}
// Resolve a single recurring occurrence's absolute range without expanding the
// whole series (used when deleting one occurrence to the Bin).
function occurrenceRange(row: EventRow, instanceDate: string) {
  const timezone = validTimeZone(row.timezone);
  const recurrence = row.recurrence ? normalizeRecurrence(row.recurrence) : null;
  if (!recurrence) return null;
  const base = partsInZone(row.starts_at, timezone);
  const duration = Math.max(0, row.ends_at.getTime() - row.starts_at.getTime());
  for (let index = 0; index < 800; index++) {
    if (recurrence.count && index >= recurrence.count) break;
    let date: { year: number; month: number; day: number };
    if (recurrence.freq === 'daily') date = addDays(base.year, base.month, base.day, index * recurrence.interval);
    else if (recurrence.freq === 'weekly') date = addDays(base.year, base.month, base.day, index * recurrence.interval * 7);
    else date = addMonths(base.year, base.month, base.day, index * recurrence.interval);
    const key = dateKey(date.year, date.month, date.day);
    if (recurrence.until && key > recurrence.until) break;
    if (key === instanceDate) {
      const start = localDateTimeToUtc(date.year, date.month, date.day, base.hour, base.minute, timezone);
      return { start, end: new Date(start.getTime() + duration) };
    }
    if (key > instanceDate) break;
  }
  return null;
}
function icsDate(date: Date) { return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z'); }
function icsEscape(value: string) { return String(value || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;'); }

@Injectable()
export class WorkspaceCalendarService {
  constructor(private readonly authority: WorkspaceAppsAuthority, private readonly admin: FirebaseAdminService) {}

  private async resolveEmails(emailsValue: unknown) {
    if (emailsValue === undefined || emailsValue === null) return [];
    if (!Array.isArray(emailsValue) || emailsValue.length > 50) throw invalidAppRequest('Add up to 50 people.');
    const emails = [...new Set(emailsValue.map(value => String(value || '').trim().toLowerCase()).filter(Boolean))];
    const resolved: { uid: string; email: string }[] = [];
    for (const email of emails) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw invalidAppRequest('Enter valid email addresses.');
      try {
        const user = await this.admin.getAuth().getUserByEmail(email);
        if (!user?.uid || !user.email || !user.emailVerified) throw Error();
        resolved.push({ uid: user.uid, email: user.email.toLowerCase() });
      } catch { throw new NotFoundException({ code: 'recipient_unavailable', message: 'One of those accounts is not available.' }); }
    }
    return resolved;
  }

  private async purgeExpiredTrash(tx: Tx, workspaceId: string) {
    await tx.$executeRaw`
      DELETE FROM workspace_calendar_events
      WHERE workspace_id = ${workspaceId} AND source_kind = ${TRASH_KIND}
        AND (source_id IS NULL OR source_id < ${trashCutoff()})`;
  }

  private async attendeesFor(tx: Tx, eventIds: string[]) {
    if (!eventIds.length) return new Map<string, AttendeeRow[]>();
    const { Prisma } = await import('@prisma/client');
    const rows = await tx.$queryRaw<AttendeeRow[]>`
      SELECT * FROM workspace_event_attendees WHERE event_id IN (${Prisma.join(eventIds.map(id => Prisma.sql`${id}::uuid`))})
      ORDER BY created_at ASC`;
    const map = new Map<string, AttendeeRow[]>();
    for (const row of rows) { const list = map.get(row.event_id) || []; list.push(row); map.set(row.event_id, list); }
    return map;
  }

  // Meeting links are exposed only to the host and meeting participants. The
  // raw `workspace_meetings.event_id` column is the durable link (no migration).
  private async linkedMeetingViews(tx: Tx, eventIds: string[], actorUid: string) {
    const map = new Map<string, MeetingLinkInfo>();
    const unique = [...new Set(eventIds.filter(Boolean))];
    if (!unique.length) return map;
    const { Prisma } = await import('@prisma/client');
    const rows = await tx.$queryRaw<{ id: string; event_id: string; host_uid: string; join_code: string; is_participant: boolean }[]>`
      SELECT m.id, m.event_id, m.host_uid, m.join_code,
        EXISTS (SELECT 1 FROM workspace_meeting_participants p WHERE p.meeting_id = m.id AND p.uid = ${actorUid}) AS is_participant
      FROM workspace_meetings m
      WHERE m.event_id IN (${Prisma.join(unique.map(id => Prisma.sql`${id}::uuid`))})`;
    for (const row of rows) {
      if (row.host_uid === actorUid || row.is_participant) map.set(row.event_id, { id: row.id, joinCode: row.join_code });
    }
    return map;
  }

  private async linkedMeetingInfo(tx: Tx, eventId: string, actorUid: string): Promise<MeetingLinkInfo | null> {
    const [row] = await tx.$queryRaw<{ id: string; host_uid: string; join_code: string; is_participant: boolean }[]>`
      SELECT m.id, m.host_uid, m.join_code,
        EXISTS (SELECT 1 FROM workspace_meeting_participants p WHERE p.meeting_id = m.id AND p.uid = ${actorUid}) AS is_participant
      FROM workspace_meetings m WHERE m.event_id = ${eventId}::uuid LIMIT 1`;
    if (!row) return null;
    if (row.host_uid !== actorUid && !row.is_participant) return null;
    return { id: row.id, joinCode: row.join_code };
  }

  private async linkedMeetingRow(tx: Tx, eventId: string) {
    const rows = await tx.$queryRaw<MeetingLinkRow[]>`
      SELECT * FROM workspace_meetings WHERE event_id = ${eventId}::uuid FOR UPDATE`;
    return rows[0] || null;
  }

  private async resolveMeetingLink(tx: Tx, actor: Actor, command: any, eventId: string | null, meetingUrl: string): Promise<{ target: MeetingLinkRow | null; explicit: boolean }> {
    const hasId = Object.prototype.hasOwnProperty.call(command, 'meetingId') && command.meetingId !== undefined;
    const hasCode = Object.prototype.hasOwnProperty.call(command, 'joinCode') && command.joinCode !== undefined;
    const idValue = hasId ? command.meetingId : undefined;
    const codeValue = hasCode ? command.joinCode : undefined;
    const explicitId = idValue !== undefined && idValue !== null && idValue !== '';
    const explicitCode = codeValue !== undefined && codeValue !== null && String(codeValue).trim() !== '';
    if (hasId || hasCode) {
      if (explicitId) {
        const meetingId = String(idValue);
        if (!UUID.test(meetingId)) throw invalidAppRequest('Choose a valid meeting.');
        const [meeting] = await tx.$queryRaw<MeetingLinkRow[]>`
          SELECT * FROM workspace_meetings WHERE id = ${meetingId}::uuid FOR UPDATE`;
        if (!meeting || meeting.workspace_id !== actor.workspaceId || meeting.host_uid !== actor.uid) throw resourceMissing();
        if (meeting.status === 'ended') throw appConflict('meeting_ended', 'This meeting has ended.');
        if (explicitCode && normalizeJoinCode(codeValue) !== normalizeJoinCode(meeting.join_code)) {
          throw invalidAppRequest('Choose a valid meeting link.');
        }
        return { target: meeting, explicit: true };
      }
      if (explicitCode) {
        const code = normalizeJoinCode(codeValue);
        const [meeting] = await tx.$queryRaw<MeetingLinkRow[]>`
          SELECT * FROM workspace_meetings WHERE join_code = ${code} AND workspace_id = ${actor.workspaceId} AND host_uid = ${actor.uid} FOR UPDATE`;
        if (!meeting) throw resourceMissing();
        if (meeting.status === 'ended') throw appConflict('meeting_ended', 'This meeting has ended.');
        return { target: meeting, explicit: true };
      }
      return { target: null, explicit: true };
    }
    if (eventId && meetingUrl && meetingUrl !== '') {
      const parsed = parseInternalMeetingInvite(meetingUrl);
      if (!parsed) return { target: null, explicit: false };
      let meeting: MeetingLinkRow | null = null;
      if (parsed.meetingId) {
        const [row] = await tx.$queryRaw<MeetingLinkRow[]>`
          SELECT * FROM workspace_meetings WHERE id = ${parsed.meetingId}::uuid FOR UPDATE`;
        meeting = row || null;
        if (meeting && parsed.code && normalizeJoinCode(meeting.join_code) !== parsed.code) meeting = null;
      } else if (parsed.code) {
        const [row] = await tx.$queryRaw<MeetingLinkRow[]>`
          SELECT * FROM workspace_meetings WHERE join_code = ${parsed.code} FOR UPDATE`;
        meeting = row || null;
      }
      if (!meeting || meeting.workspace_id !== actor.workspaceId || meeting.host_uid !== actor.uid || meeting.status === 'ended') {
        return { target: null, explicit: false };
      }
      return { target: meeting, explicit: false };
    }
    return { target: null, explicit: false };
  }

  private async assertMeetingLinkAvailable(tx: Tx, target: MeetingLinkRow, eventId: string) {
    if (!target.event_id || target.event_id === eventId) return;
    const [other] = await tx.$queryRaw<{ id: string; source_kind: string | null }[]>`
      SELECT id, source_kind FROM workspace_calendar_events WHERE id = ${target.event_id}::uuid`;
    if (other && other.source_kind !== TRASH_KIND) {
      throw appConflict('meeting_already_linked', 'This meeting is already linked to another calendar event.');
    }
  }

  private async syncMeetingParticipants(tx: Tx, meeting: MeetingLinkRow, attendees: { uid: string; email: string }[], replace: boolean) {
    const keep = new Set<string>([meeting.host_uid]);
    for (const attendee of attendees) {
      keep.add(attendee.uid);
      if (attendee.uid === meeting.host_uid) continue;
      await tx.$executeRaw`
        INSERT INTO workspace_meeting_participants(meeting_id, uid, email, role, state)
        VALUES (${meeting.id}::uuid, ${attendee.uid}, ${attendee.email}, 'participant', 'invited')
        ON CONFLICT (meeting_id, uid) DO UPDATE SET email = EXCLUDED.email,
          state = CASE WHEN workspace_meeting_participants.state IN ('joined', 'waiting') THEN workspace_meeting_participants.state ELSE 'invited' END,
          updated_at = clock_timestamp()`;
    }
    if (!replace) return;
    const existing = await tx.$queryRaw<{ uid: string; state: string }[]>`
      SELECT uid, state FROM workspace_meeting_participants WHERE meeting_id = ${meeting.id}::uuid`;
    for (const row of existing) {
      if (keep.has(row.uid) || row.uid === meeting.host_uid) continue;
      // Keep live rooms intact; scheduled meetings follow the Calendar guest list.
      if (meeting.status === 'active' && row.state === 'joined') continue;
      await tx.$executeRaw`
        DELETE FROM workspace_meeting_participants WHERE meeting_id = ${meeting.id}::uuid AND uid = ${row.uid}`;
    }
  }

  private async linkMeetingToEvent(tx: Tx, meeting: MeetingLinkRow, eventId: string, title: string, startsAt: Date, attendees: { uid: string; email: string }[] | null) {
    await tx.$executeRaw`
      UPDATE workspace_meetings SET event_id = ${eventId}::uuid, title = ${title}, scheduled_at = ${startsAt}, updated_at = clock_timestamp()
      WHERE id = ${meeting.id}::uuid`;
    if (attendees) await this.syncMeetingParticipants(tx, meeting, attendees, true);
  }

  // Replace/remove conferencing on an edited event: cancel an active room and
  // delete a scheduled room so stale invite links do not keep working.
  private async discardMeeting(tx: Tx, meeting: MeetingLinkRow) {
    if (meeting.status === 'active') {
      await tx.$executeRaw`
        UPDATE workspace_meetings SET status = 'ended', ended_at = COALESCE(ended_at, clock_timestamp()), event_id = NULL, updated_at = clock_timestamp()
        WHERE id = ${meeting.id}::uuid`;
      await tx.$executeRaw`
        UPDATE workspace_meeting_participants SET state = 'left', hand_raised = false, updated_at = clock_timestamp()
        WHERE meeting_id = ${meeting.id}::uuid AND state = 'joined'`;
    } else {
      await tx.$executeRaw`DELETE FROM workspace_meetings WHERE id = ${meeting.id}::uuid`;
    }
  }

  // Calendar delete cancels the linked Meet room (kept as ended so Bin restore
  // can reactivate the same join link; permanent delete removes the row).
  private async cancelLinkedMeetingForTrash(tx: Tx, meeting: MeetingLinkRow) {
    await tx.$executeRaw`
      UPDATE workspace_meetings SET status = 'ended', ended_at = COALESCE(ended_at, clock_timestamp()), updated_at = clock_timestamp()
      WHERE id = ${meeting.id}::uuid AND status <> 'ended'`;
    await tx.$executeRaw`
      UPDATE workspace_meeting_participants SET state = 'left', hand_raised = false, updated_at = clock_timestamp()
      WHERE meeting_id = ${meeting.id}::uuid AND state = 'joined'`;
  }

  private expandEvent(row: EventRow, rangeStart: Date, rangeEnd: Date) {
    const timezone = validTimeZone(row.timezone);
    const duration = Math.max(0, row.ends_at.getTime() - row.starts_at.getTime());
    const base = partsInZone(row.starts_at, timezone);
    const baseKey = dateKey(base.year, base.month, base.day);
    const recurrence = row.recurrence ? normalizeRecurrence(row.recurrence) : null;
    const exceptions = new Map(normalizeExceptions(row.recurrence_exceptions).map(item => [item.date, item]));
    if (!recurrence) {
      const start = row.starts_at, end = row.ends_at;
      if (end < rangeStart || start > rangeEnd) return [];
      return [{ ...mapEvent(row), instanceDate: baseKey, seriesId: null, isRecurring: false, occurrenceStart: isoRequired(start), occurrenceEnd: isoRequired(end), _masterId: row.id, _start: start, _end: end }];
    }
    const rangeStartKey = localDateKey(rangeStart, timezone);
    const rangeEndKey = localDateKey(rangeEnd, timezone);
    const results: any[] = [];
    for (let index = 0; index < 800; index++) {
      if (recurrence.count && index >= recurrence.count) break;
      let date: { year: number; month: number; day: number };
      if (recurrence.freq === 'daily') date = addDays(base.year, base.month, base.day, index * recurrence.interval);
      else if (recurrence.freq === 'weekly') date = addDays(base.year, base.month, base.day, index * recurrence.interval * 7);
      else date = addMonths(base.year, base.month, base.day, index * recurrence.interval);
      const key = dateKey(date.year, date.month, date.day);
      if (recurrence.until && key > recurrence.until) break;
      if (key > rangeEndKey) break;
      if (exceptions.get(key)?.cancelled) continue;
      if (key < rangeStartKey) continue;
      const start = localDateTimeToUtc(date.year, date.month, date.day, base.hour, base.minute, timezone);
      const end = new Date(start.getTime() + duration);
      if (end < rangeStart || start > rangeEnd) continue;
      results.push({
        ...mapEvent(row), instanceDate: key, seriesId: row.id, isRecurring: true,
        occurrenceStart: isoRequired(start), occurrenceEnd: isoRequired(end), _masterId: row.id, _start: start, _end: end,
      });
      if (results.length >= 400) break;
    }
    return results;
  }

  async listEvents(actor: Actor, rawQuery: Record<string, unknown>) {
    const now = new Date();
    const rangeStart = parseDate(rawQuery.start) || new Date(now.getTime() - 30 * 86400000);
    let rangeEnd = parseDate(rawQuery.end) || new Date(now.getTime() + 60 * 86400000);
    if (rangeEnd <= rangeStart) throw invalidAppRequest('Choose a valid date range.');
    if (rangeEnd.getTime() - rangeStart.getTime() > 400 * 86400000) rangeEnd = new Date(rangeStart.getTime() + 400 * 86400000);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const rows = await tx.$queryRaw<EventRow[]>`
        SELECT e.* FROM workspace_calendar_events e
        WHERE (e.workspace_id = ${actor.workspaceId}
          OR EXISTS (SELECT 1 FROM workspace_event_attendees a WHERE a.event_id = e.id AND a.uid = ${actor.uid}))
          AND (e.source_kind IS NULL OR e.source_kind <> ${TRASH_KIND})
        ORDER BY e.starts_at ASC LIMIT 1000`;
      const instances = rows.flatMap(row => this.expandEvent(row, rangeStart, rangeEnd));
      instances.sort((a, b) => a._start.getTime() - b._start.getTime());
      const masterIds = [...new Set(instances.map(instance => instance._masterId))];
      const attendees = await this.attendeesFor(tx, masterIds);
      const linkedMeetings = await this.linkedMeetingViews(tx, masterIds, actor.uid);
      const events = instances.slice(0, 600).map(({ _masterId, _start, _end, ...instance }) => {
        const link = linkedMeetings.get(_masterId) || null;
        return {
          ...instance, meetingId: link?.id ?? null, joinCode: link?.joinCode ?? null,
          attendees: (attendees.get(_masterId) || []).map(a => ({ uid: a.uid, email: a.email, status: a.status })),
        };
      });
      // Deleted events in this workspace's Bin (last 30 days). Guests in other
      // workspaces never see another organizer's Bin.
      const binRows = await tx.$queryRaw<EventRow[]>`
        SELECT e.* FROM workspace_calendar_events e
        WHERE e.workspace_id = ${actor.workspaceId} AND e.source_kind = ${TRASH_KIND}
          AND e.source_id IS NOT NULL AND e.source_id >= ${trashCutoff()}
        ORDER BY e.source_id DESC LIMIT 100`;
      const binAttendees = await this.attendeesFor(tx, binRows.map(row => row.id));
      const bin = binRows.map(row => ({
        ...mapEvent(row, binAttendees.get(row.id) || []),
        instanceDate: localDateKey(row.starts_at, validTimeZone(row.timezone)),
        seriesId: null, isRecurring: Boolean(row.recurrence),
      }));
      const taskRows = await tx.$queryRaw<any[]>`
        SELECT t.id, t.title, t.due_at, t.priority, t.completed_at, t.assigned_email, t.list_item_id, t.all_day, t.position
        FROM workspace_tasks t JOIN workspace_items li ON li.id = t.list_item_id AND li.trashed_at IS NULL
        WHERE t.deleted_at IS NULL AND t.due_at IS NOT NULL AND t.due_at >= ${rangeStart} AND t.due_at <= ${rangeEnd}
          AND (t.workspace_id = ${actor.workspaceId} OR t.assigned_uid = ${actor.uid})
        ORDER BY t.due_at ASC, t.position ASC LIMIT 300`;
      const deadlineEvents = taskRows.map(row => {
        const due = new Date(row.due_at);
        const allDay = Boolean(row.all_day);
        // All-day tasks are stored at the creator's local midnight; keep the
        // original instant as startsAt (the client groups by its local zone)
        // so UTC conversion never shifts the task to the previous day.
        const endsAt = new Date(due.getTime() + (allDay ? 86400000 : 30 * 60000));
        return {
          id: 'task:' + row.id, sourceKind: 'task', sourceId: row.id, title: row.title, description: row.assigned_email ? `Assigned to ${row.assigned_email}` : '',
          location: '', meetingUrl: '', startsAt: isoRequired(due), endsAt: isoRequired(endsAt),
          allDay, timezone: 'UTC', recurrence: null, recurrenceExceptions: [], reminderMinutes: null, attendees: [],
          readOnly: true, completed: Boolean(row.completed_at), priority: row.priority, listId: row.list_item_id || null,
          position: typeof row.position === 'number' ? row.position : 0,
          instanceDate: isoRequired(due).slice(0, 10), seriesId: null,
        };
      });
      const meetingRows = await tx.$queryRaw<any[]>`
        SELECT m.id, m.title, m.scheduled_at, m.status, m.join_code, m.host_uid
        FROM workspace_meetings m
        WHERE m.event_id IS NULL AND m.scheduled_at IS NOT NULL AND m.scheduled_at >= ${rangeStart} AND m.scheduled_at <= ${rangeEnd}
          AND (m.workspace_id = ${actor.workspaceId} OR m.host_uid = ${actor.uid}
            OR EXISTS (SELECT 1 FROM workspace_meeting_participants p WHERE p.meeting_id = m.id AND p.uid = ${actor.uid}))
        ORDER BY m.scheduled_at ASC LIMIT 200`;
      const meetingEvents = meetingRows.map(row => ({
        id: 'meeting:' + row.id, sourceKind: 'meeting', sourceId: row.id, meetingId: row.id, title: row.title, description: 'Scheduled meeting',
        location: '', meetingUrl: '', startsAt: isoRequired(row.scheduled_at), endsAt: isoRequired(new Date(new Date(row.scheduled_at).getTime() + 60 * 60000)),
        allDay: false, timezone: 'UTC', recurrence: null, recurrenceExceptions: [], reminderMinutes: null, attendees: [],
        readOnly: true, meetingStatus: row.status, joinCode: row.host_uid === actor.uid ? row.join_code : undefined,
        instanceDate: localDateKey(new Date(row.scheduled_at), 'UTC'), seriesId: null,
      }));
      return {
        rangeStart: isoRequired(rangeStart), rangeEnd: isoRequired(rangeEnd),
        events: [...events, ...deadlineEvents, ...meetingEvents].sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()),
        bin,
        deadlines: { tasks: taskRows.length, meetings: meetingRows.length },
      };
    });
  }

  async createEvent(actor: Actor, input: unknown) {
    const allowed = ['title', 'description', 'location', 'meetingUrl', 'meetingId', 'joinCode', 'startsAt', 'endsAt', 'allDay', 'timezone', 'recurrence', 'reminderMinutes', 'attendeeEmails', 'color'] as const;
    const command = parseCommandFlexible(input, allowed, ['title', 'startsAt', 'endsAt']);
    const title = appName(command.title, 200);
    const description = appText(command.description, 10000, true);
    const location = appText(command.location, 300, true);
    const meetingUrl = safeHttpUrl(command.meetingUrl);
    const startsAt = parseDate(command.startsAt, true)!;
    const endsAt = parseDate(command.endsAt, true)!;
    if (endsAt < startsAt) throw invalidAppRequest('The end time must be after the start time.');
    const allDay = Boolean(command.allDay);
    const timezone = validTimeZone(command.timezone, 'UTC');
    const recurrence = normalizeRecurrence(command.recurrence);
    const reminderMinutes = command.reminderMinutes === null || command.reminderMinutes === undefined || command.reminderMinutes === '' ? null : Number(command.reminderMinutes);
    if (reminderMinutes !== null && (!Number.isSafeInteger(reminderMinutes) || reminderMinutes < 0 || reminderMinutes > 10080)) throw invalidAppRequest('Choose a valid reminder.');
    const color = normalizeEventColor(command.color);
    const attendees = await this.resolveEmails(command.attendeeEmails);
    const payloadDigest = sha(['calendar.create', {
      title, description, location, meetingUrl, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), allDay, timezone, recurrence,
      reminderMinutes, color, attendees, meetingId: command.meetingId ?? null, joinCode: command.joinCode ?? null,
    }]);
    return this.authority.transaction(async tx => {
      await this.authority.lockWorkspaceWrite(tx, actor);
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.calendar.create', payloadDigest);
      if (replay) return replay;
      await this.purgeExpiredTrash(tx, actor.workspaceId);
      for (const attendee of attendees) {
        const [person] = await tx.$queryRaw<{ uid: string }[]>`SELECT uid FROM persons WHERE uid = ${attendee.uid} FOR SHARE`;
        if (!person) throw new NotFoundException({ code: 'recipient_unavailable', message: 'One of those accounts is not available.' });
      }
      const id = randomUUID();
      const { target: meeting } = await this.resolveMeetingLink(tx, actor, command, id, meetingUrl);
      if (meeting) await this.assertMeetingLinkAvailable(tx, meeting, id);
      await tx.$executeRaw`
        INSERT INTO workspace_calendar_events(id, workspace_id, created_by, title, description, location, meeting_url, starts_at, ends_at, all_day, timezone, recurrence, reminder_minutes, color)
        VALUES (${id}::uuid, ${actor.workspaceId}, ${actor.uid}, ${title}, ${description}, ${location}, ${meetingUrl}, ${startsAt}, ${endsAt}, ${allDay},
          ${timezone}, ${recurrence ? JSON.stringify(recurrence) : null}::jsonb, ${reminderMinutes}, ${color})`;
      for (const attendee of attendees) {
        if (attendee.uid === actor.uid) continue;
        await tx.$executeRaw`
          INSERT INTO workspace_event_attendees(event_id, uid, email) VALUES (${id}::uuid, ${attendee.uid}, ${attendee.email})
          ON CONFLICT (event_id, uid) DO NOTHING`;
      }
      if (meeting) await this.linkMeetingToEvent(tx, meeting, id, title, startsAt, attendees);
      const [row] = await tx.$queryRaw<EventRow[]>`SELECT * FROM workspace_calendar_events WHERE id = ${id}::uuid`;
      const attendeesMap = await this.attendeesFor(tx, [id]);
      const result = mapEvent(row, attendeesMap.get(id) || [], meeting ? { id: meeting.id, joinCode: meeting.join_code } : null);
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.calendar.create', payloadDigest, result);
      return result;
    });
  }

  async updateEvent(actor: Actor, eventIdValue: string, input: unknown) {
    const eventId = String(eventIdValue || '');
    if (!/^[a-f0-9-]{36}$/i.test(eventId)) throw resourceMissing();
    const allowed = ['title', 'description', 'location', 'meetingUrl', 'meetingId', 'joinCode', 'startsAt', 'endsAt', 'allDay', 'timezone', 'recurrence', 'reminderMinutes', 'attendeeEmails', 'color', 'scope', 'instanceDate', 'restore', 'restoreInstanceDate'] as const;
    const command = parseCommandFlexible(input, allowed);
    const scope = command.scope === 'instance' ? 'instance' : 'series';
    const instanceDate = typeof command.instanceDate === 'string' && DATE.test(command.instanceDate) ? command.instanceDate : null;
    const restore = command.restore === true;
    const restoreInstanceDate = typeof command.restoreInstanceDate === 'string' && DATE.test(command.restoreInstanceDate) ? command.restoreInstanceDate : null;
    if (scope === 'instance' && !instanceDate) throw invalidAppRequest('Choose the occurrence to change.');
    if (command.restoreInstanceDate !== undefined && command.restoreInstanceDate !== null && command.restoreInstanceDate !== '' && !restoreInstanceDate) throw invalidAppRequest('Choose the occurrence to change.');
    const attendees = command.attendeeEmails === undefined ? undefined : await this.resolveEmails(command.attendeeEmails);
    return this.authority.transaction(async tx => {
      const role = await this.authority.requireWorkspaceRead(tx, actor);
      const [existing] = await tx.$queryRaw<EventRow[]>`SELECT * FROM workspace_calendar_events WHERE id = ${eventId}::uuid FOR UPDATE`;
      if (!existing) throw resourceMissing();
      if (existing.workspace_id !== actor.workspaceId || role.role === 'viewer') throw resourceMissing();
      await this.purgeExpiredTrash(tx, actor.workspaceId);
      const trashed = existing.source_kind === TRASH_KIND;
      const payloadDigest = sha(['calendar.update', eventId, command]);
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.calendar.update', payloadDigest);
      if (replay) return replay;
      if (restore) {
        if (!trashed) throw resourceMissing();
        const deletedAt = existing.source_id && Number.isFinite(Date.parse(existing.source_id)) ? new Date(existing.source_id) : null;
        await tx.$executeRaw`
          UPDATE workspace_calendar_events SET source_kind = NULL, source_id = NULL, updated_at = clock_timestamp()
          WHERE id = ${eventId}::uuid`;
        // Google Calendar: restored events require guests to RSVP again.
        await tx.$executeRaw`
          UPDATE workspace_event_attendees SET status = 'invited', updated_at = clock_timestamp()
          WHERE event_id = ${eventId}::uuid`;
        // Reactive a Meet room that was cancelled by the delete; rooms that
        // ended before the event was trashed stay ended.
        if (deletedAt) {
          await tx.$executeRaw`
            UPDATE workspace_meetings SET status = 'scheduled', ended_at = NULL, updated_at = clock_timestamp()
            WHERE event_id = ${eventId}::uuid AND status = 'ended' AND ended_at IS NOT NULL AND ended_at >= ${deletedAt}`;
        }
        const [row] = await tx.$queryRaw<EventRow[]>`SELECT * FROM workspace_calendar_events WHERE id = ${eventId}::uuid`;
        const roster = await this.attendeesFor(tx, [eventId]);
        const linked = await this.linkedMeetingInfo(tx, eventId, actor.uid);
        const result = mapEvent(row, roster.get(eventId) || [], linked);
        await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.calendar.update', payloadDigest, result);
        return result;
      }
      if (restoreInstanceDate) {
        if (trashed) throw resourceMissing();
        const exceptions = normalizeExceptions(existing.recurrence_exceptions).filter(item => item.date !== restoreInstanceDate);
        await tx.$executeRaw`
          UPDATE workspace_calendar_events SET recurrence_exceptions = ${JSON.stringify(exceptions)}::jsonb, updated_at = clock_timestamp()
          WHERE id = ${eventId}::uuid`;
        const [row] = await tx.$queryRaw<EventRow[]>`SELECT * FROM workspace_calendar_events WHERE id = ${eventId}::uuid`;
        const roster = await this.attendeesFor(tx, [eventId]);
        const linked = await this.linkedMeetingInfo(tx, eventId, actor.uid);
        const result = mapEvent(row, roster.get(eventId) || [], linked);
        await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.calendar.update', payloadDigest, result);
        return result;
      }
      if (trashed) throw resourceMissing();
      const next = {
        title: command.title === undefined ? existing.title : appName(command.title, 200),
        description: command.description === undefined ? existing.description : appText(command.description, 10000, true),
        location: command.location === undefined ? existing.location : appText(command.location, 300, true),
        meetingUrl: command.meetingUrl === undefined ? existing.meeting_url : safeHttpUrl(command.meetingUrl),
        startsAt: command.startsAt === undefined ? existing.starts_at : parseDate(command.startsAt, true)!,
        endsAt: command.endsAt === undefined ? existing.ends_at : parseDate(command.endsAt, true)!,
        allDay: command.allDay === undefined ? existing.all_day : Boolean(command.allDay),
        timezone: command.timezone === undefined ? existing.timezone : validTimeZone(command.timezone, existing.timezone),
        recurrence: command.recurrence === undefined ? normalizeRecurrence(existing.recurrence) : normalizeRecurrence(command.recurrence),
        reminderMinutes: command.reminderMinutes === undefined ? existing.reminder_minutes : (command.reminderMinutes === null || command.reminderMinutes === '' ? null : Number(command.reminderMinutes)),
        color: command.color === undefined ? existing.color : normalizeEventColor(command.color),
      };
      if (next.endsAt < next.startsAt) throw invalidAppRequest('The end time must be after the start time.');
      if (next.reminderMinutes !== null && (!Number.isSafeInteger(next.reminderMinutes) || next.reminderMinutes < 0 || next.reminderMinutes > 10080)) throw invalidAppRequest('Choose a valid reminder.');
      let result: any;
      if (scope === 'instance' && existing.recurrence) {
        const exceptions = normalizeExceptions(existing.recurrence_exceptions);
        if (!exceptions.some(item => item.date === instanceDate)) exceptions.push({ date: instanceDate!, cancelled: true });
        await tx.$executeRaw`
          UPDATE workspace_calendar_events SET recurrence_exceptions = ${JSON.stringify(exceptions)}::jsonb, updated_at = clock_timestamp()
          WHERE id = ${eventId}::uuid`;
        const newId = randomUUID();
        await tx.$executeRaw`
          INSERT INTO workspace_calendar_events(id, workspace_id, created_by, title, description, location, meeting_url, starts_at, ends_at, all_day, timezone, recurrence, reminder_minutes, color)
          VALUES (${newId}::uuid, ${existing.workspace_id}, ${actor.uid}, ${next.title}, ${next.description}, ${next.location}, ${next.meetingUrl},
            ${next.startsAt}, ${next.endsAt}, ${next.allDay}, ${next.timezone}, NULL, ${next.reminderMinutes}, ${next.color})`;
        const sourceAttendees = attendees === undefined ? (await this.attendeesFor(tx, [eventId])).get(eventId) || [] : [];
        const targetAttendees = attendees === undefined ? sourceAttendees.map(a => ({ uid: a.uid, email: a.email })) : attendees;
        for (const attendee of targetAttendees) {
          if (attendee.uid === actor.uid) continue;
          await tx.$executeRaw`
            INSERT INTO workspace_event_attendees(event_id, uid, email) VALUES (${newId}::uuid, ${attendee.uid}, ${attendee.email})
            ON CONFLICT (event_id, uid) DO NOTHING`;
        }
        const [row] = await tx.$queryRaw<EventRow[]>`SELECT * FROM workspace_calendar_events WHERE id = ${newId}::uuid`;
        const map = await this.attendeesFor(tx, [newId]);
        result = { ...mapEvent(row, map.get(newId) || []), editedInstanceOf: eventId, instanceDate };
      } else {
        // Canonical Meet link: workspace_meetings.event_id. Editing title/time/guests
        // keeps the linked room in sync; removing/replacing conferencing cancels it.
        const existingLinked = await this.linkedMeetingRow(tx, eventId);
        let linkedMeeting: MeetingLinkRow | null = existingLinked;
        const hasLinkCommand = command.meetingId !== undefined || command.joinCode !== undefined;
        const urlChanged = command.meetingUrl !== undefined && next.meetingUrl !== existing.meeting_url;
        let explicitLink = hasLinkCommand || urlChanged;
        let resolved: { target: MeetingLinkRow | null; explicit: boolean } = { target: null, explicit: false };
        if (explicitLink || (!linkedMeeting && next.meetingUrl)) {
          resolved = await this.resolveMeetingLink(tx, actor, command, eventId, next.meetingUrl);
          if (!resolved.explicit && !urlChanged) explicitLink = false;
        }
        if (explicitLink) {
          if (resolved.target) {
            await this.assertMeetingLinkAvailable(tx, resolved.target, eventId);
            if (linkedMeeting && linkedMeeting.id !== resolved.target.id) await this.discardMeeting(tx, linkedMeeting);
            await this.linkMeetingToEvent(tx, resolved.target, eventId, next.title, next.startsAt, attendees === undefined ? null : attendees);
            linkedMeeting = resolved.target;
          } else {
            if (linkedMeeting) await this.discardMeeting(tx, linkedMeeting);
            linkedMeeting = null;
          }
        } else if (resolved.target) {
          await this.assertMeetingLinkAvailable(tx, resolved.target, eventId);
          if (linkedMeeting && linkedMeeting.id !== resolved.target.id) await this.discardMeeting(tx, linkedMeeting);
          await this.linkMeetingToEvent(tx, resolved.target, eventId, next.title, next.startsAt, attendees === undefined ? null : attendees);
          linkedMeeting = resolved.target;
        } else if (linkedMeeting) {
          await this.linkMeetingToEvent(tx, linkedMeeting, eventId, next.title, next.startsAt, attendees === undefined ? null : attendees);
        }
        await tx.$executeRaw`
          UPDATE workspace_calendar_events SET title=${next.title}, description=${next.description}, location=${next.location},
            meeting_url=${next.meetingUrl}, starts_at=${next.startsAt}, ends_at=${next.endsAt}, all_day=${next.allDay},
            timezone=${next.timezone}, recurrence=${next.recurrence ? JSON.stringify(next.recurrence) : null}::jsonb,
            reminder_minutes=${next.reminderMinutes}, color=${next.color}, updated_at=clock_timestamp()
          WHERE id = ${eventId}::uuid`;
        if (attendees !== undefined) {
          for (const attendee of attendees) {
            const [person] = await tx.$queryRaw<{ uid: string }[]>`SELECT uid FROM persons WHERE uid = ${attendee.uid} FOR SHARE`;
            if (!person) throw new NotFoundException({ code: 'recipient_unavailable', message: 'One of those accounts is not available.' });
          }
          await tx.$executeRaw`DELETE FROM workspace_event_attendees WHERE event_id = ${eventId}::uuid AND uid <> ${existing.created_by}`;
          for (const attendee of attendees) {
            if (attendee.uid === existing.created_by) continue;
            await tx.$executeRaw`
              INSERT INTO workspace_event_attendees(event_id, uid, email) VALUES (${eventId}::uuid, ${attendee.uid}, ${attendee.email})
              ON CONFLICT (event_id, uid) DO NOTHING`;
          }
        }
        const [row] = await tx.$queryRaw<EventRow[]>`SELECT * FROM workspace_calendar_events WHERE id = ${eventId}::uuid`;
        const map = await this.attendeesFor(tx, [eventId]);
        const linkedInfo = linkedMeeting ? { id: linkedMeeting.id, joinCode: linkedMeeting.join_code } : null;
        result = mapEvent(row, map.get(eventId) || [], linkedInfo);
      }
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.calendar.update', payloadDigest, result);
      return result;
    });
  }

  async deleteEvent(actor: Actor, eventIdValue: string, input: unknown) {
    const eventId = String(eventIdValue || '');
    if (!/^[a-f0-9-]{36}$/i.test(eventId)) throw resourceMissing();
    const command = parseCommandFlexible(input, ['scope', 'instanceDate'] as const);
    const scope = command.scope === 'instance' ? 'instance' : command.scope === 'permanent' ? 'permanent' : 'series';
    const instanceDate = typeof command.instanceDate === 'string' && DATE.test(command.instanceDate) ? command.instanceDate : null;
    if (scope === 'instance' && !instanceDate) throw invalidAppRequest('Choose the occurrence to remove.');
    return this.authority.transaction(async tx => {
      const role = await this.authority.requireWorkspaceRead(tx, actor);
      const [existing] = await tx.$queryRaw<EventRow[]>`SELECT * FROM workspace_calendar_events WHERE id = ${eventId}::uuid FOR UPDATE`;
      if (!existing || existing.workspace_id !== actor.workspaceId || role.role === 'viewer') throw resourceMissing();
      await this.purgeExpiredTrash(tx, actor.workspaceId);
      const trashed = existing.source_kind === TRASH_KIND;
      const payloadDigest = sha(['calendar.delete', eventId, scope, instanceDate]);
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.calendar.delete', payloadDigest);
      if (replay) return replay;
      const linkedMeetings = await tx.$queryRaw<MeetingLinkRow[]>`
        SELECT * FROM workspace_meetings WHERE event_id = ${eventId}::uuid FOR UPDATE`;
      let result: any;
      if (scope === 'permanent') {
        // Delete forever (from Bin) or remove a generated single-instance override.
        for (const meeting of linkedMeetings) {
          await tx.$executeRaw`DELETE FROM workspace_meetings WHERE id = ${meeting.id}::uuid`;
        }
        await tx.$executeRaw`DELETE FROM workspace_calendar_events WHERE id = ${eventId}::uuid`;
        result = { id: eventId, deleted: true, permanent: true };
      } else if (scope === 'instance' && existing.recurrence) {
        if (trashed) throw resourceMissing();
        const occurrence = occurrenceRange(existing, instanceDate!);
        const exceptions = normalizeExceptions(existing.recurrence_exceptions);
        if (!exceptions.some(item => item.date === instanceDate)) exceptions.push({ date: instanceDate!, cancelled: true });
        await tx.$executeRaw`UPDATE workspace_calendar_events SET recurrence_exceptions = ${JSON.stringify(exceptions)}::jsonb, updated_at = clock_timestamp() WHERE id = ${eventId}::uuid`;
        // Google Calendar keeps one Bin row per individually deleted occurrence.
        let trashedId: string | null = null;
        if (occurrence) {
          trashedId = randomUUID();
          await tx.$executeRaw`
            INSERT INTO workspace_calendar_events(id, workspace_id, created_by, title, description, location, meeting_url, starts_at, ends_at, all_day, timezone, recurrence, recurrence_exceptions, reminder_minutes, color, source_kind, source_id)
            VALUES (${trashedId}::uuid, ${existing.workspace_id}, ${existing.created_by}, ${existing.title}, ${existing.description}, ${existing.location}, ${existing.meeting_url},
              ${occurrence.start}, ${occurrence.end}, ${existing.all_day}, ${existing.timezone}, NULL, '[]'::jsonb, ${existing.reminder_minutes}, ${existing.color}, ${TRASH_KIND}, ${new Date().toISOString()})`;
          const sourceAttendees = (await this.attendeesFor(tx, [eventId])).get(eventId) || [];
          for (const attendee of sourceAttendees) {
            await tx.$executeRaw`
              INSERT INTO workspace_event_attendees(event_id, uid, email) VALUES (${trashedId}::uuid, ${attendee.uid}, ${attendee.email})
              ON CONFLICT (event_id, uid) DO NOTHING`;
          }
        }
        result = { id: eventId, deleted: true, instanceDate, trashed: true, trashedId };
      } else if (trashed) {
        // Deleting an event that already sits in the Bin keeps its original deletion time.
        result = { id: eventId, deleted: true, trashed: true };
      } else {
        for (const meeting of linkedMeetings) await this.cancelLinkedMeetingForTrash(tx, meeting);
        await tx.$executeRaw`
          UPDATE workspace_calendar_events SET source_kind = ${TRASH_KIND}, source_id = ${new Date().toISOString()}, updated_at = clock_timestamp()
          WHERE id = ${eventId}::uuid`;
        result = { id: eventId, deleted: true, trashed: true };
      }
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.calendar.delete', payloadDigest, result);
      return result;
    });
  }

  async rsvpEvent(actor: Actor, eventIdValue: string, input: unknown) {
    const eventId = String(eventIdValue || '');
    if (!/^[a-f0-9-]{36}$/i.test(eventId)) throw resourceMissing();
    const command = parseCommandFlexible(input, ['status'] as const, ['status']);
    if (!['accepted', 'declined', 'tentative', 'invited'].includes(command.status)) throw invalidAppRequest();
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [attendee] = await tx.$queryRaw<AttendeeRow[]>`
        SELECT * FROM workspace_event_attendees WHERE event_id = ${eventId}::uuid AND uid = ${actor.uid} FOR UPDATE`;
      if (!attendee) throw resourceMissing();
      const [row] = await tx.$queryRaw<EventRow[]>`SELECT * FROM workspace_calendar_events WHERE id = ${eventId}::uuid FOR SHARE`;
      if (!row || row.source_kind === TRASH_KIND) throw resourceMissing();
      await tx.$executeRaw`
        UPDATE workspace_event_attendees SET status = ${command.status}, updated_at = clock_timestamp()
        WHERE event_id = ${eventId}::uuid AND uid = ${actor.uid}`;
      const attendees = await this.attendeesFor(tx, [eventId]);
      return mapEvent(row, attendees.get(eventId) || []);
    });
  }

  async exportIcs(actor: Actor, query: Record<string, unknown>) {
    const data = await this.listEvents(actor, query);
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Visionary//Workspace Calendar//EN', 'CALSCALE:GREGORIAN'];
    for (const event of data.events) {
      // Export real events only; Tasks and Meetings are read-only app projections.
      if (event.readOnly || event.sourceKind) continue;
      const start = new Date(event.occurrenceStart || event.startsAt), end = new Date(event.occurrenceEnd || event.endsAt);
      const uid = `${event.seriesId || event.id}${event.instanceDate ? '-' + event.instanceDate.replace(/-/g, '') : ''}@visionary`;
      lines.push('BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${icsDate(new Date())}`);
      if (event.allDay) {
        // All-day DTEND is exclusive: the stored endsAt is already the next
        // local midnight, so emit its local date directly (not end - 1 ms).
        const tz = event.timezone || 'UTC';
        const endExclusive = end.getTime() > start.getTime() ? end : new Date(start.getTime() + 86400000);
        lines.push(`DTSTART;VALUE=DATE:${localDateKey(start, tz).replace(/-/g, '')}`);
        lines.push(`DTEND;VALUE=DATE:${localDateKey(endExclusive, tz).replace(/-/g, '')}`);
      } else { lines.push(`DTSTART:${icsDate(start)}`, `DTEND:${icsDate(end)}`); }
      lines.push(`SUMMARY:${icsEscape(event.title)}`);
      if (event.description) lines.push(`DESCRIPTION:${icsEscape(event.description)}`);
      if (event.color) lines.push(`COLOR:${event.color}`);
      if (event.location) lines.push(`LOCATION:${icsEscape(event.location)}`);
      if (event.meetingUrl) lines.push(`URL:${icsEscape(event.meetingUrl)}`);
      for (const attendee of event.attendees || []) lines.push(`ATTENDEE;CN=${icsEscape(attendee.email)}:mailto:${attendee.email}`);
      lines.push('END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
  }
}

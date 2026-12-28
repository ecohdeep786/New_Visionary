import { Injectable, NotFoundException, Optional, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import { eligibleRecipient, validFileOwner } from '../workspace-files/workspace-files.access';
import { randomBytes, randomUUID } from 'node:crypto';
import { FirebaseAdminService } from '../auth/firebase/firebase-admin.service';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { WorkspaceAppsAuthority, sha, type Actor, type Tx } from './workspace-apps.authority';
import {
  appConflict, appName, appText, invalidAppRequest, iso, isoRequired, parseCommandFlexible, parseDate, resourceMissing, safeHttpUrl, validTimeZone,
} from './workspace-apps.contract';
import { installMeetingsSignaling, type MeetingsSignaling } from './workspace-meetings.signaling';

type MeetingRow = {
  id: string; workspace_id: string; event_id: string | null; host_uid: string; title: string; join_code: string;
  scheduled_at: Date | null; started_at: Date | null; ended_at: Date | null; status: string; waiting_room: boolean;
  created_at: Date; updated_at: Date;
};
type ParticipantRow = { meeting_id: string; uid: string; email: string; role: string; state: string; hand_raised: boolean; updated_at: Date };
type MessageRow = { id: string; meeting_id: string; author_uid: string; email: string; body: string; created_at: Date };
type CalendarEventRow = {
  id: string; workspace_id: string; created_by: string; title: string; description: string; location: string; meeting_url: string;
  starts_at: Date; ends_at: Date; all_day: boolean; timezone: string; source_kind: string | null; source_id: string | null;
};
type CalendarEventSchedule = {
  title?: string; startsAt: Date; endsAt: Date; timezone: string; description: string; location: string;
  origin: string; allDay: boolean; rawAttendees: unknown;
};
type LinkedEventSummary = {
  id: string; workspaceId: string; createdBy: string; title: string; description: string; location: string; meetingUrl: string;
  startsAt: string; endsAt: string; allDay: boolean; timezone: string;
};
const UUID_PATTERN = /^[a-f0-9-]{36}$/i;
const TRASH_KIND = 'trash';
const normalizeJoinCode = (value: unknown) => String(value ?? '').trim().toUpperCase().replace(/[\s-]+/g, '');
function parseCalendarSchedule(value: unknown): CalendarEventSchedule | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw invalidAppRequest('Check the calendar event details.');
  const row = value as Record<string, unknown>;
  const allowed = new Set(['title', 'startsAt', 'endsAt', 'timezone', 'description', 'location', 'attendeeEmails', 'allDay', 'origin']);
  for (const key of Object.keys(row)) if (!allowed.has(key)) throw invalidAppRequest('Check the calendar event details.');
  const startsAt = parseDate(row.startsAt, true)!;
  const endsAt = parseDate(row.endsAt, true)!;
  if (endsAt <= startsAt) throw invalidAppRequest('The end time must be after the start time.');
  if (row.allDay !== undefined && typeof row.allDay !== 'boolean') throw invalidAppRequest('Check the all-day setting.');
  if (row.attendeeEmails !== undefined && row.attendeeEmails !== null && !Array.isArray(row.attendeeEmails)) throw invalidAppRequest('Add up to 50 people.');
  let origin = '';
  if (row.origin !== undefined && row.origin !== null && row.origin !== '') {
    const parsed = safeHttpUrl(row.origin);
    try {
      const url = new URL(parsed);
      origin = url.origin;
    } catch { throw invalidAppRequest('Enter a valid link.'); }
  }
  return {
    title: row.title === undefined || row.title === null || row.title === '' ? undefined : appName(row.title, 200),
    startsAt, endsAt, timezone: validTimeZone(row.timezone, 'UTC'),
    description: appText(row.description, 10000, true), location: appText(row.location, 300, true),
    origin, allDay: Boolean(row.allDay), rawAttendees: row.attendeeEmails,
  };
}
function mapEventSummary(row: CalendarEventRow): LinkedEventSummary {
  return {
    id: row.id, workspaceId: row.workspace_id, createdBy: row.created_by, title: row.title, description: row.description,
    location: row.location, meetingUrl: row.meeting_url, startsAt: isoRequired(row.starts_at), endsAt: isoRequired(row.ends_at),
    allDay: row.all_day, timezone: row.timezone,
  };
}

const MEDIA_STATUS = {
  available: false, provider: 'unconfigured',
  reason: 'Audio and video transport is blocked for relayed calling until an approved WebRTC/SFU provider with TURN, consent and moderation policy is configured. Browser peer-to-peer audio and video, screen sharing, reactions and captions are available in this room.',
  peerToPeer: {
    available: true, transport: 'webrtc-mesh', signaling: 'meetings-signal-v1', turn: false,
    iceServers: [] as { urls: string | string[]; username?: string; credential?: string }[], maxPeers: 8,
    reason: 'Calls connect directly between browsers. No TURN relay is configured, so restrictive networks may not connect.',
  },
};

const MEETING_FEATURES = Object.freeze({
  mediaMesh: true, signaling: true, reactions: true, captions: true,
  meetingUpdate: true, meetingDelete: true, codeLookup: true, addParticipants: true,
  denyParticipant: true, removeParticipant: true, hostLowerHand: true, hostMute: true,
});

function mapMeetingMessage(row: MessageRow, actor: Actor) {
  return {
    id: row.id, meetingId: row.meeting_id, authorUid: row.author_uid, email: row.email || '', body: row.body,
    mine: row.author_uid === actor.uid, createdAt: isoRequired(row.created_at),
  };
}
function mapMeeting(row: MeetingRow, participants: ParticipantRow[], actor: Actor, messages: MessageRow[] = []) {
  return {
    id: row.id, workspaceId: row.workspace_id, eventId: row.event_id || null, hostUid: row.host_uid, host: row.host_uid === actor.uid,
    title: row.title, joinCode: row.join_code, scheduledAt: iso(row.scheduled_at), startedAt: iso(row.started_at),
    endedAt: iso(row.ended_at), status: row.status, waitingRoom: row.waiting_room,
    createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), media: MEDIA_STATUS, features: MEETING_FEATURES,
    participants: participants.map(p => ({ uid: p.uid, email: p.email, role: p.role, state: p.state, handRaised: Boolean(p.hand_raised), updatedAt: iso(p.updated_at) })),
    messages: messages.map(message => mapMeetingMessage(message, actor)),
  };
}
const normalizeCode = (value: unknown) => String(value ?? '').trim().toUpperCase().replace(/[\s-]+/g, '');

@Injectable()
export class WorkspaceMeetingsService implements OnModuleInit, OnModuleDestroy {
  private signaling: MeetingsSignaling | null = null;
  private signalingAttached = false;

  constructor(
    private readonly authority: WorkspaceAppsAuthority,
    private readonly admin: FirebaseAdminService,
    @Optional() private readonly adapterHost?: HttpAdapterHost,
    @Optional() private readonly accounts?: FirebaseProductService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  onModuleInit() {
    if (this.signalingAttached) return;
    this.signalingAttached = true;
    try {
      const app = this.adapterHost?.httpAdapter?.getInstance?.();
      if (!app || !this.accounts || !this.config) return;
      this.signaling = installMeetingsSignaling({ app, accounts: this.accounts, config: this.config, meetings: this });
    } catch {
      // Signal transport is additive; REST room behavior remains available if
      // an alternate HTTP adapter cannot host the long-poll routes.
      this.signaling = null;
    }
  }

  onModuleDestroy() {
    this.signaling?.stop();
    this.signaling = null;
    this.signalingAttached = false;
  }

  private async resolveInvitees(emails: unknown) {
    if (emails === undefined || emails === null) return [];
    if (!Array.isArray(emails) || emails.length > 50) throw invalidAppRequest('Add up to 50 people.');
    const unique = [...new Set(emails.map(value => String(value || '').trim().toLowerCase()).filter(Boolean))];
    const out: { uid: string; email: string }[] = [];
    for (const email of unique) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw invalidAppRequest('Enter valid email addresses.');
      try {
        const user = await this.admin.getAuth().getUserByEmail(email);
        if (!user?.uid || !user.email || !user.emailVerified) throw Error();
        out.push({ uid: user.uid, email: user.email.toLowerCase() });
      } catch { throw new NotFoundException({ code: 'recipient_unavailable', message: 'One of those accounts is not available.' }); }
    }
    return out;
  }
  private async actorEmail(uid: string) {
    try { return (await this.admin.getAuth().getUser(uid))?.email?.toLowerCase() || ''; } catch { return ''; }
  }
  private async participants(tx: Tx, meetingId: string) {
    return tx.$queryRaw<ParticipantRow[]>`SELECT * FROM workspace_meeting_participants WHERE meeting_id = ${meetingId}::uuid ORDER BY updated_at ASC`;
  }
  private async eventSummaryInTx(tx: Tx, eventId: string | null): Promise<LinkedEventSummary | null> {
    if (!eventId) return null;
    const [row] = await tx.$queryRaw<CalendarEventRow[]>`
      SELECT * FROM workspace_calendar_events WHERE id = ${eventId}::uuid`;
    if (!row || row.source_kind === TRASH_KIND) return null;
    return mapEventSummary(row);
  }
  private async detailWithEvent(tx: Tx, actor: Actor, meetingId: string) {
    const detail: any = await this.detailInTx(tx, actor, meetingId);
    const event = await this.eventSummaryInTx(tx, detail.eventId || null);
    return event ? { ...detail, event } : detail;
  }
  // Calendar owns schedule/guests for linked events: when a meeting is updated
  // or removed, keep workspace_meetings.event_id, the event row and participants
  // consistent inside the same transaction.
  private async syncLinkedEvent(tx: Tx, eventId: string, title: string, scheduledAt: Date | null, previousScheduledAt: Date | null) {
    const [event] = await tx.$queryRaw<CalendarEventRow[]>`
      SELECT * FROM workspace_calendar_events WHERE id = ${eventId}::uuid FOR UPDATE`;
    if (!event || event.source_kind === TRASH_KIND) return;
    const nextTitle = title || event.title;
    let nextStarts = event.starts_at;
    let nextEnds = event.ends_at;
    const scheduledChanged = Boolean(scheduledAt) && (previousScheduledAt === null
      ? true : scheduledAt!.getTime() !== previousScheduledAt.getTime());
    if (scheduledChanged && scheduledAt && scheduledAt.getTime() !== event.starts_at.getTime()) {
      const duration = Math.max(60000, event.ends_at.getTime() - event.starts_at.getTime());
      nextStarts = scheduledAt;
      nextEnds = new Date(scheduledAt.getTime() + duration);
    }
    if (nextTitle !== event.title || nextStarts.getTime() !== event.starts_at.getTime() || nextEnds.getTime() !== event.ends_at.getTime()) {
      await tx.$executeRaw`
        UPDATE workspace_calendar_events SET title = ${nextTitle}, starts_at = ${nextStarts}, ends_at = ${nextEnds}, updated_at = clock_timestamp()
        WHERE id = ${event.id}::uuid`;
    }
  }
  private async detailInTx(tx: Tx, actor: Actor, meetingId: string) {
    const [meeting] = await tx.$queryRaw<MeetingRow[]>`SELECT * FROM workspace_meetings WHERE id = ${meetingId}::uuid`;
    if (!meeting) throw resourceMissing();
    const participants = await this.participants(tx, meeting.id);
    const self = participants.find(p => p.uid === actor.uid);
    if (meeting.host_uid !== actor.uid && !self) {
      const member = meeting.workspace_id === actor.workspaceId ? await this.authority.workspaceRole(tx, actor.uid, actor.workspaceId) : null;
      if (!member || member.role === 'viewer') throw resourceMissing();
    }
    let messages: MessageRow[] = [];
    if (meeting.host_uid === actor.uid || self?.state === 'joined') {
      const rows = await tx.$queryRaw<MessageRow[]>`
        SELECT * FROM workspace_meeting_messages WHERE meeting_id = ${meeting.id}::uuid ORDER BY created_at DESC LIMIT 100`;
      messages = rows.reverse();
    }
    return mapMeeting(meeting, participants, actor, messages);
  }
  // A join code or a stale invite does not authorize a write. Keep the
  // participant locked until the message or hand change commits, so concurrent
  // leave and removal cannot race the check. Never bridge organization scopes.
  private async requireRoomParticipant(tx: Tx, meeting: MeetingRow, actor: Actor) {
    const [participant] = await tx.$queryRaw<ParticipantRow[]>`
      SELECT * FROM workspace_meeting_participants WHERE meeting_id = ${meeting.id}::uuid AND uid = ${actor.uid} FOR UPDATE`;
    if (meeting.workspace_id !== actor.workspaceId) {
      if (participant?.state !== 'joined') throw resourceMissing();
      const host = Prisma.sql`${meeting.host_uid}`;
      const guest = Prisma.sql`${actor.uid}`;
      const [scope] = await tx.$queryRaw<{ allowed: boolean }[]>`
        SELECT ${validFileOwner(host, Prisma.sql`${meeting.workspace_id}::text`)}
          AND ${validFileOwner(guest, Prisma.sql`${actor.workspaceId}::text`)}
          AND ${eligibleRecipient(host, guest, Prisma.sql`FALSE`)} AS allowed`;
      if (!scope?.allowed) throw resourceMissing();
    }
    if (meeting.status === 'ended') throw appConflict('meeting_ended', 'This meeting has ended.');
    if (!participant || participant.state !== 'joined') throw appConflict('not_in_room', 'Join the room before using meeting chat or raising your hand.');
    return participant;
  }

  async list(actor: Actor) {
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const rows = await tx.$queryRaw<MeetingRow[]>`
        SELECT m.* FROM workspace_meetings m
        WHERE m.host_uid = ${actor.uid}
          OR EXISTS (SELECT 1 FROM workspace_meeting_participants p WHERE p.meeting_id = m.id AND p.uid = ${actor.uid})
          OR (m.workspace_id = ${actor.workspaceId} AND FALSE)
        ORDER BY CASE WHEN m.status = 'active' THEN 0 WHEN m.status = 'scheduled' THEN 1 ELSE 2 END,
          m.scheduled_at ASC NULLS LAST, m.created_at DESC LIMIT 100`;
      const meetings = [];
      for (const row of rows) meetings.push(mapMeeting(row, await this.participants(tx, row.id), actor));
      return { meetings, media: MEDIA_STATUS, features: MEETING_FEATURES };
    });
  }

  async create(actor: Actor, input: unknown) {
    const command = parseCommandFlexible(input, ['title', 'scheduledAt', 'waitingRoom', 'inviteeEmails', 'eventId', 'calendarEvent'] as const);
    const calendarEventInput = parseCalendarSchedule(command.calendarEvent);
    let eventIdValue: string | null = null;
    if (command.eventId !== undefined && command.eventId !== null && command.eventId !== '') {
      if (typeof command.eventId !== 'string' || !UUID_PATTERN.test(command.eventId)) throw invalidAppRequest('Choose a valid calendar event.');
      eventIdValue = command.eventId;
    }
    if (eventIdValue && calendarEventInput) throw invalidAppRequest('Choose one calendar event link.');
    const title = command.title === undefined ? (calendarEventInput?.title ?? undefined) : appName(command.title, 180);
    if (!title && !eventIdValue) throw invalidAppRequest();
    const scheduledAt = parseDate(command.scheduledAt);
    const waitingRoom = command.waitingRoom === undefined ? true : Boolean(command.waitingRoom);
    if (command.waitingRoom !== undefined && typeof command.waitingRoom !== 'boolean') throw invalidAppRequest('Check the waiting room setting.');
    const invitees = await this.resolveInvitees(command.inviteeEmails);
    const calendarAttendees = calendarEventInput ? await this.resolveInvitees(calendarEventInput.rawAttendees) : [];
    const people = new Map<string, { uid: string; email: string }>();
    for (const person of [...invitees, ...calendarAttendees]) if (person.uid !== actor.uid) people.set(person.uid, person);
    const email = await this.actorEmail(actor.uid);
    const payloadDigest = sha(['meetings.create', title || null, scheduledAt?.toISOString() || null, waitingRoom, [...people.values()], eventIdValue,
      calendarEventInput ? { ...calendarEventInput, rawAttendees: [...people.values()] } : null]);
    return this.authority.transaction(async tx => {
      await this.authority.lockWorkspaceWrite(tx, actor);
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.meetings.create', payloadDigest);
      if (replay) return replay;
      for (const person of people.values()) {
        const [row] = await tx.$queryRaw<{ uid: string }[]>`SELECT uid FROM persons WHERE uid = ${person.uid} FOR SHARE`;
        if (!row) throw new NotFoundException({ code: 'recipient_unavailable', message: 'One of those accounts is not available.' });
      }
      const id = randomUUID();
      const joinCode = randomBytes(6).toString('hex').toUpperCase();
      let linkedEventId: string | null = eventIdValue;
      let finalTitle = title || '';
      let finalScheduled = scheduledAt;
      const participantsByUid = new Map(people);
      if (calendarEventInput) {
        // Atomic Calendar schedule: one transaction creates the event and the
        // linked Meet room (workspace_meetings.event_id) so neither is orphaned.
        finalTitle = title || calendarEventInput.title || 'Meeting';
        finalScheduled = calendarEventInput.startsAt;
        const eventId = randomUUID();
        const meetingUrl = calendarEventInput.origin
          ? `${calendarEventInput.origin}/dashboard/meetings?meeting=${id}&code=${joinCode}`
          : `/dashboard/meetings?meeting=${id}&code=${joinCode}`;
        // The client cannot know the generated join link before the room is
        // created, so append it to the event description inside this transaction.
        const baseDescription = calendarEventInput.description || '';
        const eventDescription = (baseDescription.includes(meetingUrl) ? baseDescription : (baseDescription ? `${baseDescription}\n\n${meetingUrl}` : meetingUrl)).slice(0, 10000);
        await tx.$executeRaw`
          INSERT INTO workspace_calendar_events(id, workspace_id, created_by, title, description, location, meeting_url, starts_at, ends_at, all_day, timezone, recurrence, reminder_minutes, color)
          VALUES (${eventId}::uuid, ${actor.workspaceId}, ${actor.uid}, ${finalTitle}, ${eventDescription}, ${calendarEventInput.location}, ${meetingUrl},
            ${calendarEventInput.startsAt}, ${calendarEventInput.endsAt}, ${calendarEventInput.allDay}, ${calendarEventInput.timezone}, NULL, NULL, NULL)`;
        for (const attendee of calendarAttendees) {
          if (attendee.uid === actor.uid) continue;
          await tx.$executeRaw`
            INSERT INTO workspace_event_attendees(event_id, uid, email) VALUES (${eventId}::uuid, ${attendee.uid}, ${attendee.email})
            ON CONFLICT (event_id, uid) DO NOTHING`;
        }
        linkedEventId = eventId;
      } else if (linkedEventId) {
        const [event] = await tx.$queryRaw<CalendarEventRow[]>`
          SELECT * FROM workspace_calendar_events WHERE id = ${linkedEventId}::uuid FOR UPDATE`;
        if (!event || event.source_kind === TRASH_KIND || event.workspace_id !== actor.workspaceId || event.created_by !== actor.uid) throw resourceMissing();
        const [existingLink] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM workspace_meetings WHERE event_id = ${linkedEventId}::uuid LIMIT 1`;
        if (existingLink) throw appConflict('event_already_linked', 'This calendar event already has a meeting.');
        finalTitle = title || event.title;
        const desiredStart = scheduledAt || event.starts_at;
        const duration = Math.max(60000, event.ends_at.getTime() - event.starts_at.getTime());
        const desiredEnd = scheduledAt ? new Date(desiredStart.getTime() + duration) : event.ends_at;
        if (finalTitle !== event.title || desiredStart.getTime() !== event.starts_at.getTime() || desiredEnd.getTime() !== event.ends_at.getTime()) {
          await tx.$executeRaw`
            UPDATE workspace_calendar_events SET title = ${finalTitle}, starts_at = ${desiredStart}, ends_at = ${desiredEnd}, updated_at = clock_timestamp()
            WHERE id = ${event.id}::uuid`;
        }
        const rows = await tx.$queryRaw<{ uid: string; email: string }[]>`
          SELECT uid, email FROM workspace_event_attendees WHERE event_id = ${event.id}::uuid`;
        for (const row of rows) if (row.uid !== actor.uid && !participantsByUid.has(row.uid)) participantsByUid.set(row.uid, row);
        finalScheduled = desiredStart;
      }
      if (!finalTitle) throw invalidAppRequest();
      await tx.$executeRaw`
        INSERT INTO workspace_meetings(id, workspace_id, event_id, host_uid, title, join_code, scheduled_at, waiting_room)
        VALUES (${id}::uuid, ${actor.workspaceId}, ${linkedEventId}::uuid, ${actor.uid}, ${finalTitle}, ${joinCode}, ${finalScheduled}, ${waitingRoom})`;
      await tx.$executeRaw`
        INSERT INTO workspace_meeting_participants(meeting_id, uid, email, role, state)
        VALUES (${id}::uuid, ${actor.uid}, ${email}, 'host', 'joined')`;
      for (const invitee of participantsByUid.values()) {
        await tx.$executeRaw`
          INSERT INTO workspace_meeting_participants(meeting_id, uid, email, role, state)
          VALUES (${id}::uuid, ${invitee.uid}, ${invitee.email}, 'participant', 'invited') ON CONFLICT (meeting_id, uid) DO NOTHING`;
      }
      let result: any = await this.detailInTx(tx, actor, id);
      if (linkedEventId) {
        const linked = await this.eventSummaryInTx(tx, linkedEventId);
        if (linked) result = { ...result, event: linked };
      }
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.meetings.create', payloadDigest, result);
      return result;
    });
  }

  async detail(actor: Actor, meetingId: string) {
    if (!/^[a-f0-9-]{36}$/i.test(meetingId)) throw resourceMissing();
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      return this.detailInTx(tx, actor, meetingId);
    });
  }

  async lookup(actor: Actor, input: unknown) {
    const command = parseCommandFlexible(input, ['code'] as const, ['code']);
    const code = normalizeCode(command.code);
    if (!/^[A-Z0-9]{4,32}$/.test(code)) throw invalidAppRequest('Enter a meeting code or invite link.');
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [meeting] = await tx.$queryRaw<MeetingRow[]>`SELECT * FROM workspace_meetings WHERE join_code = ${code}`;
      if (!meeting) throw new NotFoundException({ code: 'meeting_not_found', message: 'No meeting matches that code or link.' });
      return {
        meetingId: meeting.id, joinCode: meeting.join_code, status: meeting.status, title: meeting.title,
        scheduledAt: iso(meeting.scheduled_at), waitingRoom: meeting.waiting_room,
      };
    });
  }

  async update(actor: Actor, meetingId: string, input: unknown) {
    if (!/^[a-f0-9-]{36}$/i.test(meetingId)) throw resourceMissing();
    const command = parseCommandFlexible(input, ['title', 'scheduledAt', 'waitingRoom', 'eventId'] as const);
    const keys = ['title', 'scheduledAt', 'waitingRoom', 'eventId'].filter(key => Object.prototype.hasOwnProperty.call(command, key));
    if (!keys.length) throw invalidAppRequest('Choose a meeting setting to update.');
    if (command.waitingRoom !== undefined && typeof command.waitingRoom !== 'boolean') throw invalidAppRequest('Check the waiting room setting.');
    const nextTitle = command.title !== undefined ? appName(command.title, 180) : undefined;
    const nextScheduled = command.scheduledAt !== undefined ? parseDate(command.scheduledAt) : undefined;
    let nextEventId: string | null | undefined;
    if (command.eventId !== undefined) {
      if (command.eventId === null || command.eventId === '') nextEventId = null;
      else if (typeof command.eventId !== 'string' || !UUID_PATTERN.test(command.eventId)) throw invalidAppRequest('Choose a valid calendar event.');
      else nextEventId = command.eventId;
    }
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [meeting] = await tx.$queryRaw<MeetingRow[]>`SELECT * FROM workspace_meetings WHERE id = ${meetingId}::uuid FOR UPDATE`;
      if (!meeting || meeting.host_uid !== actor.uid) throw resourceMissing();
      if (meeting.status === 'ended') throw appConflict('meeting_ended', 'This meeting has ended.');
      const title = nextTitle === undefined ? meeting.title : nextTitle;
      const scheduledAt = nextScheduled === undefined ? meeting.scheduled_at : nextScheduled;
      const waitingRoom = command.waitingRoom === undefined ? meeting.waiting_room : command.waitingRoom;
      let linkedEventId = meeting.event_id;
      if (nextEventId !== undefined && nextEventId !== linkedEventId) {
        if (nextEventId) {
          const [event] = await tx.$queryRaw<CalendarEventRow[]>`
            SELECT * FROM workspace_calendar_events WHERE id = ${nextEventId}::uuid FOR UPDATE`;
          if (!event || event.source_kind === TRASH_KIND || event.workspace_id !== actor.workspaceId || event.created_by !== actor.uid) throw resourceMissing();
          const [taken] = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM workspace_meetings WHERE event_id = ${nextEventId}::uuid AND id <> ${meeting.id}::uuid LIMIT 1`;
          if (taken) throw appConflict('event_already_linked', 'This calendar event already has a meeting.');
          const attendees = await tx.$queryRaw<{ uid: string; email: string }[]>`
            SELECT uid, email FROM workspace_event_attendees WHERE event_id = ${event.id}::uuid`;
          for (const attendee of attendees) {
            if (attendee.uid === actor.uid) continue;
            await tx.$executeRaw`
              INSERT INTO workspace_meeting_participants(meeting_id, uid, email, role, state)
              VALUES (${meeting.id}::uuid, ${attendee.uid}, ${attendee.email}, 'participant', 'invited')
              ON CONFLICT (meeting_id, uid) DO UPDATE SET email = EXCLUDED.email,
                state = CASE WHEN workspace_meeting_participants.state IN ('joined', 'waiting') THEN workspace_meeting_participants.state ELSE 'invited' END,
                updated_at = clock_timestamp()`;
          }
        }
        linkedEventId = nextEventId;
      }
      await tx.$executeRaw`
        UPDATE workspace_meetings SET title = ${title}, scheduled_at = ${scheduledAt}, waiting_room = ${waitingRoom},
          event_id = ${linkedEventId}::uuid, updated_at = clock_timestamp()
        WHERE id = ${meeting.id}::uuid`;
      if (linkedEventId) await this.syncLinkedEvent(tx, linkedEventId, title, scheduledAt, meeting.scheduled_at);
      return this.detailWithEvent(tx, actor, meeting.id);
    });
  }

  async remove(actor: Actor, meetingId: string, input: unknown) {
    if (!/^[a-f0-9-]{36}$/i.test(meetingId)) throw resourceMissing();
    parseCommandFlexible(input, [] as const);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [meeting] = await tx.$queryRaw<MeetingRow[]>`SELECT * FROM workspace_meetings WHERE id = ${meetingId}::uuid FOR UPDATE`;
      if (!meeting || meeting.host_uid !== actor.uid) throw resourceMissing();
      if (meeting.status === 'active') throw appConflict('meeting_active', 'End the meeting before deleting it.');
      if (meeting.event_id) {
        // Cancelling in Meet removes the linked Calendar event into the Bin.
        await tx.$executeRaw`
          UPDATE workspace_calendar_events SET source_kind = ${TRASH_KIND}, source_id = ${new Date().toISOString()}, updated_at = clock_timestamp()
          WHERE id = ${meeting.event_id}::uuid AND (source_kind IS NULL OR source_kind <> ${TRASH_KIND})`;
      }
      await tx.$executeRaw`DELETE FROM workspace_meetings WHERE id = ${meeting.id}::uuid`;
      return { meetingId: meeting.id, deleted: true };
    });
  }

  async addParticipants(actor: Actor, meetingId: string, input: unknown) {
    if (!/^[a-f0-9-]{36}$/i.test(meetingId)) throw resourceMissing();
    const command = parseCommandFlexible(input, ['inviteeEmails'] as const, ['inviteeEmails']);
    if (!Array.isArray(command.inviteeEmails) || !command.inviteeEmails.length) throw invalidAppRequest('Add at least one person.');
    const invitees = await this.resolveInvitees(command.inviteeEmails);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [meeting] = await tx.$queryRaw<MeetingRow[]>`SELECT * FROM workspace_meetings WHERE id = ${meetingId}::uuid FOR UPDATE`;
      if (!meeting || meeting.host_uid !== actor.uid) throw resourceMissing();
      if (meeting.status === 'ended') throw appConflict('meeting_ended', 'This meeting has ended.');
      for (const person of invitees) {
        const [row] = await tx.$queryRaw<{ uid: string }[]>`SELECT uid FROM persons WHERE uid = ${person.uid} FOR SHARE`;
        if (!row) throw new NotFoundException({ code: 'recipient_unavailable', message: 'One of those accounts is not available.' });
      }
      for (const invitee of invitees) {
        if (invitee.uid === actor.uid) continue;
        await tx.$executeRaw`
          INSERT INTO workspace_meeting_participants(meeting_id, uid, email, role, state)
          VALUES (${meeting.id}::uuid, ${invitee.uid}, ${invitee.email}, 'participant', 'invited')
          ON CONFLICT (meeting_id, uid) DO UPDATE SET state = CASE
            WHEN workspace_meeting_participants.state IN ('joined', 'waiting') THEN workspace_meeting_participants.state
            ELSE 'invited' END,
            updated_at = clock_timestamp()`;
      }
      if (meeting.event_id) {
        // People added from Meet also become guests on the linked Calendar event.
        const [event] = await tx.$queryRaw<CalendarEventRow[]>`
          SELECT * FROM workspace_calendar_events WHERE id = ${meeting.event_id}::uuid FOR UPDATE`;
        if (event && event.source_kind !== TRASH_KIND) {
          for (const invitee of invitees) {
            if (invitee.uid === event.created_by) continue;
            await tx.$executeRaw`
              INSERT INTO workspace_event_attendees(event_id, uid, email) VALUES (${event.id}::uuid, ${invitee.uid}, ${invitee.email})
              ON CONFLICT (event_id, uid) DO NOTHING`;
          }
        }
      }
      return this.detailWithEvent(tx, actor, meeting.id);
    });
  }

  async join(actor: Actor, meetingId: string, input: unknown) {
    if (!/^[a-f0-9-]{36}$/i.test(meetingId)) throw resourceMissing();
    const command = parseCommandFlexible(input, ['code'] as const);
    const email = await this.actorEmail(actor.uid);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [meeting] = await tx.$queryRaw<MeetingRow[]>`SELECT * FROM workspace_meetings WHERE id = ${meetingId}::uuid FOR UPDATE`;
      if (!meeting) throw resourceMissing();
      if (meeting.status === 'ended') throw appConflict('meeting_ended', 'This meeting has ended.');
      const isHost = meeting.host_uid === actor.uid;
      if (!isHost && normalizeCode(command.code) !== meeting.join_code) throw resourceMissing();
      const [existing] = await tx.$queryRaw<ParticipantRow[]>`
        SELECT * FROM workspace_meeting_participants WHERE meeting_id = ${meeting.id}::uuid AND uid = ${actor.uid}`;
      // A refresh or a return after leaving still needs a host's admission.
      const state = !isHost && meeting.waiting_room && existing?.state !== 'joined' ? 'waiting' : 'joined';
      if (existing) {
        await tx.$executeRaw`
          UPDATE workspace_meeting_participants SET state = ${state}, updated_at = clock_timestamp() WHERE meeting_id = ${meeting.id}::uuid AND uid = ${actor.uid}`;
      } else {
        await tx.$executeRaw`
          INSERT INTO workspace_meeting_participants(meeting_id, uid, email, role, state)
          VALUES (${meeting.id}::uuid, ${actor.uid}, ${email}, 'participant', ${state})`;
      }
      if (isHost) {
        await tx.$executeRaw`
          UPDATE workspace_meetings SET status = 'active', started_at = COALESCE(started_at, clock_timestamp()), updated_at = clock_timestamp()
          WHERE id = ${meeting.id}::uuid`;
      }
      return this.detailInTx(tx, actor, meeting.id);
    });
  }

  async admit(actor: Actor, meetingId: string, participantUid: string, input: unknown) {
    if (!/^[a-f0-9-]{36}$/i.test(meetingId)) throw resourceMissing();
    parseCommandFlexible(input, [] as const);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [meeting] = await tx.$queryRaw<MeetingRow[]>`SELECT * FROM workspace_meetings WHERE id = ${meetingId}::uuid FOR UPDATE`;
      if (!meeting || meeting.host_uid !== actor.uid) throw resourceMissing();
      if (meeting.status === 'ended') throw appConflict('meeting_ended', 'This meeting has ended.');
      const updated = await tx.$queryRaw<{ uid: string }[]>`
        UPDATE workspace_meeting_participants SET state = 'joined', updated_at = clock_timestamp()
        WHERE meeting_id = ${meetingId}::uuid AND uid = ${participantUid} AND state IN ('waiting', 'invited') RETURNING uid`;
      if (!updated.length) throw resourceMissing();
      return this.detailInTx(tx, actor, meetingId);
    });
  }

  async deny(actor: Actor, meetingId: string, participantUid: string, input: unknown) {
    if (!/^[a-f0-9-]{36}$/i.test(meetingId)) throw resourceMissing();
    parseCommandFlexible(input, [] as const);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [meeting] = await tx.$queryRaw<MeetingRow[]>`SELECT * FROM workspace_meetings WHERE id = ${meetingId}::uuid FOR UPDATE`;
      if (!meeting || meeting.host_uid !== actor.uid) throw resourceMissing();
      if (meeting.status === 'ended') throw appConflict('meeting_ended', 'This meeting has ended.');
      const updated = await tx.$queryRaw<{ uid: string }[]>`
        UPDATE workspace_meeting_participants SET state = 'denied', hand_raised = false, updated_at = clock_timestamp()
        WHERE meeting_id = ${meetingId}::uuid AND uid = ${participantUid} AND state IN ('waiting', 'invited') RETURNING uid`;
      if (!updated.length) throw resourceMissing();
      return this.detailInTx(tx, actor, meetingId);
    });
  }

  async removeParticipant(actor: Actor, meetingId: string, participantUid: string, input: unknown) {
    if (!/^[a-f0-9-]{36}$/i.test(meetingId)) throw resourceMissing();
    parseCommandFlexible(input, [] as const);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [meeting] = await tx.$queryRaw<MeetingRow[]>`SELECT * FROM workspace_meetings WHERE id = ${meetingId}::uuid FOR UPDATE`;
      if (!meeting || meeting.host_uid !== actor.uid) throw resourceMissing();
      if (meeting.status === 'ended') throw appConflict('meeting_ended', 'This meeting has ended.');
      if (participantUid === actor.uid) throw invalidAppRequest('Leave the meeting instead of removing yourself.');
      const updated = await tx.$queryRaw<{ uid: string }[]>`
        UPDATE workspace_meeting_participants SET state = 'removed', hand_raised = false, updated_at = clock_timestamp()
        WHERE meeting_id = ${meetingId}::uuid AND uid = ${participantUid} AND state = 'joined' RETURNING uid`;
      if (!updated.length) throw resourceMissing();
      return this.detailInTx(tx, actor, meetingId);
    });
  }

  async lowerHand(actor: Actor, meetingId: string, participantUid: string, input: unknown) {
    if (!/^[a-f0-9-]{36}$/i.test(meetingId)) throw resourceMissing();
    parseCommandFlexible(input, [] as const);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [meeting] = await tx.$queryRaw<MeetingRow[]>`SELECT * FROM workspace_meetings WHERE id = ${meetingId}::uuid FOR UPDATE`;
      if (!meeting || meeting.host_uid !== actor.uid) throw resourceMissing();
      if (meeting.status === 'ended') throw appConflict('meeting_ended', 'This meeting has ended.');
      const updated = await tx.$queryRaw<{ uid: string }[]>`
        UPDATE workspace_meeting_participants SET hand_raised = false, updated_at = clock_timestamp()
        WHERE meeting_id = ${meetingId}::uuid AND uid = ${participantUid} AND hand_raised = true RETURNING uid`;
      if (!updated.length) throw resourceMissing();
      return this.detailInTx(tx, actor, meetingId);
    });
  }

  async leave(actor: Actor, meetingId: string, input: unknown) {
    if (!/^[a-f0-9-]{36}$/i.test(meetingId)) throw resourceMissing();
    parseCommandFlexible(input, [] as const);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const updated = await tx.$queryRaw<{ uid: string }[]>`
        UPDATE workspace_meeting_participants SET state = 'left', hand_raised = false, updated_at = clock_timestamp()
        WHERE meeting_id = ${meetingId}::uuid AND uid = ${actor.uid} RETURNING uid`;
      if (!updated.length) throw resourceMissing();
      return { meetingId, left: true };
    });
  }

  async sendChat(actor: Actor, meetingIdValue: string, input: unknown) {
    const meetingId = String(meetingIdValue || '');
    if (!/^[a-f0-9-]{36}$/i.test(meetingId)) throw resourceMissing();
    const command = parseCommandFlexible(input, ['body'] as const, ['body']);
    const body = appText(command.body, 2000);
    if (!body) throw invalidAppRequest('Write a message.');
    const email = await this.actorEmail(actor.uid);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [meeting] = await tx.$queryRaw<MeetingRow[]>`SELECT * FROM workspace_meetings WHERE id = ${meetingId}::uuid FOR UPDATE`;
      if (!meeting) throw resourceMissing();
      await this.requireRoomParticipant(tx, meeting, actor);
      const id = randomUUID();
      await tx.$executeRaw`
        INSERT INTO workspace_meeting_messages(id, meeting_id, author_uid, email, body)
        VALUES (${id}::uuid, ${meeting.id}::uuid, ${actor.uid}, ${email}, ${body})`;
      const [row] = await tx.$queryRaw<MessageRow[]>`SELECT * FROM workspace_meeting_messages WHERE id = ${id}::uuid`;
      return mapMeetingMessage(row, actor);
    });
  }

  async setHand(actor: Actor, meetingIdValue: string, input: unknown) {
    const meetingId = String(meetingIdValue || '');
    if (!/^[a-f0-9-]{36}$/i.test(meetingId)) throw resourceMissing();
    const command = parseCommandFlexible(input, ['raised'] as const, ['raised']);
    if (typeof command.raised !== 'boolean') throw invalidAppRequest('Check the hand raise.');
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [meeting] = await tx.$queryRaw<MeetingRow[]>`SELECT * FROM workspace_meetings WHERE id = ${meetingId}::uuid FOR UPDATE`;
      if (!meeting) throw resourceMissing();
      await this.requireRoomParticipant(tx, meeting, actor);
      await tx.$executeRaw`
        UPDATE workspace_meeting_participants SET hand_raised = ${command.raised}, updated_at = clock_timestamp()
        WHERE meeting_id = ${meeting.id}::uuid AND uid = ${actor.uid}`;
      return this.detailInTx(tx, actor, meeting.id);
    });
  }

  async end(actor: Actor, meetingId: string, input: unknown) {
    if (!/^[a-f0-9-]{36}$/i.test(meetingId)) throw resourceMissing();
    parseCommandFlexible(input, [] as const);
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [meeting] = await tx.$queryRaw<MeetingRow[]>`SELECT * FROM workspace_meetings WHERE id = ${meetingId}::uuid`;
      if (!meeting || meeting.host_uid !== actor.uid) throw resourceMissing();
      await tx.$executeRaw`
        UPDATE workspace_meetings SET status = 'ended', ended_at = COALESCE(ended_at, clock_timestamp()), updated_at = clock_timestamp()
        WHERE id = ${meetingId}::uuid`;
      await tx.$executeRaw`
        UPDATE workspace_meeting_participants SET state = 'left', hand_raised = false, updated_at = clock_timestamp()
        WHERE meeting_id = ${meetingId}::uuid AND state = 'joined'`;
      return this.detailInTx(tx, actor, meetingId);
    });
  }

  async signalAccess(actor: Actor, meetingId: string) {
    if (!/^[a-f0-9-]{36}$/i.test(meetingId)) throw resourceMissing();
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const [meeting] = await tx.$queryRaw<MeetingRow[]>`SELECT * FROM workspace_meetings WHERE id = ${meetingId}::uuid`;
      if (!meeting) throw resourceMissing();
      if (meeting.status === 'ended') throw appConflict('meeting_ended', 'This meeting has ended.');
      const [participant] = await tx.$queryRaw<ParticipantRow[]>`
        SELECT * FROM workspace_meeting_participants WHERE meeting_id = ${meeting.id}::uuid AND uid = ${actor.uid}`;
      if (!participant || participant.state !== 'joined') throw appConflict('not_in_room', 'Join the room before using meeting signaling.');
      return {
        meetingId: meeting.id, workspaceId: meeting.workspace_id, hostUid: meeting.host_uid,
        host: meeting.host_uid === actor.uid, email: participant.email || await this.actorEmail(actor.uid),
      };
    });
  }
}

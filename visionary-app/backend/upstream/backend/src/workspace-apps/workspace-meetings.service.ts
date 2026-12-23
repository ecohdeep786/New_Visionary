import { Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import { FirebaseAdminService } from '../auth/firebase/firebase-admin.service';
import { WorkspaceAppsAuthority, sha, type Actor, type Tx } from './workspace-apps.authority';
import {
  appConflict, appName, appText, invalidAppRequest, iso, isoRequired, parseCommandFlexible, parseDate, resourceMissing,
} from './workspace-apps.contract';

type MeetingRow = {
  id: string; workspace_id: string; event_id: string | null; host_uid: string; title: string; join_code: string;
  scheduled_at: Date | null; started_at: Date | null; ended_at: Date | null; status: string; waiting_room: boolean;
  created_at: Date; updated_at: Date;
};
type ParticipantRow = { meeting_id: string; uid: string; email: string; role: string; state: string; hand_raised: boolean; updated_at: Date };
type MessageRow = { id: string; meeting_id: string; author_uid: string; email: string; body: string; created_at: Date };

const MEDIA_STATUS = {
  available: false, provider: 'unconfigured',
  reason: 'Audio and video transport is blocked until an approved WebRTC/SFU provider with TURN, consent and moderation policy is configured. Device checks, meeting presence, hand raising and room chat remain available.',
};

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
    createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), media: MEDIA_STATUS,
    participants: participants.map(p => ({ uid: p.uid, email: p.email, role: p.role, state: p.state, handRaised: Boolean(p.hand_raised), updatedAt: iso(p.updated_at) })),
    messages: messages.map(message => mapMeetingMessage(message, actor)),
  };
}

@Injectable()
export class WorkspaceMeetingsService {
  constructor(private readonly authority: WorkspaceAppsAuthority, private readonly admin: FirebaseAdminService) {}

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
  private async requireRoomParticipant(tx: Tx, meeting: MeetingRow, actor: Actor) {
    if (meeting.status === 'ended') throw appConflict('meeting_ended', 'This meeting has ended.');
    const [participant] = await tx.$queryRaw<ParticipantRow[]>`
      SELECT * FROM workspace_meeting_participants WHERE meeting_id = ${meeting.id}::uuid AND uid = ${actor.uid}`;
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
      return { meetings, media: MEDIA_STATUS };
    });
  }

  async create(actor: Actor, input: unknown) {
    const command = parseCommandFlexible(input, ['title', 'scheduledAt', 'waitingRoom', 'inviteeEmails'] as const, ['title']);
    const title = appName(command.title, 180);
    const scheduledAt = parseDate(command.scheduledAt);
    const waitingRoom = command.waitingRoom === undefined ? true : Boolean(command.waitingRoom);
    const invitees = await this.resolveInvitees(command.inviteeEmails);
    const email = await this.actorEmail(actor.uid);
    const payloadDigest = sha(['meetings.create', title, scheduledAt?.toISOString() || null, waitingRoom, invitees]);
    return this.authority.transaction(async tx => {
      await this.authority.lockWorkspaceWrite(tx, actor);
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.meetings.create', payloadDigest);
      if (replay) return replay;
      for (const person of invitees) {
        const [row] = await tx.$queryRaw<{ uid: string }[]>`SELECT uid FROM persons WHERE uid = ${person.uid} FOR SHARE`;
        if (!row) throw new NotFoundException({ code: 'recipient_unavailable', message: 'One of those accounts is not available.' });
      }
      const id = randomUUID();
      const joinCode = randomBytes(6).toString('hex').toUpperCase();
      await tx.$executeRaw`
        INSERT INTO workspace_meetings(id, workspace_id, host_uid, title, join_code, scheduled_at, waiting_room)
        VALUES (${id}::uuid, ${actor.workspaceId}, ${actor.uid}, ${title}, ${joinCode}, ${scheduledAt}, ${waitingRoom})`;
      await tx.$executeRaw`
        INSERT INTO workspace_meeting_participants(meeting_id, uid, email, role, state)
        VALUES (${id}::uuid, ${actor.uid}, ${email}, 'host', 'joined')`;
      for (const invitee of invitees) {
        if (invitee.uid === actor.uid) continue;
        await tx.$executeRaw`
          INSERT INTO workspace_meeting_participants(meeting_id, uid, email, role, state)
          VALUES (${id}::uuid, ${invitee.uid}, ${invitee.email}, 'participant', 'invited') ON CONFLICT (meeting_id, uid) DO NOTHING`;
      }
      const result = await this.detailInTx(tx, actor, id);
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
      if (!isHost && String(command.code || '').trim().toUpperCase() !== meeting.join_code) throw resourceMissing();
      // A host can admit an invited person before they have opened the room.
      // Record the actor's request separately from mutable participant state.
      const digest = sha(['meetings.join', actor.workspaceId, meeting.id]);
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.meetings.join', digest);
      if (replay) return this.detailInTx(tx, actor, meeting.id);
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
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId,
        'apps.meetings.join', digest, { id: meeting.id, state });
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
      if (!meeting || meeting.workspace_id !== actor.workspaceId) throw resourceMissing();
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
      if (!meeting || meeting.workspace_id !== actor.workspaceId) throw resourceMissing();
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
}

import { HttpException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { workspaceId as parseWorkspaceId } from '../workspace-files/workspace-files.contract';
import type { Actor } from './workspace-apps.authority';
import { invalidAppRequest, resourceMissing } from './workspace-apps.contract';

// Meetings signaling is a small, authenticated, same-origin long-poll channel.
// It carries ephemeral SDP/ICE negotiation, reactions, live captions, presence
// and host media controls. No message content is persisted; the log is bounded
// and expires with the process. Shared controller wiring is requested in
// research/workspace-apps-80/meetings-shared-requests.md.

const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[0-9a-f]{4}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const clientPattern = /^[A-Za-z0-9_-]{8,64}$/;
const uidTarget = /^[A-Za-z0-9:._-]{1,160}$/;
const langPattern = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/;
const reactions = new Set(['💖', '👍', '🎉', '👏', '😂', '😮', '😢', '🤔']);
const presenceKeys = ['muted', 'cameraOff', 'speaking', 'sharing'] as const;
const maxEvents = 400;
const maxWaiters = 40;
const waitMs = 9000;
const activeMs = 20000;
const staleMs = 45000;

type SignalAccess = { meetingId: string; workspaceId: string; hostUid: string; host: boolean; email: string };

export interface MeetingsSignalService {
  signalAccess(actor: Actor, meetingId: string): Promise<SignalAccess>;
  update(actor: Actor, meetingId: string, input: unknown): Promise<unknown>;
  remove(actor: Actor, meetingId: string, input: unknown): Promise<unknown>;
  lookup(actor: Actor, input: unknown): Promise<unknown>;
  addParticipants(actor: Actor, meetingId: string, input: unknown): Promise<unknown>;
  deny(actor: Actor, meetingId: string, participantUid: string, input: unknown): Promise<unknown>;
  removeParticipant(actor: Actor, meetingId: string, participantUid: string, input: unknown): Promise<unknown>;
  lowerHand(actor: Actor, meetingId: string, participantUid: string, input: unknown): Promise<unknown>;
}

type SignalEvent = {
  seq: number; at: number; from: string; uid: string; to?: string; type: string;
  [key: string]: unknown;
};

type ClientState = {
  client: string; uid: string; email: string; lastSeen: number;
  muted: boolean; cameraOff: boolean; speaking: boolean; sharing: boolean;
  reactions: number[]; joined: boolean;
};

type Waiter = {
  client: string; since: number; timer: ReturnType<typeof setTimeout>; done: boolean;
  finish: (status?: number, body?: unknown) => void;
};

type Room = {
  meetingId: string; hostUid: string; seq: number; events: SignalEvent[];
  clients: Map<string, ClientState>; waiters: Set<Waiter>; updatedAt: number;
};

class MeetingsSignalAuthority extends ProductRequestAuthority {
  async actor(req: Request, workspace: string, write: boolean): Promise<Actor> {
    if (write) this.csrf(req);
    const current = await this.commandAccount(req, write);
    await this.service.rateLimit(write ? 'meetings-signal-write' : 'meetings-signal-read', current.uid, write ? 900 : 600);
    return { uid: current.uid, workspaceId: parseWorkspaceId(workspace), sessionId: current.sessionId };
  }
}

function failure(res: Response, error: unknown) {
  if (res.headersSent || res.writableEnded) return;
  const status = typeof (error as any)?.getStatus === 'function' ? (error as any).getStatus() : (Number((error as any)?.status) || 500);
  const response = typeof (error as any)?.getResponse === 'function' ? (error as any).getResponse() : null;
  const body = response && typeof response === 'object' && !Array.isArray(response)
    ? response
    : { message: typeof response === 'string' ? response : (error instanceof Error && error.message ? error.message : 'Meeting signal failed.') };
  res.status(status >= 400 && status < 600 ? status : 500).json(body);
}

function send(res: Response, status: number, body: unknown) {
  if (res.headersSent || res.writableEnded) return;
  res.status(status).set('Cache-Control', 'no-store').json(body);
}

function plainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// HTTP authentication belongs to the host. The channel always verifies joined
// membership through the meeting service before returning any room state.
export class MeetingSignalChannel {
  private readonly rooms = new Map<string, Room>();
  private sweep: ReturnType<typeof setInterval> | undefined;

  constructor() {
    this.sweep = setInterval(() => this.prune(), 15000);
    this.sweep.unref?.();
  }

  stop() {
    if (this.sweep) clearInterval(this.sweep);
    this.sweep = undefined;
    for (const room of this.rooms.values()) {
      for (const waiter of [...room.waiters]) waiter.finish(200, { cursor: room.seq, events: [], participants: [], heartbeat: true });
    }
    this.rooms.clear();
  }

  private prune() {
    const now = Date.now();
    for (const [meetingId, room] of this.rooms) {
      for (const [clientId, client] of room.clients) {
        if (now - client.lastSeen > staleMs) {
          room.clients.delete(clientId);
          this.push(room, { from: clientId, uid: client.uid, type: 'peer', action: 'left' });
        }
      }
      if (!room.waiters.size && !room.clients.size && now - room.updatedAt > 120000) this.rooms.delete(meetingId);
    }
  }

  private room(meetingId: string, hostUid: string): Room {
    let room = this.rooms.get(meetingId);
    if (!room) {
      room = { meetingId, hostUid, seq: 0, events: [], clients: new Map(), waiters: new Set(), updatedAt: Date.now() };
      this.rooms.set(meetingId, room);
    }
    room.updatedAt = Date.now();
    return room;
  }

  private participants(room: Room, except: string) {
    const now = Date.now();
    return [...room.clients.values()]
      .filter(client => client.client !== except && now - client.lastSeen <= activeMs)
      .map(client => ({
        client: client.client, uid: client.uid, email: client.email,
        muted: client.muted, cameraOff: client.cameraOff, speaking: client.speaking, sharing: client.sharing,
      }));
  }

  private visible(room: Room, waiterClient: string, since: number) {
    return room.events.filter(event => event.seq > since
      && event.from !== waiterClient
      && (!event.to || event.to === waiterClient));
  }

  private push(room: Room, event: { from: string; uid: string; type: string; [key: string]: unknown }) {
    room.updatedAt = Date.now();
    room.seq += 1;
    const row: SignalEvent = { ...event, seq: room.seq, at: Date.now() };
    room.events.push(row);
    if (room.events.length > maxEvents) room.events.splice(0, room.events.length - maxEvents);
    for (const waiter of [...room.waiters]) {
      if (waiter.done) continue;
      if (row.seq > waiter.since && row.from !== waiter.client && (!row.to || row.to === waiter.client)) {
        waiter.finish(200, { cursor: room.seq, events: this.visible(room, waiter.client, waiter.since), participants: this.participants(room, waiter.client) });
      }
    }
  }

  private touch(room: Room, clientId: string, uid: string, email: string) {
    const existing = room.clients.get(clientId);
    if (existing) {
      existing.lastSeen = Date.now();
      if (existing.uid !== uid) throw new NotFoundException({ code: 'not_in_room', message: 'Your meeting identity changed. Rejoin the room.' });
      return existing;
    }
    const created: ClientState = {
      client: clientId, uid, email, lastSeen: Date.now(),
      muted: false, cameraOff: false, speaking: false, sharing: false, reactions: [], joined: true,
    };
    if (room.clients.size >= 32) throw new HttpException('This meeting signal room is full.', 429);
    room.clients.set(clientId, created);
    this.push(room, { from: clientId, uid, type: 'peer', action: 'joined', email });
    return created;
  }

  async read(meetings: MeetingsSignalService, actor: Actor, meetingId: string, query: Record<string, unknown>,
    respond: (status: number, data: unknown) => void, onClose: (callback: () => void) => void) {
    if (!uuidPattern.test(meetingId)) throw resourceMissing();
    const clientId = String(query.client || '');
    if (!clientPattern.test(clientId)) throw invalidAppRequest('Check the signal client.');
    const access = await meetings.signalAccess(actor, meetingId);
    if (access.meetingId !== meetingId) throw resourceMissing();
    const room = this.room(meetingId, access.hostUid);
    const client = this.touch(room, clientId, actor.uid, access.email);
    const rawSince = query.since;
    const hasSince = rawSince !== undefined && rawSince !== '' && Number.isSafeInteger(Number(rawSince)) && Number(rawSince) >= 0;
    let since = hasSince ? Number(rawSince) : room.seq;
    if (since > room.seq) since = room.seq;
    const current = { cursor: room.seq, events: this.visible(room, clientId, since), participants: this.participants(room, clientId) };
    if (current.events.length || !hasSince || room.waiters.size >= maxWaiters) {
      respond(200, current);
      return;
    }
    let settled = false;
    const waiter: Waiter = {
      client: clientId, since, timer: undefined as unknown as ReturnType<typeof setTimeout>, done: false,
      finish: (status = 200, body?: unknown) => {
        if (settled) return;
        settled = true;
        waiter.done = true;
        clearTimeout(waiter.timer);
        room.waiters.delete(waiter);
        try { respond(status, body ?? { cursor: room.seq, events: [], participants: this.participants(room, clientId), heartbeat: true }); }
        catch { /* client closed */ }
      },
    };
    waiter.timer = setTimeout(() => waiter.finish(), waitMs);
    room.waiters.add(waiter);
    onClose(() => {
      if (settled) return;
      settled = true;
      clearTimeout(waiter.timer);
      room.waiters.delete(waiter);
    });
    // Touch again so a long wait does not look stale to other participants.
    client.lastSeen = Date.now();
  }

  async write(meetings: MeetingsSignalService, actor: Actor, meetingId: string, body: unknown) {
    if (!uuidPattern.test(meetingId)) throw resourceMissing();
    if (!plainObject(body)) throw invalidAppRequest('Check the signal request.');
    const clientId = String(body.client || '');
    if (!clientPattern.test(clientId)) throw invalidAppRequest('Check the signal client.');
    if (Buffer.byteLength(JSON.stringify(body), 'utf8') > 22000) throw invalidAppRequest('This signal event is too large.');
    const access = await meetings.signalAccess(actor, meetingId);
    if (access.meetingId !== meetingId) throw resourceMissing();
    const room = this.room(meetingId, access.hostUid);
    const client = this.touch(room, clientId, actor.uid, access.email);
    const type = String(body.type || '');

    if (type === 'signal') {
      const to = String(body.to || '');
      if (!clientPattern.test(to) || to === clientId) throw invalidAppRequest('Check the signal target.');
      const data = body.data;
      if (!plainObject(data)) throw invalidAppRequest('Check the signal data.');
      let clean: Record<string, unknown>;
      if (plainObject(data.description)) {
        const kind = String(data.description.type || '');
        const sdp = data.description.sdp;
        if (!['offer', 'answer'].includes(kind) || typeof sdp !== 'string' || !sdp || sdp.length > 18000) {
          throw invalidAppRequest('Check the session description.');
        }
        clean = { description: { type: kind, sdp } };
      } else if (plainObject(data.candidate)) {
        const candidate = data.candidate;
        if (typeof candidate.candidate !== 'string' || candidate.candidate.length > 2000) throw invalidAppRequest('Check the connection candidate.');
        if (!(candidate.sdpMid === null || candidate.sdpMid === undefined || typeof candidate.sdpMid === 'string')) throw invalidAppRequest('Check the connection candidate.');
        if (!(candidate.sdpMLineIndex === null || candidate.sdpMLineIndex === undefined
          || (Number.isSafeInteger(candidate.sdpMLineIndex) && Number(candidate.sdpMLineIndex) >= 0 && Number(candidate.sdpMLineIndex) <= 64))) {
          throw invalidAppRequest('Check the connection candidate.');
        }
        clean = {
          candidate: {
            candidate: candidate.candidate,
            sdpMid: typeof candidate.sdpMid === 'string' ? candidate.sdpMid.slice(0, 80) : null,
            sdpMLineIndex: Number.isSafeInteger(candidate.sdpMLineIndex) ? Number(candidate.sdpMLineIndex) : null,
            usernameFragment: typeof candidate.usernameFragment === 'string' ? candidate.usernameFragment.slice(0, 120) : null,
          },
        };
      } else {
        throw invalidAppRequest('Check the signal data.');
      }
      this.push(room, { from: clientId, uid: actor.uid, to, type: 'signal', data: clean });
    } else if (type === 'reaction') {
      const emoji = String(body.emoji || '');
      if (!reactions.has(emoji)) throw invalidAppRequest('Check the reaction.');
      const now = Date.now();
      client.reactions = client.reactions.filter(time => now - time < 2000);
      if (client.reactions.length >= 6) throw new HttpException('Too many reactions. Wait a moment and retry.', 429);
      client.reactions.push(now);
      this.push(room, { from: clientId, uid: actor.uid, type: 'reaction', emoji });
    } else if (type === 'caption') {
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, 280) : '';
      if (!text) throw invalidAppRequest('Check the caption text.');
      const final = body.final === true;
      const lang = typeof body.lang === 'string' && langPattern.test(body.lang) ? body.lang : 'en-US';
      this.push(room, { from: clientId, uid: actor.uid, type: 'caption', text, final, lang });
    } else if (type === 'presence') {
      const patch = body.presence;
      if (!plainObject(patch)) throw invalidAppRequest('Check the presence update.');
      const update: Partial<Record<(typeof presenceKeys)[number], boolean>> = {};
      for (const key of presenceKeys) {
        if (key in patch) {
          if (typeof patch[key] !== 'boolean') throw invalidAppRequest('Check the presence update.');
          update[key] = patch[key] as boolean;
        }
      }
      if (!Object.keys(update).length) throw invalidAppRequest('Check the presence update.');
      Object.assign(client, update);
      this.push(room, { from: clientId, uid: actor.uid, type: 'presence', presence: update });
    } else if (type === 'control') {
      if (!access.host) throw new HttpException({ code: 'host_only', message: 'Only the host can use meeting controls.' }, 403);
      const action = String(body.action || '');
      if (action === 'mute') {
        const targetUid = String(body.targetUid || '');
        if (!uidTarget.test(targetUid) || targetUid === actor.uid) throw invalidAppRequest('Check the host control target.');
        this.push(room, { from: clientId, uid: actor.uid, type: 'control', action: 'mute', targetUid });
      } else if (action === 'mute-all') {
        this.push(room, { from: clientId, uid: actor.uid, type: 'control', action: 'mute-all' });
      } else {
        throw invalidAppRequest('Check the host control.');
      }
    } else if (type === 'leave') {
      room.clients.delete(clientId);
      this.push(room, { from: clientId, uid: actor.uid, type: 'peer', action: 'left' });
    } else {
      throw invalidAppRequest('Check the signal event type.');
    }
    return { ok: true, cursor: room.seq };
  }
}

export class MeetingsSignaling {
  private readonly authority: MeetingsSignalAuthority;
  private readonly channel = new MeetingSignalChannel();

  constructor(private readonly options: {
    accounts: FirebaseProductService; config: ConfigService; meetings: MeetingsSignalService;
  }) {
    this.authority = new MeetingsSignalAuthority(options.accounts, options.config);
  }

  actor(req: Request, workspace: string, write: boolean) {
    return this.authority.actor(req, workspace, write);
  }

  stop() { this.channel.stop(); }

  async read(req: Request, res: Response) {
    try {
      const actor = await this.actor(req, String(req.params.workspaceId || ''), false);
      await this.channel.read(this.options.meetings, actor, String(req.params.meetingId || ''), req.query,
        (status, body) => send(res, status, body), close => res.once('close', close));
    } catch (error) {
      failure(res, error);
    }
  }

  async write(req: Request, res: Response) {
    try {
      const actor = await this.actor(req, String(req.params.workspaceId || ''), true);
      const result = await this.channel.write(this.options.meetings, actor, String(req.params.meetingId || ''), req.body);
      send(res, 200, result);
    } catch (error) {
      failure(res, error);
    }
  }
}

export function installMeetingsSignaling(options: {
  app: any; accounts: FirebaseProductService; config: ConfigService; meetings: MeetingsSignalService;
}): MeetingsSignaling | null {
  const app = options.app;
  if (!app || typeof app.get !== 'function' || typeof app.post !== 'function') return null;
  const marker = Symbol.for('visionary.meetings.signaling');
  if (app[marker]) return app[marker];
  const signaling = new MeetingsSignaling({ accounts: options.accounts, config: options.config, meetings: options.meetings });
  const meetings = options.meetings;
  const run = (handler: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response) => {
    void Promise.resolve().then(() => handler(req, res)).catch(error => failure(res, error));
  };
  const path = '/api/workspaces/:workspaceId/apps/meetings/:meetingId/signal';
  app.get(path, (req: Request, res: Response) => { void signaling.read(req, res); });
  app.post(path, (req: Request, res: Response) => { void signaling.write(req, res); });

  // Meetings-only lifecycle, lookup, invite and host-control routes. The shared
  // controller can adopt the same service calls (see meetings-shared-requests.md);
  // keeping them on the Meetings service lets the Meeting UI work end-to-end
  // without touching the shared controller contract first.
  const base = '/api/workspaces/:workspaceId/apps/meetings';
  const write = async (req: Request) => signaling.actor(req, String(req.params.workspaceId || ''), true);
  app.post(base + '/lookup', run(async (req, res) => {
    const actor = await write(req);
    send(res, 200, await meetings.lookup(actor, req.body));
  }));
  if (typeof app.patch === 'function') {
    app.patch(base + '/:meetingId', run(async (req, res) => {
      const actor = await write(req);
      send(res, 200, await meetings.update(actor, String(req.params.meetingId || ''), req.body));
    }));
  }
  if (typeof app.delete === 'function') {
    app.delete(base + '/:meetingId', run(async (req, res) => {
      const actor = await write(req);
      send(res, 200, await meetings.remove(actor, String(req.params.meetingId || ''), req.body));
    }));
  }
  app.post(base + '/:meetingId/participants', run(async (req, res) => {
    const actor = await write(req);
    send(res, 200, await meetings.addParticipants(actor, String(req.params.meetingId || ''), req.body));
  }));
  app.post(base + '/:meetingId/deny/:participantUid', run(async (req, res) => {
    const actor = await write(req);
    send(res, 200, await meetings.deny(actor, String(req.params.meetingId || ''), String(req.params.participantUid || ''), req.body));
  }));
  app.post(base + '/:meetingId/remove/:participantUid', run(async (req, res) => {
    const actor = await write(req);
    send(res, 200, await meetings.removeParticipant(actor, String(req.params.meetingId || ''), String(req.params.participantUid || ''), req.body));
  }));
  app.post(base + '/:meetingId/hands/:participantUid/lower', run(async (req, res) => {
    const actor = await write(req);
    send(res, 200, await meetings.lowerHand(actor, String(req.params.meetingId || ''), String(req.params.participantUid || ''), req.body));
  }));

  app[marker] = signaling;
  return signaling;
}

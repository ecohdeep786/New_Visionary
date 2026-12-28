import { Injectable } from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

export const collabProtocol = 'visionary.docs.collab.v1';
export const collabModes = ['editing', 'suggesting', 'commenting', 'viewing'] as const;
export type CollabMode = typeof collabModes[number];

export type CollabParticipant = {
  connectionId: string;
  uid: string;
  displayName: string;
  color: string;
  blockId: string | null;
  mode: CollabMode;
  cursor: number | null;
  selectionEnd: number | null;
  joinedAt: string;
  updatedAt: string;
};

export type CollabTicket = {
  ticket: string;
  expiresAt: number;
  protocol: string;
  path: string;
};

type TicketRow = {
  uid: string;
  workspaceId: string;
  itemId: string;
  sessionId: string;
  displayName: string;
  expiresAt: number;
};

type Connection = {
  id: string;
  uid: string;
  participant: CollabParticipant;
  send: (payload: unknown) => void;
  close: (code?: number, reason?: string) => void;
};

const ticketLifetimeMs = 30_000;
const maxRoomConnections = 32;
const maxTickets = 10_000;
const palette = ['#0071e3', '#34a853', '#f59e0b', '#af52de', '#ff375f', '#00a6a6', '#5856d6', '#ff9500'];

function colorFor(uid: string) {
  const digest = createHash('sha256').update(uid).digest();
  return palette[digest[0] % palette.length];
}

function cleanText(value: unknown, max: number) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function boundedOffset(value: unknown) {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= 1_000_000 ? parsed : undefined;
}

@Injectable()
export class WorkspaceCollabHub {
  private readonly tickets = new Map<string, TicketRow>();
  private readonly rooms = new Map<string, Map<string, Connection>>();

  private pruneTickets(now = Date.now()) {
    if (this.tickets.size < maxTickets) return;
    for (const [key, row] of this.tickets) {
      if (row.expiresAt <= now) this.tickets.delete(key);
    }
  }

  issueTicket(input: { uid: string; workspaceId: string; itemId: string; sessionId: string; displayName?: string }): CollabTicket {
    this.pruneTickets();
    const now = Date.now();
    for (const [key, row] of this.tickets) if (row.expiresAt <= now) this.tickets.delete(key);
    const ticket = randomBytes(32).toString('base64url');
    const expiresAt = now + ticketLifetimeMs;
    this.tickets.set(ticket, {
      uid: input.uid, workspaceId: input.workspaceId, itemId: input.itemId,
      sessionId: input.sessionId, displayName: cleanText(input.displayName, 120) || 'Collaborator', expiresAt,
    });
    return { ticket, expiresAt, protocol: collabProtocol, path: `/api/workspaces/${encodeURIComponent(input.workspaceId)}/apps/items/${encodeURIComponent(input.itemId)}/collab` };
  }

  consumeTicket(ticket: string, binding: { uid: string; workspaceId: string; itemId: string; sessionId: string }) {
    const row = this.tickets.get(ticket);
    this.tickets.delete(ticket);
    if (!row || row.expiresAt <= Date.now()) return null;
    if (row.uid !== binding.uid || row.workspaceId !== binding.workspaceId || row.itemId !== binding.itemId || row.sessionId !== binding.sessionId) return null;
    return row;
  }

  join(itemId: string, input: { uid: string; displayName: string; send: (payload: unknown) => void; close: (code?: number, reason?: string) => void }) {
    let room = this.rooms.get(itemId);
    if (!room) { room = new Map(); this.rooms.set(itemId, room); }
    if (room.size >= maxRoomConnections) return null;
    const now = new Date().toISOString();
    const id = randomUUID();
    const participant: CollabParticipant = {
      connectionId: id, uid: input.uid, displayName: cleanText(input.displayName, 120) || 'Collaborator', color: colorFor(input.uid),
      blockId: null, mode: 'editing', cursor: null, selectionEnd: null, joinedAt: now, updatedAt: now,
    };
    room.set(id, { id, uid: input.uid, participant, send: input.send, close: input.close });
    this.broadcastPresence(itemId, id);
    return { connectionId: id, participant, participants: this.participants(itemId) };
  }

  leave(itemId: string, connectionId: string) {
    const room = this.rooms.get(itemId);
    if (!room) return;
    room.delete(connectionId);
    if (!room.size) this.rooms.delete(itemId);
    else this.broadcastPresence(itemId);
  }

  updatePresence(itemId: string, connectionId: string, patch: Record<string, unknown>) {
    const connection = this.rooms.get(itemId)?.get(connectionId);
    if (!connection) return false;
    const participant = connection.participant;
    if ('blockId' in patch) participant.blockId = patch.blockId === null || patch.blockId === '' ? null : cleanText(patch.blockId, 120) || null;
    if ('mode' in patch && collabModes.includes(patch.mode as CollabMode)) participant.mode = patch.mode as CollabMode;
    if ('cursor' in patch) {
      const cursor = boundedOffset(patch.cursor);
      if (cursor !== undefined) participant.cursor = cursor;
    }
    if ('selectionEnd' in patch) {
      const selectionEnd = boundedOffset(patch.selectionEnd);
      if (selectionEnd !== undefined) participant.selectionEnd = selectionEnd;
    }
    if (participant.selectionEnd !== null && participant.cursor !== null && participant.selectionEnd < participant.cursor) participant.selectionEnd = participant.cursor;
    participant.updatedAt = new Date().toISOString();
    this.broadcastPresence(itemId, connectionId);
    return true;
  }

  publish(itemId: string, event: Record<string, unknown>) {
    const room = this.rooms.get(itemId);
    if (!room?.size) return 0;
    const payload = { ...event, itemId, at: new Date().toISOString() };
    let delivered = 0;
    for (const connection of room.values()) {
      try { connection.send(payload); delivered += 1; } catch { /* disconnected sockets are cleaned up by close */ }
    }
    return delivered;
  }

  participants(itemId: string): CollabParticipant[] {
    const room = this.rooms.get(itemId);
    if (!room) return [];
    return [...room.values()].map(connection => ({ ...connection.participant })).sort((a, b) => a.joinedAt.localeCompare(b.joinedAt) || a.connectionId.localeCompare(b.connectionId));
  }

  connectionCount(itemId: string) { return this.rooms.get(itemId)?.size || 0; }

  private broadcastPresence(itemId: string, exceptConnectionId?: string) {
    const room = this.rooms.get(itemId);
    if (!room?.size) return;
    const payload = JSON.stringify({ type: 'presence', itemId, participants: this.participants(itemId), at: new Date().toISOString() });
    for (const connection of room.values()) {
      if (connection.id === exceptConnectionId) continue;
      try { connection.send(payload); } catch { /* disconnected sockets are cleaned up by close */ }
    }
  }

  stop() {
    for (const room of this.rooms.values()) {
      for (const connection of room.values()) {
        try { connection.close(1001, 'Server shutting down'); } catch { /* already closed */ }
      }
    }
    this.rooms.clear();
    this.tickets.clear();
  }
}

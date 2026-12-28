import { ConflictException, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { DocumentSnapshot, Firestore, Transaction } from 'firebase-admin/firestore';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { accountPath } from '../auth/firebase-product/account-storage';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { learningId } from '../learning/learning.contract';
import { voiceModes, voicePolicy, voiceReplySegments, voiceTarget, voiceTranscriptBytes,
  type VoiceActor, type VoiceMode, type VoiceModeCommand, type VoiceTarget } from './voice.contract';

export type VoiceTurnStatus = 'pending' | 'thinking' | 'speaking' | 'interrupted' | 'finished' | 'failed';
export type VoiceTurn = {
  id: string;
  status: VoiceTurnStatus;
  input: string | null;
  segment: number;
  createdAt: number;
  runFailed?: boolean;
  retryCommandId?: string;
};

type Lease = { id: string; target: string; device: string; expiresAt: number };
type Preference = {
  revision: number;
  consent: typeof voicePolicy | null;
  consentAt: number | null;
  mode: VoiceMode;
  updatedAt: number | null;
  lastCommand: { id: string; signature: string } | null;
  lease: Lease | null;
};
export type VoiceLease = { id: string; actor: VoiceActor; target: VoiceTarget; device: string; sourceRevision: string | null; mode: 'hands_free' | 'push_to_talk' };
type Session = {
  sourceRevision: string | null;
  turn: VoiceTurn | null;
  ticket: { hash: string; revision: number; device: string; expiresAt: number } | null;
};
const leaseMs = 15_000;
const digest = (input: string) => createHash('sha256').update(input).digest('hex');
const changed = () => new ConflictException({ code: 'voice_state_changed', message: 'Live voice changed on another device. Check the saved settings and try again.' });
const unavailable = () => new ServiceUnavailableException('Live voice settings could not be confirmed.');
const denied = () => new ForbiddenException({ code: 'voice_consent_required', message: 'Choose live voice before starting your microphone.' });
const activeMode = (mode: VoiceMode): mode is VoiceLease['mode'] => mode === 'hands_free' || mode === 'push_to_talk';

function preference(snapshot: DocumentSnapshot): Preference {
  if (!snapshot.exists) return { revision: 0, consent: null, consentAt: null, mode: 'text', updatedAt: null, lastCommand: null, lease: null };
  const value = snapshot.data() as Preference;
  if (!Number.isSafeInteger(value.revision) || value.revision <= 0 || !voiceModes.includes(value.mode) ||
      value.consent !== voicePolicy && value.consent !== null || (value.consent === null) !== (value.consentAt === null) ||
      value.consentAt !== null && !Number.isSafeInteger(value.consentAt) || !Number.isSafeInteger(value.updatedAt) ||
      value.mode !== 'text' && value.consent === null) throw unavailable();
  return value;
}

function session(snapshot: DocumentSnapshot, sourceRevision: string | null): Session {
  if (!snapshot.exists) return { sourceRevision, turn: null, ticket: null };
  const value = snapshot.data() as Session;
  if (value.sourceRevision !== sourceRevision) throw changed();
  const turn = value.turn;
  if (turn && (!learningId.test(turn.id) || !['pending', 'thinking', 'speaking', 'interrupted', 'finished', 'failed'].includes(turn.status) ||
      !Number.isInteger(turn.segment) || turn.segment < 0 || turn.segment > voiceReplySegments || !Number.isSafeInteger(turn.createdAt) ||
      turn.input !== null && (typeof turn.input !== 'string' || Buffer.byteLength(turn.input) > voiceTranscriptBytes) ||
      turn.runFailed !== undefined && typeof turn.runFailed !== 'boolean' ||
      turn.retryCommandId !== undefined && (typeof turn.retryCommandId !== 'string' ||
        !learningId.test(turn.retryCommandId) || turn.retryCommandId === turn.id) ||
      turn.status === 'pending' && !turn.input)) throw unavailable();
  return value;
}

function view(saved: Preference) {
  return { revision: saved.revision, consented: saved.consent === voicePolicy, mode: saved.mode, updatedAt: saved.updatedAt };
}

export function voiceTurnView({ id, status, input, segment, createdAt }: VoiceTurn) {
  return { id, status, input, segment, createdAt };
}

export async function personalVoiceExport(db: Firestore, actor: VoiceActor) {
  const maximum = 500;
  const parent = accountPath(actor.uid);
  return db.runTransaction(async tx => {
    const settings = preference(await tx.get(db.doc(`${parent}/voicePreferences/${actor.workspaceId}`)));
    const rooms = await tx.get(db.collection(`${parent}/voiceSessions`).where('actor.workspaceId', '==', actor.workspaceId).limit(maximum + 1));
    if (rooms.size > maximum) return null;
    const sessions = rooms.docs.flatMap(row => {
      const data = row.data();
      if (data.actor?.uid !== actor.uid || data.actor?.workspaceId !== actor.workspaceId) throw unavailable();
      const { kind, id } = voiceTarget(data.sessionId);
      const { sourceRevision, turn } = session(row, data.sourceRevision);
      return turn ? [{ target: { kind, id }, sourceRevision, turn: voiceTurnView(turn) }] : [];
    });
    return { preference: { ...view(settings), consentAt: settings.consentAt }, sessions };
  }, { readOnly: true });
}

@Injectable()
export class VoiceState {
  constructor(private readonly accounts: FirebaseProductService) {}

  private refs(actor: VoiceActor, target: VoiceTarget) {
    const db = this.accounts.getDatabase();
    const parent = accountPath(actor.uid);
    return {
      db, settings: db.doc(`${parent}/voicePreferences/${actor.workspaceId}`),
      room: db.doc(`${parent}/voiceSessions/${digest(JSON.stringify([actor.workspaceId, target.sessionId]))}`),
    };
  }

  async read(actor: VoiceActor, target: VoiceTarget, sourceRevision: string | null) {
    const { db, settings, room } = this.refs(actor, target);
    const [preferences, stored] = await db.getAll(settings, room);
    const { turn } = session(stored, sourceRevision);
    return { preference: view(preference(preferences)), turn: turn && voiceTurnView(turn) };
  }

  async setMode(actor: VoiceActor, target: VoiceTarget, command: VoiceModeCommand) {
    const { db, settings } = this.refs(actor, target);
    const signature = digest(JSON.stringify(command));
    return db.runTransaction(async tx => {
      const saved = preference(await tx.get(settings));
      if (saved.lastCommand?.id === command.commandId) {
        if (saved.lastCommand.signature !== signature) throw changed();
        return view(saved);
      }
      if (saved.revision !== command.expectedRevision) throw changed();
      const at = Date.now();
      const consent = command.mode === 'text' ? null : command.consent === voicePolicy ? voicePolicy : saved.consent;
      if (command.mode !== 'text' && !consent) throw denied();
      const next: Preference = {
        revision: saved.revision + 1, mode: command.mode, consent,
        consentAt: !consent ? null : saved.consentAt ?? at,
        updatedAt: at, lastCommand: { id: command.commandId, signature }, lease: null,
      };
      tx.set(settings, next);
      return view(next);
    });
  }

  async issue(actor: VoiceActor, target: VoiceTarget, sourceRevision: string | null, device: string) {
    const { db, settings, room } = this.refs(actor, target);
    const ticket = randomBytes(32).toString('base64url');
    return db.runTransaction(async tx => {
      const [settingsRow, roomRow] = await tx.getAll(settings, room);
      const saved = preference(settingsRow);
      if (saved.consent !== voicePolicy || !activeMode(saved.mode)) throw denied();
      const expiresAt = Date.now() + 30_000;
      tx.set(room, { ...session(roomRow, sourceRevision), actor, sessionId: target.sessionId,
        ticket: { hash: digest(ticket), revision: saved.revision, device, expiresAt } });
      return { ticket, expiresAt };
    });
  }

  async join(actor: VoiceActor, target: VoiceTarget, sourceRevision: string | null, device: string, token: string): Promise<VoiceLease> {
    const { db, settings, room } = this.refs(actor, target);
    return db.runTransaction(async tx => {
      const [settingsRow, roomRow] = await tx.getAll(settings, room);
      const saved = preference(settingsRow);
      const current = session(roomRow, sourceRevision);
      const ticket = current.ticket;
      const at = Date.now();
      if (saved.consent !== voicePolicy || !activeMode(saved.mode) || !ticket || ticket.hash !== digest(token) ||
          ticket.device !== device || ticket.expiresAt <= at || ticket.revision !== saved.revision) throw denied();
      const id = randomUUID();
      tx.update(settings, { lease: { id, target: target.sessionId, device, expiresAt: at + leaseMs } });
      tx.update(room, { ticket: null });
      return { id, actor, target, device, sourceRevision, mode: saved.mode };
    });
  }

  private matches(saved: Preference, lease: VoiceLease, at: number) {
    return saved.consent === voicePolicy && saved.mode === lease.mode && saved.lease?.id === lease.id &&
      saved.lease.device === lease.device && saved.lease.target === lease.target.sessionId && saved.lease.expiresAt > at;
  }

  watch(lease: VoiceLease, close: () => void) {
    return this.refs(lease.actor, lease.target).settings.onSnapshot(snapshot => {
      try { if (this.matches(preference(snapshot), lease, Date.now())) return; } catch {}
      close();
    }, close);
  }

  private async withLease<T>(lease: VoiceLease, operation: (tx: Transaction, refs: ReturnType<VoiceState['refs']>, saved: Preference) => Promise<T>) {
    const refs = this.refs(lease.actor, lease.target);
    return refs.db.runTransaction(async tx => {
      const saved = preference(await tx.get(refs.settings));
      if (!this.matches(saved, lease, Date.now())) throw changed();
      return operation(tx, refs, saved);
    });
  }

  heartbeat(lease: VoiceLease) {
    return this.withLease(lease, async (tx, refs, saved) => {
      tx.update(refs.settings, { lease: { ...saved.lease!, expiresAt: Date.now() + leaseMs } });
    });
  }

  update(lease: VoiceLease, change: (turn: VoiceTurn | null) => VoiceTurn | null) {
    return this.withLease(lease, async (tx, refs) => {
      const saved = session(await tx.get(refs.room), lease.sourceRevision);
      const turn = change(saved.turn);
      if (turn !== saved.turn) tx.update(refs.room, { turn });
      return turn;
    });
  }

  async leave(lease: VoiceLease) {
    const { db, settings } = this.refs(lease.actor, lease.target);
    await db.runTransaction(async tx => {
      const saved = preference(await tx.get(settings));
      if (saved.lease?.id === lease.id) tx.update(settings, { lease: null });
    });
  }
}

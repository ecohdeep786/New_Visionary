// AI-17 (KAN-155) — the voice-session store's typed seams: mic consent/status,
// the qualification-coverage seam (composes the AI-18 matrix at integration),
// safe-action allowlist, bounded session state, and the privacy policy.
// The in-memory implementation is contract-true and fails closed.
import type { VoiceOwner, VoiceTurn, VoiceSession, MicConsent, MicState, SafeActionName } from './voicesession-types';
import { VoiceSessionError } from './voicesession-types';

function ownerKey(owner: VoiceOwner): string {
  return JSON.stringify([owner.uid, owner.workspaceId]);
}

export interface VoiceStore {
  assertActive(session: VoiceSession): Promise<void>;
  consentFor(owner: VoiceOwner): Promise<MicConsent | undefined>;
  recordConsent(owner: VoiceOwner, consented: boolean, status: MicState): Promise<void>;
  /** True when the AI-18 qualification matrix has covered this locale/route. */
  localeCovered(locale: string): Promise<boolean>;
  allowedActions(): Promise<ReadonlySet<SafeActionName>>;
  maxTurnsPerSession(): Promise<number>;
  maxAudioTokensPerSession(): Promise<number>;
  maxConcurrentSessions(): Promise<number>;
  openSessions(owner: VoiceOwner): Promise<number>;
  saveSession(session: VoiceSession): Promise<void>;
  bySessionId(sessionId: string): Promise<VoiceSession | undefined>;
  saveTurn(turn: VoiceTurn, intent?: 'confirm'): Promise<void>;
  turns(sessionId: string): Promise<VoiceTurn[]>;
  recordInterruption(ack: { ackId: string; sessionId: string; cancelledTurnSeq: number; acknowledgedAt: string }): Promise<void>;
  /** Exact current revision for a project (Build accept/share/export confirm). */
  currentRevision(projectId: string): Promise<number | undefined>;
  revoked(owner: VoiceOwner): Promise<boolean>;
}

/** Contract-true in-memory voice store; fail-closed, bounds enforced. */
export class InMemoryVoiceStore implements VoiceStore {
  private consents = new Map<string, MicConsent>();
  private qualifiedLocales = new Set<string>();
  private sessions = new Map<string, VoiceSession>();
  private sessionList: VoiceSession[] = [];
  private turnsBySession = new Map<string, VoiceTurn[]>();
  private turnCounter = 0;
  private interruptions: { ackId: string; sessionId: string; cancelledTurnSeq: number; acknowledgedAt: string }[] = [];
  private projectRevisions = new Map<string, number>();
  private revokedOwners = new Set<string>();
  private retiredSessions = new Set<string>();
  private maxTurns = 10;
  private maxTokens = 2000;
  private maxConcurrent = 2;
  private actions: Set<SafeActionName> = new Set(['reveal-step-hint', 'advance-question', 're-read-source', 'build-accept', 'share', 'export']);

  setQualifiedLocales(list: string[]): void {
    for (const l of list) this.qualifiedLocales.add(l);
  }

  setProjectRevision(projectId: string, revisionNo: number): void {
    this.projectRevisions.set(projectId, revisionNo);
  }

  setRevoked(owner: VoiceOwner, revoked: boolean): void {
    const k = ownerKey(owner);
    if (revoked) {
      this.revokedOwners.add(k);
      this.retire(owner);
    }
    else this.revokedOwners.delete(k);
  }

  private retire(owner: VoiceOwner): void {
    for (const session of this.sessions.values()) {
      if (ownerKey(session.owner) === ownerKey(owner)) this.retiredSessions.add(session.sessionId);
    }
  }

  // Recheck in the same critical section as each write. Granting consent
  // again allows a new session but cannot revive an earlier recording.
  private check(session: VoiceSession): void {
    const key = ownerKey(session.owner);
    if (this.sessions.get(session.sessionId)?.closed) throw new VoiceSessionError('session_closed');
    if (this.retiredSessions.has(session.sessionId) || this.revokedOwners.has(key) ||
        this.consents.get(key)?.consented !== true) throw new VoiceSessionError('revoked');
    if (!this.qualifiedLocales.has(session.locale)) throw new VoiceSessionError('locale_not_qualified');
  }

  async assertActive(session: VoiceSession): Promise<void> {
    this.check(session);
  }

  async consentFor(owner: VoiceOwner): Promise<MicConsent | undefined> {
    return structuredClone(this.consents.get(ownerKey(owner)));
  }

  async recordConsent(owner: VoiceOwner, consented: boolean, status: MicState): Promise<void> {
    if (consented !== true) this.retire(owner);
    this.consents.set(ownerKey(owner), { owner: { ...owner }, consented: consented === true, status, recordedAt: new Date().toISOString() });
  }

  async localeCovered(locale: string): Promise<boolean> {
    return this.qualifiedLocales.has(locale);
  }

  async allowedActions(): Promise<ReadonlySet<SafeActionName>> {
    return new Set(this.actions);
  }

  async maxTurnsPerSession(): Promise<number> {
    return this.maxTurns;
  }

  async maxAudioTokensPerSession(): Promise<number> {
    return this.maxTokens;
  }

  async maxConcurrentSessions(): Promise<number> {
    return this.maxConcurrent;
  }

  async openSessions(owner: VoiceOwner): Promise<number> {
    return this.activeCount(owner);
  }

  private activeCount(owner: VoiceOwner): number {
    return this.sessionList.filter(s => ownerKey(s.owner) === ownerKey(owner) && !s.closed && !this.retiredSessions.has(s.sessionId)).length;
  }

  async saveSession(session: VoiceSession): Promise<void> {
    if (!session.closed) {
      this.check(session);
      if (!this.sessions.has(session.sessionId) && this.activeCount(session.owner) >= this.maxConcurrent) {
        throw new VoiceSessionError('concurrency_exceeded');
      }
    }
    this.sessions.set(session.sessionId, { ...session, owner: { ...session.owner } });
    this.sessionList = [...this.sessionList.filter((s) => s.sessionId !== session.sessionId), { ...session, owner: { ...session.owner } }];
  }

  async bySessionId(sessionId: string): Promise<VoiceSession | undefined> {
    const s = this.sessions.get(sessionId);
    return s ? { ...s, owner: { ...s.owner } } : undefined;
  }

  async saveTurn(turn: VoiceTurn, intent?: 'confirm'): Promise<void> {
    const session = this.sessions.get(turn.sessionId);
    if (!session || session.closed) throw new VoiceSessionError('session_closed');
    const list = this.turnsBySession.get(turn.sessionId) ?? [];
    const previous = list.find(t => t.turnId === turn.turnId);
    if (previous?.status === 'interrupted' || previous?.status === 'finalized') throw new VoiceSessionError('stale_audio');
    if (turn.status === 'interrupted') {
      if (!previous) throw new VoiceSessionError('stale_audio');
      turn = { ...previous, status: 'interrupted' };
    } else {
      this.check(session);
      if (intent === 'confirm') {
        if (previous?.status !== 'awaiting_readback') throw new VoiceSessionError('stale_audio');
        turn = { ...previous, status: 'finalized', readbackConfirmed: true };
      } else if (previous?.status === 'awaiting_readback') {
        throw new VoiceSessionError('stale_audio');
      }
    }
    this.turnsBySession.set(turn.sessionId, [...list.filter((t) => t.turnId !== turn.turnId), { ...turn }]);
  }

  async turns(sessionId: string): Promise<VoiceTurn[]> {
    return (this.turnsBySession.get(sessionId) ?? []).map(t => ({ ...t })).sort((a, b) => a.seq - b.seq);
  }

  async recordInterruption(ack: { ackId: string; sessionId: string; cancelledTurnSeq: number; acknowledgedAt: string }): Promise<void> {
    this.interruptions = [...this.interruptions, { ...ack }];
  }

  async currentRevision(projectId: string): Promise<number | undefined> {
    return this.projectRevisions.get(projectId);
  }

  async revoked(owner: VoiceOwner): Promise<boolean> {
    return this.revokedOwners.has(ownerKey(owner));
  }
}

// SYNC-01 (KAN-139) — the authorized durable change/run observation service.
//
// Core responsibilities (server-owned; observation-only; fail closed):
//   1. recordEvent: the owning domain appends an immutable record carrying
//      kinds + reference ids ONLY — a record containing raw private content
//      (learner_text/rawQuery/transcript-style fields) refuses
//      (`private_content_refused`). Per-(owner, surface) sequence is strictly
//      increasing — ordered revisions, no gaps in returned pages.
//   2. issueCursor / poll: cursors are SERVER-ISSUED, opaque (nonce-padded,
//      non-guessable) and bound to (owner, surface). Every poll REAUTHORIZES
//      from the authenticated caller — a cursor alone grants nothing (a valid
//      token presented by a different caller refuses uniformly). Tampered or
//      unknown tokens refuse (`cursor_invalid`); a foreign surface/cursor
//      pairing refuses; a cursor fallen out of the retention window refuses
//      honestly (`cursor_expired`) with the resync point (latest seq).
//      Pages are bounded (`limit_exceeded`).
//   3. Replay/refetch: polling from any retained cursor replays the same
//      ordered suffix deterministically.
//   4. Subscription: bounded polling is the default; SSE is allowed for
//      streams; a websocket surface refuses without a recorded explicit
//      bidirectional need (`websocket_requires_explicit_need`); a revoked
//      delivery refuses (`delivery_revoked`); reconnect re-derives authority.
//   5. Observation only: the feed has NO command path — an execute attempt
//      through the observation channel refuses (`observation_only`), and every
//      record is not a commit receipt (`isCommitProof: false` by construction).
//   6. Uniform denial: unknown surface and foreign owner deny without leaking
//      existence; events of one owner are invisible to another.
import type {
  ChangefeedError as ChangefeedErrorType,
  FeedCursor,
  FeedEvent,
  FeedOwner,
  FeedPage,
  FeedSurface,
  StreamRegistration,
} from './changefeed-types';
import { ChangefeedError, RELEASED_SURFACES } from './changefeed-types';
import type { ChangefeedStore } from './changefeed-lookups';
import { randomUUID } from 'node:crypto';

// The owning service supplies opaque IDs. Never copy an arbitrary payload
// into a feed, even if its property names look harmless.
const REFERENCE_KEYS = new Set([
  'accountId', 'workspaceId', 'membershipId', 'organizationId', 'invoiceId',
  'paymentId', 'subscriptionId', 'orderId', 'entitlementId', 'projectId',
  'documentId', 'revisionId', 'fileId', 'runId', 'proposalId', 'conversationId',
  'turnId', 'sessionId', 'lessonId', 'attemptId', 'classId', 'assignmentId',
  'sourceId', 'editionId', 'publicationId', 'reviewId', 'reportId', 'eventId',
]);
const RUN_STATES = new Set(['queued', 'running', 'succeeded', 'failed', 'cancelled']);

function checkedReferences(kind: string, refs: FeedEvent['refs']): FeedEvent['refs'] {
  if (typeof kind !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(kind)
      || !refs || typeof refs !== 'object' || Array.isArray(refs)) {
    throw new ChangefeedError('private_content_refused');
  }
  const verified: FeedEvent['refs'] = {};
  for (const [key, value] of Object.entries(refs)) {
    const valid = key === 'status'
      ? kind === 'run_status' && RUN_STATES.has(value)
      : REFERENCE_KEYS.has(key) && typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
    if (!valid) throw new ChangefeedError('private_content_refused');
    verified[key] = value;
  }
  if (kind === 'run_status' && !verified.runId) throw new ChangefeedError('private_content_refused');
  return verified;
}

// Revalidate older rows before delivery. A rejected page must leave the
// caller's position unchanged so the owning API can be refetched.
function checkedEvent(row: FeedEvent, surface: FeedSurface): FeedEvent {
  const { kind, refs, seq, at } = row;
  if (row.surface !== surface || row.isCommitProof !== false || !Number.isSafeInteger(seq) || seq < 1
      || typeof at !== 'string' || !Number.isFinite(Date.parse(at)) || new Date(at).toISOString() !== at) {
    throw new ChangefeedError('private_content_refused');
  }
  return { surface, seq, kind, refs: checkedReferences(kind, refs), at, isCommitProof: false };
}

export class ChangefeedService {
  constructor(
    private readonly store: ChangefeedStore,
    private readonly limits: { maxPageSize: number; retentionWindow: number } = {
      maxPageSize: 50,
      retentionWindow: 1000,
    },
  ) {}

  /** Owning-store record: append one immutable ordered observation record. */
  async recordEvent(
    owner: FeedOwner,
    surface: FeedSurface,
    kind: string,
    refs: Record<string, string>,
  ): Promise<FeedEvent> {
    if (!RELEASED_SURFACES.includes(surface)) throw new ChangefeedError('unknown_surface');
    const verified = checkedReferences(kind, refs);
    // The sequence fence lives INSIDE the store's atomic append (the
    // read-then-write shape here would let two concurrent appends collide on
    // the same seq); the committed event comes back with its assigned seq.
    const event: FeedEvent = await this.store.appendEvent(owner, surface, {
      surface,
      kind,
      refs: verified,
      at: new Date().toISOString(),
      isCommitProof: false,
    });
    return checkedEvent(event, surface);
  }

  /** Issue a fresh opaque scoped cursor at the current revision. */
  async issueCursor(owner: FeedOwner, surface: FeedSurface): Promise<FeedCursor> {
    owner = { ...owner };
    this.assertSurface(surface);
    await this.assertNotRevoked(owner);
    return this.savePosition(owner, surface, await this.watermark(owner, surface));
  }

  private async watermark(owner: FeedOwner, surface: FeedSurface): Promise<number> {
    const latest = await this.store.latestSeq(owner, surface);
    if (!Number.isSafeInteger(latest) || latest < 0) throw new ChangefeedError('cursor_invalid');
    return latest;
  }

  private async savePosition(owner: FeedOwner, surface: FeedSurface, seq: number): Promise<FeedCursor> {
    const cursor: FeedCursor = {
      // Opaque: a crypto-random capability token — the sequence number is
      // never exposed raw and the token is not a guessable artifact.
      token: `cur_${randomUUID()}`,
      owner: { ...owner },
      surface,
      seq,
      issuedAt: new Date().toISOString(),
    };
    await this.store.saveCursor(cursor);
    await this.assertNotRevoked(owner);
    return cursor;
  }

  /**
   * One authorized bounded poll: re-derives authority from the caller,
   * validates the cursor, replays the ordered suffix after it.
   */
  async poll(
    owner: FeedOwner,
    surface: FeedSurface,
    cursorToken: string | null,
    limit: number,
  ): Promise<FeedPage> {
    owner = { ...owner };
    this.assertSurface(surface);
    await this.assertNotRevoked(owner);
    if (!Number.isInteger(limit) || limit < 1 || limit > this.limits.maxPageSize) {
      throw new ChangefeedError('limit_exceeded');
    }
    let afterSeq = 0;
    let nextCursor: FeedCursor | null = null;
    if (cursorToken !== null) {
      const cursor = await this.store.cursor(cursorToken);
      // A cursor alone is worthless: it must exist AND belong to THIS caller.
      if (!cursor || cursor.token !== cursorToken || !cursor.owner || cursor.owner.uid !== owner.uid ||
          cursor.owner.workspaceId !== owner.workspaceId || !Number.isSafeInteger(cursor.seq) || cursor.seq < 0) {
        throw new ChangefeedError('cursor_invalid');
      }
      if (cursor.surface !== surface) throw new ChangefeedError('cursor_invalid');
      afterSeq = cursor.seq;
    }
    // Starting from the beginning requires a retained history too. A caller
    // with an older position must refetch its surface and use a fresh cursor.
    let latest = await this.watermark(owner, surface);
    if (afterSeq > latest) throw new ChangefeedError('cursor_invalid');
    if (afterSeq < latest - this.limits.retentionWindow) throw new ChangefeedError('cursor_expired');
    const window = await this.store.eventsAfter(owner, surface, afterSeq, limit + 1);
    // Check the lookahead too. Gaps require an authoritative refetch, never
    // a new cursor that silently skips the missing revision.
    if (!Array.isArray(window) || window.length > limit + 1 || (!window.length && afterSeq < latest)) {
      throw new ChangefeedError('cursor_expired');
    }
    for (let index = 0; index < window.length; index++) {
      if (window[index]?.seq !== afterSeq + index + 1) throw new ChangefeedError('cursor_expired');
    }
    // A burst can move retention even if the first page still looks complete.
    if (window.length) {
      const current = await this.watermark(owner, surface);
      if (current < latest || afterSeq + window.length > current || afterSeq < current - this.limits.retentionWindow) {
        throw new ChangefeedError('cursor_expired');
      }
      latest = current;
    }
    const events = window.slice(0, limit).map(row => checkedEvent(row, surface));
    await this.assertNotRevoked(owner);
    if (events.length) {
      nextCursor = await this.savePosition(owner, surface, events[events.length - 1].seq);
    }
    return { surface, events, nextCursor, hasMore: afterSeq + events.length < latest };
  }

  /**
   * Register a delivery stream: bounded polling by default, SSE where
   * streaming is needed; websocket requires a recorded explicit bidirectional
   * need. Every subscription reauthorizes (revoked delivery refuses).
   */
  async subscribe(owner: FeedOwner, registration: StreamRegistration): Promise<{ mode: string; surface: FeedSurface }> {
    this.assertSurface(registration.surface);
    await this.assertNotRevoked(owner);
    if (registration.mode === 'websocket' && !registration.bidirectionalNeed?.trim()) {
      throw new ChangefeedError('websocket_requires_explicit_need');
    }
    return { mode: registration.mode, surface: registration.surface };
  }

  /** Revoke delivery (account/session level); re-grant restores delivery. */
  async setDeliveryRevoked(owner: FeedOwner, revoked: boolean): Promise<void> {
    await this.store.setDeliveryRevoked(owner, revoked);
  }

  /** The observation channel never executes anything. */
  async executeThroughFeed(): Promise<never> {
    throw new ChangefeedError('observation_only');
  }

  private assertSurface(surface: FeedSurface): void {
    if (!RELEASED_SURFACES.includes(surface)) throw new ChangefeedError('unknown_surface');
  }

  private async assertNotRevoked(owner: FeedOwner): Promise<void> {
    if (await this.store.isDeliveryRevoked(owner) !== false) throw new ChangefeedError('delivery_revoked');
  }
}

export type { ChangefeedErrorType };

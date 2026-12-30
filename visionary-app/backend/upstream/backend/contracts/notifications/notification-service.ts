// PRIV-04 (KAN-113) — durable notifications with preferences, quiet/retry, and
// privacy-safe links.
//
// Core responsibilities (server-owned; idempotent; privacy-safe):
//   1. deliver: idempotent by notificationId — a retried delivery converges to
//      the same notification (no duplicates). In-app notifications are durable
//      server state.
//   2. Preferences: an opted-out channel suppresses delivery, recorded
//      honestly as `suppressed` — never silently dropped, never delivered.
//   3. Quiet hours: a delivery inside the owner's quiet window DEFERS
//      (`deferred`) — not dropped, not sent; a retry after the window delivers.
//   4. Retry handling: a failed delivery retries within bounds; beyond the
//      bound it reports `failed` honestly (never silently lost).
//   5. markRead: durable read/unread transitions; owner-only.
//   6. publicLink: the link carries an OPAQUE TOKEN only — no uid, no email,
//      no subject (privacy-safe public surface).
//   7. emailRecipient: the recipient is the account's SERVER-DERIVED verified
//      email — never an address from the payload.
import { randomUUID } from 'node:crypto';
import type {
  AppNotification,
  Channel,
  DeliveryPreference,
  NotificationError as NotificationErrorType,
  NotificationOwner,
} from './notification-types';
import { NotificationError } from './notification-types';
import type { NotificationStore } from './notification-lookups';

const publicTokenPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export class NotificationService {
  constructor(private readonly store: NotificationStore) {}

  /** Deliver a notification: idempotent, preference- and quiet-aware. */
  async deliver(input: {
    notificationId: string;
    owner: NotificationOwner;
    channel: 'in_app' | 'email';
    subject: string;
    /** The owner's current local hour (0-23) for quiet-window evaluation. */
    currentHour: number;
    /** Simulated provider failure for retry testing (integration fault). */
    providerFails?: boolean;
  }): Promise<AppNotification> {
    const { notificationId, channel, subject } = input;
    const owner = { uid: input.owner?.uid, workspaceId: input.owner?.workspaceId };
    if ((channel !== 'in_app' && channel !== 'email') || typeof subject !== 'string' || !subject.trim()) {
      throw new NotificationError('invalid_notification');
    }
    return this.store.transition(notificationId, owner, channel, (existing, preference, verified) => {
      if (existing) {
        if (existing.channel !== channel || existing.subject !== subject) throw new NotificationError('notification_conflict');
        return existing;
      }
      return {
        notificationId, owner, channel, subject, publicToken: randomUUID(), read: false, attempts: 1,
        state: deliveryState(channel, preference, verified, input), createdAt: new Date().toISOString(),
      };
    });
  }

  /** Retry a deferred/failed delivery; bounded attempts, honest failure. */
  async retry(notificationId: string, owner: NotificationOwner, options: { currentHour: number; maxAttempts: number; providerFails?: boolean }): Promise<AppNotification> {
    return this.store.transition(notificationId, owner, undefined, (notification, preference, verified) => {
      if (!notification) throw new NotificationError('unknown_notification');
      if (notification.state !== 'failed' && notification.state !== 'deferred') return notification;
      if (!Number.isSafeInteger(options.maxAttempts) || notification.attempts >= options.maxAttempts) {
        throw new NotificationError('retry_bound_exceeded');
      }
      const state = deliveryState(notification.channel, preference, verified, options);
      return { ...notification, state, attempts: notification.attempts + 1 };
    });
  }

  /** Durable read transition (owner-only; idempotent). */
  async markRead(notificationId: string, owner: NotificationOwner): Promise<AppNotification> {
    return this.store.transition(notificationId, owner, undefined, notification => {
      if (!notification) throw new NotificationError('unknown_notification');
      return { ...notification, read: true };
    });
  }

  /** The privacy-safe public link: opaque token only, nothing private. */
  publicLink(notification: AppNotification, baseUrl: string): string {
    const token = notification.publicToken;
    let base: URL;
    try { base = new URL(baseUrl); } catch { throw new NotificationError('invalid_notification_link'); }
    if (base.protocol !== 'https:' || (baseUrl !== base.origin && baseUrl !== base.origin + '/') ||
        typeof token !== 'string' || !publicTokenPattern.test(token) ||
        [notification.owner.uid, notification.owner.workspaceId, notification.notificationId, notification.subject].includes(token)) {
      throw new NotificationError('invalid_notification_link');
    }
    return `${base.origin}/n/${token}`;
  }

  /** The approved email recipient: the SERVER-DERIVED verified address. */
  async emailRecipient(uid: string): Promise<string> {
    const email = await this.store.verifiedEmail(uid);
    if (!email) throw new NotificationError('unknown_notification');
    return email;
  }
}

function deliveryState(channel: Channel, preference: DeliveryPreference | undefined, verified: boolean,
  options: { currentHour: number; providerFails?: boolean }): AppNotification['state'] {
  if ((preference && preference.enabled !== true) || (channel === 'email' && (!verified || !preference))) return 'suppressed';
  if (!Number.isInteger(options.currentHour) || options.currentHour < 0 || options.currentHour > 23) {
    throw new NotificationError('invalid_notification');
  }
  if (preference && inQuietWindow(options.currentHour, preference)) return 'deferred';
  return options.providerFails ? 'failed' : 'delivered';
}

function inQuietWindow(hour: number, preference: { quietHoursStart: number; quietHoursEnd: number }): boolean {
  if (preference.quietHoursStart === preference.quietHoursEnd) return false; // no quiet window
  if (preference.quietHoursStart < preference.quietHoursEnd) {
    return hour >= preference.quietHoursStart && hour < preference.quietHoursEnd;
  }
  // Wraps midnight (e.g. 22 -> 7).
  return hour >= preference.quietHoursStart || hour < preference.quietHoursEnd;
}

export type { NotificationErrorType };

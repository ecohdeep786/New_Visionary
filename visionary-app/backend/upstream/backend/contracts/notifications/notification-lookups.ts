// PRIV-04 (KAN-113) — the notification domain's typed state seams. The owning
// stores (notifications, preferences, verified addresses) implement these at
// integration; the in-memory implementation is contract-true and fails closed.
import { NotificationError, type AppNotification, type Channel, type DeliveryPreference, type NotificationOwner } from './notification-types';

type Transition = (existing: AppNotification | undefined, preference: DeliveryPreference | undefined,
  verifiedRecipient: boolean) => AppNotification;

export interface NotificationStore {
  /** Check ownership and current policy, then commit one transition atomically for this ID. */
  transition(id: string, owner: NotificationOwner, createChannel: Channel | undefined, change: Transition): Promise<AppNotification>;
  notificationsFor(owner: NotificationOwner): Promise<AppNotification[]>;
  preferenceFor(owner: NotificationOwner, channel: 'in_app' | 'email'): Promise<DeliveryPreference | undefined>;
  /** The account's SERVER-DERIVED verified email (never from the payload). */
  verifiedEmail(uid: string): Promise<string | undefined>;
}

const preferenceKey = (owner: NotificationOwner, channel: Channel) => JSON.stringify([owner.uid, owner.workspaceId, channel]);
const copy = (value: AppNotification) => ({ ...value, owner: { ...value.owner } });
const sameOwner = (a: NotificationOwner, b: NotificationOwner) => a.uid === b.uid && a.workspaceId === b.workspaceId;

/** Contract-true in-memory store; notifications are server-owned state. */
export class InMemoryNotificationStore implements NotificationStore {
  private notifications = new Map<string, { value: AppNotification; recipientRevision?: number }>();
  private preferences = new Map<string, DeliveryPreference>();
  private emails = new Map<string, { address: string; revision: number }>();
  private revision = 0;

  seedPreference(owner: NotificationOwner, preference: DeliveryPreference): void {
    this.preferences.set(preferenceKey(owner, preference.channel), { ...preference });
  }

  seedVerifiedEmail(uid: string, email: string | undefined): void {
    if (!email) this.emails.delete(uid);
    else if (this.emails.get(uid)?.address !== email) this.emails.set(uid, { address: email, revision: ++this.revision });
  }

  async transition(id: string, owner: NotificationOwner, createChannel: Channel | undefined, change: Transition) {
    // No await between the read and commit. Multiple services share this store.
    if (![id, owner?.uid, owner?.workspaceId].every(value => typeof value === 'string' && value.trim())) {
      throw new NotificationError('invalid_notification');
    }
    const stored = this.notifications.get(id);
    if (stored && !sameOwner(stored.value.owner, owner)) throw new NotificationError('not_owner');
    const channel = stored?.value.channel ?? createChannel;
    if (!channel) throw new NotificationError('unknown_notification');
    const preference = this.preferences.get(preferenceKey(owner, channel));
    const current = channel === 'email' ? this.emails.get(owner.uid)?.revision : undefined;
    const recipientRevision = stored ? stored.recipientRevision : current;
    const next = change(stored && copy(stored.value), preference && { ...preference },
      current !== undefined && current === recipientRevision);
    if (next.notificationId !== id || !sameOwner(next.owner, owner) || next.channel !== channel) {
      throw new NotificationError('notification_conflict');
    }
    this.notifications.set(id, { value: copy(next), recipientRevision });
    return next;
  }

  async notificationsFor(owner: NotificationOwner): Promise<AppNotification[]> {
    return [...this.notifications.values()]
      .filter(({ value }) => sameOwner(value.owner, owner))
      .map(({ value }) => copy(value));
  }

  async preferenceFor(owner: NotificationOwner, channel: 'in_app' | 'email'): Promise<DeliveryPreference | undefined> {
    const preference = this.preferences.get(preferenceKey(owner, channel));
    return preference && { ...preference };
  }

  async verifiedEmail(uid: string): Promise<string | undefined> {
    return this.emails.get(uid)?.address;
  }
}

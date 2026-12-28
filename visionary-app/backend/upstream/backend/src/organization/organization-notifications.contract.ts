import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { organizationId } from './organization.contract';

const commandKey = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const invalid = () => new BadRequestException('Choose a valid organization notification view.');
export const notificationsUnavailable = () => new NotFoundException('Choose an approved organization workspace with administrator access.');
export const notificationViewChanged = () => new ConflictException({
  code: 'organization_notification_view_changed', message: 'Refresh organization notifications to reopen the saved view.',
});

export type NotificationSection = 'people' | 'cohorts' | 'curriculum' | 'analytics' | 'billing';
export type NotificationView = { filter: 'all' | 'unread'; after: string | null; selectedId: string | null; scrollTop: number };
export const firstNotificationView: NotificationView = { filter: 'all', after: null, selectedId: null, scrollTop: 0 };
export type NotificationCommand = { commandId: string } & (
  { action: 'read'; eventId: string } | { action: 'read-all'; through: string } |
  { action: 'open' | 'position'; expectedRevision: number; position: NotificationView }
);

function fields(input: unknown, allowed: string[]) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.includes(key))) throw invalid();
  return input as Record<string, unknown>;
}

function eventId(input: unknown) {
  if (typeof input !== 'string' || !organizationId.test(input)) throw invalid();
  return input;
}
const optionalId = (input: unknown) => input === null ? null : eventId(input);

function view(input: unknown): NotificationView {
  const { filter, after, selectedId, scrollTop } = fields(input, ['filter','after','selectedId','scrollTop']);
  if (filter !== 'all' && filter !== 'unread' || typeof scrollTop !== 'number' || !Number.isInteger(scrollTop) ||
      scrollTop < 0 || scrollTop > 1000000) throw invalid();
  return { filter, after: optionalId(after), selectedId: optionalId(selectedId), scrollTop };
}

export function organizationNotificationsQuery(input: unknown): NotificationView | null {
  const query = fields(input ?? {}, ['filter','after','selectedId']);
  return Object.keys(query).length ? view({ ...firstNotificationView, ...query }) : null;
}

export function organizationNotificationCommand(input: unknown): NotificationCommand {
  const keys = ['version','commandId','action'];
  const initial = fields(input, [...keys,'eventId','through','expectedRevision','position']);
  const { version, commandId, action } = initial;
  if (version !== 1 || typeof commandId !== 'string' || !commandKey.test(commandId)) throw invalid();
  if (action === 'read') return { commandId, action, eventId: eventId(fields(input, [...keys,'eventId']).eventId) };
  if (action === 'read-all') return { commandId, action, through: eventId(fields(input, [...keys,'through']).through) };
  if (action !== 'position' && action !== 'open') throw invalid();
  const { expectedRevision, position } = fields(input, [...keys,'expectedRevision','position']);
  if (typeof expectedRevision !== 'number' || !Number.isInteger(expectedRevision) || expectedRevision < 0 ||
      expectedRevision >= 2147483647) throw invalid();
  const parsed = view(position);
  if (action === 'open' && !parsed.selectedId) throw invalid();
  return { commandId, action, expectedRevision, position: parsed };
}

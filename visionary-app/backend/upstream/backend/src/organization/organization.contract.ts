import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';

export const organizationId = /^[A-Za-z0-9_-]{1,128}$/;
export const organizationAdministratorProfile = (identity: unknown) => identity === 'organization';
const periods = [7, 30, 90] as const;
const sources = ['all', 'membership', 'workspace', 'billing', 'curriculum'] as const;
export const organizationRoles = ['OWNER', 'ADMIN', 'MEMBER', 'GUEST'] as const;
export type OrganizationRole = typeof organizationRoles[number];
export type AuditPosition = {
  period: typeof periods[number];
  source: typeof sources[number];
  cursor: string | null;
  eventId: string | null;
};
export const initialAuditPosition: AuditPosition = { period: 30, source: 'all', cursor: null, eventId: null };
export type AuditBoundary = { at: string; id: string };
type AuditCursor = { asOf: string; boundary: AuditBoundary | null; direction: 'first' | 'older' | 'newer' };
const cursorPattern = /^[A-Za-z0-9_-]{1,512}\.[a-f0-9]{64}$/;
const invalid = () => new BadRequestException('Choose a valid organization filter.');
export const changedAudit = () => new ConflictException('Refresh the audit to reopen the selected filters.');
const iso = (value: unknown): value is string => typeof value === 'string' && value.length === 24 &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;

function object(input: unknown, fields: string[]) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !fields.includes(key))) throw invalid();
  return input as Record<string, unknown>;
}

function position(input: unknown, wire: boolean): AuditPosition {
  const value = object(input, ['period', 'source', 'cursor', 'eventId']);
  const period = periods.find(candidate => (wire ? String(candidate) : candidate) === value.period);
  const source = sources.find(candidate => candidate === value.source);
  const cursor = value.cursor ?? null, eventId = value.eventId ?? null;
  if (!period || !source || cursor !== null && (typeof cursor !== 'string' || !cursorPattern.test(cursor)) ||
      eventId !== null && (typeof eventId !== 'string' || !organizationId.test(eventId))) throw invalid();
  return { period, source, cursor: cursor as string | null, eventId: eventId as string | null };
}

export function auditQuery(input: unknown) {
  return input && Object.keys(input).length ? position(input, true) : null;
}

export function positionCommand(input: unknown) {
  const value = object(input, ['version', 'commandId', 'expectedRevision', 'position']);
  const { version, commandId, expectedRevision } = value;
  if (version !== 1 || typeof commandId !== 'string' || !/^[A-Za-z0-9_-]{16,100}$/.test(commandId) ||
      typeof expectedRevision !== 'number' || !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 0 || expectedRevision > 2147483646) throw invalid();
  return { commandId, expectedRevision, position: position(value.position, false) };
}

export function peopleQuery(input: unknown) {
  const value = object(input ?? {}, ['role', 'after']);
  const role = value.role ?? 'all', after = value.after ?? null;
  if (role !== 'all' && !organizationRoles.some(candidate => candidate === role) ||
      after !== null && (typeof after !== 'string' || !organizationId.test(after))) throw invalid();
  return { role: role as OrganizationRole | 'all', after: after as string | null };
}

export function memberRevocation(membershipId: string, body: unknown) {
  const { version, commandId, expectedMembershipRevision, confirmed } =
    object(body, ['version', 'commandId', 'expectedMembershipRevision', 'confirmed']);
  if (!organizationId.test(membershipId) || version !== 1 || confirmed !== true ||
      typeof commandId !== 'string' || !/^[A-Za-z0-9_-]{16,100}$/.test(commandId) ||
      typeof expectedMembershipRevision !== 'string' || !/^[a-f0-9]{64}$/.test(expectedMembershipRevision)) {
    throw new BadRequestException('Confirm the current workspace membership before removing access.');
  }
  return { membershipId, commandId, expectedMembershipRevision };
}

export class OrganizationAuditCursor {
  constructor(private readonly secret: string, private readonly scope: readonly string[], private readonly position: AuditPosition) {
    if (secret.length < 32) throw Error('Organization cursor identity is unavailable.');
  }

  private signature(payload: string) {
    return createHmac('sha256', this.secret)
      .update(JSON.stringify(['organization-audit-v1', this.scope, this.position.period, this.position.source, payload]))
      .digest('hex');
  }

  sign(value: AuditCursor) {
    const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
    return payload + '.' + this.signature(payload);
  }

  read(value: string, now: Date): AuditCursor {
    try {
      if (!cursorPattern.test(value)) throw Error();
      const [payload, proof] = value.split('.');
      if (!timingSafeEqual(Buffer.from(proof), Buffer.from(this.signature(payload)))) throw Error();
      const cursor = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as AuditCursor;
      const stamp = Date.parse(cursor.asOf);
      if (!iso(cursor.asOf) || !['first', 'older', 'newer'].includes(cursor.direction) ||
          stamp > now.getTime() || now.getTime() - stamp >= 7 * 86400000) throw Error();
      const boundary = cursor.boundary;
      if (cursor.direction === 'first' ? boundary !== null :
          !boundary || !iso(boundary.at) || !organizationId.test(boundary.id) || boundary.at > cursor.asOf ||
          Date.parse(boundary.at) < stamp - this.position.period * 86400000) throw Error();
      return cursor;
    } catch {
      throw changedAudit();
    }
  }
}

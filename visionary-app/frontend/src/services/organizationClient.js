import { createAuthTransport } from '../api/firebase/authTransport.js';

const transport = createAuthTransport({ basePath: '/api' });
const identifier = /^[a-zA-Z0-9_-]{1,128}$/;
const cursorToken = /^[a-zA-Z0-9_-]{1,512}\.[a-f0-9]{64}$/;
export const auditSources = ['all', 'membership', 'workspace', 'billing', 'curriculum'];
export const auditPeriods = [7, 30, 90];
export const organizationRoles = ['OWNER', 'ADMIN', 'MEMBER', 'GUEST'];
export const firstAuditPosition = { period: 30, source: 'all', cursor: null, eventId: null };
export const auditActions = {
  'workspace.create': 'Workspace created', 'institution.approved': 'Institution approved', 'institution.revoked': 'Institution approval revoked',
  'invitation.issued': 'Invitation issued', 'invitation.accepted': 'Invitation accepted', 'invitation.accept': 'Invitation accepted',
  'organization.seats.submitted': 'Seat request submitted', 'organization.seats.withdrawn': 'Seat request withdrawn',
  'organization.seats.transferred': 'Earlier seat request moved',
  'organization.cohort.created': 'Cohort created', 'organization.cohort.updated': 'Cohort updated.',
  'organization.cohort.archived': 'Cohort archived', 'organization.cohort.restored': 'Cohort restored',
  'organization.cohort.member_added': 'Member added to cohort', 'organization.cohort.member_removed': 'Member removed from cohort',
  'organization.curriculum.assigned': 'Curriculum assigned', 'organization.curriculum.withdrawn': 'Curriculum assignment withdrawn',
  'organization.analytics.captured': 'Analytics snapshot captured',
  'organization.report_export.requested': 'Report export queued',
  'organization.report_export.ready': 'Report export ready',
  'organization.report_export.failed': 'Report export failed',
  'organization.report_export.download_authorized': 'Report download authorized',
  'invitation.revoked': 'Invitation revoked', 'invitation.expired': 'Invitation expired', 'workspace.membership.left': 'Member left',
  'workspace.membership.revoked': 'Workspace access removed',
};

const malformed = () => Object.assign(new Error('Organization records could not be confirmed.'), { status: 503 });
const id = value => typeof value === 'string' && identifier.test(value);
const optional = (value, valid) => value === null || valid(value);
const iso = value => typeof value === 'string' && value.length === 24 && Number.isFinite(Date.parse(value));
const text = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
const cursor = value => typeof value === 'string' && cursorToken.test(value);
const membershipRevision = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const revision = value => Number.isInteger(value) && value >= 0 && value <= 2147483647;

export function auditSelection(params) {
  if (!['period', 'source', 'cursor', 'eventId'].some(key => params.has(key))) return null;
  const requested = Number(params.get('period'));
  const source = params.get('source');
  const page = params.get('cursor'), eventId = params.get('eventId');
  return { period: auditPeriods.includes(requested) ? requested : 30,
    source: auditSources.includes(source) ? source : 'all', cursor: cursor(page) ? page : null, eventId: id(eventId) ? eventId : null };
}

export function peopleSelection(params) {
  const role = params.get('role'), after = params.get('after');
  return { role: organizationRoles.includes(role) ? role : 'all', after: id(after) ? after : null };
}

const search = value => new URLSearchParams(Object.entries(value).filter(([, entry]) => entry !== null)).toString();
export const orgAuditURL = view => '/dashboard/audit?' + search(view);
export const orgPeopleURL = view => '/dashboard/people?' + search(view);
export const orgPeopleKey = (uid, workspace, view) => ['account', uid, 'organization', workspace, 'people', view.role, view.after];
export const orgAuditPages = (uid, workspace) => ['account', uid, 'organization', workspace, 'audit'];
export const orgAuditKey = (uid, workspace, view) => [...orgAuditPages(uid, workspace),
  view?.period ?? null, view?.source ?? null, view?.cursor ?? null, view?.eventId ?? null];

function auditRow(row) {
  return id(row?.id) && row.source !== 'all' && auditSources.includes(row.source) && Object.hasOwn(auditActions, row.operation) &&
    ['SUCCESS', 'FAILED', 'DENIED'].includes(row.outcome) &&
    ['you', 'owner', 'member', 'reviewer', 'system', 'former'].includes(row.actorKind) &&
    optional(row.actorName, name => text(name, 120)) && ['invitation', 'workspace', 'institutionApproval', 'membership', 'billingSeatRequest', 'organizationCohort', 'organizationCurriculum', 'organizationAnalytics', 'organizationReportExport'].includes(row.target) &&
    optional(row.reference, id) && iso(row.at);
}

export function organizationClient(uid, workspaceId, currentAccount, request = transport) {
  const prefix = '/workspaces/' + encodeURIComponent(workspaceId) + '/organization';
  const guard = () => {
    if (!uid || !id(workspaceId) || currentAccount() !== uid) throw Object.assign(new Error('The account changed.'), { status: 409 });
  };
  async function send(path, signal, body) {
    guard();
    const reply = await request(prefix + path, { accountId: uid, beforeSend: guard, signal,
      ...(body && { method: 'POST', body }) });
    guard();
    if (reply?.version !== 1 || reply.uid !== uid || reply.workspaceId !== workspaceId) throw malformed();
    return reply;
  }
  return {
    async people(view, signal) {
      const result = await send('/people?' + search(view), signal);
      if (!text(result.workspaceName, 180) || result.role !== view.role || result.after !== view.after ||
          !optional(result.nextCursor, id) || result.nextCursor === view.after && result.nextCursor !== null ||
          !Array.isArray(result.entries) || result.entries.length > 20 ||
          result.entries.some(row => !id(row?.id) || !optional(row.name, name => text(name, 120)) ||
            !organizationRoles.includes(row.role) || typeof row.currentAccount !== 'boolean' || !iso(row.joinedAt) ||
            row.membershipRevision !== undefined && (row.currentAccount || row.role === 'OWNER' ||
              !membershipRevision(row.membershipRevision)))) throw malformed();
      return result;
    },
    async revokeMember(member, commandId, signal) {
      if (!id(member?.id) || !membershipRevision(member.membershipRevision)) throw malformed();
      const result = await send('/people/' + encodeURIComponent(member.id) + '/revoke', signal,
        { version: 1, commandId, expectedMembershipRevision: member.membershipRevision, confirmed: true });
      if (result.commandId !== commandId || result.membershipId !== member.id ||
          result.membershipRevision !== member.membershipRevision || result.state !== 'revoked' ||
          typeof result.replayed !== 'boolean') throw malformed();
      return result;
    },
    async audit(view, signal) {
      const result = await send('/audit' + (view ? '?' + search(view) : ''), signal);
      const position = result.position;
      if (!text(result.workspaceName, 180) || !revision(result.revision) || !auditPeriods.includes(position?.period) ||
          !auditSources.includes(position.source) || !optional(position.cursor, cursor) || !optional(position.eventId, id) ||
          view && (position.period !== view.period || position.source !== view.source || position.cursor !== view.cursor) ||
          typeof result.pageExpired !== 'boolean' || !iso(result.asOf) || !iso(result.from) || result.from >= result.asOf ||
          !optional(result.older, cursor) || !optional(result.newer, cursor) ||
          !Array.isArray(result.entries) || result.entries.length > 20 || result.entries.some(row => !auditRow(row))) throw malformed();
      return result;
    },
    async save(command, signal) {
      const result = await send('/audit/position', signal, { version: 1, ...command });
      if (result.commandId !== command.commandId || result.revision !== command.expectedRevision + 1 ||
          typeof result.replayed !== 'boolean') throw malformed();
      return result;
    },
  };
}

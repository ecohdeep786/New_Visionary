import { createAuthTransport } from '../api/firebase/authTransport.js';

const transport = createAuthTransport({ basePath: '/api' });
const id = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const timestamp = value => typeof value === 'string' && value.length === 24 && Number.isFinite(Date.parse(value));
const roles = ['MEMBER', 'ADMIN'];
const malformed = () => Object.assign(new Error('Invitation records could not be confirmed.'), { status: 503 });
export const invitationEmailValid = value =>
  typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
export function invitationCursor(params) {
  const after = params.get('inviteAfter');
  return id(after) ? after : null;
}
export const organizationInvitationsKey = (uid, workspaceId, after) =>
  ['account', uid, 'organization', workspaceId, 'invitations', after];

export function organizationInvitations(uid, workspaceId, currentAccount, request = transport) {
  const prefix = '/account/invitations';
  const guard = () => {
    if (!uid || !id(workspaceId) || currentAccount() !== uid) {
      throw Object.assign(new Error('The signed-in account changed.'), { status: 409 });
    }
  };

  async function send(path, signal, body) {
    guard();
    try {
      return await request(prefix + path, { accountId: uid, beforeSend: guard, signal,
        ...(body && { method: 'POST', body: { workspaceId, ...body } }) });
    } finally {
      // A conflict can reveal a pending invitation on the previous account.
      guard();
    }
  }

  return {
    async page(after, signal) {
      const params = new URLSearchParams({ workspaceId, ...(after && { after }) });
      const page = await send('?' + params, signal);
      if (page?.version !== 1 || page.uid !== uid || page.workspaceId !== workspaceId || page.after !== after ||
          page.next !== null && (!id(page.next) || page.next === after) ||
          !Array.isArray(page.entries) || page.entries.length > 20 ||
          page.entries.some(row => !id(row?.id) || !invitationEmailValid(row.email) ||
            !roles.includes(row.role) || !timestamp(row.expiresAt))) throw malformed();
      return page;
    },
    async issue(email, role, signal) {
      if (!invitationEmailValid(email) || !roles.includes(role)) throw malformed();
      const result = await send('/issue', signal, { email, role });
      if (!id(result?.invitationId) || !/^[A-Za-z0-9_-]{43}$/.test(result?.token) || !timestamp(result?.expiresAt)) throw malformed();
      return result;
    },
    async pending(email, signal) {
      if (!invitationEmailValid(email)) throw malformed();
      const result = await send('/pending', signal, { email });
      if (!result || result.invitationId !== null && !id(result.invitationId)) throw malformed();
      return result.invitationId;
    },
    async revoke(invitationId, signal) {
      if (!id(invitationId)) throw malformed();
      const result = await send('/revoke', signal, { invitationId });
      if (result?.invitationId !== invitationId || result.status !== 'revoked' || !timestamp(result.revokedAt)) throw malformed();
      return result;
    },
  };
}

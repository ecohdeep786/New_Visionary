import { createAuthTransport } from '../api/firebase/authTransport.js';
import { settingsReceipt, verifiedAccountSettings, verifiedWorkspaceSettings } from './settingsPreferences.js';

const workspaceId = /^[A-Za-z0-9_-]{1,128}$/;
const request = createAuthTransport({ basePath: '/api' });
const roles = ['OWNER', 'ADMIN', 'MEMBER', 'GUEST'];

// Follow the server cursor to exhaustion. Reject cycles instead of publishing
// an incomplete workspace list as the account's confirmed memberships.
export async function* workspacePages(list, accountId) {
  const seen = new Set();
  let cursor = null;
  do {
    const page = await list(accountId, cursor);
    if (page.next && seen.has(page.next)) throw new Error('Workspace records could not be confirmed.');
    yield page;
    cursor = page.next;
    if (cursor) seen.add(cursor);
  } while (cursor);
}

export function createConnectedWorkspaces(getAccountId, transport = request) {
  async function call(accountId, path, options) {
    const check = () => {
      if (!accountId || getAccountId() !== accountId) {
        throw Object.assign(new Error('Your signed-in account changed.'), { status: 401 });
      }
    };
    check();
    const response = await transport(path, { ...options, accountId, beforeSend: check });
    check();
    return response;
  }

  async function list(accountId, after) {
    const params = new URLSearchParams({ limit: '20' });
    if (after) params.set('after', after);
    const page = await call(accountId, '/overview/workspaces?' + params);
    const next = page?.nextCursor?.value;
    if (!Array.isArray(page?.items) || page.items.length > 20 ||
      typeof page.hasMore !== 'boolean' || (page.hasMore
        ? typeof next !== 'string' || !workspaceId.test(next) || next === after
        : page.nextCursor !== null) ||
      page.items.some(row => typeof row?.id !== 'string' || !workspaceId.test(row.id) ||
        typeof row.name !== 'string' || !row.name.trim() || typeof row.isPersonal !== 'boolean' || !roles.includes(row.role)) ||
      new Set(page.items.map(row => row.id)).size !== page.items.length) {
      throw new Error('Workspace records could not be confirmed.');
    }
    return {
      next: page.hasMore ? next : null,
      items: page.items.map(({ id, name, isPersonal, role, canLeave, membershipRevision }) => ({
        id, name, isPersonal, role,
        ...(canLeave === true && !isPersonal && role !== 'OWNER' && typeof membershipRevision === 'string' && /^[a-f0-9]{64}$/.test(membershipRevision)
          ? { canLeave: true, membershipRevision } : {}),
      })),
    };
  }

  async function find(accountId, id, { personal = false } = {}) {
    for await (const { items } of workspacePages(list, accountId)) {
      const match = items.find(row => row.id === id && (!personal || row.isPersonal && row.role === 'OWNER'));
      if (match) return match;
    }
    return null;
  }

  return {
    list,
    find,

    async preferences(accountId, signal) {
      const result = await call(accountId, '/account/preferences', { signal });
      if (result?.version !== 1 || result.uid !== accountId || !Number.isSafeInteger(result.revision) ||
          result.revision < 0 || result.revision > 2147483647 || (result.lastWorkspaceId !== null &&
          (typeof result.lastWorkspaceId !== 'string' || !workspaceId.test(result.lastWorkspaceId)))) {
        throw new Error('Your saved workspace could not be confirmed.');
      }
      return { lastWorkspaceId: result.lastWorkspaceId, revision: result.revision,
        ...(result.settings !== undefined && { settings: verifiedAccountSettings(result.settings) }) };
    },

    async saveSelection(accountId, command) {
      const result = await call(accountId, '/account/preferences', { method: 'PATCH', body: command });
      if (result?.version !== 1 || result.uid !== accountId || result.commandId !== command.commandId ||
          result.lastWorkspaceId !== command.payload.lastWorkspaceId || typeof result.replayed !== 'boolean' ||
          result.revision !== command.expectedRevision + 1) throw new Error('Your workspace selection could not be confirmed.');
      return result.revision;
    },

    async saveAccountSettings(accountId, command) {
      const result = await call(accountId, '/account/preferences', { method: 'PATCH', body: command });
      return settingsReceipt(result, accountId, command, undefined);
    },

    async workspaceSettings(accountId, id, signal) {
      if (!workspaceId.test(id)) throw Error('Invalid workspace.');
      return verifiedWorkspaceSettings(await call(accountId, '/workspaces/' + id + '/preferences', { signal }), accountId, id);
    },

    async saveWorkspaceSettings(accountId, id, command) {
      if (!workspaceId.test(id)) throw Error('Invalid workspace.');
      const result = await call(accountId, '/workspaces/' + id + '/preferences', { method: 'PATCH', body: command });
      return settingsReceipt(result, accountId, command, id);
    },

    async invitationAvailable(accountId) {
      const profile = await call(accountId, '/auth/me?passive=1&workspaceFeatures=1');
      if (profile?.id !== accountId) throw Object.assign(new Error('Your signed-in account changed.'), { status: 401 });
      return profile.workspace_features?.accept_invitation === true;
    },

    async acceptInvitation(accountId, token) {
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Enter a valid invitation code.');
      const result = await call(accountId, '/account/invitations/accept', {
        method: 'POST', body: { token },
      });
      if (typeof result?.workspaceId !== 'string' || !workspaceId.test(result.workspaceId) ||
        typeof result.invitationId !== 'string' || !workspaceId.test(result.invitationId) ||
        typeof result.replay !== 'boolean' || !roles.includes(result.role)) {
        throw new Error('The invitation outcome could not be confirmed.');
      }
      return result.workspaceId;
    },

    async leave(accountId, command) {
      const { commandId, workspaceId: id, expectedMembershipRevision } = command;
      const receipt = await call(accountId, '/account/workspaces/leave', { method: 'POST',
        body: { commandId, workspaceId: id, expectedMembershipRevision } });
      if (receipt?.state !== 'left' || receipt.commandId !== commandId || receipt.workspaceId !== id ||
        receipt.membershipRevision !== expectedMembershipRevision || typeof receipt.replay !== 'boolean') {
        throw new Error('Workspace membership could not be confirmed.');
      }
    },

    async provision(accountId, commandId) {
      const receipt = await call(accountId, '/account/workspace/provision', {
        method: 'POST',
        body: { commandId, payload: { source: 'manual' } },
      });
      if (typeof receipt?.personalWorkspaceId !== 'string' || !workspaceId.test(receipt.personalWorkspaceId)) {
        throw new Error('Workspace setup could not be confirmed.');
      }
      return receipt.personalWorkspaceId;
    },
  };
}

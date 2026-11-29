import { createAuthTransport } from '../api/firebase/authTransport.js';

import { firebaseConfigFromEnvironment, firebaseEmulatorFromEnvironment } from '../api/firebase/config.js';

// The registered invitation service currently runs only with emulator identity.
// This controls form visibility. The server decides every grant.
export function invitationEntryAvailable(environment) {
  if (!environment.VITE_FIREBASE_AUTH_EMULATOR_URL) return false;
  try {
    return Boolean(firebaseEmulatorFromEnvironment(environment, firebaseConfigFromEnvironment(environment)));
  } catch {
    return false;
  }
}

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
    yield page.items;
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
      items: page.items.map(({ id, name, isPersonal, role }) => ({ id, name, isPersonal, role })),
    };
  }

  async function find(accountId, id, { personal = false } = {}) {
    for await (const items of workspacePages(list, accountId)) {
      const match = items.find(row => row.id === id && (!personal || row.isPersonal && row.role === 'OWNER'));
      if (match) return match;
    }
    return null;
  }

  return {
    list,
    find,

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

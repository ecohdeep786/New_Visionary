import assert from 'node:assert/strict';
import test from 'node:test';
import { createConnectedWorkspaces } from '../src/services/connectedWorkspaces.js';

test('invitation entry requires an explicit server capability for this account', async () => {
  let profile = { id: 'reader' };
  const service = createConnectedWorkspaces(() => 'reader', async path => {
    assert.equal(path, '/auth/me?passive=1&workspaceFeatures=1');
    return profile;
  });
  assert.deepEqual(await service.invitationAccess('reader'), { state: 'unavailable' });
  profile.workspace_features = { accept_invitation: 'true' };
  assert.deepEqual(await service.invitationAccess('reader'), { state: 'unavailable' });
  profile.workspace_features.accept_invitation = true;
  assert.deepEqual(await service.invitationAccess('reader'), { state: 'available' });
  profile.id = 'other';
  await assert.rejects(service.invitationAccess('reader'), error => error.status === 401);
});

test('an invitation receipt cannot be used after the signed-in account changes', async () => {
  let account = 'first-account';
  const service = createConnectedWorkspaces(() => account, async () => {
    account = 'second-account';
    return { invitationId: 'i1', workspaceId: 'w1', role: 'MEMBER', replay: false };
  });
  await assert.rejects(service.acceptInvitation(account, 'A'.repeat(43)), error => error.status === 401);
});

test('a malformed invitation never submits a request', async () => {
  let requests = 0;
  const service = createConnectedWorkspaces(() => 'first-account', async () => { requests++; });
  await assert.rejects(service.acceptInvitation('first-account', 'short'), /valid invitation code/);
  assert.equal(requests, 0);
});

test('leave accepts only a receipt for the requested grant and signed-in account', async () => {
  const command = { commandId: 'one', workspaceId: 'w', expectedMembershipRevision: 'a'.repeat(64) };
  const receipt = { commandId: 'one', workspaceId: 'w', membershipRevision: command.expectedMembershipRevision, state: 'left', replay: false };
  let account = 'member';
  let response = receipt;
  const api = createConnectedWorkspaces(() => account, async (path, options) => {
    assert.equal(path, '/account/workspaces/leave');
    assert.deepEqual(options.body, command);
    return response;
  });
  await api.leave(account, command);
  for (const invalid of [{ workspaceId: 'other' }, { commandId: 'old' }, { membershipRevision: 'old' }, { replay: 'yes' }]) {
    response = { ...receipt, ...invalid };
    await assert.rejects(api.leave(account, command), /could not be confirmed/);
  }
  const switched = createConnectedWorkspaces(() => account, async () => { account = 'other'; return receipt; });
  await assert.rejects(switched.leave('member', command), e => e.status === 401);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { createConnectedWorkspaces, invitationEntryAvailable } from '../src/services/connectedWorkspaces.js';

const realm = {
  VITE_FIREBASE_PROJECT_ID: 'demo-workspaces',
  VITE_FIREBASE_AUTH_DOMAIN: 'demo-workspaces.firebaseapp.com',
  VITE_FIREBASE_APP_ID: '1:123:web:abc',
  VITE_FIREBASE_API_KEY: 'local-example-key',
  VITE_FIREBASE_EMULATOR_TEST_ENABLED: 'true',
  VITE_FIREBASE_AUTH_EMULATOR_URL: 'http://127.0.0.1:9099',
};

test('invitation entry requires the configured local identity realm', () => {
  assert.equal(invitationEntryAvailable(realm), true);
  assert.equal(invitationEntryAvailable({}), false);
  assert.equal(invitationEntryAvailable({ ...realm, VITE_FIREBASE_EMULATOR_TEST_ENABLED: 'false' }), false);
  assert.equal(invitationEntryAvailable({ ...realm, VITE_FIREBASE_PROJECT_ID: 'workspaces-live' }), false);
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

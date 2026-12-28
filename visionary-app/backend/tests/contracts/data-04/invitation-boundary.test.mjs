import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const req = createRequire(new URL('../../../upstream/backend/package.json', import.meta.url));
const { InvitationService } = req('./dist/src/invitations/invitation.service.js');

test('KAN-39 keeps raw invitation tokens out of storage and requires a verified identity on acceptance', async () => {
  const now = new Date('2026-12-28T00:00:00Z');
  let stored;
  const accepted = [];
  const service = new InvitationService({
    issue: async row => { stored = row; return row; },
    accept: async (...args) => accepted.push(args),
  }, () => now);
  const invitation = { email: 'Student@example.org', role: 'MEMBER' };
  await assert.rejects(service.invite('owner', 'class', { ...invitation, role: 'OWNER' }), { code: 'invalid_command' });
  await assert.rejects(service.invite('owner', 'class', { ...invitation, uid: 'other' }), { code: 'invalid_command' });
  assert.equal(stored, undefined);
  const { token } = await service.invite('owner', 'class', invitation);
  assert.ok(stored.tokenHash);
  assert.equal(JSON.stringify(stored).includes(token), false);
  await assert.rejects(service.accept('student', token, ''), { code: 'unauthorized' });
  assert.deepEqual(accepted, []);
  await service.accept('student', token, invitation.email);
  assert.deepEqual(accepted, [['student', stored.tokenHash, 'student@example.org', now]]);
});

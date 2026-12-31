import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pairedPath, pairedRequest } from '../scripts/worktree-postgres.mjs';

test('hosted account and billing routes stay separate from database-backed operations', () => {
  for (const path of ['/auth/me','/auth/csrf','/auth/session','/auth/methods','/auth/logout',
    '/auth/logout-all','/account/overview','/account/devices','/account/invoices','/account/feedback',
    '/system/intelligence/status','/billing/account','/billing']) {
    assert.equal(pairedPath('/api' + path),false,path);
  }
  for (const path of ['/auth/onboarding','/auth/me/preferences','/billing-copy','/overview/workspaces',
    '/workspaces/current/classes','/account/preferences','/workspaces/current/projects',
    '/workspaces/current/files','/workspaces/current/guide','/account/notifications/summary']) {
    assert.equal(pairedPath('/api' + path),true,path);
  }
});

test('no database request can leave through a missing pipe', () => {
  assert.throws(() => pairedRequest(new URL('https://localhost/api/overview'),{}), /Local API unavailable/);
});

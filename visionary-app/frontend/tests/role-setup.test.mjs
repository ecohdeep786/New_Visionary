import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasOrganizationRole, roleSetup, roleSetupAction } from '../src/lib/roleSetup.js';

const personal = { id: 'personal', isPersonal: true, role: 'OWNER' };
const shared = { id: 'school', isPersonal: false, role: 'ADMIN' };

test('Personal ownership and ordinary shared memberships do not enable administration', () => {
  assert.equal(hasOrganizationRole(personal), false);
  assert.equal(hasOrganizationRole({ ...shared, role: 'MEMBER' }), false);
  assert.equal(hasOrganizationRole({ role: 'OWNER' }), false);
  assert.equal(hasOrganizationRole(shared), true);
  assert.equal(hasOrganizationRole({ ...shared, role: 'OWNER' }), true);
});

test('Family setup opens sharing only from an authorized personal workspace', () => {
  const parent = { identity: 'parent', account_features: { guardian: true } };
  assert.equal(roleSetup(parent, personal, [personal]), 'connect');
  assert.equal(roleSetupAction('connect', 'en').to, '/dashboard/connections');
  assert.equal(roleSetup(parent, shared, [personal, shared]), 'personal');
  assert.equal(roleSetup({ identity: 'parent' }, personal, [personal]), 'sharing');
  assert.equal(roleSetupAction('sharing', 'en').to, '/contact');
});

test('Organization setup distinguishes approved switches, invitations and first contact', () => {
  const org = { identity: 'organization', account_features: { organization: true, institution_invitations: true } };
  assert.equal(roleSetup(org, personal, [personal, shared]), 'switch');
  assert.equal(roleSetup(org, personal, [personal, { ...shared, role: 'MEMBER' }]), 'join');
  assert.equal(roleSetup(org, shared, [personal, shared]), 'access');
  assert.equal(roleSetup({ identity: 'organization' }, personal, [personal]), 'request');
  for (const locale of ['en', 'hi', 'bn']) {
    assert.equal(roleSetupAction('join', locale).to, '/dashboard/workspaces?invitation=1');
    assert.equal(roleSetupAction('request', locale).to, '/contact#organization-enquiries');
    for (const key of ['connect', 'personal', 'sharing', 'switch', 'join', 'request', 'access']) {
      const option = roleSetupAction(key, locale);
      assert.ok(option.title && option.label && option.detail && option.to);
      if (locale !== 'en') assert.notEqual(option.title, roleSetupAction(key, 'en').title);
    }
  }
});

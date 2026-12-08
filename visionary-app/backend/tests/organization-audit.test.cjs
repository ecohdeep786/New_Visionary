const assert = require('node:assert/strict');
const { test } = require('node:test');
const { OrganizationAuditCursor, auditQuery, peopleQuery, positionCommand } =
  require('../upstream/backend/dist/src/organization/organization.contract.js');

const key = 'fixture-only-organization-cursor-authentication';
const uid = ['example-owner', 'example-workspace', 'example-membership', 'example-approval'];
const selected = { period: 7, source: 'membership', cursor: null, eventId: null };
const asOf = '2026-12-08T12:30:00.000Z';
const status = code => error => error.getStatus?.() === code;

test('the initial page and subsequent keyset pages bind to the current approval and saved filters', () => {
  const cursors = new OrganizationAuditCursor(key, uid, selected);
  const recent = { asOf, direction: 'first', boundary: null };
  const older = { asOf, direction: 'older', boundary: { at: '2026-12-08T11:00:00.000Z', id: 'audit-123' } };
  const now = new Date('2026-12-09T13:00:00.000Z');
  for (const value of [recent, older]) {
    const token = cursors.sign(value);
    assert.deepEqual(cursors.read(token, now), value);
    assert.throws(() => cursors.read(token.slice(0, -1) + (token.endsWith('a') ? 'b' : 'a'), now), status(409));
    assert.throws(() => new OrganizationAuditCursor(key, [...uid.slice(0, 3), 'later-approval'], selected).read(token, now), status(409));
    assert.throws(() => new OrganizationAuditCursor(key, uid, { ...selected, source: 'workspace' }).read(token, now), status(409));
    assert.throws(() => cursors.read(token, new Date('2026-12-15T12:30:00.000Z')), status(409));
  }
});

test('organization selectors and position commands validate calendar and scope inputs', () => {
  assert.equal(auditQuery({}), null);
  assert.deepEqual(auditQuery({ period: '7', source: 'membership' }), selected);
  assert.deepEqual(peopleQuery({ role: 'ADMIN' }), { role: 'ADMIN', after: null });
  for (const query of [{ period: '180', source: 'all' }, { period: '7', source: 'private' },
    { period: '7', source: 'all', workspaceId: 'foreign' }]) assert.throws(() => auditQuery(query), status(400));
  const change = { version: 1, commandId: 'fixture-command-1', expectedRevision: 0, position: selected };
  assert.equal(positionCommand(change).commandId, change.commandId);
  assert.throws(() => positionCommand({ ...change, expectedRevision: -1 }), status(400));
  assert.throws(() => positionCommand({ ...change, position: { ...selected, eventId: 'foreign/example' } }), status(400));
  assert.throws(() => peopleQuery({ role: 'BILLING_ADMIN' }), status(400));
});

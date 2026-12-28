const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { firstNotificationView, organizationNotificationCommand, organizationNotificationsQuery } =
  require('../upstream/backend/dist/src/organization/organization-notifications.contract.js');
const invalid = error => error.getStatus?.() === 400;
const base = { version: 1, commandId: randomUUID() };

test('organization notification reads are bounded by opaque event references', () => {
  const eventId = randomUUID();
  assert.deepEqual(organizationNotificationCommand({ ...base, action: 'read', eventId }),
    { commandId: base.commandId, action: 'read', eventId });
  assert.equal(organizationNotificationCommand({ ...base, action: 'read-all', through: eventId }).through, eventId);
  for (const body of [{ ...base, action: 'read-all' }, { ...base, action: 'read', eventId: '../billing' },
    { ...base, action: 'read', eventId, workspaceId: 'another-workspace' }]) {
    assert.throws(() => organizationNotificationCommand(body), invalid);
  }
});

test('one organization resume command can open a specific event and save the list position', () => {
  const selectedId = randomUUID();
  const position = { ...firstNotificationView, filter: 'unread', selectedId, scrollTop: 320 };
  const command = { ...base, action: 'open', expectedRevision: 2, position };
  assert.deepEqual(organizationNotificationCommand(command).position, position);
  assert.equal(organizationNotificationsQuery({ selectedId }).selectedId, selectedId);
  assert.equal(organizationNotificationsQuery({}), null);
  assert.throws(() => organizationNotificationCommand({ ...command, position: firstNotificationView }), invalid);
  assert.throws(() => organizationNotificationCommand({ ...command, expectedRevision: -1 }), invalid);
  assert.throws(() => organizationNotificationsQuery({ selectedId, scrollTop: 10000 }), invalid);
});

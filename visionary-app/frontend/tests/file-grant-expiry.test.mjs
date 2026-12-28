import assert from 'node:assert/strict';
import test from 'node:test';
import { grantInstant, grantTimeLabel, grantTimeLimits, localGrantTime, suggestedGrantTime } from '../src/lib/fileGrantExpiry.js';
import { workspaceFilesCopy } from '../src/lib/workspaceFilesCopy.js';
import { createWorkspaceFilesClient } from '../src/services/workspaceFilesClient.js';

const original = crypto.randomUUID();
const expiresAt = '2027-02-01T14:30:00.000Z';
const row = {
  id: crypto.randomUUID(), sourceItemId: original, inherited: false, viaLink: false,
  active: true, recipientEmail: 'school@example.test', capability: 'viewer', expiresAt,
};
const make = request => createWorkspaceFilesClient({ workspaceId: 'class', getAccountId: () => 'teacher', request });
const receipt = (...shares) => ({ itemId: original, shares, requests: [] });

test('File dates use the local zone and only an explicit removal means permanent access', () => {
  const now = Date.parse('2027-01-01T00:00:00.000Z');
  assert.equal(grantInstant(localGrantTime(expiresAt), now), expiresAt);
  assert.equal(grantInstant(null, now), null);
  for (const invalid of [undefined, '', 'soon', '2027-02-29T09:00', '2027-02-01', localGrantTime(now), localGrantTime(now + 366 * 86400000)]) {
    assert.equal(grantInstant(invalid, now), undefined);
  }
  assert.equal(grantInstant(suggestedGrantTime(now), now), '2027-01-08T00:00:00.000Z');
  assert.equal(grantInstant(grantTimeLimits(now).max, now), '2028-01-01T00:00:00.000Z');
  assert.ok(grantTimeLabel(expiresAt, 'hi-IN'));
});

test('File dates reject a skipped daylight-saving hour instead of moving the user’s deadline', () => {
  const initial = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    const now = Date.parse('2027-03-10T12:00:00.000Z');
    assert.equal(grantInstant('2027-03-14T02:30', now), undefined);
    assert.equal(grantInstant('2027-03-14T03:30', now), '2027-03-14T07:30:00.000Z');
  } finally {
    if (initial === undefined) delete process.env.TZ;
    else process.env.TZ = initial;
  }
});

test('File shares send an absolute deadline with a direct grant or an entire reviewed list', async () => {
  const calls = [];
  const other = { ...row, id: crypto.randomUUID(), recipientEmail: 'second@example.test' };
  const client = make((path, { body, signal }) => {
    calls.push({ path, body, signal });
    return receipt(row, other);
  });
  const { signal } = new AbortController();
  await client.addShare(original, row.recipientEmail, row.capability, signal, expiresAt);
  assert.equal(calls[0].path, '/workspaces/class/files/items/' + original + '/shares');
  assert.equal(calls[0].signal, signal);
  assert.equal(calls[0].body.expiresAt, expiresAt);
  const plan = { commandId: crypto.randomUUID(), emails: [row.recipientEmail, other.recipientEmail], capability: 'viewer', expiresAt };
  await client.addShares(original, plan, signal);
  assert.deepEqual(calls[1].body, { version: 1, ...plan });
  const wrong = make(() => receipt({ ...row, expiresAt: null }, other));
  await assert.rejects(wrong.addShares(original, plan), { code: 'command_conflict' });
  await assert.rejects(wrong.addShare(original, row.recipientEmail, row.capability, signal, expiresAt), { code: 'share_changed' });
});

test('File expiry changes target the exact original grant and protect both the deadline and role', async () => {
  const writes = [];
  const client = make((_path, { body }) => {
    writes.push(body);
    return receipt({ ...row, expiresAt: body.expiresAt, capability: body.capability });
  });
  await client.changeShare(original, row, { expiresAt: null });
  assert.deepEqual(writes[0], {
    version: 1, commandId: writes[0].commandId, shareId: row.id, expectedCapability: 'viewer',
    expectedExpiresAt: expiresAt, capability: 'viewer', expiresAt: null,
  });
  await client.changeShare(original, row, { capability: 'editor' });
  assert.equal(writes[1].expiresAt, expiresAt);
  for (const delta of [{ inherited: true }, { viaLink: true }, { sourceItemId: crypto.randomUUID() }]) {
    await assert.rejects(client.changeShare(original, { ...row, ...delta }, { expiresAt: null }), /Invalid direct permission/);
  }
  assert.equal(writes.length, 2);
  const stale = make(() => receipt(row));
  await assert.rejects(stale.changeShare(original, row, { expiresAt: null }), { code: 'share_changed' });
});

test('File expiration controls and errors are localized for teachers and students', () => {
  for (const language of ['hi', 'bn']) {
    const t = workspaceFilesCopy(language);
    for (const key of ['Add expiration', 'Remove expiration', 'Direct access expires', 'Renew access',
      'Choose a future time within 365 days.', 'This permission changed. Review the latest access.',
      'Other access through folders or links stays in place.']) assert.notEqual(t(key), key);
    assert.ok(t('Expiration for {email}', { email: row.recipientEmail }).includes(row.recipientEmail));
    assert.ok(t('Other access · {role}', { role: 'viewer' }).includes('viewer'));
  }
});

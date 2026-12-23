import assert from 'node:assert/strict';
import test from 'node:test';
import { fileRecipients, recipientError } from '../src/lib/fileRecipients.js';
import { workspaceFilesCopy } from '../src/lib/workspaceFilesCopy.js';
import { createWorkspaceFilesClient } from '../src/services/workspaceFilesClient.js';

const emails = ['a@example.test', 'b@example.test'];
const id = crypto.randomUUID();
const plan = { emails, capability: 'viewer', commandId: crypto.randomUUID() };
const create = request => createWorkspaceFilesClient({ workspaceId: 'class', getAccountId: () => 'teacher', request });
const active = email => ({ recipientEmail: email, active: true, inherited: false, viaLink: false, sourceItemId: id, capability: 'viewer' });

test('review normalizes complete addresses and preserves a deliberate single-person path', () => {
  assert.deepEqual(fileRecipients(' A@example.test '), { multiple: false, emails: emails.slice(0, 1) });
  for (const join of [', ', ';', '\n']) assert.deepEqual(fileRecipients(emails.join(join)), { multiple: true, emails });
  const roster = Array.from({ length: 20 }, (_, i) => 'learner' + i + '@example.test');
  assert.deepEqual(fileRecipients(roster.join(', ')).emails, roster);
  assert.ok(fileRecipients([...roster, ...emails].join(', ')).error);
});

test('invalid, incomplete or repeated recipients never yield a partial list', () => {
  for (const entry of ['', 'x', 'a@b', 'a@b,.', 'a..a@test.org', 'a@b.c', 'a @b.cc', '<a@test.org>', emails[0] + ',',
    emails.join(',,'), emails[0] + ', ' + emails[0].toUpperCase(), 'q'.repeat(65) + '@a.test']) {
    assert.equal(fileRecipients(entry).emails, undefined, entry);
    assert.ok(fileRecipients(entry).error);
  }
});

test('on a lost response the reviewed command is reused unchanged', async () => {
  const calls = [];
  const client = create(async (path, { body }) => {
    calls.push({ path, body });
    if (calls.length === 1) throw Error('offline');
    return { itemId: id, shares: emails.map(active), requests: [] };
  });
  await assert.rejects(client.addShares(id, plan));
  await client.addShares(id, plan);
  assert.equal(calls[0].path, '/workspaces/class/files/items/' + id + '/shares');
  assert.deepEqual(calls[0].body, { version: 1, ...plan });
  assert.deepEqual(calls[1], calls[0]);
});

test('only matching direct grants on this original confirm a reviewed share', async () => {
  for (const change of [{ inherited: true }, { viaLink: true }, { capability: 'editor' }, { active: false }, { sourceItemId: 'other' }]) {
    const client = create(() => ({ itemId: id, shares: [active(emails[0]), { ...active(emails[1]), ...change }], requests: [] }));
    await assert.rejects(client.addShares(id, plan), { code: 'command_conflict' });
  }
});

test('localized sharing errors disclose no specific missing identity', () => {
  for (const code of ['recipient_unavailable', 'direct_share_exists', 'file_unavailable', 'invalid_recipients', 'command_conflict', 'network']) {
    const text = recipientError(code);
    assert.doesNotMatch(text, /@/);
    for (const language of ['hi', 'bn']) assert.notEqual(workspaceFilesCopy(language)(text), text);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { privateSpaceAvailable, isPersonalSpace, openPersonalSpace } from '../src/lib/messageFormat.js';
import { workspaceAppsCopy } from '../src/lib/workspaceAppsCopy.js';

const titles = ['en', 'hi', 'bn'].map(language => workspaceAppsCopy(language)('Notes to self'));
const self = { uid: 'student', role: 'owner' };
const saved = {
  id: 'my-space', workspaceId: 'student-workspace', createdBy: self.uid,
  kind: 'group', title: titles[0], members: [self],
};
const open = client => openPersonalSpace(client, self.uid, saved.workspaceId, titles[0], titles);

test('personal chat option only appears on a completed empty directory, never a failed or filtered search', () => {
  const ready = { isSuccess: true };
  const show = (q = ready, contacts = [], selected = [], term = '', directoryTerm = '') =>
    privateSpaceAvailable(q, contacts, selected, term, directoryTerm);
  assert.equal(show(), true);
  assert.equal(show({ isSuccess: false }), false);
  assert.equal(show({ ...ready, isFetching: true }), false);
  assert.equal(show({ ...ready, isPlaceholderData: true }), false);
  assert.equal(show(ready, [{ uid: 'teacher' }]), false);
  assert.equal(show(ready, [], [{ uid: 'teacher' }]), false);
  assert.equal(show(ready, [], [], 'teacher'), false);
  assert.equal(show(ready, [], [], '', 'teacher'), false);
});

test('personal chat only creates an owner-only group and reopens the same space across languages', async () => {
  const conversations = [];
  let writes = 0;
  const client = {
    conversations: async () => ({ conversations }),
    createConversation: async payload => {
      writes += 1;
      assert.deepEqual(payload, { kind: 'group', title: 'Notes to self', memberEmails: [] });
      conversations.push(saved);
      return { conversation: saved };
    },
  };
  assert.equal(await open(client), saved.id);
  for (const title of titles) {
    assert.equal(await openPersonalSpace(client, self.uid, saved.workspaceId, title, titles), saved.id);
  }
  assert.equal(writes, 1);
});

test('never open a namesake with a different owner, workspace or membership, even from a creation response', async () => {
  const unsafe = [
    { createdBy: 'other' }, { workspaceId: 'shared' }, { kind: 'direct' },
    { members: [self, { uid: 'teacher' }] }, { members: [] }, { members: [{ ...self, role: 'member' }] },
    { members: [{ uid: 'teacher', role: 'owner' }] },
  ].map(overrides => ({ ...saved, ...overrides }));
  for (const row of unsafe) assert.equal(isPersonalSpace(row, self.uid, saved.workspaceId), false);
  assert.equal(await open({
    conversations: async () => ({ conversations: unsafe }),
    createConversation: async () => ({ conversation: unsafe[3] }),
  }), null);
  await assert.rejects(open({ conversations: async () => { throw Error('offline'); } }), /offline/);
});

test('private Messages actions and guidance are translated for both supported regional languages', () => {
  for (const locale of ['hi', 'bn']) {
    for (const label of ['Notes to self', 'Open notes to self', 'You can only message members of this workspace.',
      'Only you will be in this space.', 'Only you are in this space.', 'Save a message, link or file here.',
      'Chat with people in this workspace or save messages for yourself.',
      'Save links, files and ideas in a space just for you.']) {
      assert.notEqual(workspaceAppsCopy(locale)(label), label);
    }
  }
});

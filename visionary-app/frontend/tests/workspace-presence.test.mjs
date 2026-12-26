import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workspacePeople } from '../src/lib/workspacePresence.js';

test('the current tab owns its cursor and a collaborator appears once at the latest position', () => {
  const you = { uid: 'teacher', connectionId: 'local', displayName: 'Sam', updatedAt: '2026-12-26T11:30:00Z' };
  const tab = { ...you, connectionId: 'second', updatedAt: '2026-12-26T11:40:00Z' };
  const first = { ...you, uid: 'student', connectionId: 'a' };
  const latest = { ...tab, uid: 'student', connectionId: 'b' };
  for (const participants of [[tab, you, first, latest], [you, tab, latest, first]]) {
    assert.deepEqual(workspacePeople({ participants, you }), [you, latest]);
    assert.equal(participants.length, 4);
  }
  const older = [{ connectionId: 'a' }, { connectionId: 'b' }];
  assert.deepEqual(workspacePeople({ participants: older }), older);
});

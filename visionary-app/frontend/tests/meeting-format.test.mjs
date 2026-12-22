import test from 'node:test';
import assert from 'node:assert/strict';
import { canJoinMeeting, meetingChatView, meetingPresence, meetingSelf } from '../src/lib/meetingFormat.js';

test('meeting presence splits participants by state and counts only joined raised hands', () => {
  const participants = [
    { uid: 'h', state: 'joined', handRaised: false },
    { uid: 'a', state: 'joined', handRaised: true },
    { uid: 'b', state: 'waiting', handRaised: true },
    { uid: 'c', state: 'invited', handRaised: false },
    { uid: 'd', state: 'left', handRaised: false },
  ];
  const presence = meetingPresence(participants);
  assert.deepEqual(presence.present.map(p => p.uid), ['h', 'a']);
  assert.deepEqual(presence.waiting.map(p => p.uid), ['b']);
  assert.deepEqual(presence.invited.map(p => p.uid), ['c']);
  assert.deepEqual(presence.left.map(p => p.uid), ['d']);
  assert.deepEqual(presence.raisedHands.map(p => p.uid), ['a']);
  assert.equal(presence.total, 5);
  assert.deepEqual(meetingPresence(null), { present: [], waiting: [], invited: [], left: [], raisedHands: [], total: 0 });
});

test('meeting join gating allows new, invited and left participants but not joined users or ended rooms', () => {
  assert.equal(canJoinMeeting({ status: 'scheduled' }, null), true);
  assert.equal(canJoinMeeting({ status: 'active' }, { state: 'left' }), true);
  assert.equal(canJoinMeeting({ status: 'scheduled' }, { state: 'invited' }), true);
  assert.equal(canJoinMeeting({ status: 'active' }, { state: 'joined' }), false);
  assert.equal(canJoinMeeting({ status: 'active' }, { state: 'waiting' }), false);
  assert.equal(canJoinMeeting({ status: 'ended' }, null), false);
  assert.equal(canJoinMeeting(null, null), false);
});

test('meeting self lookup and chat view stay safe with missing data', () => {
  const meeting = { participants: [{ uid: 'one', state: 'joined' }, { uid: 'two', state: 'waiting' }], messages: [{ id: 'm1', body: 'Hello' }] };
  assert.equal(meetingSelf(meeting, 'two').state, 'waiting');
  assert.equal(meetingSelf(meeting, 'missing'), null);
  assert.equal(meetingSelf(null, 'one'), null);
  assert.deepEqual(meetingChatView(meeting).map(row => row.id), ['m1']);
  assert.deepEqual(meetingChatView({}), []);
  assert.deepEqual(meetingChatView(null), []);
});

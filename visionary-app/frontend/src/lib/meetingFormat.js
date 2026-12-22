// Pure Meetings helpers: presence counts, join gating and room chat access.
export function meetingSelf(meeting, uid) {
  return (meeting?.participants || []).find(person => person?.uid === uid) || null;
}

export function meetingPresence(participants) {
  const list = Array.isArray(participants) ? participants : [];
  const present = list.filter(person => person?.state === 'joined');
  const waiting = list.filter(person => person?.state === 'waiting');
  const invited = list.filter(person => person?.state === 'invited');
  const left = list.filter(person => person?.state === 'left');
  const raisedHands = present.filter(person => person?.handRaised);
  return { present, waiting, invited, left, raisedHands, total: list.length };
}

export function canJoinMeeting(meeting, self) {
  if (!meeting || meeting.status === 'ended') return false;
  return !self || self.state === 'invited' || self.state === 'left';
}

export function meetingChatView(meeting) {
  return Array.isArray(meeting?.messages) ? meeting.messages : [];
}

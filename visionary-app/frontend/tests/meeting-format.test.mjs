import test from 'node:test';
import assert from 'node:assert/strict';
import { workspaceAppsCopy } from '../src/lib/workspaceAppsCopy.js';
import {
  DEFAULT_MEETING_SETTINGS, MEETING_CAPTIONS_LANGUAGES, MEETING_LAYOUT_LABEL_KEYS, MEETING_LAYOUTS,
  MEETING_MAX_TILES, MEETING_REACTIONS, MEETING_RESOLUTIONS, MEETING_SCREEN_SHARE_TARGETS,
  MEETING_SETTINGS_STORAGE_KEY, MEETING_THEMES, addDaysToKey, canJoinMeeting, dateFromKey, findMeetingByCode,
  formatMeetDate, formatMeetDayNumber, formatMeetTime, formatMeetWeekday, formatMeetingTimeZone, isMeetingReaction,
  localDateKey, meetingAudioConstraints, meetingCapabilities, meetingCaptionError, meetingChatView, meetingDayKey,
  meetingDaySections, meetingDueNotifications, meetingInviteLink, meetingInviteText, meetingMatchesQuery,
  meetingMediaCapabilities, meetingMediaErrorMessage, meetingMediaSupported, meetingPresence, meetingScreenShareError,
  meetingScreenShareSupported, meetingSelf, meetingShortcut, meetingSpeechSupported, meetingTilePage,
  meetingTileColumns, meetingTimeZone, meetingVideoConstraints, normalizeMeetingCode, normalizeMeetingSettings, parseMeetingInvite,
  parseMeetingSettings, resolveMeetingLayout, shiftWeekKey, startOfWeekKey, weekDaysFor,
} from '../src/lib/meetingFormat.js';
import {
  MeetingSignalChannel, createMeetingChime, createMeetingClientId, meetingSignalInitiator, meetingSignalUrl,
} from '../src/lib/meetingMedia.js';

test('existing meeting copy keys remain localized', () => {
  for (const locale of ['hi-IN', 'bn-IN']) {
    const t = workspaceAppsCopy(locale);
    for (const key of [
      'Audio and video are unavailable', 'This workspace has no calling service. You can still use meeting chat.',
      'Waiting for the host to admit you', 'Leave waiting room', 'Meetings', 'Help', 'Settings',
      'Today', 'Scheduled', 'Show more', 'Change layout', 'Audio', 'Add people', 'Send', 'People',
      'Sign out', 'No one is in the room yet.', 'Meetings could not be loaded.', 'Appearance', 'Light', 'Dark',
    ]) {
      assert.notEqual(t(key), key, locale + ' missing ' + key);
    }
  }
});

test('meeting codes and invite links normalize, parse and round-trip through existing routes', () => {
  assert.equal(normalizeMeetingCode(' abcd-ef12-3456 '), 'ABCDEF123456');
  assert.equal(normalizeMeetingCode('abcd ef12 3456'), 'ABCDEF123456');
  assert.equal(normalizeMeetingCode('???'), '');
  assert.equal(normalizeMeetingCode(null), '');

  const meeting = { id: '00000000-0000-4000-8000-000000000001', title: 'Physics clinic', joinCode: 'ABCDEF123456' };
  const link = meetingInviteLink('https://visionary.example/', meeting);
  assert.equal(link, 'https://visionary.example/dashboard/meetings?meeting=00000000-0000-4000-8000-000000000001&code=ABCDEF123456');
  assert.equal(meetingInviteLink('', { id: meeting.id }), '/dashboard/meetings?meeting=' + meeting.id);
  assert.equal(meetingInviteLink('https://visionary.example', null), '');

  assert.deepEqual(parseMeetingInvite(link), { raw: link, meetingId: meeting.id, code: 'ABCDEF123456', valid: true });
  assert.deepEqual(parseMeetingInvite('/dashboard/meetings?meeting=' + meeting.id), {
    raw: '/dashboard/meetings?meeting=' + meeting.id, meetingId: meeting.id, code: '', valid: true,
  });
  assert.equal(parseMeetingInvite('  abcd-ef12-3456 ').code, 'ABCDEF123456');
  assert.equal(parseMeetingInvite(meeting.id).meetingId, meeting.id);
  assert.equal(parseMeetingInvite('Join here: https://visionary.example/meet/abcdef123456.').code, 'ABCDEF123456');
  assert.equal(parseMeetingInvite('https://visionary.example/dashboard/meetings').valid, false);
  assert.equal(parseMeetingInvite('').valid, false);

  const text = meetingInviteText(meeting, link, { title: 'Meeting link', codeLabel: 'Code' });
  assert.equal(text, 'Physics clinic\nMeeting link: ' + link + '\nCode: ABCDEF123456');
  assert.equal(meetingInviteText(null, link), '');

  const list = [{ joinCode: 'ABCDEF123456', id: 'one' }, { joinCode: '222222222222', id: 'two' }];
  assert.equal(findMeetingByCode(list, 'abcdef123456').id, 'one');
  assert.equal(findMeetingByCode(list, '2222-2222-2222').id, 'two');
  assert.equal(findMeetingByCode(list, '000000000000'), null);
  assert.equal(findMeetingByCode(null, 'ABCDEF123456'), null);
});

test('meeting search, capabilities and settings stay pure and safe', () => {
  const meeting = {
    id: 'm1', title: 'Physics clinic', joinCode: 'ABCDEF123456', status: 'scheduled',
    participants: [{ uid: 'host', email: 'teacher@example.com', role: 'host', state: 'joined' }],
  };
  assert.equal(meetingMatchesQuery(meeting, ''), true);
  assert.equal(meetingMatchesQuery(meeting, 'physics teacher'), true);
  assert.equal(meetingMatchesQuery(meeting, 'abcdef'), true);
  assert.equal(meetingMatchesQuery(meeting, 'chemistry'), false);
  assert.equal(meetingMatchesQuery(null, 'physics'), false);

  const legacy = meetingCapabilities(null);
  assert.equal(legacy.chat, false);
  assert.equal(legacy.hands, false);
  assert.equal(legacy.media, false);
  assert.equal(legacy.reactions, false);
  assert.equal(legacy.meetingDelete, false);
  assert.equal(legacy.codeLookup, false);
  const oldOnly = meetingCapabilities({ participants: [{ uid: 'old', state: 'joined' }] });
  assert.equal(oldOnly.chat, false);
  assert.equal(oldOnly.hands, false);
  assert.equal(oldOnly.media, false);
  const chatOnly = meetingCapabilities({ messages: [], participants: [{ uid: 'new', state: 'joined', handRaised: false }] });
  assert.equal(chatOnly.chat, true);
  assert.equal(chatOnly.hands, true);
  assert.equal(meetingCapabilities({ messages: [], participants: [] }).hands, false);
  const full = meetingCapabilities({
    messages: [], participants: [{ uid: 'new', state: 'joined', handRaised: false }],
    media: { peerToPeer: { available: true, transport: 'webrtc-mesh', signaling: 'meetings-signal-v1', turn: false, maxPeers: 8 } },
    features: {
      mediaMesh: true, signaling: true, reactions: true, captions: true, meetingUpdate: true,
      meetingDelete: true, codeLookup: true, addParticipants: true, denyParticipant: true,
      removeParticipant: true, hostLowerHand: true, hostMute: true,
    },
  });
  assert.equal(full.media, true);
  assert.equal(full.signaling, true);
  assert.equal(full.reactions, true);
  assert.equal(full.captions, true);
  assert.equal(full.meetingUpdate, true);
  assert.equal(full.meetingDelete, true);
  assert.equal(full.codeLookup, true);
  assert.equal(full.addParticipants, true);
  assert.equal(full.denyParticipant, true);
  assert.equal(full.removeParticipant, true);
  assert.equal(full.hostLowerHand, true);
  assert.equal(full.hostMute, true);

  assert.deepEqual(MEETING_LAYOUTS, ['auto', 'tiled', 'spotlight', 'sidebar']);
  assert.deepEqual(MEETING_LAYOUT_LABEL_KEYS, {
    auto: 'Auto (dynamic)', tiled: 'Tiled (legacy)', spotlight: 'Spotlight', sidebar: 'Sidebar',
  });
  assert.deepEqual(MEETING_THEMES, ['browser', 'light', 'dark']);
  assert.equal(MEETING_SETTINGS_STORAGE_KEY, 'visionary:meetings-settings');
  assert.equal(MEETING_MAX_TILES.fallback, 16);
  assert.equal(MEETING_REACTIONS.length, 8);
  assert.equal(MEETING_CAPTIONS_LANGUAGES[0].value, 'en-US');
  assert.deepEqual(MEETING_RESOLUTIONS.map(item => item.value), ['auto', '360p', '720p', '1080p']);
  assert.deepEqual(MEETING_SCREEN_SHARE_TARGETS.map(item => item.value), ['monitor', 'window', 'browser']);
  assert.deepEqual(DEFAULT_MEETING_SETTINGS, {
    theme: 'browser', layoutMode: 'auto', hideTilesWithoutVideo: false, maxTiles: 16,
    microphoneId: '', cameraId: '', speakerId: '', microphoneOn: false, cameraOn: false,
    mirrorSelf: true, pushToTalk: false, sendResolution: 'auto', captionsLanguage: 'en-US',
    captionsOn: false, reactionsEnabled: true, reactionAnimations: true, reactionSounds: true,
    notificationsOn: true, leaveEmptyCalls: true,
  });
  assert.deepEqual(normalizeMeetingSettings(null), DEFAULT_MEETING_SETTINGS);
  assert.equal(normalizeMeetingSettings({ theme: 'light' }).microphoneOn, false);
  assert.equal(normalizeMeetingSettings({ theme: 'light' }).cameraOn, false);
  assert.deepEqual(normalizeMeetingSettings({ theme: 'dark', layoutMode: 'spotlight', extra: 'ignored' }), {
    ...DEFAULT_MEETING_SETTINGS, theme: 'dark', layoutMode: 'spotlight',
  });
  assert.deepEqual(normalizeMeetingSettings({ layout: 'grid', detailsOpen: true }), DEFAULT_MEETING_SETTINGS);
  assert.deepEqual(normalizeMeetingSettings({ theme: 'neon', layoutMode: 'masonry', hideTilesWithoutVideo: 'yes' }), DEFAULT_MEETING_SETTINGS);
  assert.deepEqual(normalizeMeetingSettings({
    theme: 'light', layoutMode: 'sidebar', hideTilesWithoutVideo: true, maxTiles: 400,
    microphoneId: 'mic-1', cameraId: 'cam-1', speakerId: 'spk-1', microphoneOn: false, cameraOn: false,
    mirrorSelf: false, pushToTalk: true, sendResolution: '720p', captionsLanguage: 'hi-IN',
    captionsOn: true, reactionsEnabled: false, reactionAnimations: false, reactionSounds: false,
    notificationsOn: false, leaveEmptyCalls: false,
  }), {
    theme: 'light', layoutMode: 'sidebar', hideTilesWithoutVideo: true, maxTiles: 25,
    microphoneId: 'mic-1', cameraId: 'cam-1', speakerId: 'spk-1', microphoneOn: false, cameraOn: false,
    mirrorSelf: false, pushToTalk: true, sendResolution: '720p', captionsLanguage: 'hi-IN',
    captionsOn: true, reactionsEnabled: false, reactionAnimations: false, reactionSounds: false,
    notificationsOn: false, leaveEmptyCalls: false,
  });
  assert.equal(normalizeMeetingSettings({ maxTiles: 0 }).maxTiles, 1);
  assert.equal(normalizeMeetingSettings({ maxTiles: 'many' }).maxTiles, 16);
  assert.equal(normalizeMeetingSettings({ sendResolution: '8k', captionsLanguage: 'xx-XX' }).sendResolution, 'auto');
  assert.equal(normalizeMeetingSettings({ sendResolution: '8k', captionsLanguage: 'xx-XX' }).captionsLanguage, 'en-US');
  assert.equal(normalizeMeetingSettings({ microphoneId: 'bad\u0000id' }).microphoneId, '');
  assert.deepEqual(parseMeetingSettings('{"theme":"light","layoutMode":"sidebar","hideTilesWithoutVideo":true}'), {
    ...DEFAULT_MEETING_SETTINGS, theme: 'light', layoutMode: 'sidebar', hideTilesWithoutVideo: true,
  });
  assert.deepEqual(parseMeetingSettings('{broken'), DEFAULT_MEETING_SETTINGS);
  assert.deepEqual(parseMeetingSettings({ theme: 'dark', layoutMode: 'tiled' }), {
    ...DEFAULT_MEETING_SETTINGS, theme: 'dark', layoutMode: 'tiled',
  });
  assert.deepEqual(parseMeetingSettings(''), DEFAULT_MEETING_SETTINGS);
});

test('local day and Monday-Sunday week helpers drive the home schedule', () => {
  assert.equal(localDateKey(new Date(2026, 11, 23, 12, 0, 0)), '2026-12-23');
  assert.equal(localDateKey('not-a-date'), '');
  assert.equal(startOfWeekKey('2026-12-23'), '2026-12-21');
  assert.equal(startOfWeekKey('2026-12-27'), '2026-12-21');
  assert.deepEqual(weekDaysFor('2026-12-23'), [
    '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27',
  ]);
  assert.deepEqual(weekDaysFor('bad'), []);
  assert.equal(addDaysToKey('2026-12-21', -1), '2026-12-20');
  assert.equal(addDaysToKey('bad', 1), '');
  assert.equal(shiftWeekKey('2026-12-23', 1), '2026-12-30');
  assert.equal(shiftWeekKey('2026-12-23', -1), '2026-12-16');
  assert.equal(dateFromKey('2026-02-30'), null);
  assert.equal(formatMeetDate('2026-12-23', 'en'), 'Wed 23 Dec');
  assert.equal(formatMeetWeekday('2026-12-21', 'en'), 'MON');
  assert.equal(formatMeetDayNumber('2026-12-23', 'en'), '23');
  assert.equal(formatMeetTime(new Date(2026, 11, 23, 14, 5).toISOString(), 'en'), '2:05 PM');
  assert.equal(formatMeetDate('bad', 'en'), '');
});

test('meeting day sections split scheduled, happening now and past by local day', () => {
  const at = (day, hour) => new Date(2026, 11, day, hour, 0, 0).toISOString();
  const list = [
    { id: 'active', status: 'active', scheduledAt: at(23, 10), startedAt: at(23, 10) },
    { id: 'later', status: 'scheduled', scheduledAt: at(23, 14) },
    { id: 'tomorrow', status: 'scheduled', scheduledAt: at(24, 9) },
    { id: 'past', status: 'ended', scheduledAt: at(23, 9), endedAt: at(23, 10) },
    { id: 'unscheduled', status: 'scheduled', scheduledAt: null },
    null,
  ];
  assert.equal(meetingDayKey(list[0]), '2026-12-23');
  assert.equal(meetingDayKey(list[1]), '2026-12-23');
  assert.equal(meetingDayKey(list[2]), '2026-12-24');
  assert.equal(meetingDayKey(list[3]), '2026-12-23');
  assert.equal(meetingDayKey(list[4]), '');
  assert.equal(meetingDayKey(null), '');
  const sections = meetingDaySections(list, '2026-12-23');
  assert.deepEqual(sections.scheduled.map(item => item.id), ['active', 'later']);
  assert.deepEqual(sections.happening.map(item => item.id), ['active']);
  assert.deepEqual(sections.past.map(item => item.id), ['past']);
  assert.deepEqual(meetingDaySections(null, '2026-12-23'), { scheduled: [], happening: [], past: [], unscheduled: [] });
  assert.deepEqual(meetingDaySections(list, ''), { scheduled: [], happening: [], past: [], unscheduled: [] });
  assert.deepEqual(sections.unscheduled.map(item => item.id), ['unscheduled']);
});

test('official in-meeting shortcuts replace the old single-key navigation map', () => {
  const key = (value, mods = {}) => ({
    key: value, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods,
  });
  const call = { inCall: true };
  assert.equal(meetingShortcut(key('?', { shiftKey: true }), call), 'shortcuts');
  assert.equal(meetingShortcut(key('m', { shiftKey: true }), call), 'pip');
  assert.equal(meetingShortcut(key('r', { shiftKey: true }), call), 'reactionAnnouncements');
  assert.equal(meetingShortcut(key('c'), call), 'captions');
  assert.equal(meetingShortcut(key('d', { ctrlKey: true }), call), 'microphone');
  assert.equal(meetingShortcut(key('d', { metaKey: true }), call), 'microphone');
  assert.equal(meetingShortcut(key('e', { ctrlKey: true }), call), 'camera');
  assert.equal(meetingShortcut(key('c', { ctrlKey: true, altKey: true }), call), 'chat');
  assert.equal(meetingShortcut(key('p', { ctrlKey: true, altKey: true }), call), 'people');
  assert.equal(meetingShortcut(key('h', { ctrlKey: true, altKey: true }), call), 'hand');
  assert.equal(meetingShortcut(key('h', { metaKey: true, altKey: true }), call), 'hand');
  assert.equal(meetingShortcut(key('t', { ctrlKey: true, altKey: true }), call), 'present');
  assert.equal(meetingShortcut(key('k', { ctrlKey: true, altKey: true }), call), 'moreTiles');
  assert.equal(meetingShortcut(key('j', { ctrlKey: true, altKey: true }), call), 'fewerTiles');
  assert.equal(meetingShortcut(key('m', { ctrlKey: true, altKey: true }), call), 'selfVideo');
  assert.equal(meetingShortcut(key('s', { ctrlKey: true, altKey: true }), call), 'announceSpeaker');
  assert.equal(meetingShortcut(key('i', { ctrlKey: true, altKey: true }), call), 'announceRoom');
  assert.equal(meetingShortcut(key(' ', {}), { inCall: true, pushToTalk: true }), 'pushToTalk');
  assert.equal(meetingShortcut(key(' ', {}), call), null);

  for (const value of ['j', 'n', 'k', 'p', 'd', 'h', '/', '?']) {
    assert.equal(meetingShortcut(key(value), call), null, 'old single-key shortcut must not map: ' + value);
  }
  assert.equal(meetingShortcut(key('?', { shiftKey: true }), {}), null, 'shortcuts only listen in-call');
  assert.equal(meetingShortcut(key('c'), {}), null);
  assert.equal(meetingShortcut(null, call), null);

  for (const option of [{ editing: true }, { dialogOpen: true }]) {
    assert.equal(meetingShortcut(key('?', { shiftKey: true }), { ...call, ...option }), null);
    assert.equal(meetingShortcut(key('d', { ctrlKey: true }), { ...call, ...option }), null);
    assert.equal(meetingShortcut(key('h', { ctrlKey: true, altKey: true }), { ...call, ...option }), null);
  }
});

test('meeting media capabilities, reactions, captions and constraints stay pure', () => {
  assert.deepEqual(meetingMediaCapabilities(null), {
    available: false, transport: 'none', signaling: 'none', turn: false, iceServers: [], maxPeers: 0,
    reason: '', legacyAvailable: false,
  });
  assert.equal(meetingMediaCapabilities({ available: false, reason: 'blocked' }).reason, 'blocked');
  const mesh = meetingMediaCapabilities({
    available: false, reason: 'relay blocked',
    peerToPeer: {
      available: true, transport: 'webrtc-mesh', signaling: 'meetings-signal-v1', turn: false,
      maxPeers: 99, reason: 'p2p only',
      iceServers: [{ urls: 'stun:example.test' }, { bad: true }],
    },
  });
  assert.equal(mesh.available, true);
  assert.equal(mesh.transport, 'webrtc-mesh');
  assert.equal(mesh.signaling, 'long-poll');
  assert.equal(mesh.turn, false);
  assert.equal(mesh.maxPeers, 16);
  assert.deepEqual(mesh.iceServers, [{ urls: 'stun:example.test' }]);
  assert.equal(mesh.reason, 'p2p only');
  assert.equal(meetingMediaCapabilities({ peerToPeer: { available: true, transport: 'other' } }).available, false);

  assert.equal(isMeetingReaction('🎉'), true);
  assert.equal(isMeetingReaction('x'), false);
  assert.equal(isMeetingReaction(null), false);
  assert.equal(MEETING_REACTIONS[0].emoji, '💖');
  assert.equal(MEETING_REACTIONS[0].labelKey, 'Love');

  assert.equal(meetingMediaErrorMessage('NotAllowedError'), 'Camera or microphone permission was denied.');
  assert.equal(meetingMediaErrorMessage({ name: 'NotFoundError' }), 'No camera or microphone was found.');
  assert.equal(meetingMediaErrorMessage({ name: 'NotReadableError' }), 'Your camera or microphone is being used by another app.');
  assert.equal(meetingMediaErrorMessage({ name: 'OverconstrainedError' }), 'The selected camera or microphone is no longer available.');
  assert.equal(meetingMediaErrorMessage({ name: 'NotSupportedError' }), 'Camera and microphone aren\'t supported in this browser.');
  assert.equal(meetingMediaErrorMessage({ name: 'AbortError' }), 'Camera or microphone access was interrupted.');
  assert.equal(meetingMediaErrorMessage({ name: 'Other' }), 'Camera or microphone could not be started.');
  assert.equal(meetingScreenShareError('NotAllowedError'), 'Screen sharing was cancelled or blocked.');
  assert.equal(meetingScreenShareError('NotSupportedError'), 'Screen sharing isn\'t available in this browser.');
  assert.equal(meetingScreenShareError('Other'), 'Screen share could not be started.');
  assert.equal(meetingCaptionError('not-allowed'), 'Microphone access is needed for captions.');
  assert.equal(meetingCaptionError('language-not-supported'), 'Captions aren\'t available for this language.');
  assert.equal(meetingCaptionError('audio-capture'), 'No microphone was found for captions.');
  assert.equal(meetingCaptionError('network'), 'Captions need a network connection.');
  assert.equal(meetingCaptionError('other'), 'Captions aren\'t available in this browser.');

  const speech = function SpeechRecognition() {};
  assert.equal(meetingSpeechSupported({ SpeechRecognition: speech }), true);
  assert.equal(meetingSpeechSupported({ webkitSpeechRecognition: speech }), true);
  assert.equal(meetingSpeechSupported({}), false);
  assert.equal(meetingMediaSupported({}), false);
  assert.equal(meetingMediaSupported({
    RTCPeerConnection: function RTC() {},
    navigator: { mediaDevices: { getUserMedia: () => {} } },
  }), true);
  assert.equal(meetingScreenShareSupported({ navigator: { mediaDevices: { getDisplayMedia: () => {} } } }), true);
  assert.equal(meetingScreenShareSupported({}), false);

  const audio = meetingAudioConstraints({ microphoneId: 'mic-a' });
  assert.equal(audio.deviceId.ideal, 'mic-a');
  assert.equal(audio.echoCancellation, true);
  assert.equal(meetingAudioConstraints({ microphoneId: '' }, 'mic-b').deviceId.ideal, 'mic-b');
  assert.equal(meetingAudioConstraints({ microphoneId: 'mic-a' }, '').deviceId, undefined);
  const video = meetingVideoConstraints({ sendResolution: '360p', cameraId: 'cam-a' });
  assert.equal(video.width.ideal, 640);
  assert.equal(video.height.ideal, 360);
  assert.equal(video.deviceId.ideal, 'cam-a');
  assert.equal(meetingVideoConstraints({ sendResolution: 'bad' }).width.ideal, 1280);

  assert.equal(resolveMeetingLayout('tiled', { pinned: true, sharing: true }), 'grid');
  assert.equal(resolveMeetingLayout('spotlight'), 'spotlight');
  assert.equal(resolveMeetingLayout('sidebar'), 'sidebar');
  assert.equal(resolveMeetingLayout('auto', { pinned: true }), 'spotlight');
  assert.equal(resolveMeetingLayout('auto', { sharing: true }), 'spotlight');
  assert.equal(resolveMeetingLayout('auto', { count: 3 }), 'grid');

  const page = meetingTilePage(Array.from({ length: 10 }, (_, index) => index), 1, 4);
  assert.deepEqual(page.items, [4, 5, 6, 7]);
  assert.equal(page.page, 1);
  assert.equal(page.pages, 3);
  assert.deepEqual(meetingTilePage([1, 2], 99, 0).items, [1, 2]);
  assert.deepEqual(meetingTilePage(null, 0, 4), { items: [], page: 0, pages: 1, pageSize: 4 });
});

test('meeting notifications, layout, timezone and invite parsing stay robust', () => {
  const now = new Date(2026, 11, 23, 10, 0, 30).getTime();
  const meetings = [
    { id: 'due', status: 'scheduled', scheduledAt: new Date(2026, 11, 23, 10, 0, 0).toISOString() },
    { id: 'past', status: 'scheduled', scheduledAt: new Date(2026, 11, 23, 9, 50, 0).toISOString() },
    { id: 'future', status: 'scheduled', scheduledAt: new Date(2026, 11, 23, 10, 5, 0).toISOString() },
    { id: 'ended', status: 'ended', scheduledAt: new Date(2026, 11, 23, 10, 0, 0).toISOString() },
    { id: 'seen', status: 'scheduled', scheduledAt: new Date(2026, 11, 23, 10, 0, 0).toISOString() },
  ];
  assert.deepEqual(meetingDueNotifications(meetings, now, ['seen']).map(item => item.id), ['due']);
  assert.deepEqual(meetingDueNotifications(null, now), []);
  assert.deepEqual(meetingDueNotifications(meetings, 'bad'), []);
  assert.ok(meetingTimeZone('en'));
  assert.ok(formatMeetingTimeZone(new Date(), 'en'));
  assert.equal(formatMeetingTimeZone('bad', 'en'), '');

  assert.equal(parseMeetingInvite('https://visionary.example/meet/abcd-ef12-3456').code, 'ABCDEF123456');
  assert.equal(parseMeetingInvite('/meet/abcd-ef12-3456?x=1').meetingId, null);
  assert.equal(parseMeetingInvite('not a code!').valid, false);
  assert.equal(parseMeetingInvite('  ab  ').valid, false);
  assert.equal(parseMeetingInvite('  ab cd  ').code, 'ABCD');
  assert.equal(parseMeetingInvite('https://visionary.example/dashboard/meetings?code=abcd-ef12-3456').code, 'ABCDEF123456');
});

test('media signaling helpers are deterministic and filter malformed events', () => {
  const id = createMeetingClientId();
  assert.match(id, /^[A-Za-z0-9_-]{8,64}$/);
  assert.equal(meetingSignalInitiator('client-b', 'client-a'), true);
  assert.equal(meetingSignalInitiator('client-a', 'client-b'), false);
  assert.equal(meetingSignalInitiator('client-a', 'client-a'), false);
  assert.equal(meetingSignalUrl('ws 1', 'meeting/1'), '/api/workspaces/ws%201/apps/meetings/meeting%2F1/signal');

  const events = [];
  const channel = new MeetingSignalChannel({
    meetingId: 'm1', clientId: 'client-self-1', uid: 'self', transport: null, onEvent: event => events.push(event),
  });
  channel.handleServerEvent({ type: 'reaction', from: 'client-other-1', uid: 'other', emoji: '🎉' });
  channel.handleServerEvent({ type: 'reaction', from: 'client-other-1', uid: 'other', emoji: 'bad' });
  channel.handleServerEvent({ type: 'reaction', from: 'client-self-1', uid: 'self', emoji: '🎉' });
  channel.handleServerEvent({ type: 'caption', from: 'client-other-1', uid: 'other', text: 'Hello', final: true, lang: 'en-US' });
  channel.handleServerEvent({ type: 'signal', from: 'client-other-1', uid: 'other', data: { description: { type: 'offer', sdp: 'x' } } });
  channel.handleServerEvent({ type: 'presence', from: 'client-other-1', uid: 'other', presence: { muted: true } });
  channel.handleServerEvent({ type: 'control', from: 'client-host-1', uid: 'host', action: 'mute', targetUid: 'self' });
  channel.handleServerEvent({ type: 'peer', from: 'client-other-1', uid: 'other', action: 'joined', email: 'o@example.test' });
  channel.handleServerEvent({ type: 'caption', from: 'client-other-1', uid: 'other', text: '' });
  assert.deepEqual(events.map(event => event.type), ['reaction', 'caption', 'signal', 'presence', 'control', 'peer']);
  assert.equal(events[0].emoji, '🎉');
  assert.equal(events[1].text, 'Hello');
  assert.equal(events[4].action, 'mute');
  assert.equal(events[5].action, 'joined');

  const chime = createMeetingChime();
  assert.doesNotThrow(() => chime.play());
  assert.doesNotThrow(() => chime.close());
});

test('tile grid columns stay balanced across counts and phone portrait stages', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 16, 17, 20, 25].map(count => meetingTileColumns(count)),
    [1, 2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5]);
  assert.equal(meetingTileColumns(2, 0.5), 1);
  assert.equal(meetingTileColumns(3, 0.5), 2);
  assert.equal(meetingTileColumns(6, 0.5), 2);
  assert.equal(meetingTileColumns(6, 1.6), 3);
  assert.equal(meetingTileColumns(0), 1);
  assert.equal(meetingTileColumns(99), 5);
  assert.equal(meetingTileColumns(6, -1), 3);
});

test('legacy meeting presence, self lookup, join gating and chat view remain intact', () => {
  const participants = [
    { uid: 'h', state: 'joined', handRaised: true },
    { uid: 'w', state: 'waiting' },
    { uid: 'i', state: 'invited' },
    { uid: 'l', state: 'left' },
  ];
  const presence = meetingPresence(participants);
  assert.deepEqual(presence.present.map(person => person.uid), ['h']);
  assert.deepEqual(presence.waiting.map(person => person.uid), ['w']);
  assert.deepEqual(presence.invited.map(person => person.uid), ['i']);
  assert.deepEqual(presence.left.map(person => person.uid), ['l']);
  assert.deepEqual(presence.denied, []);
  assert.deepEqual(presence.removed, []);
  assert.deepEqual(presence.raisedHands.map(person => person.uid), ['h']);
  assert.equal(presence.total, 4);
  const moderated = meetingPresence([...participants, { uid: 'd', state: 'denied' }, { uid: 'r', state: 'removed' }]);
  assert.deepEqual(moderated.denied.map(person => person.uid), ['d']);
  assert.deepEqual(moderated.removed.map(person => person.uid), ['r']);
  assert.equal(canJoinMeeting({ status: 'active' }, { state: 'denied' }), true);
  assert.equal(canJoinMeeting({ status: 'active' }, { state: 'removed' }), true);
  assert.equal(meetingSelf({ participants }, 'w').state, 'waiting');
  assert.equal(meetingSelf(null, 'w'), null);
  assert.equal(canJoinMeeting({ status: 'active' }, null), true);
  assert.equal(canJoinMeeting({ status: 'active' }, { state: 'invited' }), true);
  assert.equal(canJoinMeeting({ status: 'active' }, { state: 'left' }), true);
  assert.equal(canJoinMeeting({ status: 'active' }, { state: 'joined' }), false);
  assert.equal(canJoinMeeting({ status: 'active' }, { state: 'waiting' }), false);
  assert.equal(canJoinMeeting({ status: 'ended' }, null), false);
  assert.equal(canJoinMeeting(null, null), false);
  assert.deepEqual(meetingChatView({ messages: [{ id: 'm1' }] }), [{ id: 'm1' }]);
  assert.deepEqual(meetingChatView({}), []);
  assert.deepEqual(meetingChatView(null), []);
});

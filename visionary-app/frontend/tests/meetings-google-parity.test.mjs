import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { workspaceAppsCopy } from '../src/lib/workspaceAppsCopy.js';
import {
  MEETING_CAPTIONS_LANGUAGES, MEETING_LAYOUT_LABEL_KEYS, MEETING_REACTIONS, MEETING_RESOLUTIONS,
  MEETING_SCREEN_SHARE_TARGETS, meetingTileColumns,
} from '../src/lib/meetingFormat.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8').replace(/\r\n/g, '\n');
const has = (source, value) => source.includes(value) || source.includes(value.replace(/'/g, "\\'"));

const SHORTCUT_LABELS = [
  'Open keyboard shortcuts', 'Show or hide captions', 'Open picture-in-picture', 'Turn camera on or off',
  'Start presenting', 'Mute or unmute your microphone', 'Increase participant tiles', 'Decrease participant tiles',
  'Show or hide meeting chat window', 'Show or hide participants', 'Raise or lower your hand',
  'Minimize or expand your video', 'Announce who is currently speaking', 'Announce current info about the room',
  'Change how you want to hear reactions',
];
const ERROR_KEYS = [
  'Camera or microphone permission was denied.', 'No camera or microphone was found.',
  'Your camera or microphone is being used by another app.', 'The selected camera or microphone is no longer available.',
  "Camera and microphone aren't supported in this browser.", 'Camera or microphone access was interrupted.',
  'Camera or microphone could not be started.', 'Screen sharing was cancelled or blocked.',
  "Screen sharing isn't available in this browser.", 'Screen share could not be started.',
  'Microphone access is needed for captions.', "Captions aren't available for this language.",
  'No microphone was found for captions.', 'Captions need a network connection.',
  "Captions aren't available in this browser.", 'Room signaling is unavailable.',
];
const BASELINE_COPY_KEYS = [
  'Meetings', 'Settings', 'Appearance', 'Light', 'Dark', 'Today', 'Scheduled', 'Show more',
  'Active', 'Ended', 'Invited', 'Waiting', 'Left', 'Meeting link', 'Code', 'People', 'Change layout',
  'Audio', 'Add people', 'Send', 'Account', 'Keyboard shortcuts', 'Close',
  'Done', 'Try again', 'Loading…', 'Meeting created', 'Meeting ended', 'Meeting link copied', 'Invite copied',
  'Meeting code copied', 'No messages yet', 'Hand raised', 'Hand raise could not be updated.',
  'Could not join this meeting.', 'Could not leave the meeting.', 'Meeting could not be created.',
  'Meeting could not be ended.', 'Meeting chat is not available on this server.',
  'Chat is read-only here. Send messages and raise a hand in the host’s workspace.',
];

test('phone meetings give navigation and the code field a complete row and stack time above the title', () => {
  const page = read('src/pages/dashboard/WorkspaceMeetings.jsx');
  assert.ok(page.includes("placeholder={t('Code or link')}"));
  assert.ok(page.includes("aria-label={t('Meeting code or link')}"));
  for (const language of ['hi', 'bn']) assert.notEqual(workspaceAppsCopy(language)('Code or link'), 'Code or link');
  const css = read('src/styles/meetings-google-material3.css');
  const phone = css.slice(css.lastIndexOf('@media (max-width: 640px)'));
  assert.match(phone, /\.meet-page-body\s*\{[^}]*flex-direction:\s*column/);
  assert.match(phone, /\.meet-rail\s*\{[^}]*width:\s*100%[^}]*flex-direction:\s*row/);
  assert.match(phone, /\.meet-join\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
  assert.match(phone, /\.meet-meeting-row\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) auto/);
  assert.match(phone, /\.meet-meeting-row > svg\s*\{[^}]*grid-row:\s*1\s*\/\s*3/);
});

test('Meet surface loads stylesheets in order and exposes the full-window home, prejoin and call structure', () => {
  const page = read('src/pages/dashboard/WorkspaceMeetings.jsx');
  const css = read('src/styles/meetings-google-material3.css');
  const appsCss = page.indexOf("import '@/styles/workspace-apps.css';");
  const meetingsCss = page.indexOf("import '@/styles/workspace-meetings.css';");
  const materialCss = page.indexOf("import '@/styles/meetings-google-material3.css';");
  assert.ok(appsCss >= 0 && meetingsCss > appsCss && materialCss > meetingsCss);

  for (const token of [
    'MeetTopbar', 'MeetRail', 'NewMenu', 'ScheduleHeader', 'NotificationPrompt',
    'PrejoinLobby', 'WaitingScreen', 'EndedScreen', 'BlockedAccessScreen', 'CallStage', 'CallTile',
    'VideoSurface', 'MeetingDetailsPanel', 'PeoplePanel', 'ChatPanel', 'HostControlsPanel', 'SettingsPanel',
    'LeaveDialog', 'LayoutDialog', 'ScheduleDialog', 'DeleteDialog', 'AddPeopleDialog', 'ShortcutsDialog',
    'MeetingLoadingScreen',
    'meet-topbar', 'meet-rail', 'meet-rail-item', 'meet-schedule-head', 'meet-week-day',
    'meet-empty', 'meet-empty-art', 'meet-notify', 'meet-prejoin', 'meet-prejoin-video', 'meet-call',
    'meet-call-bar', 'meet-call-panel', 'meet-settings-panel', 'meet-settings-modal', 'meet-menu',
    'meet-dialog', 'meet-reaction-picker', 'meet-reactions-layer', 'meet-captions', 'meet-mini-self',
  ]) {
    assert.ok(page.includes(token) || css.includes(token), `Meet surface exposes ${token}`);
  }

  for (const token of [
    "t('Meetings')", "t('Meeting code or link')", "t('Join')", "t('New')",
    "t('Create a meeting for later')", "t('Start an instant meeting')", "t('Schedule in Calendar')",
    "t('No meetings scheduled for today')", "t('No meetings scheduled for this day')",
    "t('Choose New to schedule a meeting or create a link.')", "t('Happening Now')", "t('Past')", "t('Show more')",
    "t('Show less')", "t('Meeting reminders')", "t('Not now')", "t('Allow notifications')",
    "t('Ready to join?')", "t('Join now')", "t('Ask to join')", "t('Other ways to join')",
    "t('Meeting details')", "t('Copy joining info')", "t('In the meeting')", "t('In the waiting room')",
    "t('Bring in')", "t('Bring everyone in')", "t('Deny')", "t('Raised hands')", "t('Contributors')",
    "t('Add people')", "t('Search for people')", "t('Leave call')", "t('Leave meeting')",
    "t('End meeting for all')", "t('In-call messages')", "t('Send')", "t('Send a message')",
    "t('Activities')", "t('Host controls')", "t('Captions')", "t('Present now')", "t('Send a reaction')",
    "t('Microphone')", "t('Camera')", "t('Hand raise')", "t('Lower hand')", "t('Change layout')",
    "t('Hide tiles without video')", "t('Settings')", "t('Appearance')", "t('Audio')", "t('Video')",
    "t('General')", "t('Reactions')", "t('Calls')", "t('Getting ready...')", "t('Push to talk')",
    "t('Language of the meeting')", "t('Live captions')", "t('No captions')",
    "t('Send resolution (maximum)')", "t('Mirror my video')", "t('Switch camera')",
    "t('Meeting access type')", "t('Mute everyone')", "t('Remove from the call')", "t('Mute microphone')",
    "t('Unmute microphone')", "t('Turn off camera')", "t('Turn on camera')", "t('Stop presenting')",
    "t('Presenting')", "t('Pinned')", "t('Pin to the screen')", "t('Unpin from the screen')",
    "t('Leave empty calls')", "t('Desktop notifications')", "t('Delete meeting')", "t('Cancel meeting')",
    "t('Schedule meeting')", "t('Copy joining info')", "t('Reactions')", "t('Click to play')",
  ]) {
    assert.ok(has(page, token), `Meet surface uses copy ${token}`);
  }
});

test('Meetings wires real APIs, deep links, creation, scheduling, lookup and lifecycle flows', () => {
  const page = read('src/pages/dashboard/WorkspaceMeetings.jsx');
  const format = read('src/lib/meetingFormat.js');
  const manage = read('src/services/meetingsClient.js');
  for (const token of [
    'client.meetings', 'client.meeting(activeId', 'client.createMeeting', 'client.joinMeeting',
    'client.admitMeetingParticipant', 'client.leaveMeeting', 'client.endMeeting',
    'client.sendMeetingMessage', 'client.setMeetingHand', 'client.workspaceDirectory',
    'parseMeetingInvite', 'findMeetingByCode', 'meetingInviteLink', 'meetingInviteText',
    'meetingDaySections', 'meetingShortcut', 'meetingCapabilities', 'normalizeMeetingCode',
    'normalizeMeetingSettings', 'parseMeetingSettings', 'readMeetingSettings', 'cacheMeetingSettings',
    'parseMeetingSettings(readMeetingSettings())', 'cacheMeetingSettings(settings)',
    'MEETING_LAYOUTS',
    'navigator.clipboard.writeText', 'DropdownMenu', 'aria-live="polite"',
    'manage.updateMeeting', 'manage.deleteMeeting', 'manage.lookupMeeting', 'manage.addParticipants',
    'manage.denyParticipant', 'manage.removeParticipant', 'manage.lowerHand',
  ]) {
    assert.ok(page.includes(token) || manage.includes(token), `Meetings exposes ${token}`);
  }
  for (const method of ['updateMeeting', 'deleteMeeting', 'lookupMeeting', 'addParticipants', 'denyParticipant', 'removeParticipant', 'lowerHand']) {
    assert.match(manage, new RegExp(`${method}\\(`), `Meetings client exposes ${method}`);
  }
  assert.match(page, /const activeId = params\.get\('meeting'\);/);
  assert.match(page, /const activeCode = normalizeMeetingCode\(params\.get\('code'\)\);/);
  assert.match(page, /setPendingInvite\(\{ \.\.\.looked, code: parsed\.code \}\);/);
  assert.match(page, /const code = activeCode \|\| target\.joinCode;/);
  assert.match(page, /await client\.joinMeeting\(target\.id, code\);/);
  assert.match(page, /const created = await client\.createMeeting\(\{ title: t\('New meeting'\), scheduledAt: null, waitingRoom: false, inviteeEmails: \[\] \}\);/);
  assert.match(page, /const joinedMeeting = await client\.joinMeeting\(created\.id, created\.joinCode\);/);
  assert.match(page, /setCreatedMeeting\(created\);/);
  assert.match(page, /async function createScheduledMeeting\(\{ title, date, startTime, endTime, guests, waitingRoom \}\)/);
  assert.match(page, /calendarEvent: \{\n          title, startsAt: startsAt\.toISOString\(\), endsAt: endsAt\.toISOString\(\),/);
  assert.match(page, /attendeeEmails: inviteeEmails, allDay: false, origin,/);
  assert.doesNotMatch(page, /client\.createEvent\(/, 'scheduling uses the atomic calendarEvent payload instead of a separate Calendar call');
  assert.match(page, /client\.workspaceDirectory\(guestTerm, controller\.signal\)/);
  assert.match(page, /t\('Suggested people'\)/);
  assert.match(page, /function SendMeetingToChatDialog\(\{ meeting, accountId, t, client, locale, onClose, onSent \}\)/);
  assert.match(page, /client\.conversations\(signal\)/);
  assert.match(page, /await client\.sendMessage\(target, \{ body, replyToId: null, attachmentItemId: null \}\);/);
  assert.match(page, /const createdEventId = createdMeeting\?\.event\?\.id \|\| createdMeeting\?\.eventId \|\| '';/);
  assert.match(page, /t\('Open in Calendar'\)/);
  assert.match(page, /await manage\.deleteMeeting\(deleteTarget\.id\);/);
  assert.match(page, /await manage\.updateMeeting\(meeting\.id, \{ waitingRoom: value === 'trusted' \}\);/);
  assert.match(page, /await manage\.addParticipants\(meeting\.id, emails\);/);
  assert.match(page, /await manage\.denyParticipant\(meeting\.id, uid\);/);
  assert.match(page, /await manage\.removeParticipant\(meeting\.id, uid\);/);
  assert.match(page, /await manage\.lowerHand\(meeting\.id, uid\);/);
  assert.match(page, /window\.Notification\.permission === 'default'/);
  assert.match(page, /window\.Notification\.requestPermission/);
  assert.match(page, /!readMeetingNotificationDismissed\(\)/);
  assert.match(page, /cacheMeetingNotificationDismissed\(\)/);
  assert.match(page, /meetingDueNotifications\(meetings/);
  assert.match(page, /await client\.sendMeetingMessage\(meeting\.id, chatDraft\.trim\(\)\);/);
  assert.match(page, /await client\.setMeetingHand\(meeting\.id, !self\.handRaised\);/);
  assert.match(page, /function joiningInfoFor\(target\)/);
  assert.match(page, /function joiningInfoDisplayFor\(target\)/);
  assert.match(page, /onLeave=\{\(\) => void leaveMeeting\(\)\} onEnd=\{\(\) => void endMeeting\(\)\}/);
  assert.match(page, /function meetingStatus\(meeting, t\)/);
  assert.match(page, /const sections = useMemo\(\(\) => meetingDaySections\(meetings, selectedDay\), \[meetings, selectedDay\]\);/);
  assert.match(format, /export function meetingCapabilities/);
});

test('invented hero, history list, creation modal and unrelated Google-only surfaces stay removed', () => {
  const page = read('src/pages/dashboard/WorkspaceMeetings.jsx');
  const css = read('src/styles/meetings-google-material3.css');
  for (const removed of [
    'meetings-home-hero', 'meetings-join-card', 'meetings-quick-card', 'MeetingListPane', 'meetings-list-pane',
    'Search Meetings', 'Join a meeting', 'Meet now', 'Select a meeting to see its details.', 'No meetings yet',
    'meeting-create-dialog', 'Invite people by email', 'Use a waiting room', 'Create meeting',
    'meeting-gate', 'meeting-gate-card', 'You are the host', 'You are invited', 'Copy invite',
    'Optional device check', 'Test camera and microphone', 'meeting-prejoin-media',
    'meeting-media-block', 'meeting-live-head', 'End for everyone', 'meeting-end-btn', 'meeting-waiting-list',
    'meeting-settings-dialog', 'Meeting settings', 'Grid view', 'List view', 'Show details',
    'Open the details panel when you are in a meeting.', 'meeting-details-panel', 'meeting-details-grid',
    'Meeting room', 'meeting-chat-archived', 'Read-only after the meeting ends.',
    'Search shortcuts', 'Next meeting', 'Previous meeting', 'In-person notes', 'Use Companion mode',
  ]) {
    assert.ok(!page.includes(removed), `removed UI token must not remain in page: ${removed}`);
  }
  for (const removed of [
    'meetings-home-hero', 'meetings-join-card', 'meetings-quick-card', 'meetings-list-pane', 'meeting-details-grid',
    'meeting-prejoin-media', 'meeting-create-dialog', 'meeting-settings-dialog', 'meeting-shortcuts-dialog',
    'meeting-chat-archived', 'meeting-end-btn', 'meeting-waiting-list',
  ]) {
    assert.ok(!css.includes(removed), `removed CSS must not remain: ${removed}`);
  }
  assert.doesNotMatch(page, /Gemini|Live stream|Start recording|Record meeting/i);
});

test('in-call controls use real media, signaling, reactions, captions, host controls and honest fallbacks', () => {
  const page = read('src/pages/dashboard/WorkspaceMeetings.jsx');
  const media = read('src/lib/meetingMedia.js');
  const css = read('src/styles/meetings-google-material3.css');
  for (const token of [
    'meeting-live-body', 'meeting-chat', 'meeting-chat-composer', 'meeting-hand-control', 'meeting-hand-badge',
    'Meeting chat', 'Lower hand', 'Hand raise', 'toggleHand', 'sendChat', 'sendMeetingMessage', 'setMeetingHand',
    'admitMeetingParticipant', 'leaveMeeting', 'endMeeting',
    'Audio and video are unavailable', 'This workspace has no calling service. You can still use meeting chat.',
    'aria-description', 'aria-pressed', 'aria-keyshortcuts', 'MeetingMediaSession',
    'createMeetingSignalTransport', 'mediaAvailable', 'toggleMic', 'toggleCamera', 'togglePresenting',
    'toggleCaptions', 'sendReaction', 'togglePin', 'startScreenShare', 'stopScreenShare',
  ]) {
    assert.ok(page.includes(token) || css.includes(token), `in-call surface keeps ${token}`);
  }
  for (const token of [
    'getUserMedia', 'getDisplayMedia', 'RTCPeerConnection', 'createOffer', 'createAnswer', 'setLocalDescription',
    'setRemoteDescription', 'addIceCandidate', 'replaceTrack', 'SpeechRecognition', 'webkitSpeechRecognition',
    'BroadcastChannel', 'MeetingSignalChannel', 'handlePeerSignal', 'initiateOffer', 'measureSpeaking',
    'setMicEnabled', 'setCameraEnabled', 'switchDevice', 'setResolution', 'setCaptions', 'sendReaction',
    'sendControl', 'startScreenShare', 'stopScreenShare', 'sendPresence', 'meetingSignalInitiator',
  ]) {
    assert.ok(media.includes(token), `meeting media implements ${token}`);
  }
  assert.match(page, /const capabilities = meetingCapabilities\(meeting\);/);
  assert.match(page, /const mediaAvailable = Boolean\(capabilities\.media && mediaCapabilities\.available && typeof globalThis\.MediaStream === 'function'\);/);
  assert.match(page, /canParticipate = joined && .*meetingParticipationAllowed\(meeting, account\?\.id, workspace\)/);
  assert.match(page, /const canToggleHand = canParticipate && capabilities\.hands;/);
  assert.match(page, /const canSend = capabilities\.chat && canParticipate;/);
  assert.match(page, /aria-label=\{self\?\.handRaised \? t\('Lower hand'\) : t\('Hand raise'\)\}/);
  assert.match(page, /disabled=\{handBusy \|\| !canToggleHand\}/);
  assert.match(page, /onClick=\{toggleMic\}/);
  assert.match(page, /onClick=\{toggleCamera\}/);
  assert.match(page, /onClick=\{toggleCaptions\}/);
  assert.match(page, /onClick=\{togglePresenting\}|onClick=\{\(\) => void mediaSessionRef\.current\?\.stopScreenShare\(\)\}/);
  assert.match(page, /onClick=\{\(\) => setReactionPickerOpen/);
  assert.match(page, /disabled=\{!capabilities\.reactions \|\| mediaSnapshot\?\.signalMode === 'unavailable'\}/);
  assert.match(page, /disabled=\{!capabilities\.captions\}/);
  assert.match(page, /disabled aria-label=\{t\('Microphone'\)\}/);
  assert.match(page, /disabled aria-label=\{t\('Camera'\)\}/);
  assert.match(page, /disabled aria-label=\{t\('Present now'\)\}/);
  assert.match(page, /role="dialog" aria-label=\{t\('Reactions'\)\}/);
  assert.match(page, /className="meet-captions"/);
  assert.match(page, /className="meet-reactions-layer"/);
  assert.match(page, /onTogglePin=\{onTogglePin\}/);
  assert.match(page, /<HostControlsPanel/);
  assert.match(page, /<PeoplePanel/);
  assert.match(page, /<SettingsPanel/);
  assert.match(page, /<LayoutDialog/);
  assert.match(page, /<AddPeopleDialog/);
  assert.match(page, /data-self=\{isSelf \|\| undefined\}/);
  assert.match(page, /data-pinned=\{pinned \|\| undefined\}/);
  assert.match(page, /data-sharing=\{showingScreen \|\| undefined\}/);
  assert.match(page, /muted=\{isSelf\}/);
  // Real media lies in the helper, never fake canvas/audio streams or mock devices.
  assert.doesNotMatch(page + media, /captureStream|createMediaStreamDestination|mockMedia|fakeDevice|fake-media|srcObject\s*=\s*new\s+MediaStream\(\)\s*;?\s*\/\/ fake/i);
  assert.doesNotMatch(media, /data:video|data:audio/);
  assert.match(page, /<video ref=\{ref\} autoPlay playsInline muted=\{muted\}/);
  assert.match(media, /NotAllowedError/);
  assert.match(media, /meetingMediaErrorMessage/);
  // Legacy shared styles target these class names with higher specificity, so the
  // Meet stylesheet keeps explicit scoped overrides for the live call layout.
  assert.match(css, /\.v-meetings-page \.meet-call-main\.meeting-live-body\s*\{[^}]*display:\s*flex;/);
  assert.match(css, /\.v-meetings-page \.meet-chat-composer\.meeting-chat-composer\s*\{/);
  assert.match(css, /\.v-meetings-page \.meet-call-tile \.meet-call-hand\.meeting-hand-badge/);
  assert.match(css, /\.v-meetings-page \.meet-person-row \.meeting-hand-badge/);
  assert.ok(!page.includes('meet-call-panel meet-chat-panel meeting-chat'));
  assert.ok(page.includes('className="meet-chat-item"'));
  assert.doesNotMatch(css, /\.meeting-chat-item\b/);
  assert.doesNotMatch(page, /\bfetch\s*\(/);
  assert.match(page, /function LeaveDialog\(\{ open, onOpenChange, host, t, onLeave, onEnd, onDisconnect, leaveBusy, endBusy \}\)[\s\S]*?\{host && <ProductAction variant="primary" className="meet-end-all-btn" busy=\{endBusy\} disabled=\{leaveBusy\} onClick=\{onEnd\}>\{t\('End meeting for all'\)\}<\/ProductAction>\}/);
  assert.match(page, /\{t\('Leave meeting'\)\}/);
  assert.match(page, /role="alert"/);
  assert.match(page, /No meeting matches that code or link\./);
  assert.match(page, /This meeting has ended/);
  assert.match(page, /You were removed from the meeting\./);
  assert.match(page, /Your request to join was denied\./);
});

test('every official shortcut is handled by the in-call listener and dialog', () => {
  const page = read('src/pages/dashboard/WorkspaceMeetings.jsx');
  const format = read('src/lib/meetingFormat.js');
  assert.match(format, /export function meetingShortcut\(event, options = \{\}\)/);
  assert.match(format, /if \(key === '\?' && shift\) return 'shortcuts';/);
  assert.match(format, /if \(key === 'd'\) return 'microphone';/);
  assert.match(format, /if \(key === 'e'\) return 'camera';/);
  assert.match(format, /case 'c': return 'chat';/);
  assert.match(format, /case 'p': return 'people';/);
  assert.match(format, /case 'h': return 'hand';/);
  assert.match(format, /case 't': return 'present';/);
  assert.match(format, /case 'k': return 'moreTiles';/);
  assert.match(format, /case 'j': return 'fewerTiles';/);
  assert.match(format, /case 'm': return 'selfVideo';/);
  assert.match(format, /case 's': return 'announceSpeaker';/);
  assert.match(format, /case 'i': return 'announceRoom';/);
  assert.match(format, /if \(shift && key === 'm'\) return 'pip';/);
  assert.match(format, /if \(shift && key === 'r'\) return 'reactionAnnouncements';/);
  assert.match(format, /if \(!shift && key === ' ' && pushToTalk\) return 'pushToTalk';/);
  assert.doesNotMatch(format, /return 'new'|return 'next'|return 'prev'|return 'details'/);
  assert.match(page, /meetingShortcut\(event, \{\s*editing, dialogOpen: state\.dialogOpen, inCall: state\.inCall, pushToTalk: state\.pushToTalk,/);
  for (const action of [
    'shortcuts', 'chat', 'people', 'reactionAnnouncements', 'microphone', 'camera', 'captions', 'present', 'pip',
    'moreTiles', 'fewerTiles', 'selfVideo', 'announceSpeaker', 'announceRoom', 'pushToTalk', 'hand',
  ]) {
    assert.ok(page.includes(`action === '${action}'`), `shortcut action ${action} is handled`);
  }
  assert.match(page, /window\.addEventListener\('keyup', onKeyUp\)/);
  assert.match(page, /aria-keyshortcuts="Control\+Alt\+H Meta\+Alt\+H"/);
  assert.match(page, /aria-keyshortcuts="Control\+D Meta\+D"/);
  assert.match(page, /aria-keyshortcuts="Control\+E Meta\+E"/);
  for (const old of ['j / n', 'k / p', "t('Next meeting')", "t('Previous meeting')", "t('Search shortcuts')", 'Search shortcuts']) {
    assert.ok(!page.includes(old), `old shortcut UI removed: ${old}`);
  }
  for (const row of [
    'Shift+?', 'Shift+M', 'Ctrl/⌘+E', 'Ctrl/⌘+Alt+C', 'Ctrl/⌘+Alt+P', 'Ctrl/⌘+Alt+H', 'Ctrl/⌘+Alt+T',
    'Ctrl/⌘+D', 'Ctrl/⌘+Alt+K', 'Ctrl/⌘+Alt+J', 'Ctrl/⌘+Alt+M', 'Ctrl/⌘+Alt+S', 'Ctrl/⌘+Alt+I', 'Shift+R',
    ...SHORTCUT_LABELS,
  ]) {
    assert.ok(has(page, row), `official shortcut table includes ${row}`);
  }
});

test('settings, layout, host controls and prejoin expose real functional controls in Google order', () => {
  const page = read('src/pages/dashboard/WorkspaceMeetings.jsx');
  assert.match(page, /\[\[?'browser', 'Browser default'\], \['light', 'Light'\], \['dark', 'Dark'\]\]/);
  assert.match(page, /name="meet-theme"/);
  assert.match(page, /aria-label=\{t\('Settings'\)\}/);
  assert.match(page, /const callSections = \[\['audio', 'Audio'\], \['video', 'Video'\], \['general', 'General'\], \['captions', 'Captions'\], \['reactions', 'Reactions'\]\];/);
  assert.match(page, /name="meet-captions-mode"/);
  assert.match(page, /name="meet-layout"/);
  assert.match(page, /type="range" min=\{MEETING_MAX_TILES\.min\} max=\{MEETING_MAX_TILES\.max\}/);
  assert.match(page, /onSwitchAudioInput/);
  assert.match(page, /onSwitchCamera/);
  assert.match(page, /onSwitchCameraFacing/);
  assert.match(page, /onResolutionChange/);
  assert.match(page, /onCaptionsChange/);
  assert.match(page, /onCaptionsLanguage/);
  assert.match(page, /onTestSpeaker/);
  assert.match(page, /Push to talk/);
  assert.match(page, /Language of the meeting/);
  assert.match(page, /Live captions/);
  assert.match(page, /No captions/);
  assert.match(page, /Send resolution \(maximum\)/);
  assert.match(page, /Mirror my video/);
  assert.match(page, /Leave empty calls/);
  assert.match(page, /Desktop notifications/);
  assert.match(page, /Get reactions from others/);
  assert.match(page, /Set animations/);
  assert.match(page, /Set notification sounds/);
  assert.match(page, /checked=\{settings\.reactionsEnabled\}/);
  assert.match(page, /checked=\{settings\.reactionAnimations\}/);
  assert.match(page, /checked=\{settings\.reactionSounds\}/);
  assert.match(page, /const reactionsReady = Boolean\(capabilities\?\.reactions\);/);
  assert.match(page, /role="meter" aria-label=\{t\('Microphone level'\)\}/);
  assert.match(page, /Audio settings are unavailable until a calling service is configured\./);
  assert.match(page, /Video settings are unavailable until a calling service is configured\./);
  assert.match(page, /Reactions aren\\'t available on this server\./);
  assert.match(page, /Host controls/);
  assert.match(page, /Meeting access type/);
  assert.match(page, /name="meet-host-access-type"/);
  assert.match(page, /Mute everyone/);
  assert.match(page, /Remove from the call/);
  assert.match(page, /Deny/);
  assert.match(page, /Add people by email/);
  assert.match(page, /Copy joining info/);
  assert.match(page, /Search for people/);
  assert.match(page, /getUserMedia/);
  assert.match(page, /navigator\.mediaDevices/);
  assert.match(page, /meetingMediaErrorMessage/);
  assert.match(page, /onUpdateSettings/);
  assert.match(page, /meet-device-chip/);
  assert.doesNotMatch(page, /Grid view|List view|Show details/);
});

test('Meetings keeps server contracts truthful while adding mesh media, signaling and lifecycle methods', () => {
  const service = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-meetings.service.ts'), 'utf8');
  const signaling = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-meetings.signaling.ts'), 'utf8');
  const controller = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-apps.controller.ts'), 'utf8');
  assert.match(service, /available: false/);
  assert.match(service, /Audio and video transport is blocked/);
  assert.match(service, /peerToPeer:/);
  assert.match(service, /meetings-signal-v1/);
  assert.match(service, /features: MEETING_FEATURES/);
  assert.match(service, /async sendChat\(actor/);
  assert.match(service, /async setHand\(actor/);
  assert.match(service, /async update\(actor/);
  assert.match(service, /async remove\(actor/);
  assert.match(service, /async lookup\(actor/);
  assert.match(service, /async addParticipants\(actor/);
  assert.match(service, /async deny\(actor/);
  assert.match(service, /async removeParticipant\(actor/);
  assert.match(service, /async lowerHand\(actor/);
  assert.match(service, /async signalAccess\(actor/);
  assert.match(service, /installMeetingsSignaling/);
  assert.match(service, /@Optional\(\) private readonly adapterHost\?: HttpAdapterHost/);
  assert.match(service, /onModuleInit\(\)/);
  assert.match(service, /meeting_active/);
  assert.match(service, /not_in_room/);
  assert.match(signaling, /export function installMeetingsSignaling/);
  assert.match(signaling, /export class MeetingsSignaling/);
  assert.match(signaling, /MeetingsSignalAuthority extends ProductRequestAuthority/);
  assert.match(signaling, /this\.csrf\(req\)/);
  assert.match(signaling, /this\.commandAccount\(req, write\)/);
  assert.match(signaling, /if \(!access\.host\) throw/);
  assert.match(signaling, /meetings-signal-write/);
  assert.match(signaling, /reactions = new Set/);
  assert.match(signaling, /action === 'mute'/);
  assert.match(signaling, /action === 'mute-all'/);
  assert.match(signaling, /description: \{ type: kind, sdp \}/);
  assert.match(service, /installMeetingsSignaling\(\{ app, accounts: this\.accounts, config: this\.config, meetings: this \}\)/);
  assert.match(controller, /@Post\('meetings\/:meetingId\/messages'\)/);
  assert.match(controller, /@Post\('meetings\/:meetingId\/hand'\)/);
});

test('every new Meetings copy key is listed in the handoff file and baseline copy stays trilingual', () => {
  const page = read('src/pages/dashboard/WorkspaceMeetings.jsx');
  const format = read('src/lib/meetingFormat.js');
  const media = read('src/lib/meetingMedia.js');
  const handoff = readFileSync(join(root, '../research/workspace-apps-80/meetings-copy-keys.txt'), 'utf8')
    .split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const hi = workspaceAppsCopy('hi');
  const bn = workspaceAppsCopy('bn');
  const literal = [...page.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)].map(match => match[1].replace(/\\'/g, "'"));
  const dynamic = [
    'New', 'Calls', 'Audio', 'Video', 'General', 'Reactions', 'Captions', 'Appearance',
    'Browser default', 'Light', 'Dark', 'Open', 'Trusted', 'Speaker', 'Default', 'Unavailable',
    'Use waiting room', 'Title', 'Date', 'Start time', 'End time', 'Add guests', 'Enter email addresses',
    'Add title', 'Meeting access type',
    ...Object.values(MEETING_LAYOUT_LABEL_KEYS),
    ...MEETING_REACTIONS.map(item => item.labelKey),
    ...MEETING_CAPTIONS_LANGUAGES.map(item => item.labelKey),
    ...MEETING_RESOLUTIONS.map(item => item.labelKey),
    ...MEETING_SCREEN_SHARE_TARGETS.map(item => item.labelKey),
    ...SHORTCUT_LABELS, ...ERROR_KEYS,
  ];
  const keys = [...new Set([...literal, ...dynamic])].filter(Boolean);
  const missing = keys.filter(key => hi(key) === key || bn(key) === key);
  const listed = new Set(handoff);
  for (const key of missing) {
    assert.ok(listed.has(key), `missing trilingual copy row is tracked in meetings-copy-keys.txt: ${key}`);
    assert.ok(has(page, key) || has(format, key) || has(media, key), `pending copy key is actually used: ${key}`);
  }
  for (const key of handoff) {
    assert.ok(keys.includes(key) || has(format, key) || has(media, key), `listed copy key exists in Meetings source: ${key}`);
  }
  assert.equal(listed.size, handoff.length, 'copy key list has no duplicates');
  for (const key of BASELINE_COPY_KEYS) {
    assert.notEqual(hi(key), key, `${key} has Hindi copy`);
    assert.notEqual(bn(key), key, `${key} has Bengali copy`);
  }
});

test('Meet stylesheet covers layout tokens, dark call, modal settings, reactions, captions, responsive, motion and forced-colors', () => {
  const css = read('src/styles/meetings-google-material3.css');
  for (const token of [
    '.v-apps-page.v-meetings-page', '--meet-join: #e9eef6', '--meet-join-disabled: #d0d5dc',
    '--meet-selected: #c2e7ff', '--meet-notes: #bbe2ff', '--meet-new-a: #77d98d', '--meet-new-b: #42d7af',
    '#00639b', '--meet-bg: #131314', '--meet-call-tile: #1e1f20', '--meet-call-control: #3c4043',
    '--meet-rail-w: 104px', '--meet-tile-cols', '--meet-tile-rows', 'grid-template-columns: repeat(var(--meet-tile-cols',
    'color-scheme: dark', 'color-scheme: light', 'min-height: 48px', 'width: 48px', 'aspect-ratio: 16 / 9', '.is-call',
    'grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr)', '.meet-topbar', '.meet-rail', '.meet-empty-art',
    '.meet-notify', '.meet-prejoin', '.meet-prejoin-video', '.meet-device-chip', '.meet-call-bar', '.meet-call-panel',
    '.meet-settings-panel', '.meet-settings-modal', '.meet-dialog', '.meet-menu', '.meet-menu-dark',
    '.meet-video', '.meet-call-tile.is-speaking', '.meet-reaction-picker',
    '.meet-reactions-layer', '.meet-reaction-bubble', '.meet-captions', '.meet-mini-self', '.meet-call-layout',
    '.meet-call-strip', '.meet-tile-pin', '.meet-mic-meter', '.meet-layout-tiles', '.meet-form',
    '@keyframes meet-float-reaction', '@keyframes meet-speaking-pulse', '@keyframes meet-spin',
    '@media (max-width: 1100px)', '@media (max-width: 880px)', '@media (max-width: 640px)',
    '@media (prefers-reduced-motion: reduce)', '@media (forced-colors: active)',
    'outline: 2px solid Highlight', 'border: 1px solid CanvasText', ':focus-visible',
  ]) {
    assert.ok(css.includes(token), `Meet stylesheet covers ${token}`);
  }
  assert.doesNotMatch(css, /#[a-zA-Z]+\(/);
  assert.doesNotMatch(css, /cubic-bezier\(/);
  assert.doesNotMatch(css, /animation:\s*(?!none\b)[a-z-]+[^;]*!important/i);
  assert.doesNotMatch(css, /https?:\/\//);
});

test('Meet auto grid balances tiles, centers incomplete rows and caps phone layouts at two columns', () => {
  assert.equal(meetingTileColumns(1), 1);
  assert.equal(meetingTileColumns(2), 2);
  assert.equal(meetingTileColumns(3), 2);
  assert.equal(meetingTileColumns(4), 2);
  assert.equal(meetingTileColumns(5), 3);
  assert.equal(meetingTileColumns(6), 3);
  assert.equal(meetingTileColumns(9), 3);
  assert.equal(meetingTileColumns(10), 4);
  assert.equal(meetingTileColumns(16), 4);
  assert.equal(meetingTileColumns(20), 5);
  assert.equal(meetingTileColumns(6, 0.55), 2);
  assert.equal(meetingTileColumns(2, 0.55), 1);
  const page = read('src/pages/dashboard/WorkspaceMeetings.jsx');
  const css = read('src/styles/meetings-google-material3.css');
  assert.match(page, /const gridColumns = layout === 'grid' \? meetingTileColumns\(gridPeople\.length, stageAspect\) : 1;/);
  assert.match(page, /const column = Math\.floor\(\(gridColumns - rowItems\) \/ 2\) \+ \(index % gridColumns\) \+ 1;/);
  assert.match(css, /\.meet-call-tiles \{[^}]*grid-template-columns: repeat\(var\(--meet-tile-cols, 3\), minmax\(0, 1fr\)\);/);
  assert.match(css, /\.meet-call-tiles \{[^}]*grid-template-rows: repeat\(var\(--meet-tile-rows, 1\), minmax\(0, 1fr\)\);/);
  // Home rail width and vertical rhythm follow the live 2186x1450 Meet capture.
  assert.match(css, /--meet-rail-w: 104px;/);
  assert.match(css, /\.meet-rail \{[^}]*padding: 48px 0 16px;/);
  assert.match(css, /\.meet-schedule-wrap \{[^}]*max-width: 1000px;/);
  assert.match(css, /\.meet-week-day \{[^}]*width: 48px;/);
  assert.match(css, /\.meet-week \{[^}]*gap: 10px;/);
});

test('Meet parity source keeps Visionary branding without third-party assets, URLs or Google fonts', () => {
  const page = read('src/pages/dashboard/WorkspaceMeetings.jsx');
  const css = read('src/styles/meetings-google-material3.css');
  const format = read('src/lib/meetingFormat.js');
  const media = read('src/lib/meetingMedia.js');
  const manage = read('src/services/meetingsClient.js');
  assert.doesNotMatch(page + css + format + media + manage, /google\.com|googleapis|gstatic|fonts\.google|Google Meet|Google Workspace|meet\.google|@font-face/i);
  assert.doesNotMatch(page, /MeetMark|meet-brand-word/, 'shared shell owns the product brand');
  assert.match(page, /<MeetTopbar/);
  assert.match(page, /t\('Meetings'\)/);
  assert.doesNotMatch(page, /Schedule in Google Calendar|Enter a code or nickname/);
  assert.equal((page.match(/<NewMenu /g) || []).length, 1);
  assert.ok(has(page, "t('Schedule in Calendar')"), 'menu keeps the required Schedule in Calendar label');
  assert.match(css, /Visionary Meet/);
  assert.doesNotMatch(page, /screen\.share|Copy invite|Meet now/i);
  assert.match(media, /Visionary|SIGNAL_CHANNEL = 'visionary:meetings:signal:'/);
});

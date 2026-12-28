// Pure Meetings helpers: presence counts, join gating, room chat access,
// invite parsing, day/week schedule helpers, capability detection, media
// preferences, reaction and caption options and the official shortcut map.

const UUID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[0-9a-f]{4}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const CODE_PATTERN = /^[A-Z0-9]{4,32}$/;
const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export const MEETING_LAYOUTS = Object.freeze(['auto', 'tiled', 'spotlight', 'sidebar']);
export const MEETING_LAYOUT_LABEL_KEYS = Object.freeze({
  auto: 'Auto (dynamic)',
  tiled: 'Tiled (legacy)',
  spotlight: 'Spotlight',
  sidebar: 'Sidebar',
});
export const MEETING_THEMES = Object.freeze(['browser', 'light', 'dark']);
export const MEETING_REACTIONS = Object.freeze([
  Object.freeze({ emoji: '💖', labelKey: 'Love' }),
  Object.freeze({ emoji: '👍', labelKey: 'Thumbs up' }),
  Object.freeze({ emoji: '🎉', labelKey: 'Party popper' }),
  Object.freeze({ emoji: '👏', labelKey: 'Clapping' }),
  Object.freeze({ emoji: '😂', labelKey: 'Laughing' }),
  Object.freeze({ emoji: '😮', labelKey: 'Surprised' }),
  Object.freeze({ emoji: '😢', labelKey: 'Sad' }),
  Object.freeze({ emoji: '🤔', labelKey: 'Thinking' }),
]);
export const MEETING_REACTION_EMOJIS = Object.freeze(MEETING_REACTIONS.map(item => item.emoji));
export const MEETING_CAPTIONS_LANGUAGES = Object.freeze([
  Object.freeze({ value: 'en-US', labelKey: 'English' }),
  Object.freeze({ value: 'hi-IN', labelKey: 'Hindi' }),
  Object.freeze({ value: 'bn-IN', labelKey: 'Bengali' }),
]);
export const MEETING_RESOLUTIONS = Object.freeze([
  Object.freeze({ value: 'auto', labelKey: 'Auto', width: 1280, height: 720 }),
  Object.freeze({ value: '360p', labelKey: 'Standard definition (360p)', width: 640, height: 360 }),
  Object.freeze({ value: '720p', labelKey: 'High definition (720p)', width: 1280, height: 720 }),
  Object.freeze({ value: '1080p', labelKey: 'Full high definition (1080p)', width: 1920, height: 1080 }),
]);
export const MEETING_MAX_TILES = Object.freeze({ min: 1, max: 25, fallback: 16 });
export const MEETING_SCREEN_SHARE_TARGETS = Object.freeze([
  Object.freeze({ value: 'monitor', labelKey: 'Your entire screen' }),
  Object.freeze({ value: 'window', labelKey: 'A window' }),
  Object.freeze({ value: 'browser', labelKey: 'A browser tab' }),
]);
export const DEFAULT_MEETING_SETTINGS = Object.freeze({
  theme: 'browser',
  layoutMode: 'auto',
  hideTilesWithoutVideo: false,
  maxTiles: MEETING_MAX_TILES.fallback,
  microphoneId: '',
  cameraId: '',
  speakerId: '',
  // Opening a meeting link must not start recording classroom participants.
  microphoneOn: false,
  cameraOn: false,
  mirrorSelf: true,
  pushToTalk: false,
  sendResolution: 'auto',
  captionsLanguage: 'en-US',
  captionsOn: false,
  reactionsEnabled: true,
  reactionAnimations: true,
  reactionSounds: true,
  notificationsOn: true,
  leaveEmptyCalls: true,
});
export const MEETING_SETTINGS_STORAGE_KEY = 'visionary:meetings-settings';

export function meetingSelf(meeting, uid) {
  return (meeting?.participants || []).find(person => person?.uid === uid) || null;
}

// The host's workspace is not the guest's request scope. The service checks
// current membership, personal ownership and recipient eligibility on each write.
export function meetingParticipationAllowed(meeting, uid, workspace) {
  if (!uid || !workspace?.id || !meeting?.workspaceId || meeting.status === 'ended') return false;
  const participant = meetingSelf(meeting, uid);
  if (participant?.state !== 'joined') return false;
  if (meeting.workspaceId === workspace.id) return true;
  return workspace.isPersonal === true && workspace.role === 'OWNER'
    && participant.role === 'participant' && meeting.host === false && Boolean(meeting.hostUid && meeting.hostUid !== uid);
}

// Computer-mode requests each revalidate membership against the same
// 30/minute overview allowance. Leave space for the long poll and user actions.
export function meetingPollInterval(query, { list = false, active = false, computer = false } = {}) {
  if (query?.state?.error || query?.state?.data?.status === 'ended') return false;
  if (list) return active ? false : 15000;
  return computer ? 8000 : 2500;
}

export function meetingRetryAt(error, failedAt = Date.now()) {
  if (error?.status !== 429) return 0;
  if (Number.isSafeInteger(error.retryAt)) return error.retryAt;
  // The local proxy does not forward Retry-After. Its overview bucket is
  // aligned with calendar minutes. Leave a short margin for clock skew.
  return error.code === 'computer_files_429'
    ? (Math.floor(failedAt / 60000) + 1) * 60000 + 1500
    : failedAt + 60000;
}

// A scoped last-good read can supply an exit target during a network outage.
// Never use it for media, participant data, chat or other room permissions.
export function meetingExitTarget(detail, activeId, uid, error) {
  if (!uid || !activeId || detail?.id !== activeId || detail.status === 'ended') return null;
  if ([400, 401, 403, 404, 409, 410].includes(error?.status)) return null;
  const self = meetingSelf(detail, uid);
  if (self?.state !== 'joined' && self?.state !== 'waiting') return null;
  const host = detail.host === true && detail.hostUid === uid && self.role === 'host';
  return { id: activeId, host };
}

export function meetingPresence(participants) {
  const list = Array.isArray(participants) ? participants : [];
  const present = list.filter(person => person?.state === 'joined');
  const waiting = list.filter(person => person?.state === 'waiting');
  const invited = list.filter(person => person?.state === 'invited');
  const left = list.filter(person => person?.state === 'left');
  const denied = list.filter(person => person?.state === 'denied');
  const removed = list.filter(person => person?.state === 'removed');
  const raisedHands = present.filter(person => person?.handRaised);
  return { present, waiting, invited, left, denied, removed, raisedHands, total: list.length };
}

export function canJoinMeeting(meeting, self) {
  if (!meeting || meeting.status === 'ended') return false;
  return !self || self.state === 'invited' || self.state === 'left' || self.state === 'denied' || self.state === 'removed';
}

export function meetingChatView(meeting) {
  return Array.isArray(meeting?.messages) ? meeting.messages : [];
}

export function isMeetingReaction(emoji) {
  return MEETING_REACTION_EMOJIS.includes(String(emoji || ''));
}

export function meetingMediaCapabilities(media) {
  const mesh = media && typeof media === 'object' ? media.peerToPeer : null;
  const available = Boolean(mesh && mesh.available === true && mesh.transport === 'webrtc-mesh');
  const iceServers = available && Array.isArray(mesh.iceServers)
    ? mesh.iceServers
      .filter(server => server && typeof server === 'object'
        && (typeof server.urls === 'string' || Array.isArray(server.urls)))
      .slice(0, 4)
      .map(server => ({
        urls: server.urls,
        ...(typeof server.username === 'string' ? { username: server.username } : {}),
        ...(typeof server.credential === 'string' ? { credential: server.credential } : {}),
      }))
    : [];
  const maxPeers = available && Number.isSafeInteger(mesh.maxPeers) ? Math.min(16, Math.max(2, mesh.maxPeers)) : 0;
  return {
    available,
    transport: available ? 'webrtc-mesh' : 'none',
    signaling: available ? (mesh.signaling === 'meetings-signal-v1' ? 'long-poll' : 'local') : 'none',
    turn: Boolean(available && mesh.turn === true),
    iceServers,
    maxPeers,
    reason: available
      ? (typeof mesh.reason === 'string' ? mesh.reason : '')
      : (typeof media?.reason === 'string' ? media.reason : ''),
    legacyAvailable: Boolean(media?.available),
  };
}

// Newer staged services advertise `media.peerToPeer` and a `features` map.
// Older payloads omit both; the room hides new controls instead of posting to
// missing APIs and keeps the honest blocked-media state.
export function meetingCapabilities(meeting) {
  const participants = Array.isArray(meeting?.participants) ? meeting.participants : [];
  const chat = Array.isArray(meeting?.messages);
  const hands = participants.some(person => person && Object.prototype.hasOwnProperty.call(person, 'handRaised'));
  const media = meetingMediaCapabilities(meeting?.media);
  const features = meeting?.features && typeof meeting.features === 'object' ? meeting.features : {};
  const flag = key => features[key] === true;
  return {
    chat,
    hands,
    media: media.available,
    signaling: media.available && media.signaling !== 'none',
    reactions: media.available && flag('reactions'),
    captions: media.available && flag('captions'),
    meetingUpdate: flag('meetingUpdate'),
    meetingDelete: flag('meetingDelete'),
    codeLookup: flag('codeLookup'),
    addParticipants: flag('addParticipants'),
    denyParticipant: flag('denyParticipant'),
    removeParticipant: flag('removeParticipant'),
    hostLowerHand: flag('hostLowerHand'),
    hostMute: media.available && flag('hostMute'),
  };
}

export function normalizeMeetingCode(value) {
  const code = String(value ?? '').replace(/[\s-]+/g, '').toUpperCase();
  return CODE_PATTERN.test(code) ? code : '';
}

function inviteUrl(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  const embedded = text.match(/https?:\/\/[^\s<>"']+/i);
  const candidate = embedded ? embedded[0].replace(/[).,;]+$/, '') : text;
  if (/^https?:\/\//i.test(candidate)) {
    try { return new URL(candidate); } catch { return null; }
  }
  if (candidate.startsWith('/') || candidate.startsWith('?')) {
    try { return new URL(candidate, 'https://visionary.local'); } catch { return null; }
  }
  return null;
}

export function parseMeetingInvite(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return { raw: '', meetingId: null, code: '', valid: false };
  const url = inviteUrl(raw);
  if (url) {
    let meetingId = '';
    let code = '';
    const meetingParam = url.searchParams.get('meeting') || '';
    if (UUID_PATTERN.test(meetingParam)) meetingId = meetingParam;
    else if (!url.searchParams.has('code')) code = normalizeMeetingCode(meetingParam);
    code = normalizeMeetingCode(url.searchParams.get('code') || '') || code;
    const uuidPath = url.pathname.match(/\/(?:meetings?|m)\/([a-f0-9-]{36})\/?$/i);
    if (!meetingId && uuidPath && UUID_PATTERN.test(uuidPath[1])) meetingId = uuidPath[1];
    const codePath = url.pathname.match(/\/(?:meet|meeting|m)\/([A-Za-z0-9-]{4,32})\/?$/i);
    if (!code && codePath) code = normalizeMeetingCode(codePath[1]);
    return { raw, meetingId: meetingId || null, code, valid: Boolean(meetingId || code) };
  }
  if (UUID_PATTERN.test(raw)) return { raw, meetingId: raw, code: '', valid: true };
  const code = normalizeMeetingCode(raw);
  return { raw, meetingId: null, code, valid: Boolean(code) };
}

export function meetingInviteLink(origin, meeting) {
  if (!meeting?.id) return '';
  const base = String(origin || '').replace(/\/+$/, '');
  const params = new URLSearchParams({ meeting: String(meeting.id) });
  if (meeting.joinCode) params.set('code', String(meeting.joinCode));
  return `${base}/dashboard/meetings?${params.toString()}`;
}

export function meetingInviteText(meeting, link, { title = 'Meeting link', codeLabel = 'Code' } = {}) {
  if (!meeting) return '';
  return [
    meeting.title,
    link ? `${title}: ${link}` : '',
    meeting.joinCode ? `${codeLabel}: ${meeting.joinCode}` : '',
  ].filter(Boolean).join('\n');
}

export function findMeetingByCode(meetings, value) {
  const code = normalizeMeetingCode(value);
  if (!code || !Array.isArray(meetings)) return null;
  return meetings.find(meeting => normalizeMeetingCode(meeting?.joinCode) === code) || null;
}

export function meetingMatchesQuery(meeting, query) {
  if (!meeting) return false;
  const term = String(query || '').trim().toLowerCase();
  if (!term) return true;
  const people = Array.isArray(meeting.participants) ? meeting.participants : [];
  const haystack = [
    meeting.title, meeting.joinCode, meeting.status,
    ...people.flatMap(person => [person?.email, person?.role, person?.state]),
  ].filter(Boolean).join(' ').toLowerCase();
  return term.split(/\s+/).every(part => haystack.includes(part));
}

export function localDateKey(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (!date || Number.isNaN(date.getTime())) return '';
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function dateFromKey(key) {
  const match = DATE_KEY_PATTERN.exec(String(key || ''));
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
  return localDateKey(date) === key ? date : null;
}

export function addDaysToKey(key, days) {
  const date = dateFromKey(key);
  if (!date) return '';
  date.setDate(date.getDate() + Number(days || 0));
  return localDateKey(date);
}

export function startOfWeekKey(key) {
  const date = dateFromKey(key);
  if (!date) return '';
  const day = date.getDay();
  const offset = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + offset);
  return localDateKey(date);
}

export function weekDaysFor(key) {
  const start = startOfWeekKey(key);
  if (!start) return [];
  return Array.from({ length: 7 }, (_, index) => addDaysToKey(start, index));
}

export function shiftWeekKey(key, direction) {
  return addDaysToKey(key, direction < 0 ? -7 : 7);
}

export function meetingDayKey(meeting) {
  if (!meeting) return '';
  const raw = meeting.scheduledAt
    || (meeting.status === 'active' ? meeting.startedAt : '')
    || (meeting.status === 'ended' ? meeting.endedAt : '');
  return raw ? localDateKey(new Date(raw)) : '';
}

function meetingSortTime(meeting) {
  const raw = meeting?.scheduledAt || meeting?.startedAt || meeting?.endedAt || 0;
  const time = Date.parse(raw);
  return Number.isFinite(time) ? time : 0;
}

export function meetingDaySections(meetings, dayKey) {
  const list = Array.isArray(meetings) ? meetings.filter(Boolean) : [];
  const inDay = dayKey ? list.filter(meeting => meetingDayKey(meeting) === dayKey) : [];
  const scheduled = inDay
    .filter(meeting => meeting.status !== 'ended')
    .sort((a, b) => {
      const activeDelta = Number(b.status === 'active') - Number(a.status === 'active');
      return activeDelta || meetingSortTime(a) - meetingSortTime(b);
    });
  const past = inDay
    .filter(meeting => meeting.status === 'ended')
    .sort((a, b) => meetingSortTime(b) - meetingSortTime(a));
  const unscheduled = (dayKey ? list : [])
    .filter(meeting => meeting.status !== 'ended' && !meeting.scheduledAt && !meeting.startedAt)
    .sort((a, b) => meetingSortTime(b) - meetingSortTime(a));
  return {
    scheduled,
    happening: scheduled.filter(meeting => meeting.status === 'active'),
    past,
    unscheduled,
  };
}

function shortLocale(locale) {
  const tag = typeof locale === 'string' && locale ? locale : 'en';
  return tag.toLowerCase().startsWith('en') ? 'en-GB' : tag;
}

export function formatMeetDate(dayKey, locale = 'en') {
  const date = dateFromKey(dayKey);
  if (!date) return '';
  try {
    return new Intl.DateTimeFormat(shortLocale(locale), {
      weekday: 'short', day: 'numeric', month: 'short',
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-GB', {
      weekday: 'short', day: 'numeric', month: 'short',
    }).format(date);
  }
}

export function formatMeetWeekday(dayKey, locale = 'en') {
  const date = dateFromKey(dayKey);
  if (!date) return '';
  try {
    return new Intl.DateTimeFormat(shortLocale(locale), { weekday: 'short' }).format(date).toLocaleUpperCase(shortLocale(locale));
  } catch {
    return new Intl.DateTimeFormat('en-GB', { weekday: 'short' }).format(date).toUpperCase();
  }
}

export function formatMeetDayNumber(dayKey, locale = 'en') {
  const date = dateFromKey(dayKey);
  if (!date) return '';
  try {
    return new Intl.NumberFormat(shortLocale(locale), { useGrouping: false }).format(date.getDate());
  } catch {
    return String(date.getDate());
  }
}

export function formatMeetTime(value, locale = 'en') {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(locale || 'en', { hour: 'numeric', minute: '2-digit' }).format(date);
  } catch {
    return '';
  }
}

export function meetingTimeZone(locale = 'en') {
  try {
    const zone = Intl.DateTimeFormat(locale || 'en').resolvedOptions().timeZone;
    return typeof zone === 'string' ? zone : '';
  } catch {
    return '';
  }
}

export function formatMeetingTimeZone(value = new Date(), locale = 'en') {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat(locale || 'en', { timeZoneName: 'short' }).formatToParts(date);
    return parts.find(part => part.type === 'timeZoneName')?.value || '';
  } catch {
    return '';
  }
}

export function meetingDueNotifications(meetings, now = Date.now(), notified = []) {
  const seen = new Set(Array.isArray(notified) ? notified : []);
  const at = now instanceof Date ? now.getTime() : Number(now);
  if (!Number.isFinite(at) || !Array.isArray(meetings)) return [];
  return meetings.filter(meeting => {
    if (!meeting || !meeting.id || meeting.status === 'ended' || seen.has(meeting.id)) return false;
    const when = Date.parse(meeting.scheduledAt || '');
    return Number.isFinite(when) && when <= at && at - when <= 60000;
  });
}

export function resolveMeetingLayout(layoutMode, { pinned = false, sharing = false, count = 0 } = {}) {
  if (layoutMode === 'tiled') return 'grid';
  if (layoutMode === 'spotlight') return 'spotlight';
  if (layoutMode === 'sidebar') return 'sidebar';
  if (sharing || pinned) return 'spotlight';
  return 'grid';
}

// Auto layout column count approximating Meet's balanced tiled grid.
// Landscape stages use a square-ish grid (count 3-4 => 2x2, 5-6 => 3x2,
// 7-9 => 3x3, 10-16 => 4x3/4x4); narrow portrait stages cap at two columns.
export function meetingTileColumns(count, aspect = 16 / 9) {
  const n = Math.max(1, Math.min(25, Math.floor(Number(count) || 1)));
  const stage = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
  if (n === 1) return 1;
  if (stage < 1) return n <= 2 ? 1 : 2;
  return Math.ceil(Math.sqrt(n));
}

export function meetingTilePage(items, page = 0, maxTiles = MEETING_MAX_TILES.fallback) {
  const list = Array.isArray(items) ? items : [];
  const limit = Number.isSafeInteger(maxTiles) && maxTiles > 0 ? Math.min(maxTiles, 49) : MEETING_MAX_TILES.fallback;
  const pages = Math.max(1, Math.ceil(list.length / limit));
  const current = Math.min(Math.max(0, Number.isInteger(page) ? page : 0), pages - 1);
  return { items: list.slice(current * limit, current * limit + limit), page: current, pages, pageSize: limit };
}

export function meetingMediaErrorMessage(error) {
  const name = typeof error === 'string' ? error : String(error?.name || '');
  if (['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes(name)) return 'Camera or microphone permission was denied.';
  if (['NotFoundError', 'DevicesNotFoundError'].includes(name)) return 'No camera or microphone was found.';
  if (['NotReadableError', 'TrackStartError'].includes(name)) return 'Your camera or microphone is being used by another app.';
  if (['OverconstrainedError', 'ConstraintNotSatisfiedError'].includes(name)) return 'The selected camera or microphone is no longer available.';
  if (['NotSupportedError', 'TypeError'].includes(name)) return 'Camera and microphone aren\'t supported in this browser.';
  if (name === 'AbortError') return 'Camera or microphone access was interrupted.';
  return 'Camera or microphone could not be started.';
}

export function meetingScreenShareError(error) {
  const name = typeof error === 'string' ? error : String(error?.name || '');
  if (name === 'NotAllowedError') return 'Screen sharing was cancelled or blocked.';
  if (['NotFoundError', 'NotReadableError', 'NotSupportedError', 'TypeError'].includes(name)) return 'Screen sharing isn\'t available in this browser.';
  return 'Screen share could not be started.';
}

export function meetingCaptionError(error) {
  const code = typeof error === 'string' ? error : String(error?.error || error?.name || '');
  if (['not-allowed', 'service-not-allowed'].includes(code)) return 'Microphone access is needed for captions.';
  if (code === 'language-not-supported') return 'Captions aren\'t available for this language.';
  if (code === 'audio-capture') return 'No microphone was found for captions.';
  if (code === 'network') return 'Captions need a network connection.';
  return 'Captions aren\'t available in this browser.';
}

export function meetingSpeechSupported(scope = globalThis) {
  return Boolean(scope && (scope.SpeechRecognition || scope.webkitSpeechRecognition));
}

export function meetingMediaSupported(scope = globalThis) {
  const media = scope?.navigator?.mediaDevices;
  return Boolean(media && typeof media.getUserMedia === 'function'
    && typeof scope.RTCPeerConnection === 'function');
}

export function meetingScreenShareSupported(scope = globalThis) {
  const media = scope?.navigator?.mediaDevices;
  return Boolean(media && typeof media.getDisplayMedia === 'function');
}

export function meetingVideoConstraints(settings, deviceId) {
  const resolution = MEETING_RESOLUTIONS.find(item => item.value === settings?.sendResolution) || MEETING_RESOLUTIONS[0];
  const video = {
    width: { ideal: resolution.width }, height: { ideal: resolution.height }, frameRate: { ideal: 24, max: 30 },
  };
  const id = deviceId !== undefined ? deviceId : settings?.cameraId;
  if (id) video.deviceId = { ideal: id };
  return video;
}

export function meetingAudioConstraints(settings, deviceId) {
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  const id = deviceId !== undefined ? deviceId : settings?.microphoneId;
  if (id) audio.deviceId = { ideal: id };
  return audio;
}

function boundedTiles(value) {
  if (value === null || value === undefined || value === '') return MEETING_MAX_TILES.fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) return MEETING_MAX_TILES.fallback;
  return Math.min(MEETING_MAX_TILES.max, Math.max(MEETING_MAX_TILES.min, parsed));
}

function deviceId(value) {
  return typeof value === 'string' && value.length <= 256 && !/[\x00-\x1f\x7f]/u.test(value) ? value : '';
}

function bool(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

export function normalizeMeetingSettings(value) {
  const source = value && typeof value === 'object' ? value : {};
  const resolution = MEETING_RESOLUTIONS.some(item => item.value === source.sendResolution) ? source.sendResolution : 'auto';
  const language = MEETING_CAPTIONS_LANGUAGES.some(item => item.value === source.captionsLanguage) ? source.captionsLanguage : 'en-US';
  return {
    theme: MEETING_THEMES.includes(source.theme) ? source.theme : DEFAULT_MEETING_SETTINGS.theme,
    layoutMode: MEETING_LAYOUTS.includes(source.layoutMode) ? source.layoutMode : DEFAULT_MEETING_SETTINGS.layoutMode,
    hideTilesWithoutVideo: source.hideTilesWithoutVideo === true,
    maxTiles: boundedTiles(source.maxTiles),
    microphoneId: deviceId(source.microphoneId),
    cameraId: deviceId(source.cameraId),
    speakerId: deviceId(source.speakerId),
    microphoneOn: bool(source.microphoneOn, DEFAULT_MEETING_SETTINGS.microphoneOn),
    cameraOn: bool(source.cameraOn, DEFAULT_MEETING_SETTINGS.cameraOn),
    mirrorSelf: bool(source.mirrorSelf, DEFAULT_MEETING_SETTINGS.mirrorSelf),
    pushToTalk: bool(source.pushToTalk, DEFAULT_MEETING_SETTINGS.pushToTalk),
    sendResolution: resolution,
    captionsLanguage: language,
    captionsOn: bool(source.captionsOn, DEFAULT_MEETING_SETTINGS.captionsOn),
    reactionsEnabled: bool(source.reactionsEnabled, DEFAULT_MEETING_SETTINGS.reactionsEnabled),
    reactionAnimations: bool(source.reactionAnimations, DEFAULT_MEETING_SETTINGS.reactionAnimations),
    reactionSounds: bool(source.reactionSounds, DEFAULT_MEETING_SETTINGS.reactionSounds),
    notificationsOn: bool(source.notificationsOn, DEFAULT_MEETING_SETTINGS.notificationsOn),
    leaveEmptyCalls: bool(source.leaveEmptyCalls, DEFAULT_MEETING_SETTINGS.leaveEmptyCalls),
  };
}

export function parseMeetingSettings(raw) {
  if (raw && typeof raw === 'object') return normalizeMeetingSettings(raw);
  if (typeof raw !== 'string' || !raw.trim()) return normalizeMeetingSettings(null);
  try { return normalizeMeetingSettings(JSON.parse(raw)); }
  catch { return normalizeMeetingSettings(null); }
}

export function meetingShortcut(event, options = {}) {
  if (!event) return null;
  const { editing = false, dialogOpen = false, inCall = false, pushToTalk = false } = options || {};
  if (editing || dialogOpen || !inCall) return null;
  const key = String(event.key || '').toLowerCase();
  const mod = Boolean(event.ctrlKey || event.metaKey);
  const alt = Boolean(event.altKey);
  const shift = Boolean(event.shiftKey);
  if (key === '?' && shift) return 'shortcuts';
  if (mod && alt && !shift) {
    switch (key) {
      case 'c': return 'chat';
      case 'p': return 'people';
      case 'h': return 'hand';
      case 't': return 'present';
      case 'k': return 'moreTiles';
      case 'j': return 'fewerTiles';
      case 'm': return 'selfVideo';
      case 's': return 'announceSpeaker';
      case 'i': return 'announceRoom';
      default: return null;
    }
  }
  if (mod && !alt && !shift) {
    if (key === 'd') return 'microphone';
    if (key === 'e') return 'camera';
    return null;
  }
  if (!mod && !alt) {
    if (!shift && key === 'c') return 'captions';
    if (shift && key === 'm') return 'pip';
    if (shift && key === 'r') return 'reactionAnnouncements';
    if (!shift && key === ' ' && pushToTalk) return 'pushToTalk';
  }
  return null;
}
